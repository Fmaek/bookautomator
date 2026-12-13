// Renommage fiable d'un personnage dans tout un livre (logique pure, testable avec `node --test lib/rename.test.ts`).
// Règles : mots entiers uniquement (Unicode, accents compris), insensible à la casse avec préservation de la casse
// (LÉA → NOUVEAU), élisions reconnues (« d'Awa », « l'Awa »), « de »/« d' » ajusté au nouveau nom,
// plusieurs règles appliquées en une seule passe (le nom complet avant le prénom seul, pas d'effet domino).

export interface RenameRule { from: string; to: string }

export interface RenamableBook {
  title: string;
  chapters: { title: string; content: string }[];
  frontMatter?: { title: string; content: string }[];
}

export interface RenamePreviewRow {
  where: "title" | "front" | "chapter";
  index: number; // -1 pour le titre du livre
  label: string;
  counts: number[]; // une case par règle
  total: number;
}

const LETTER = "[\\p{L}\\p{N}\\p{M}]";
const APOS = "['’]";
const VOWEL_START = /^[aeiouyhàâäæéèêëîïôöœùûüÿ]/i;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Motif d'un nom : espaces souples entre les mots, apostrophe droite ou courbe. */
function namePattern(name: string): string {
  return name.normalize("NFC").trim().split(/\s+/)
    .map(w => w.split(/['’]/).map(escapeRe).join(APOS))
    .join("\\s+");
}

const usable = (rules: RenameRule[]) => rules.filter(r => r.from.trim() && r.to.trim());

/** Une seule regex pour toutes les règles, la plus longue d'abord (« Mamadou Diarra » avant « Mamadou »). */
function buildMatcher(rules: RenameRule[]): { re: RegExp; order: RenameRule[] } | null {
  const order = usable(rules).slice().sort((a, b) => b.from.trim().length - a.from.trim().length);
  if (!order.length) return null;
  const alts = order.map(r => `(${namePattern(r.from)})`).join("|");
  // Groupe 1 : « d' » ou « de » qui précède (pour l'accorder au nouveau nom) ; puis un groupe par règle.
  const re = new RegExp(`(?<!${LETTER})(?:([dD])(${APOS}|[eE]\\s+))?(?:${alts})(?!${LETTER})`, "giu");
  return { re, order };
}

const hasCase = (s: string) => s.toUpperCase() !== s.toLowerCase();

/** Reproduit la casse du texte trouvé : TOUT EN MAJUSCULES, tout en minuscules, sinon le nouveau nom tel que saisi. */
export function matchCase(found: string, replacement: string): string {
  if (!hasCase(found)) return replacement;
  if (found === found.toUpperCase() && found.length > 1) return replacement.toUpperCase();
  if (found === found.toLowerCase()) return replacement.toLowerCase();
  return replacement;
}

/** Nombre d'occurrences pour chaque règle (même ordre que `rules`). */
export function countByRule(text: string, rules: RenameRule[]): number[] {
  const counts = rules.map(() => 0);
  const m = buildMatcher(rules);
  if (!m || !text) return counts;
  for (const match of text.normalize("NFC").matchAll(m.re)) {
    const k = m.order.findIndex((_, i) => match[3 + i] !== undefined);
    const idx = rules.indexOf(m.order[k]);
    if (idx >= 0) counts[idx]++;
  }
  return counts;
}

/** Remplace tous les noms d'un texte en une passe. */
export function renameInText(text: string, rules: RenameRule[]): string {
  const m = buildMatcher(rules);
  if (!m || !text) return text;
  const curly = text.includes("’") && !text.includes("'");
  return text.normalize("NFC").replace(m.re, (...args: unknown[]) => {
    const groups = args.slice(1, 3 + m.order.length) as (string | undefined)[];
    const [d, link] = groups;
    const k = m.order.findIndex((_, i) => groups[2 + i] !== undefined);
    const found = groups[2 + k] as string;
    const name = matchCase(found, m.order[k].to.trim());
    if (!d) return name;
    // « d'Awa » → « de Bernard », « de Bernard » → « d'Awa » ; casse du « de » conservée.
    const elide = VOWEL_START.test(name);
    const wasElided = link !== undefined && /['’]/.test(link);
    if (elide === wasElided) return d + link + name;
    if (elide) return d + (curly ? "’" : "'") + name;
    return d + (d === "D" && found === found.toUpperCase() && hasCase(found) ? "E " : "e ") + name;
  });
}

/** Prénom et nom d'un nom composé, pour proposer de les remplacer aussi séparément. */
export function nameParts(name: string): string[] {
  const words = name.trim().split(/\s+/).filter(w => w.length > 1);
  return words.length > 1 ? words : [];
}

/** Aperçu : occurrences par règle dans le titre, chaque page liminaire et chaque chapitre (lignes vides omises). */
export function previewRename(book: RenamableBook, rules: RenameRule[]): RenamePreviewRow[] {
  const rows: RenamePreviewRow[] = [];
  const add = (where: RenamePreviewRow["where"], index: number, label: string, texts: string[]) => {
    const counts = rules.map(() => 0);
    for (const t of texts) countByRule(t, rules).forEach((n, i) => { counts[i] += n; });
    const total = counts.reduce((a, b) => a + b, 0);
    if (total) rows.push({ where, index, label, counts, total });
  };
  add("title", -1, "Titre du livre", [book.title]);
  (book.frontMatter || []).forEach((p, i) => add("front", i, p.title || `Page liminaire ${i + 1}`, [p.title, p.content]));
  book.chapters.forEach((c, i) => add("chapter", i, `${i + 1}. ${c.title}`, [c.title, c.content]));
  return rows;
}

/** Applique le renommage à tout le livre ; renvoie une copie et les chapitres modifiés. */
export function renameInBook<B extends RenamableBook>(book: B, rules: RenameRule[]): { book: B; changedChapters: number[]; changedFront: number[] } {
  const changedChapters: number[] = [];
  const changedFront: number[] = [];
  const chapters = book.chapters.map((c, i) => {
    const next = { ...c, title: renameInText(c.title, rules), content: renameInText(c.content, rules) };
    if (next.title !== c.title || next.content !== c.content) changedChapters.push(i);
    return next;
  });
  const frontMatter = book.frontMatter?.map((p, i) => {
    const next = { ...p, title: renameInText(p.title, rules), content: renameInText(p.content, rules) };
    if (next.title !== p.title || next.content !== p.content) changedFront.push(i);
    return next;
  });
  return {
    book: { ...book, title: renameInText(book.title, rules), chapters, ...(frontMatter ? { frontMatter } : {}) },
    changedChapters,
    changedFront,
  };
}
