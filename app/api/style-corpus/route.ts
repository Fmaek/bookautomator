import { NextRequest, NextResponse } from "next/server";
import { createLlm, MODEL } from "@/lib/llm";
import { stripGutenberg, toParagraphs, computeStats, samplePassages, pickExcerpts, decodeEntities, wikisourceParagraphs, WIKIMEDIA_HEADERS } from "@/lib/corpus";

export const maxDuration = 120;

const MAX_BYTES = 6_000_000;
// Seuls les serveurs du Projet Gutenberg sont autorisés (pas de SSRF, domaine public uniquement).
const ALLOWED_HOSTS = new Set(["www.gutenberg.org", "gutenberg.org", "gutenberg.pglaf.org", "aleph.gutenberg.org"]);

interface GutendexBook {
  id: number;
  title: string;
  authors: { name: string }[];
  languages: string[];
  copyright: boolean | null;
  formats: Record<string, string>;
}

function isAllowed(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && ALLOWED_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

/** URLs texte candidates, UTF-8 d'abord, avec le jeu de caractères annoncé. */
function textCandidates(book: GutendexBook): { url: string; charset: string }[] {
  const fromFormats = Object.entries(book.formats || {})
    .filter(([type, url]) => type.startsWith("text/plain") && !url.endsWith(".zip"))
    .map(([type, url]) => ({ url: url.replace(/^http:/, "https:"), charset: /charset=([\w-]+)/.exec(type)?.[1] || "utf-8" }))
    .sort((a, b) => Number(b.charset === "utf-8") - Number(a.charset === "utf-8"));
  return [...fromFormats, { url: `https://www.gutenberg.org/cache/epub/${book.id}/pg${book.id}.txt`, charset: "utf-8" }];
}

async function downloadText(book: GutendexBook): Promise<string> {
  for (const { url, charset } of textCandidates(book)) {
    if (!isAllowed(url)) continue;
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    // Une page HTML (maintenance, erreur) n'est pas le texte du livre.
    if (!res.ok || !isAllowed(res.url) || res.headers.get("content-type")?.includes("text/html")) continue;
    if (Number(res.headers.get("content-length") || 0) > MAX_BYTES) throw new Error("Texte trop volumineux");
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) throw new Error("Texte trop volumineux");
    const label = charset === "us-ascii" ? "utf-8" : charset;
    return new TextDecoder(label).decode(buf);
  }
  throw new Error("Aucune version texte disponible pour ce livre");
}

type Loaded = { title: string; author: string; text: string; source: string } | { error: string; status: number };

async function loadGutenberg(rawId: string): Promise<Loaded> {
  const gutenbergId = Number(rawId.replace(/^gut-/, ""));
  if (!Number.isInteger(gutenbergId) || gutenbergId <= 0) return { error: "Identifiant de livre invalide", status: 400 };
  const metaRes = await fetch(`https://gutendex.com/books/${gutenbergId}`, { signal: AbortSignal.timeout(40_000) });
  if (!metaRes.ok) return { error: "Livre introuvable sur Gutenberg", status: 404 };
  const book: GutendexBook = await metaRes.json();
  if (book.copyright !== false) return { error: "Ce livre n'est pas marqué domaine public : absorption refusée", status: 403 };
  const author = book.authors.map(a => a.name).join(", ") || "Auteur inconnu";
  return { title: book.title, author, text: await downloadText(book), source: `${book.title} (${author}), Projet Gutenberg #${book.id}` };
}

const IA_PUBLIC_DOMAIN_YEAR = 1930;

/** Internet Archive : texte OCR (*_djvu.txt) d'un livre du domaine public. */
async function loadArchive(id: string): Promise<Loaded> {
  if (!/^[A-Za-z0-9._-]{1,120}$/.test(id)) return { error: "Identifiant Internet Archive invalide", status: 400 };
  const metaRes = await fetch(`https://archive.org/metadata/${id}`, { signal: AbortSignal.timeout(20_000) });
  if (!metaRes.ok) return { error: "Livre introuvable sur Internet Archive", status: 404 };
  const meta = await metaRes.json();
  const m = meta.metadata || {};
  const year = parseInt(String(m.year || m.date || ""), 10);
  const license = String(m.licenseurl || "");
  const collections = (Array.isArray(m.collection) ? m.collection : [m.collection]).map(String);
  // Miroir du Projet Gutenberg sur Internet Archive : tout y est du domaine public (utile quand gutenberg.org est en panne).
  const isGutenbergMirror = collections.includes("gutenberg");
  if (!((year > 0 && year < IA_PUBLIC_DOMAIN_YEAR) || /publicdomain|creativecommons/.test(license) || isGutenbergMirror
    || m["possible-copyright-status"] === "NOT_IN_COPYRIGHT"))
    return { error: "Ce livre n'est pas identifié comme domaine public : absorption refusée", status: 403 };
  const files: { name: string; size?: string }[] = meta.files || [];
  const txt = files.find(f => f.name.endsWith("_djvu.txt") && Number(f.size || 0) < MAX_BYTES)
    || files.find(f => f.name.endsWith(".txt") && Number(f.size || 0) < MAX_BYTES);
  if (!txt) return { error: "Aucune version texte pour ce livre", status: 404 };
  const res = await fetch(`https://archive.org/download/${id}/${encodeURIComponent(txt.name)}`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) return { error: `Téléchargement impossible (HTTP ${res.status})`, status: 502 };
  // La taille annoncée dans les métadonnées peut manquer : on borne aussi ce qui arrive vraiment.
  if (Number(res.headers.get("content-length") || 0) > MAX_BYTES) return { error: "Texte trop volumineux", status: 413 };
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) return { error: "Texte trop volumineux", status: 413 };
  const asText = (v: unknown) => (Array.isArray(v) ? v.join(", ") : String(v || ""));
  const title = asText(m.title) || id;
  const author = asText(m.creator) || "Auteur inconnu";
  return { title, author, text: new TextDecoder().decode(buf), source: `${title} (${author}), Internet Archive ${id}` };
}

