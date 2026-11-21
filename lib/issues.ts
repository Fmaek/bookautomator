// Reconnaît un problème de cohérence déjà corrigé, même reformulé par l'IA à l'analyse suivante.
// Pur : testable avec `node --test`.

export interface ResolvedIssue { chapter: number; problem: string; at: string }

const STOP = new Set(["dans", "avec", "sans", "pour", "mais", "plus", "comme", "alors", "elle", "elles", "sont", "être", "fait", "cette", "leur", "leurs", "chapitre", "chapter"]);

/** Mots significatifs (4 lettres et plus, sans accents ni mots vides). */
function words(text: string): Set<string> {
  return new Set(
    text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
      .split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !STOP.has(w)),
  );
}

/** Même chapitre et assez de mots en commun : c'est le même problème. */
export function sameIssue(a: { chapter: number | null; problem: string }, b: { chapter: number | null; problem: string }, threshold = 0.4): boolean {
  if (a.chapter !== b.chapter) return false;
  const wa = words(a.problem), wb = words(b.problem);
  if (!wa.size || !wb.size) return false;
  const common = [...wa].filter(w => wb.has(w)).length;
  return common / Math.min(wa.size, wb.size) >= threshold;
}
