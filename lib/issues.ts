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

// Mots à majuscule qui ne désignent pas un personnage ou un lieu.
const NOT_NAMES = new Set(["le", "la", "les", "un", "une", "des", "dans", "chapitre", "chapitres", "il", "elle", "ils", "elles", "ce", "cette",
  "quand", "puis", "mais", "alors", "son", "sa", "ses", "leur", "leurs", "au", "aux", "du", "de", "et", "en", "on", "tout", "tous", "livre"]);
const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * Pour un problème qui concerne « tout le livre » : les chapitres (0 = premier) où il se voit, d'après les passages
 * cités et les noms propres de sa description. Sans indice, ou si aucun chapitre ne contient d'indice, tous les chapitres
 * écrits : mieux vaut un appel de trop qu'un chapitre oublié.
 */
export function chaptersConcerned(problem: string, contents: string[]): number[] {
  const written = contents.map((c, i) => (c.trim() ? i : -1)).filter(i => i >= 0);
  const quotes = [...problem.matchAll(/[«"“]\s*([^»"”]{4,80}?)\s*[»"”]/g)].map(m => norm(m[1].trim()));
  const names = [...problem.matchAll(/\b[A-ZÀ-Ý][\p{L}'’-]{2,}/gu)].map(m => m[0]).filter(w => !NOT_NAMES.has(w.toLowerCase())).map(norm);
  const clues = [...new Set([...quotes, ...names])];
  if (!clues.length) return written;
  const hit = written.filter(i => { const text = norm(contents[i]); return clues.some(c => text.includes(c)); });
  return hit.length ? hit : written;
}
