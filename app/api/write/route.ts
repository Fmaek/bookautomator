import { NextRequest, NextResponse } from "next/server";
import { createLlm } from "@/lib/llm";
import type { ActionHandler } from "./shared";
import { writingActions } from "./actions/writing";
import { writingChapterActions } from "./actions/writing-chapter";
import { styleActions } from "./actions/style";
import { marketingActions } from "./actions/marketing";
import { analysisActions } from "./actions/analysis";
import { ideasActions } from "./actions/ideas";
import { mediaActions } from "./actions/media";

/** Table de dispatch : nom d'action → traitement (un module par domaine dans ./actions). */
const ACTIONS: Record<string, ActionHandler> = {
  ...writingActions,
  ...writingChapterActions,
  ...styleActions,
  ...marketingActions,
  ...analysisActions,
  ...ideasActions,
  ...mediaActions,
};

export async function POST(req: NextRequest) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "GROQ_API_KEY manquant" }, { status: 503 });
  const groq = createLlm(apiKey);

  // Corps absent ou non JSON : 400 lisible plutôt qu'une erreur 500 non rattrapée.
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const { action } = body;

  // hasOwn : « toString », « __proto__ »… restent des actions inconnues, comme avant.
  const handler = typeof action === "string" && Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined;
  if (!handler) return NextResponse.json({ error: "Action inconnue" }, { status: 400 });
  if (body.stream === true) return streamAction(handler, body, groq);

  try {
    return await handler({ body, groq });
  } catch (err) {
    const { error, status } = errorReply(err);
    return NextResponse.json({ error }, { status });
  }
}

/** Message et code HTTP lisibles pour une erreur d'action. */
function errorReply(err: unknown): { error: string; status: number } {
  const status = (err as { status?: number })?.status;
  if (status === 429 || status === 413) {
    const wait = /try again in ([\d.]+m?[\d.]*s)/.exec(err instanceof Error ? err.message : "")?.[1];
    return { error: `Quota de l'IA atteint pour le moment${wait ? ` : réessaie dans ${wait}` : ", réessaie dans une minute"}.`, status: 429 };
  }
  // Champ attendu absent (ex. `undefined.substring`) : message utile plutôt qu'une erreur technique.
  // (« fetch failed » est aussi un TypeError : c'est une panne réseau, pas un champ manquant.)
  if (err instanceof TypeError && !/fetch failed/i.test(err.message))
    return { error: "Il manque des informations pour cette action : vérifie les champs du formulaire (livre choisi, texte saisi…).", status: 400 };
  return { error: err instanceof Error ? err.message : "Erreur interne", status: 500 };
}

/**
 * `stream: true` : le texte part au fil de l'eau, une ligne JSON par morceau (NDJSON) :
 * {"reset":true} au début de chaque appel à l'IA (une relance remplace le brouillon), {"t":"…"} pour le texte,
 * puis {"done":<réponse habituelle>} ou {"error":"…","status":…}.
 */
function streamAction(handler: ActionHandler, body: Record<string, unknown>, groq: ReturnType<typeof createLlm>): Response {
  const encoder = new TextEncoder();
  let cancelled = false; // le navigateur a coupé (bouton « Arrêter ») : on arrête de générer pour ne pas gaspiller le quota
  const stream = new ReadableStream<Uint8Array>({
    cancel() { cancelled = true; },
    async start(controller) {
      const send = (line: object) => { try { controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)); } catch { /* lecteur parti */ } };
      const live: typeof groq = {
        chat: { completions: { create: params => {
          send({ reset: true });
          return groq.chat.completions.create(params, t => { if (cancelled) throw new Error("Génération arrêtée"); send({ t }); });
        } } },
      };
      try {
        const res = await handler({ body, groq: live });
        const data = await res.json().catch(() => ({}));
        send(res.ok ? { done: data } : { error: data.error || `HTTP ${res.status}`, status: res.status });
      } catch (err) {
        send(errorReply(err));
      } finally {
        try { controller.close(); } catch { /* déjà fermé */ }
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
