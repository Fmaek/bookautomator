import Groq from "groq-sdk";
import type { ChatCompletionCreateParamsNonStreaming } from "groq-sdk/resources/chat/completions";
import { Agent, fetch as undiciFetch } from "undici";
import { withFallback } from "./fallback";
import { recordUsage } from "./llmUsage";

// Un seul endroit pour le modèle : llama-3.3-70b-versatile a été retiré par Groq (model_not_found).
// Surchargeable sans toucher au code via GROQ_MODEL dans .env.local.
export const MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";

// Compte gratuit Groq : 8 000 jetons/min PAR MODÈLE. Quand le modèle principal est saturé,
// on passe au suivant plutôt que d'attendre. Surchargeable via GROQ_FALLBACK_MODELS.
// (qwen/qwen3.8-27b est exclu : 1 000 jetons de SORTIE par minute, trop peu pour un plan ou un chapitre.)
const FALLBACK_MODELS = (process.env.GROQ_FALLBACK_MODELS || "openai/gpt-oss-20b")
  .split(",").map(m => m.trim()).filter(Boolean);

// gpt-oss raisonne avant de répondre ; ces jetons comptent dans max_tokens, on garde une marge.
const REASONING_MARGIN = 512;

// Secours quand le quota JOURNALIER de Groq est épuisé : modèles gratuits d'OpenRouter (clé OPENROUTER_API_KEY).
// Offre gratuite : environ 50 requêtes par jour. Surchargeable via OPENROUTER_MODELS.
const OPENROUTER_PREFIX = "openrouter:";
const OPENROUTER_MODELS = (process.env.OPENROUTER_MODELS || "nvidia/nemotron-3-ultra-550b-a55b:free,google/gemma-4-31b-it:free")
  .split(",").map(m => m.trim()).filter(Boolean);
const OPENROUTER_TIMEOUT_MS = 5 * 60_000;
// Saturé, trop gros, ou fournisseur en panne : on essaie le maillon suivant.
const RETRY_ELSEWHERE = [413, 429, 500, 502, 503, 504];

// Dernier secours, sur ce PC : Ollama, gratuit et sans quota, mais lent sans carte graphique (≈ 10 jetons/s).
// OLLAMA_MODEL=off le retire de la chaîne.
const OLLAMA_PREFIX = "ollama:";
const OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "gemma3:4b";
const OLLAMA_CONTEXT = 16384; // le défaut d'Ollama (4 096) couperait un chapitre en silence
// Un chapitre peut prendre 15 min sur processeur : fetch abandonnerait à 5 min sans réponse.
const SLOW_LOCAL = new Agent({ headersTimeout: 45 * 60_000, bodyTimeout: 45 * 60_000 });

type ChatParams = Omit<ChatCompletionCreateParamsNonStreaming, "model"> & { model?: string };
type Completion = Awaited<ReturnType<Groq["chat"]["completions"]["create"]>> & { choices: { message: { content: string | null }; finish_reason: string | null }[]; usage?: { total_tokens?: number } };

/** Appel OpenRouter (API compatible OpenAI) ; l'erreur porte le code HTTP pour la bascule. */
async function openRouter(apiKey: string, model: string, params: ChatParams): Promise<Completion> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "X-Title": "BookAutomator" },
    body: JSON.stringify({ ...params, model, max_tokens: (params.max_tokens ?? 2048) + REASONING_MARGIN }),
    signal: AbortSignal.timeout(OPENROUTER_TIMEOUT_MS),
  });
  const data = await res.json().catch(() => ({}));
  // OpenRouter peut répondre 200 avec une erreur du fournisseur dans le corps.
  const status = data?.error ? Number(data.error.code) || res.status || 502 : res.status;
  if (!res.ok || data?.error || !Array.isArray(data?.choices)) {
    throw Object.assign(new Error(`OpenRouter (${model}) : ${data?.error?.message || `HTTP ${res.status}`}`), { status: status >= 400 ? status : 502, fallthrough: true }); // clé, crédit ou panne : Ollama prend le relais
  }
  return data as Completion;
}

