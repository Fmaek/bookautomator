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

  const body = await req.json();
  const { action } = body;

  try {
    // hasOwn : « toString », « __proto__ »… restent des actions inconnues, comme avant.
    const handler = typeof action === "string" && Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined;
    if (handler) return await handler({ body, groq });

    return NextResponse.json({ error: "Action inconnue" }, { status: 400 });

  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 429 || status === 413) {
      const wait = /try again in ([\d.]+m?[\d.]*s)/.exec(err instanceof Error ? err.message : "")?.[1];
      return NextResponse.json({ error: `Quota de l'IA atteint pour le moment${wait ? ` : réessaie dans ${wait}` : ", réessaie dans une minute"}.` }, { status: 429 });
    }
    // Champ attendu absent (ex. `undefined.substring`) : message utile plutôt qu'une erreur technique.
    if (err instanceof TypeError)
      return NextResponse.json({ error: "Il manque des informations pour cette action : vérifie les champs du formulaire (livre choisi, texte saisi…)." }, { status: 400 });
    const message = err instanceof Error ? err.message : "Erreur interne";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
