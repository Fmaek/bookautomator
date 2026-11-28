// Détection des attaques de paragraphe répétées (« Le wagon… », « Le wagon… »).
// Pur : utilisé par le studio pour relancer un chapitre trop monotone.

const STRIP_LEAD = /^[\s«»"“”'’—–\-*_.…]+/;

export function paragraphs(text: string): string[] {
  return text.split(/\n\s*\n|\n(?=[«—–-])/).map(p => p.trim()).filter(p => p.length > 30);
}

/** Les `n` premiers mots d'un paragraphe, en minuscules, sans guillemets ni tirets de dialogue. */
export function opening(paragraph: string, n = 2): string {
  return paragraph.replace(STRIP_LEAD, "").split(/\s+/).slice(0, n).join(" ").toLowerCase().replace(/[,;:.!?…]+$/, "");
}

/**
 * Attaques fautives : la même ouverture 3 fois ou plus dans le chapitre, deux paragraphes
 * consécutifs qui commencent pareil, ou un chapitre qui s'ouvre comme un chapitre précédent.
 */
export function repeatedOpenings(text: string, previousChapterOpenings: string[] = []): string[] {
  const ops = paragraphs(text).map(p => opening(p));
  const counts = new Map<string, number>();
  ops.forEach(o => counts.set(o, (counts.get(o) || 0) + 1));
  const issues = new Set<string>();
  counts.forEach((c, o) => { if (c >= 3 && o) issues.add(o); });
  ops.forEach((o, i) => { if (o && i > 0 && ops[i - 1] === o) issues.add(o); });
  const first = ops[0];
  if (first && previousChapterOpenings.some(prev => prev === first)) issues.add(first);
  return [...issues];
}

/** Ouverture du chapitre (2 premiers mots du premier paragraphe), à mémoriser pour les suivants. */
export function chapterOpening(text: string): string {
  const first = paragraphs(text)[0];
  return first ? opening(first) : "";
}
