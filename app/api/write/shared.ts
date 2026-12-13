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

// L'IA n'a accès à aucune base de livres ni de ventes : un chiffre ou une œuvre inventés tromperaient l'auteur.
export const NO_FAKE = "N'invente aucun chiffre (nombre de titres, pourcentages, ventes, revenus, classements), aucun témoignage ni avis, et ne cite un livre ou un auteur que si tu es certain qu'il existe. Pas de tableau.";

/** Supprime tous les marqueurs markdown d'une chaîne de texte */
export function cleanText(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")   // **gras** → texte
    .replace(/\*([^*]+)\*/g, "$1")        // *italique* → texte
    .replace(/^#{1,6}\s+/gm, "")          // ## titres → supprimé
    .replace(/^>\s+/gm, "")               // > citations → supprimé
    .replace(/`{1,3}[^`]*`{1,3}/g, "")   // `code` → supprimé
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") // [lien](url) → texte
    .replace(/^(\|.*)$/gm, l => l.replace(/<br\s*\/?>/gi, " · ")) // <br> dans un tableau : garde la ligne entière
    .replace(/<br\s*\/?>/gi, "\n")
    .trim();
}

// Le raisonnement du modèle consomme aussi des jetons : marge large pour un chapitre complet.
export const CHAPTER_MAX_TOKENS = 7000;

/**
 * Texte d'un chapitre sans fin coupée : si le modèle a atteint sa limite (finish_reason « length »),
 * on s'arrête à la dernière phrase complète au lieu de laisser un mot ou une phrase tronqués.
 */
export function completeText(completion: { choices: { message: { content?: string | null }; finish_reason?: string | null }[] }): string {
  const text = cleanText(completion.choices[0]?.message.content || "");
  if (completion.choices[0]?.finish_reason !== "length") return text;
  const end = Math.max(...[".", "!", "?", "…", "»", "”"].map(c => text.lastIndexOf(c)));
  return end > text.length * 0.5 ? text.slice(0, end + 1).trim() : text;
}

/** Extrait le premier objet JSON valide d'une chaîne */
export function extractJson(raw: string): string {
  const clean = raw.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
  // Ce qui commence en premier : un tableau d'objets [{…},{…}] ne doit pas être lu du premier « { » au dernier « } ».
  const obj = clean.indexOf("{"), arr = clean.indexOf("[");
  const arrayFirst = arr !== -1 && (obj === -1 || arr < obj);
  const match = arrayFirst ? clean.match(/\[[\s\S]*\]/) : clean.match(/\{[\s\S]*\}/);
  return match ? match[0] : "{}";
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
