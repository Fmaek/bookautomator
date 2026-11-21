// Mise en page « vrai livre » : vraie pagination (Paged.js), folios, en-têtes courants, pages liminaires,
// table paginée et conventions éditoriales propres à chaque type d'œuvre (roman, essai, poésie, théâtre…).
// Pur (texte → HTML), sans import : utilisé par la page /book/[id], testé avec `node --test`.

export interface LayoutChapter { title: string; content: string; part?: string; imageUrl?: string }
export interface FrontPiece { title: string; content: string }
export interface LayoutBook {
  title: string;
  category: string;
  authorName?: string;
  genre?: string;
  frontMatter?: FrontPiece[];
  chapters: LayoutChapter[];
}
export type LayoutKind = "prose" | "kids" | "poetry" | "theatre" | "screenplay" | "comic";
export type TrimSize = "a5" | "6x9" | "poche";
export type FrontKind = "preface" | "avant-propos" | "introduction" | "personnages";

export const TRIM_SIZES: Record<TrimSize, { label: string; css: string }> = {
  a5: { label: "A5 (14,8 × 21 cm)", css: "148mm 210mm" },
  "6x9": { label: "6 × 9 po (KDP)", css: "6in 9in" },
  poche: { label: "Poche (11 × 17,8 cm)", css: "110mm 178mm" },
};

// ── Conventions éditoriales ────────────────────────────────────────────────────
export interface Conventions {
  kind: LayoutKind;
  label: string;                               // mot devant le numéro (« Chapitre », « Scène »…) ; "" = aucun mot
  numbering: "arabic" | "roman" | "none";      // numéro affiché en tête de section
  newPage: boolean;                            // chaque section commence sur une nouvelle page
  toc: "start" | "end" | "none";               // sommaire en tête (pratique) ou table en fin (usage français pour la fiction)
  front: FrontKind[];                          // pages liminaires attendues pour ce type d'œuvre
  endMark: string;                             // « Fin », « Rideau », ou rien
}

const C = (kind: LayoutKind, label: string, numbering: Conventions["numbering"], newPage: boolean,
  toc: Conventions["toc"], front: FrontKind[], endMark = ""): Conventions => ({ kind, label, numbering, newPage, toc, front, endMark });

const PRACTICAL = C("prose", "Chapitre", "arabic", true, "start", ["introduction"]);

/** Ce que font les éditeurs pour chaque type d'œuvre. */
export const CONVENTIONS: Record<string, Conventions> = {
  "Roman / Fiction":            C("prose", "", "arabic", true, "start", ["personnages"], "Fin"),
  "Nouvelles / Recueil":        C("prose", "", "none", true, "start", ["preface", "personnages"]),
  "Contes & fables":            C("prose", "", "none", true, "start", ["preface"]),
  "Théâtre":                    C("theatre", "Scène", "arabic", false, "start", ["personnages"], "Rideau"),
  "Scénario (film / série)":    C("screenplay", "", "none", false, "none", [], "FIN"),
  "BD / Roman graphique":       C("comic", "Planche", "arabic", true, "none", ["personnages"]),
  "Roman jeunesse (8-12 ans)":  C("prose", "Chapitre", "arabic", true, "start", ["personnages"], "Fin"),
  "Young Adult (ados)":         C("prose", "", "arabic", true, "start", ["personnages"], "Fin"),
  "Biographie / Mémoires":      C("prose", "", "arabic", true, "start", ["avant-propos"]),
  "Essai":                      C("prose", "", "roman", true, "start", ["introduction"]),
  "Poésie / Recueil":           C("poetry", "", "none", true, "start", ["preface"]),
  "Spiritualité":               C("prose", "", "roman", true, "start", ["preface"]),
  "Cuisine":                    C("prose", "", "none", true, "start", ["introduction"]),
  "Livre enfant (3-8 ans)":     C("kids", "", "none", true, "none", [], "Fin"),
  "Livre de coloriage enfant":  C("kids", "", "arabic", true, "none", []),
  "Livre d'énigmes / Puzzles":  C("prose", "", "none", true, "start", ["introduction"]),
  "Business & Entrepreneuriat": PRACTICAL,
  "Développement personnel":    PRACTICAL,
  "Santé & Bien-être":          PRACTICAL,
  "Finance & Investissement":   PRACTICAL,
  "Technologie":                PRACTICAL,
  "Développement enfants":      PRACTICAL,
};

