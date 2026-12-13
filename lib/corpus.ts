// Traitement d'un texte brut du Projet Gutenberg pour en extraire le style.
// Pur (sans réseau, sans DOM) : utilisable côté serveur et testable avec `node --test`.
import type { StyleStats } from "./styles";

const START_RE = /\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG[^\n]*\n/i;
const END_RE = /\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG/i;
const DIALOGUE_RE = /^[—–«-]/;

/** Retire l'en-tête et la licence Gutenberg ; renvoie le corps de l'œuvre. */
export function stripGutenberg(raw: string): string {
  let text = raw.replace(/\r\n?/g, "\n");
  const start = text.match(START_RE);
  if (start?.index !== undefined) text = text.slice(start.index + start[0].length);
  const end = text.search(END_RE);
  if (end >= 0) text = text.slice(0, end);
  return text.trim();
}

/** Paragraphes : lignes coupées à ~70 colonnes rejointes, titres et lignes courtes écartés. */
export function toParagraphs(body: string): string[] {
  return body
    .split(/\n\s*\n/)
    // Recolle les césures des scans OCR (« bou-\nlevards » → « boulevards »).
    .map(p => p.replace(/(\p{Ll})-[ \t]*\n[ \t]*(\p{Ll})/gu, "$1$2").replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim())
    .filter(p => p.length >= 40 && !/^(CHAPITRE|CHAPTER|LIVRE|PARTIE|TOME)\b/i.test(p) && p !== p.toUpperCase());
}

const words = (t: string) => t.split(/\s+/).filter(Boolean);
const sentences = (t: string) => t.split(/[.!?…]+(?:\s|$)/).filter(s => s.trim().length > 2);
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export function computeStats(paragraphs: string[]): StyleStats {
  const all = paragraphs.join(" ");
  const w = words(all);
  const sample = w.slice(0, 20000).map(x => x.toLowerCase().replace(/[^\p{L}'-]/gu, "")).filter(Boolean);
  const per1000 = (re: RegExp) => round(((all.match(re) || []).length / Math.max(w.length, 1)) * 1000, 1);
  return {
    avgSentenceWords: round(w.length / Math.max(sentences(all).length, 1), 1),
    dialogueRatio: round(paragraphs.filter(p => DIALOGUE_RE.test(p)).length / Math.max(paragraphs.length, 1)),
    avgParagraphWords: round(w.length / Math.max(paragraphs.length, 1), 1),
    lexicalRichness: round(new Set(sample).size / Math.max(sample.length, 1)),
    exclamationPer1000: per1000(/!/g),
    questionPer1000: per1000(/\?/g),
  };
}

/** Regroupe des paragraphes consécutifs à partir de `from` jusqu'à ~`target` caractères. */
function passageAt(paragraphs: string[], from: number, target: number): string {
  let out = "";
  for (let i = from; i < paragraphs.length && out.length < target; i++) out += (out ? "\n" : "") + paragraphs[i];
  return out.length > target * 1.6 ? out.slice(0, out.lastIndexOf(" ", target * 1.6)) + "…" : out;
}

/** `count` passages répartis entre 15 % et 85 % de l'œuvre (évite préface et fin). */
export function samplePassages(paragraphs: string[], count: number, target: number): string[] {
  if (paragraphs.length === 0) return [];
  const lo = Math.floor(paragraphs.length * 0.15);
  const hi = Math.max(lo + 1, Math.floor(paragraphs.length * 0.85));
  const step = (hi - lo) / count;
  return Array.from({ length: count }, (_, k) => passageAt(paragraphs, Math.floor(lo + k * step), target)).filter(Boolean);
}

/** 3 extraits modèles : un de dialogue (s'il y en a) et deux narratifs, pris à des endroits différents. */
export function pickExcerpts(paragraphs: string[], target = 650): string[] {
  const lo = Math.floor(paragraphs.length * 0.15);
  const hi = Math.floor(paragraphs.length * 0.85);
  const dialogueStart = paragraphs.findIndex((p, i) => i >= lo && i < hi && DIALOGUE_RE.test(p) && DIALOGUE_RE.test(paragraphs[i + 1] || ""));
  const narrative = samplePassages(paragraphs.filter(p => !DIALOGUE_RE.test(p)), 2, target);
  const dialogue = dialogueStart >= 0 ? [passageAt(paragraphs, Math.max(dialogueStart - 1, 0), target)] : [];
  return [...dialogue, ...narrative].slice(0, 3);
}

/** Décode les entités HTML courantes (&#160;, &#x25c4;, &amp;…). */
export const decodeEntities = (t: string) => t
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#039;/g, "'");

/** Paragraphes (<p>) d'une page Wikisource rendue, sans balises ni notes. */
export function wikisourceParagraphs(html: string): string[] {
  return [...html.matchAll(/<p>([\s\S]*?)<\/p>/g)]
    .map(m => decodeEntities(m[1].replace(/<sup[\s\S]*?<\/sup>/g, "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim())
    .filter(p => p.length >= 40);
}

// Wikimedia exige un User-Agent identifiant l'application (sinon requêtes limitées, HTTP 429).
export const WIKIMEDIA_HEADERS = { "User-Agent": "BookAutomator/1.0 (local writing app; reads public-domain texts)" };
