import { NextRequest, NextResponse } from "next/server";
import { createLlm, MODEL } from "@/lib/llm";
import { stripGutenberg, toParagraphs, computeStats, samplePassages, pickExcerpts } from "@/lib/corpus";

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

export async function POST(req: NextRequest) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "GROQ_API_KEY manquant" }, { status: 503 });

  let gutenbergId: number;
  try {
    const body = await req.json();
    gutenbergId = Number(String(body.gutenbergId ?? "").replace(/^gut-/, ""));
  } catch {
    return NextResponse.json({ error: "Corps JSON invalide" }, { status: 400 });
  }
  if (!Number.isInteger(gutenbergId) || gutenbergId <= 0)
    return NextResponse.json({ error: "gutenbergId invalide" }, { status: 400 });

  try {
    const metaRes = await fetch(`https://gutendex.com/books/${gutenbergId}`, { signal: AbortSignal.timeout(40_000) });
    if (!metaRes.ok) return NextResponse.json({ error: "Livre introuvable sur Gutenberg" }, { status: 404 });
    const book: GutendexBook = await metaRes.json();
    if (book.copyright !== false)
      return NextResponse.json({ error: "Ce livre n'est pas marqué domaine public : absorption refusée" }, { status: 403 });

    const paragraphs = toParagraphs(stripGutenberg(await downloadText(book)));
    if (paragraphs.length < 30) return NextResponse.json({ error: "Texte trop court pour analyser un style" }, { status: 422 });

    const stats = computeStats(paragraphs);
    const passages = samplePassages(paragraphs, 5, 1400);
    const excerpts = pickExcerpts(paragraphs);
    const author = book.authors.map(a => a.name).join(", ") || "Auteur inconnu";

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
      source: `${book.title} (${author}), Projet Gutenberg #${book.id}`,
      styleDescription: completion.choices[0].message.content || "",
      excerpts,
      stats,
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    const message = timedOut
      ? "Le Projet Gutenberg ne répond pas (lent ou en maintenance). Réessaie plus tard."
      : err instanceof Error ? err.message : "Erreur interne";
    return NextResponse.json({ error: message }, { status: timedOut ? 504 : 502 });
  }
}