export function conventionsFor(category: string): Conventions {
  return CONVENTIONS[category] || PRACTICAL;
}

export function layoutKind(category: string): LayoutKind {
  return conventionsFor(category).kind;
}

const FRONT_TITLES: Record<FrontKind, string> = {
  preface: "Préface", "avant-propos": "Avant-propos", introduction: "Introduction", personnages: "Personnages",
};
export function frontTitle(kind: FrontKind): string { return FRONT_TITLES[kind]; }

// ── Texte ─────────────────────────────────────────────────────────────────────
export function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Typographie française : apostrophe courbe, espaces fines insécables avant ; : ! ? » et après «. */
export function frenchTypography(s: string): string {
  return s
    .replace(/'/g, "’")
    .replace(/[   ]*([;:!?»])/g, " $1")
    .replace(/«[   ]*/g, "« ")
    .replace(/ :(\/\/)/g, ":$1"); // ne pas casser les URL
}

/** Retire le markdown que d'anciens livres contiennent encore (**gras**, *italique*, # titres). */
export function stripMarkdown(s: string): string {
  return s.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/(^|[^*])\*([^*\n]+)\*/g, "$1$2").replace(/^#{1,6}\s+/, "").replace(/\s{2,}$/, "");
}

export function toRoman(n: number): string {
  const map: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let out = "";
  for (const [v, r] of map) while (n >= v) { out += r; n -= v; }
  return out;
}

const SCENE_BREAK = /^\s*(?:(?:\*\s*){3,}|(?:[-–—]\s*){3,}|⁂|#\s*#\s*#)\s*$/;
const UPPER = "A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ";
const CAPS_NAME = new RegExp(`^[${UPPER}][${UPPER}0-9'’ .\\-]{1,40}$`);

/** Lignes du texte, sans la répétition du titre du chapitre que les modèles ajoutent souvent en tête. */
export function bodyLines(chapter: LayoutChapter): string[] {
  const lines = chapter.content.replace(/\r/g, "").split("\n");
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const title = norm(chapter.title);
  const firstIdx = lines.findIndex(l => l.trim());
  if (firstIdx >= 0 && title) {
    const first = norm(lines[firstIdx]);
    if (first === title) lines.splice(firstIdx, 1);
    else if (first.startsWith(title + " ")) {
      // « Crépuscule sur les rails Le wagon siffle… » : on retire seulement le titre
      const words = chapter.title.trim().split(/\s+/).length;
      lines[firstIdx] = lines[firstIdx].trim().split(/\s+/).slice(words).join(" ");
    }
  }
  return lines;
}

const t = (s: string) => esc(frenchTypography(stripMarkdown(s.trim())));

function renderProse(chapter: LayoutChapter, dropCap = true): string {
  const out: string[] = [];
  let first = dropCap;
  for (const line of bodyLines(chapter)) {
    if (!line.trim()) continue;
    if (SCENE_BREAK.test(line)) { out.push(`<p class="scene-break" aria-hidden="true">❦</p>`); first = dropCap; continue; }
    const dialogue = /^\s*[—–]/.test(line);
    const cls = [first && !dialogue ? "first" : "", dialogue ? "dialogue" : ""].filter(Boolean).join(" ");
    out.push(`<p${cls ? ` class="${cls}"` : ""}>${t(line)}</p>`);
    first = false;
  }
  return out.join("\n");
}

function renderPoetry(chapter: LayoutChapter): string {
  const stanzas = bodyLines(chapter).join("\n").split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
  return `<div class="poem">${stanzas.map(st => `<p class="stanza">${st.split("\n").map(t).join("<br>")}</p>`).join("\n")}</div>`;
}

const CUE = new RegExp(`^([${UPPER}][${UPPER}'’ .\\-]{1,40}?)\\s*(?:\\(([^)]*)\\))?\\s*(?:[:.—–-]\\s*(.*))?$`);

function renderTheatre(chapter: LayoutChapter): string {
  const out: string[] = [];
  for (const raw of bodyLines(chapter)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^(ACTE|SC[ÈE]NE|TABLEAU)\b/i.test(line)) { out.push(`<p class="act">${t(line)}</p>`); continue; }
    if (/^\(.*\)$/.test(line)) { out.push(`<p class="stage">${t(line.slice(1, -1))}</p>`); continue; }
    // « NOM (ton) : réplique », « NOM (ton) » ou « NOM » seul sur sa ligne
    const m = line.match(CUE);
    if (m && m[1].trim().length > 1) {
      out.push(`<p class="cue">${t(m[1])}${m[2] ? ` <span class="stage-inline">${t(m[2])}</span>` : ""}</p>`);
      if (m[3]) out.push(`<p class="speech">${t(m[3])}</p>`);
      continue;
    }
    out.push(`<p class="speech">${t(line)}</p>`);
  }
  return out.join("\n");
}

function renderScreenplay(chapter: LayoutChapter): string {
  const out: string[] = [];
  let inDialogue = false;
  for (const raw of bodyLines(chapter)) {
    const line = stripMarkdown(raw.trim());
    if (!line) { inDialogue = false; continue; }
    if (/^(INT\.|EXT\.|INT\/EXT|I\/E\.)/i.test(line)) { out.push(`<p class="slug">${esc(line.toUpperCase())}</p>`); inDialogue = false; continue; }
    if (/^(FONDU|CUT|COUPE|FIN)\b/.test(line) && line === line.toUpperCase()) { out.push(`<p class="transition">${esc(line)}</p>`); continue; }
    if (/^\(.*\)$/.test(line)) { out.push(`<p class="paren">${esc(line)}</p>`); continue; }
    if (CAPS_NAME.test(line)) { out.push(`<p class="character">${esc(line)}</p>`); inDialogue = true; continue; }
    out.push(`<p class="${inDialogue ? "dialog" : "action"}">${esc(line)}</p>`);
  }
  return out.join("\n");
}

const BUBBLE = new RegExp(`^([${UPPER}][${UPPER}'’ .\\-]{1,30})\\s*(?:\\(([^)]*)\\))?\\s*:\\s*(.+)$`);

function renderComic(chapter: LayoutChapter): string {
  const out: string[] = [];
  for (const raw of bodyLines(chapter)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^(PLANCHE|PAGE)\s*\d+/i.test(line)) continue; // déjà dans l'en-tête de la section
    const panel = line.match(/^(?:CASE|Case|Vignette)\s*(\d+)\s*[:.–—-]?\s*(.*)$/);
    if (panel) { out.push(`<p class="panel"><span>Case ${esc(panel[1])}</span>${panel[2] ? ` ${t(panel[2])}` : ""}</p>`); continue; }
    const bubble = line.match(BUBBLE);
    if (bubble) { out.push(`<p class="bubble"><span>${esc(bubble[1])}${bubble[2] ? ` (${esc(bubble[2])})` : ""}</span> ${t(bubble[3])}</p>`); continue; }
    out.push(`<p class="panel-desc">${t(line)}</p>`);
  }
  return out.join("\n");
}

