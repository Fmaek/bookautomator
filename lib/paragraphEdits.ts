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