const WIKISOURCE_LANGS = new Set(["fr", "en"]);
const WS_MAX_PAGES = 10;     // sous-pages (chapitres) lues au plus
const WS_TARGET_PARAS = 80;  // assez de paragraphes pour mesurer le style

async function wsApi(lang: string, params: Record<string, string>) {
  const res = await fetch(`https://${lang}.wikisource.org/w/api.php?${new URLSearchParams({ ...params, format: "json", formatversion: "2" })}`,
    { headers: WIKIMEDIA_HEADERS, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Wikisource HTTP ${res.status}`);
  return res.json();
}

/** Wikisource : texte transcrit (domaine public), lu chapitre par chapitre via l'API. Id : « ws:fr:Titre ». */
async function loadWikisource(rest: string): Promise<Loaded> {
  const [lang, ...titleParts] = rest.split(":");
  const title = titleParts.join(":").trim();
  if (!WIKISOURCE_LANGS.has(lang) || !title || title.length > 250) return { error: "Identifiant Wikisource invalide", status: 400 };
  const sub = await wsApi(lang, { action: "query", list: "allpages", apprefix: `${title}/`, apnamespace: "0", aplimit: "60" });
  const pages: string[] = [title, ...(sub.query?.allpages || []).map((p: { title: string }) => p.title)];
  const paragraphs: string[] = [];
  let author = "";
  for (const page of pages.slice(0, WS_MAX_PAGES + 1)) {
    const data = await wsApi(lang, { action: "parse", page, prop: "text", disablelimitreport: "1" }).catch(() => null);
    const html: string = data?.parse?.text || "";
    if (!author) {
      const a = /headertemplate-author[^>]*>([\s\S]*?)<\/div>/.exec(html);
      if (a) author = decodeEntities(a[1].replace(/<[^>]+>/g, "")).trim();
    }
    paragraphs.push(...wikisourceParagraphs(html));
    if (paragraphs.length >= WS_TARGET_PARAS) break;
  }
  if (!paragraphs.length) return { error: "Texte introuvable sur Wikisource", status: 404 };
  const by = author || "Auteur inconnu";
  return { title, author: by, text: paragraphs.join("\n\n"), source: `${title} (${by}), Wikisource ${lang}` };
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "GROQ_API_KEY manquant" }, { status: 503 });

  let rawId: string;
  try {
    const body = await req.json();
    rawId = String(body.sourceId ?? body.gutenbergId ?? "").trim();
  } catch {
    return NextResponse.json({ error: "Corps JSON invalide" }, { status: 400 });
  }

  try {
    const loaded = rawId.startsWith("ia:") ? await loadArchive(rawId.slice(3))
      : rawId.startsWith("ws:") ? await loadWikisource(rawId.slice(3))
      : await loadGutenberg(rawId);
    if ("error" in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.status });
    const { title: bookTitle, author, text, source } = loaded;

    const paragraphs = toParagraphs(stripGutenberg(text));
    if (paragraphs.length < 30) return NextResponse.json({ error: "Texte trop court pour analyser un style" }, { status: 422 });

    const stats = computeStats(paragraphs);
    const passages = samplePassages(paragraphs, 5, 1400);
    const excerpts = pickExcerpts(paragraphs);
    const book = { title: bookTitle };

    const groq = createLlm(apiKey);
    const completion = await groq.chat.completions.create({
      model: MODEL,
      messages: [
        { role: "system", content: "Tu es stylisticien. Tu décris un style d'écriture de façon précise et directement applicable par un autre écrivain, sans jamais résumer l'histoire." },
        { role: "user", content: `Voici ${passages.length} passages de « ${book.title} » (${author}) et des mesures objectives du texte entier.

MESURES: phrases de ${stats.avgSentenceWords} mots en moyenne ; paragraphes de ${stats.avgParagraphWords} mots ; ${Math.round(stats.dialogueRatio * 100)} % de paragraphes de dialogue ; richesse lexicale ${stats.lexicalRichness} ; ${stats.exclamationPer1000} « ! » et ${stats.questionPer1000} « ? » pour 1000 mots.

${passages.map((p, i) => `[Passage ${i + 1}]\n${p}`).join("\n\n")}

Rédige le profil stylistique sous forme d'instructions d'écriture : rythme et longueur des phrases (en t'appuyant sur les mesures), registre et vocabulaire, narration (personne, temps, point de vue), dialogues (ponctuation, fréquence, fonction), descriptions et images, figures de style récurrentes, ouverture et clôture des scènes, et 5 règles concrètes pour écrire « à la manière de ». Ne cite pas de noms de personnages ni d'éléments d'intrigue. 250 mots maximum, texte simple sans markdown.` },
      ],
      temperature: 0.4, max_tokens: 800,
    });

    return NextResponse.json({
      name: `${author.split(",")[0]} — ${book.title}`.slice(0, 120),
      source,
      styleDescription: completion.choices[0].message.content || "",
      excerpts,
      stats,
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    const message = timedOut
      ? "La bibliothèque source ne répond pas (lente ou en maintenance). Réessaie plus tard ou choisis un livre d'une autre source."
      : err instanceof Error ? err.message : "Erreur interne";
    return NextResponse.json({ error: message }, { status: timedOut ? 504 : 502 });
  }
}
