import Groq from "groq-sdk";
import type { ChatCompletionCreateParamsNonStreaming } from "groq-sdk/resources/chat/completions";
import { withFallback } from "./fallback";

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

type ChatParams = Omit<ChatCompletionCreateParamsNonStreaming, "model"> & { model?: string };

/** Client Groq : bascule de modèle sur limite de débit (429), retries patients sur le dernier. */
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

  return {
    chat: {
      completions: {
        create: (params: ChatParams) => {
          // Un autre modèle explicitement demandé : pas de bascule. (Les routes passent `model: MODEL`, ce qui reste le cas par défaut.)
          if (params.model && params.model !== MODEL) return call(patient, params.model, params);
          const chain = [MODEL, ...FALLBACK_MODELS.filter(m => m !== MODEL)];
          return withFallback(chain, (model, isLast) => call(isLast ? patient : quick, model, params),
            // Code HTTP plutôt que `instanceof` (classes dupliquées par l'empaquetage). 413 = requête trop grosse pour le quota.
            e => [429, 413].includes((e as { status?: number })?.status ?? 0));
        },
      },
    },
  };
}
