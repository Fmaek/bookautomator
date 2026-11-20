// Découpe un texte brut renvoyé par l'IA en blocs à mettre en forme : titres de section, éléments numérotés,
// listes à puces, champs « Libellé : valeur », tableaux et paragraphes. Pur (sans DOM) : testable avec `node --test`.

export type RichBlock =
  | { type: "heading"; text: string }
  | { type: "item"; num: string; title: string; body: RichBlock[] }
  | { type: "bullets"; items: string[] }
  | { type: "field"; label: string; value: string }
  | { type: "table"; head: string[]; rows: string[][] }
  | { type: "para"; text: string };

const BULLET = /^\s*[-•*–▪►✓✔]\s+(.*)$/;
// « 1. », « 2) », « IDÉE 3 : », « Jour 4 - »…
const NUMBERED = /^\s*(?:(?:IDÉE|IDEE|ÉTAPE|ETAPE|JOUR|SEMAINE|MODULE|ÉPISODE|EPISODE|OPTION|ACCROCHE|HOOK)\s+)?(\d{1,2})\s*[.:)\-–]\s*(.*)$/i;
const FIELD = /^\s*([A-ZÀ-ÖØ-Þ0-9][^:|]{1,38}?)\s*:\s+(.+)$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEPARATOR = /^\s*\|?[\s:|-]+\|?\s*$/;
const RULE = /^\s*([-*_=])\1{2,}\s*$/;
const KEYCAP = /^(\d)️?⃣\s*/; // numéros emoji « 1️⃣ », ramenés à « 1. »
const MAX_HEADING = 70;

const cells = (row: string) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());

function stripMarks(line: string): string {
  if (RULE.test(line)) return "";
  return line.replace(/^#{1,6}\s+/, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(KEYCAP, "$1. ").trim();
}

/** Titre de section : ligne courte en majuscules, ou terminée par « : » sans valeur. */
function isHeading(line: string): boolean {
  if (!line || line.length > MAX_HEADING || /[.!?]$/.test(line) || TABLE_ROW.test(line)) return false;
  const letters = line.replace(/[^\p{L}]/gu, "");
  if (letters.length >= 3 && letters === letters.toUpperCase()) return true;
  return /^\p{Lu}[^:]{2,50}:$/u.test(line);
}

const startsBlock = (line: string) =>
  !line || TABLE_ROW.test(line) || NUMBERED.test(line) || BULLET.test(line) || isHeading(line) || FIELD.test(line);

function parseLines(lines: string[]): RichBlock[] {
  const blocks: RichBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line) { i++; continue; }

    if (TABLE_ROW.test(line)) {
      const rows: string[][] = [];
      for (; i < lines.length && TABLE_ROW.test(lines[i]); i++) {
        if (!TABLE_SEPARATOR.test(lines[i])) rows.push(cells(lines[i]));
      }
      const [head = [], ...body] = rows;
      blocks.push({ type: "table", head, rows: body });
      continue;
    }
    const num = NUMBERED.exec(line);
    if (num) {
      // Un élément numéroté garde les lignes suivantes jusqu'au prochain numéro, titre ou tableau.
      const body: string[] = [];
      i++;
      while (i < lines.length && !NUMBERED.test(lines[i]) && !isHeading(lines[i]) && !TABLE_ROW.test(lines[i])) body.push(lines[i++]);
      blocks.push({ type: "item", num: num[1], title: num[2].replace(/:$/, "").trim(), body: parseLines(body) });
      continue;
    }
    if (isHeading(line)) { blocks.push({ type: "heading", text: line.replace(/\s*:$/, "") }); i++; continue; }
    if (BULLET.test(line)) {
      const items: string[] = [];
      while (i < lines.length && BULLET.test(lines[i])) items.push(BULLET.exec(lines[i++])![1]);
      blocks.push({ type: "bullets", items });
      continue;
    }
    const field = FIELD.exec(line);
    if (field) { blocks.push({ type: "field", label: field[1], value: field[2] }); i++; continue; }

    const para = [line];
    i++;
    while (i < lines.length && !startsBlock(lines[i])) para.push(lines[i++]);
    blocks.push({ type: "para", text: para.join(" ") });
  }
  return blocks;
}

export function parseRichText(text: string): RichBlock[] {
  return parseLines(text.replace(/\r\n?/g, "\n").split("\n").map(stripMarks));
}
