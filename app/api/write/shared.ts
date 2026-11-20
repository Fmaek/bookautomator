/** Constantes, utilitaires et types partagés par les actions de /api/write. */
import { NextResponse } from "next/server";
import type { createLlm } from "@/lib/llm";

export const SYSTEM_AUTHOR = `Tu es un auteur professionnel francophone publié chez de grands éditeurs.
RÈGLES ABSOLUES — ne jamais enfreindre:
- Texte fluide et naturel, JAMAIS de markdown
- INTERDIT: astérisques (**gras**), dièses (## titre), tirets de liste (- item)
- Pas de titres ni sous-titres dans le corps du texte
- Pas de listes à puces ni numérotées
- Prose continue, paragraphes naturels, comme un vrai livre publié
- Vocabulaire riche, chaque phrase est intentionnelle
Toujours en français impeccable.`;

export const NO_MARKDOWN = `RÈGLE ABSOLUE DE FORMATAGE: N'utilise JAMAIS de markdown dans ta réponse.
INTERDIT: **gras**, *italique*, ## titres, ### sous-titres, # h1, - listes à puces, * listes.
Utilise uniquement du texte brut. Pour les titres: écris-les en MAJUSCULES suivis de deux-points.
Pour les listes: numérotation simple (1. 2. 3.) ou tirets simples sans espacement excessif.`;

/** Supprime tous les marqueurs markdown d'une chaîne de texte */
export function cleanText(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")   // **gras** → texte
    .replace(/\*([^*]+)\*/g, "$1")        // *italique* → texte
    .replace(/^#{1,6}\s+/gm, "")          // ## titres → supprimé
    .replace(/^>\s+/gm, "")               // > citations → supprimé
    .replace(/`{1,3}[^`]*`{1,3}/g, "")   // `code` → supprimé
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") // [lien](url) → texte
    .trim();
}

/** Extrait le premier objet JSON valide d'une chaîne */
export function extractJson(raw: string): string {
  const clean = raw.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
  // Try object first (most API responses return an object), then array
  const objMatch = clean.match(/\{[\s\S]*\}/);
  if (objMatch) return objMatch[0];
  const arrMatch = clean.match(/\[[\s\S]*\]/);
  return arrMatch ? arrMatch[0] : "{}";
}

/** Réponse JSON de l'IA → objet ; sortie mal formée → 502 lisible au lieu d'une erreur 500. */
export function safeJson(raw: string) {
  try {
    return NextResponse.json(JSON.parse(extractJson(raw)));
  } catch {
    return NextResponse.json({ error: "Réponse de l'IA illisible, réessaie." }, { status: 502 });
  }
}

/** Contexte passé à chaque action : corps JSON brut de la requête et client LLM. */
export type WriteContext = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- corps JSON non typé, comme avant le découpage
  body: any;
  groq: ReturnType<typeof createLlm>;
};

export type ActionHandler = (ctx: WriteContext) => Promise<NextResponse>;
