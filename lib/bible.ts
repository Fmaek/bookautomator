// Bible du livre : repères de cohérence (personnages, lieux, règles, termes) envoyés avec chaque chapitre.
// Elle grandit pendant l'écriture : ce qu'un chapitre invente (nouveau personnage, lieu, règle) y est ajouté.

export const BIBLE_ADDITIONS_HEADER = "AJOUTÉ PENDANT L'ÉCRITURE :";
export const MAX_BIBLE_CHARS = 8000; // au-delà, le prompt du chapitre devient trop lourd pour le quota Groq

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Ajoute à la bible les faits nouveaux (doublons ignorés), sous un en-tête unique ; ne dépasse jamais MAX_BIBLE_CHARS. */
export function mergeBible(bible: string, additions: unknown): string {
  const list = (Array.isArray(additions) ? additions : [])
    .filter((a): a is string => typeof a === "string")
    .map(a => a.replace(/^[-•*\s]+/, "").trim())
    .filter(a => a.length > 3 && a.length < 400);
  const known = norm(bible);
  const fresh = [...new Map(list.map(a => [norm(a), a])).entries()]
    .filter(([key]) => key && !known.includes(key))
    .map(([, a]) => `- ${a}`);
  if (!fresh.length) return bible;
  const base = bible.trimEnd();
  let next = base.includes(BIBLE_ADDITIONS_HEADER)
    ? `${base}\n${fresh.join("\n")}`
    : `${base ? `${base}\n\n` : ""}${BIBLE_ADDITIONS_HEADER}\n${fresh.join("\n")}`;
  // Trop longue : on garde la bible d'origine et les ajouts les plus récents.
  while (next.length > MAX_BIBLE_CHARS) {
    const head = next.indexOf(BIBLE_ADDITIONS_HEADER);
    const firstAdd = head < 0 ? -1 : next.indexOf("\n- ", head);
    if (firstAdd < 0) break;
    const end = next.indexOf("\n", firstAdd + 1);
    if (end < 0) break; // un seul ajout restant : on le garde
    next = next.slice(0, firstAdd) + next.slice(end);
  }
  return next.slice(0, MAX_BIBLE_CHARS);
}