export const RENDERERS: Record<LayoutKind, (c: LayoutChapter) => string> = {
  prose: c => renderProse(c), kids: c => renderProse(c, false), poetry: renderPoetry, theatre: renderTheatre, screenplay: renderScreenplay, comic: renderComic,
};

/** Ce qui précède le titre d'une section : « Chapitre 3 », « 3 », « III », « Scène 2 » ou rien. */
export function sectionNumber(conv: Conventions, n: number): string {
  if (conv.numbering === "none") return "";
  const num = conv.numbering === "roman" ? toRoman(n) : String(n);
  return conv.label ? `${conv.label} ${num}` : num;
}

// ── Feuille de style ─────────────────────────────────────────────────────────
function css(conv: Conventions, title: string): string {
  const screenplay = conv.kind === "screenplay";
  const font = screenplay ? "'Courier Prime', 'Courier New', monospace" : "'EB Garamond', Garamond, Georgia, serif";
  const size = conv.kind === "kids" ? "15pt" : screenplay ? "12pt" : "11pt";
  // Le titre va dans une chaîne CSS à l'intérieur de <style> : on retire de quoi en sortir.
  const header = title.replace(/[\\"<>{};]/g, "").slice(0, 60);
  const margins = screenplay ? "25mm 25mm 25mm 38mm" : "18mm 16mm 20mm 18mm";
  return `
@page { margin: ${margins}; @bottom-center { content: counter(page); font: 9pt ${font}; color: #555; } }
@page :left { @top-center { content: "${header}"; font: italic 8.5pt ${font}; color: #777; } }
@page :right { @top-center { content: string(section); font: italic 8.5pt ${font}; color: #777; } }
@page front { @bottom-center { content: none; } @top-center { content: none; } }
@page front:left { @top-center { content: none; } }
@page front:right { @top-center { content: none; } }
@page section:first { @top-center { content: none; } }
* { box-sizing: border-box; }
html { background: #e9e6df; }
body { margin: 0; font-family: ${font}; font-size: ${size}; line-height: ${screenplay ? 1.2 : 1.45}; color: #1b1b1b; hyphens: manual; -webkit-hyphens: manual; } /* pas de mots coupés en fin de ligne (demande de l'auteur) */
.front { page: front; break-after: page; }
.half-title { padding-top: 30%; text-align: center; }
.half-title h1 { font-size: 15pt; font-weight: 500; letter-spacing: .08em; }
.title-page { text-align: center; padding-top: 12%; }
.title-page .author { font-size: 12pt; letter-spacing: .14em; text-transform: uppercase; margin-bottom: 30%; }
.title-page h1 { font-size: 26pt; line-height: 1.1; font-weight: 600; margin: 0 0 .4em; }
.title-page .rule { width: 2.5em; margin: 1.2em auto; border-top: 1px solid #333; }
.title-page .kind { font-style: italic; font-size: 11pt; color: #444; }
.copyright { padding-top: 120%; font-size: 8pt; color: #444; line-height: 1.5; }
.copyright p, .toc p { text-indent: 0; text-align: left; margin-bottom: .4em; }
.front-piece { page: front; break-before: page; }
.front-piece h2, .toc h2 { text-align: center; font-weight: 500; letter-spacing: .15em; text-transform: uppercase; font-size: 11pt; margin: 18% 0 2em; }
.dramatis p { text-indent: 0; text-align: left; margin-bottom: .45em; }
.toc { break-before: page; }
.toc ol { list-style: none; padding: 0; margin: 0; }
.toc li { display: flex; align-items: baseline; gap: .4em; padding: .2em 0; }
.toc li a { color: inherit; text-decoration: none; display: flex; flex: 1; gap: .4em; }
.toc li .dots { flex: 1; border-bottom: 1px dotted #999; transform: translateY(-.25em); }
.toc li a::after { content: target-counter(attr(href), page); min-width: 1.6em; text-align: right; }
.toc li.part { margin-top: .9em; font-variant: small-caps; letter-spacing: .05em; font-weight: 600; }
.part-page { page: front; break-before: right; break-after: page; text-align: center; padding-top: 35%; }
.part-page .ord { font-variant: small-caps; letter-spacing: .2em; color: #666; }
.part-page h2 { font-size: 19pt; font-weight: 500; margin: .4em 0 0; }
section.section { page: section; }
section.section.new-page { break-before: page; }
.opener { text-align: center; margin-bottom: 1.8em; }
section.section.new-page .opener { padding-top: ${conv.kind === "kids" ? "8%" : "22%"}; }
section.section:not(.new-page) .opener { margin-top: 2.2em; }
.opener .num { font-variant: small-caps; letter-spacing: .2em; font-size: ${conv.label ? "10pt" : "16pt"}; color: #555; }
.opener h2 { string-set: section content(text); font-size: ${conv.kind === "kids" ? "22pt" : conv.newPage ? "16pt" : "12pt"}; font-weight: 500; margin: .3em 0 0; line-height: 1.2; }
p { margin: 0; text-align: justify; text-indent: 1.4em; orphans: 2; widows: 2; }
p.first { text-indent: 0; }
p.first::first-letter { float: left; font-size: 3.3em; line-height: .82; padding: .04em .08em 0 0; font-weight: 500; }
p.scene-break { text-align: center; text-indent: 0; margin: .9em 0; color: #777; }
.illus { text-align: center; margin: 0 0 1.4em; } .illus img { max-width: 100%; max-height: 60%; }
${conv.kind === "kids" ? ".illus { margin: .4em 0 1.2em; break-inside: avoid; } .illus img { width: 100%; max-height: 110mm; object-fit: contain; } /* album : grande image, tient même en format poche */" : ""}
.poem { margin: 0 auto; width: fit-content; max-width: 100%; }
.poem .stanza { text-align: left; text-indent: 0; margin-bottom: 1em; hyphens: manual; }
.act { text-align: center; text-indent: 0; font-variant: small-caps; letter-spacing: .12em; margin: 1.4em 0 .8em; }
.cue { text-align: center; text-indent: 0; letter-spacing: .1em; margin-top: .9em; font-size: .95em; }
.stage, .stage-inline { font-style: italic; }
.stage { text-indent: 0; margin: .5em 1.5em; text-align: left; }
.speech { text-indent: 0; }
.slug { text-indent: 0; font-weight: 700; margin: 1.2em 0 .6em; text-align: left; break-after: avoid; }
.action { text-indent: 0; margin-bottom: .7em; text-align: left; }
.character { text-indent: 0; margin: .8em 0 0 38%; text-align: left; break-after: avoid; }
.paren { text-indent: 0; margin-left: 31%; text-align: left; }
.dialog { text-indent: 0; margin: 0 18% .6em 25%; text-align: left; }
.transition { text-indent: 0; text-align: right; margin: .8em 0; }
.panel { text-indent: 0; margin-top: .9em; break-after: avoid; } .panel span { font-weight: 700; letter-spacing: .05em; margin-right: .4em; }
.panel-desc { text-indent: 0; font-style: italic; color: #333; }
.bubble { text-indent: 0; margin-left: 1.5em; } .bubble span { font-variant: small-caps; font-weight: 600; }
.the-end { text-align: center; text-indent: 0; margin-top: 3em; letter-spacing: .3em; font-variant: small-caps; }
@media print { html { background: none; } }`;
}

// Style des feuilles à l'écran, ajouté après la pagination (Paged.js réécrit les feuilles de style d'origine).
const SCREEN_SHEETS = `@media screen {
  .pagedjs_pages { display: flex; flex-direction: column; align-items: center; padding: 16px 0; }
  .pagedjs_page { background: #fffdf8; box-shadow: 0 2px 12px rgba(0,0,0,.18); margin-bottom: 16px; }
}`;

// ── Assemblage ────────────────────────────────────────────────────────────────
const ORDINALS = ["Première", "Deuxième", "Troisième", "Quatrième", "Cinquième", "Sixième", "Septième", "Huitième"];
const ordinal = (i: number) => `${ORDINALS[i] || `${i + 1}e`} partie`;

function renderFront(piece: FrontPiece): string {
  const dramatis = /personnages/i.test(piece.title);
  const lines = piece.content.replace(/\r/g, "").split("\n").map(l => l.trim()).filter(Boolean);
  const body = dramatis
    ? lines.map(l => {
        const [name, ...rest] = l.split(/\s*[,:—–-]\s+/);
        return `<p>${rest.length ? `<span style="font-variant:small-caps;letter-spacing:.06em">${t(name)}</span>, ${t(rest.join(", "))}` : t(l)}</p>`;
      }).join("\n")
    : lines.map((l, i) => `<p${i === 0 ? ' class="first-plain"' : ""}>${t(l)}</p>`).join("\n");
  return `<section class="front-piece${dramatis ? " dramatis" : ""}"><h2>${t(piece.title)}</h2>${body}</section>`;
}

export interface LayoutOptions { trim?: TrimSize; year?: number; paged?: boolean }

/** Document HTML complet : paginé à l'écran (Paged.js) et prêt à imprimer ou à enregistrer en PDF. */
export function renderBookHtml(book: LayoutBook, opts: LayoutOptions = {}): string {
  const trim = opts.trim || "a5";
  const year = opts.year || new Date().getFullYear();
  const conv = conventionsFor(book.category);
  const render = RENDERERS[conv.kind];
  const author = book.authorName?.trim();
  const kindLine = [book.category, book.genre].filter(Boolean).join(" · ");

  const body: string[] = [];
  const toc: string[] = [];
  let lastPart: string | undefined;
  let partIndex = 0;
  book.chapters.forEach((ch, i) => {
    if (ch.part && ch.part !== lastPart) {
      lastPart = ch.part;
      body.push(`<section class="part-page"><div class="ord">${ordinal(partIndex)}</div><h2>${t(ch.part)}</h2></section>`);
      toc.push(`<li class="part">${t(ch.part)}</li>`);
      partIndex++;
    }
    const num = sectionNumber(conv, i + 1);
    const id = `s${i + 1}`;
    toc.push(`<li><a href="#${id}"><span>${num ? `${esc(num)}. ` : ""}${t(ch.title)}</span><span class="dots"></span></a></li>`);
    const illus = ch.imageUrl && /^(https?:|data:image\/)/.test(ch.imageUrl) ? `<div class="illus"><img src="${esc(ch.imageUrl)}" alt=""></div>` : "";
    const last = i === book.chapters.length - 1;
    body.push(`<section class="section${conv.newPage ? " new-page" : ""}" id="${id}">
  <header class="opener">${num ? `<div class="num">${esc(num)}</div>` : ""}<h2>${t(ch.title)}</h2></header>
  ${illus}
  ${render(ch)}
  ${last && conv.endMark ? `<p class="the-end">${esc(conv.endMark)}</p>` : ""}
</section>`);
  });

  const tocHtml = conv.toc !== "none" && book.chapters.length > 1
    ? `<section class="toc${conv.toc === "start" ? " front" : ""}"><h2>${conv.toc === "start" ? "Sommaire" : "Table"}</h2><ol>${toc.join("")}</ol></section>` : "";
  const front = (book.frontMatter || []).filter(p => p.content.trim()).map(renderFront).join("\n");
  const paged = opts.paged !== false;

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(book.title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,500;0,600;1,400&family=Courier+Prime:wght@400;700&display=swap" rel="stylesheet">
<style>${css(conv, book.title)}</style>
<style>@page { size: ${TRIM_SIZES[trim].css}; }</style>
${paged ? `<script>window.PagedConfig = { after: () => { const s = document.createElement("style"); s.textContent = ${JSON.stringify(SCREEN_SHEETS)}; document.head.appendChild(s); } };</script>
<script src="https://unpkg.com/pagedjs@0.4.3/dist/paged.polyfill.min.js"></script>` : ""}
</head>
<body>
<section class="front half-title"><h1>${t(book.title)}</h1></section>
<section class="front title-page">
  <div class="author">${author ? t(author) : "&nbsp;"}</div>
  <h1>${t(book.title)}</h1><div class="rule"></div><div class="kind">${t(kindLine)}</div>
</section>
<section class="front copyright">
  <p>© ${year}${author ? ` ${t(author)}` : ""}. Tous droits réservés.</p>
  <p>Toute reproduction, même partielle, est interdite sans l’autorisation de l’auteur.</p>
  <p>Texte rédigé avec l’assistance de BookAutomator.</p>
</section>
${front}
${conv.toc === "start" ? tocHtml : ""}
${body.join("\n")}
${conv.toc === "end" ? tocHtml : ""}
</body>
</html>`;
}
