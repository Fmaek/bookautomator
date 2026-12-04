// Applique des modifications ciblées à un chapitre : seuls les paragraphes désignés changent, le reste est intact.
// Pur (sans réseau) : testable avec `node --test`.

export interface ParagraphEdit { p: number; text: string } // p = numéro du paragraphe (1 = premier) ; text vide = supprimer

export const splitChapter = (content: string): string[] => content.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);

/** Renvoie le chapitre modifié et le nombre de paragraphes réellement changés (numéros hors limites ignorés). */
export function applyParagraphEdits(content: string, edits: ParagraphEdit[]): { content: string; changed: number } {
  const paras = splitChapter(content);
  const next: (string | null)[] = [...paras];
  let changed = 0;
  for (const e of edits) {
    const i = Math.trunc(e.p) - 1;
    if (!Number.isFinite(i) || i < 0 || i >= paras.length) continue;
    const text = e.text.trim();
    if (text === paras[i]) continue;
    next[i] = text || null;
    changed++;
  }
  return { content: next.filter((p): p is string => p !== null).join("\n\n"), changed };
}

/**
 * Découpe un texte en morceaux d'au plus `size` caractères, en paragraphes entiers quand c'est possible
 * (un paragraphe plus long que `size` est coupé à un espace). Rien n'est perdu : joindre les morceaux redonne tout le texte.
 */
export function chunkParagraphs(content: string, size: number): string[] {
  const chunks: string[] = [];
  let current = "";
  for (let para of splitChapter(content)) {
    while (para.length > size) {
      const cut = para.lastIndexOf(" ", size) > 0 ? para.lastIndexOf(" ", size) : size;
      if (current) { chunks.push(current); current = ""; }
      chunks.push(para.slice(0, cut).trim());
      para = para.slice(cut).trim();
    }
    if (current && current.length + 2 + para.length > size) { chunks.push(current); current = ""; }
    current = current ? `${current}\n\n${para}` : para;
  }
  if (current) chunks.push(current);
  return chunks;
}

export interface ParagraphChange { before: string | null; after: string | null } // null = paragraphe ajouté / supprimé

/**
 * Paragraphes qui diffèrent entre deux versions d'un chapitre (alignement par plus longue suite commune),
 * pour afficher un avant/après lisible. Un paragraphe réécrit apparaît comme une paire avant → après.
 */
export function paragraphDiff(beforeText: string, afterText: string): ParagraphChange[] {
  const a = splitChapter(beforeText), b = splitChapter(afterText);
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: ParagraphChange[] = [];
  let i = 0, j = 0;
  const removed: string[] = [], added: string[] = [];
  const flush = () => {
    // Réécriture = suppression + ajout au même endroit : on les présente par paires.
    for (let k = 0; k < Math.max(removed.length, added.length); k++) out.push({ before: removed[k] ?? null, after: added[k] ?? null });
    removed.length = 0; added.length = 0;
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { flush(); i++; j++; }
    else if (j < b.length && (i >= a.length || lcs[i][j + 1] >= lcs[i + 1][j])) added.push(b[j++]);
    else removed.push(a[i++]);
  }
  flush();
  return out;
}
