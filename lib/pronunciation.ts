// Dictionnaire de prononciation : « Ndèye » se lit « N-dèye », « St-Louis » se lit « Saint-Louis »…
// Appliqué au texte juste avant la synthèse vocale (toutes les voix). Pur : testable avec `node --test`.

export interface PronRule { from: string; to: string }

export const MAX_PRON_RULES = 300;
const MAX_LEN = 80;

/** Garde des règles propres : mots non vides, sans doublon (le dernier gagne), bornées. */
export function parsePronRules(raw: unknown): PronRule[] {
  const list = Array.isArray(raw) ? raw : [];
  const byWord = new Map<string, PronRule>();
  for (const r of list) {
    const o = (r || {}) as Record<string, unknown>;
    const from = typeof o.from === "string" ? o.from.replace(/\s+/g, " ").trim().slice(0, MAX_LEN) : "";
    const to = typeof o.to === "string" ? o.to.replace(/\s+/g, " ").trim().slice(0, MAX_LEN) : "";
    if (!from || !to || from === to) continue;
    byWord.delete(from.toLowerCase()); // le dernier gagne, à sa place dans la liste
    byWord.set(from.toLowerCase(), { from, to });
  }
  return [...byWord.values()].slice(0, MAX_PRON_RULES);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Remplace chaque mot du dictionnaire par sa prononciation, mot entier seulement (« Awa » ne touche pas « Awanda »),
 * sans tenir compte des majuscules. Les expressions les plus longues passent d'abord.
 */
export function applyPronunciations(text: string, rules: PronRule[]): string {
  if (!rules.length || !text) return text;
  const sorted = [...rules].sort((a, b) => b.from.length - a.from.length);
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${sorted.map(r => escape(r.from)).join("|")})(?![\\p{L}\\p{N}])`, "giu");
  const table = new Map(sorted.map(r => [r.from.toLowerCase(), r.to]));
  return text.replace(pattern, m => table.get(m.toLowerCase()) ?? m);
}