/** Appel Ollama (API native, pour régler la taille du contexte), rendu au format des réponses Groq. */
async function ollama(model: string, params: ChatParams): Promise<Completion> {
  let res;
  try {
    res = await undiciFetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model, stream: false, messages: params.messages,
        ...(params.response_format ? { format: "json" } : {}),
        options: { num_ctx: OLLAMA_CONTEXT, num_predict: params.max_tokens ?? 2048, temperature: params.temperature ?? 0.8 },
      }),
      dispatcher: SLOW_LOCAL,
    });
  } catch {
    throw Object.assign(new Error("Quotas Groq et OpenRouter atteints, et Ollama n'est pas lancé sur ce PC (ouvre Ollama, puis réessaie)."), { status: 503 });
  }
  const data = await res.json().catch(() => ({})) as { message?: { content?: string }; done_reason?: string; error?: string; prompt_eval_count?: number; eval_count?: number };
  if (!res.ok || data.error) throw Object.assign(new Error(`Ollama (${model}) : ${data.error || `HTTP ${res.status}`}`), { status: res.status >= 400 ? res.status : 502 });
  return {
    id: `ollama-${Date.now()}`, object: "chat.completion", created: Math.floor(Date.now() / 1000), model,
    choices: [{ index: 0, message: { role: "assistant", content: data.message?.content ?? "" }, finish_reason: data.done_reason === "length" ? "length" : "stop", logprobs: null }],
    usage: { prompt_tokens: data.prompt_eval_count ?? 0, completion_tokens: data.eval_count ?? 0, total_tokens: (data.prompt_eval_count ?? 0) + (data.eval_count ?? 0) },
  } as unknown as Completion;
}

/** Client Groq : bascule de modèle sur limite de débit (429), retries patients sur le dernier. */
// Quotas gratuits connus (pour la jauge) ; surchargeables si l'offre change.
const GROQ_DAILY_TOKENS = Number(process.env.GROQ_DAILY_TOKENS) || 200_000;
const OPENROUTER_DAILY_REQUESTS = Number(process.env.OPENROUTER_DAILY_REQUESTS) || 50;

export interface ChainLink { id: string; provider: "groq" | "openrouter" | "ollama"; model: string; dailyTokens?: number; dailyRequests?: number }

/** Maillons de l'IA, dans l'ordre d'essai. */
export function llmChain(): ChainLink[] {
  return [
    ...[MODEL, ...FALLBACK_MODELS.filter(m => m !== MODEL)]
      .map(m => ({ id: m, provider: "groq" as const, model: m, dailyTokens: GROQ_DAILY_TOKENS })),
    ...(process.env.OPENROUTER_API_KEY ? OPENROUTER_MODELS : [])
      .map(m => ({ id: OPENROUTER_PREFIX + m, provider: "openrouter" as const, model: m, dailyRequests: OPENROUTER_DAILY_REQUESTS })),
    ...(OLLAMA_MODEL !== "off" ? [{ id: OLLAMA_PREFIX + OLLAMA_MODEL, provider: "ollama" as const, model: OLLAMA_MODEL }] : []),
  ];
}

/** Ollama répond-il sur ce PC ? (réponse rapide pour la jauge) */
export async function ollamaReady(): Promise<boolean> {
  try { return (await fetch(`${OLLAMA_URL}/api/version`, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; }
}

export function createLlm(apiKey: string) {
  const quick = new Groq({ apiKey, maxRetries: 1 });   // modèle saturé : on passe vite au suivant
  const patient = new Groq({ apiKey, maxRetries: 8 }); // dernier recours : le SDK attend le « retry-after » de Groq

  const once = (client: Groq, model: string, params: ChatParams) =>
    client.chat.completions.create({
      reasoning_effort: "low",
      ...params,
      model,
      max_tokens: (params.max_tokens ?? 2048) + REASONING_MARGIN,
    });

  // Mode JSON : Groq rejette (400 json_validate_failed) une sortie mal formée ; un second essai réussit en général.
  const call = async (client: Groq, model: string, params: ChatParams) => {
    try {
      return await once(client, model, params);
    } catch (e) {
      if (params.response_format && String((e as Error)?.message).includes("json_validate_failed")) return once(client, model, params);
      throw e;
    }
  };

  const openRouterKey = process.env.OPENROUTER_API_KEY;

  return {
    chat: {
      completions: {
        create: (params: ChatParams): Promise<Completion> => {
          // Un autre modèle explicitement demandé : pas de bascule. (Les routes passent `model: MODEL`, ce qui reste le cas par défaut.)
          if (params.model && params.model !== MODEL) return call(patient, params.model, params) as Promise<Completion>;
          const chain = llmChain().map(l => l.id);
          return withFallback(chain, async (model, isLast) => {
            const out = await (model.startsWith(OLLAMA_PREFIX)
              ? ollama(model.slice(OLLAMA_PREFIX.length), params)
              : model.startsWith(OPENROUTER_PREFIX)
              ? openRouter(openRouterKey!, model.slice(OPENROUTER_PREFIX.length), params)
              // Groq en dernier recours seulement sans OpenRouter : le SDK attend alors le « retry-after ».
              : call(isLast ? patient : quick, model, params) as Promise<Completion>);
            void recordUsage(model, out.usage?.total_tokens ?? 0); // jauge du jour, sans retarder la réponse
            return out;
          },
            // Code HTTP plutôt que `instanceof` (classes dupliquées par l'empaquetage).
            e => (e as { fallthrough?: boolean })?.fallthrough === true || RETRY_ELSEWHERE.includes((e as { status?: number })?.status ?? 0));
        },
      },
    },
  };
}
