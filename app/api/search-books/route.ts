import { NextRequest, NextResponse } from "next/server";
import { WIKIMEDIA_HEADERS } from "@/lib/corpus";
import { memo, retry } from "@/lib/memo";

const SEARCH_TTL = 3600_000;

export interface BookResult {
  id: string;
  title: string;
  authors: string[];
  year: number | null;
  coverUrl: string | null;
  subjects: string[];
  description: string;
  source: "openlibrary" | "gutenberg" | "archive" | "wikisource";
  styleSourceId?: string; // identifiant accepté par /api/style-corpus (livres du domaine public seulement)
  openLibraryKey?: string;
  downloadLinks: { format: string; url: string; label: string }[];
  readUrl?: string;
  isPublicDomain: boolean;
  rightsNote?: string; // pourquoi ce statut de droits (date, scan public, licence…)
  language: string;
}

async function searchOpenLibrary(query: string, type: "author" | "title" | "subject"): Promise<BookResult[]> {
  const param = type === "author" ? "author" : type === "title" ? "title" : "subject";
  const fields = "key,title,author_name,first_publish_year,cover_i,has_fulltext,public_scan_b,ia,subject,language";
  const url = `https://openlibrary.org/search.json?${param}=${encodeURIComponent(query)}&limit=30&fields=${fields}`;

  const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
  if (!res.ok) return [];
  const data = await res.json();

  const results: BookResult[] = [];
  for (const doc of (data.docs || []).slice(0, 25)) {
    const langs: string[] = doc.language || [];
    // Prefer French books, but also include books without language info if author search
    const hasFrench = langs.length === 0 || langs.some((l: string) => l === "fre" || l === "fra" || l === "fr");
    if (!hasFrench && type === "subject") continue;

    const year = doc.first_publish_year || null;
    // Scan public (public_scan_b) = numérisation libre sur Internet Archive ; sinon, publié avant 1928.
    const publicScan = Boolean(doc.has_fulltext && doc.public_scan_b && doc.ia?.length);
    const isPublicDomain = publicScan || (year !== null && year < 1928);

    const downloadLinks: { format: string; url: string; label: string }[] = [];
    if (publicScan) {
      const iaId = doc.ia[0];
      downloadLinks.push({ format: "epub", url: `https://archive.org/download/${iaId}/${iaId}.epub`, label: "EPUB" });
      downloadLinks.push({ format: "pdf",  url: `https://archive.org/download/${iaId}/${iaId}.pdf`,  label: "PDF"  });
      downloadLinks.push({ format: "txt",  url: `https://archive.org/download/${iaId}/${iaId}.txt`,  label: "TXT"  });
    }

    const key = doc.key || "";
    results.push({
      id: key,
      title: doc.title || "Sans titre",
      authors: doc.author_name || [],
      year,
      coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : null,
      subjects: (doc.subject || []).slice(0, 5),
      description: "",
      source: "openlibrary",
      openLibraryKey: key,
      downloadLinks,
      readUrl: doc.has_fulltext && doc.ia?.length ? `https://archive.org/details/${doc.ia[0]}` : `https://openlibrary.org${key}`,
      styleSourceId: publicScan ? `ia:${doc.ia[0]}` : undefined,
      isPublicDomain,
      rightsNote: publicScan ? "Scan public sur Internet Archive" : isPublicDomain ? `Publié en ${year} : domaine public aux États-Unis (avant 1928)` : "Œuvre protégée : lecture ou prêt seulement",
      language: langs.includes("fre") || langs.includes("fra") ? "fr" : langs[0] || "?",
    });
  }
  return results;
}

// ── Projet Gutenberg, via son miroir sur Internet Archive (collection « gutenberg ») ──
// gutendex.com et gutenberg.org sont souvent lents ou en maintenance ; le miroir contient le même catalogue.
async function searchGutenberg(query: string, type: "author" | "title" | "subject", frenchOnly: boolean): Promise<BookResult[]> {
  const term = query.replace(/[()":]/g, " ").trim();
  const field = type === "author" ? `creator:(${term})` : type === "title" ? `title:(${term})` : `subject:(${term})`;
  const lang = frenchOnly ? " AND language:(fre OR french OR fr)" : "";
  const params = new URLSearchParams({ q: `collection:gutenberg AND ${field}${lang}`, rows: "15", output: "json", sort: "downloads desc" });
  for (const f of ["identifier", "title", "creator", "language", "subject"]) params.append("fl[]", f);
  const res = await fetch(`https://archive.org/advancedsearch.php?${params}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Gutenberg (miroir) HTTP ${res.status}`);
  const data = await res.json();
  const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []);
  return (data.response?.docs || []).map((d: Record<string, unknown>) => {
    const id = String(d.identifier);
    return {
      id: `gut-ia-${id}`,
      styleSourceId: `ia:${id}`,
      title: String(d.title || "Sans titre"),
      authors: asList(d.creator).map(a => a.replace(/,\s*\d{3,4}\s*-\s*\d{0,4}$/, "")),
      year: null,
      coverUrl: `https://archive.org/services/img/${id}`,
      subjects: asList(d.subject).slice(0, 4),
      description: "Projet Gutenberg · domaine public",
      source: "gutenberg" as const,
      downloadLinks: [
        { format: "epub", url: `https://archive.org/download/${id}`, label: "EPUB / TXT" },
      ],
      readUrl: `https://archive.org/details/${id}`,
      isPublicDomain: true,
      rightsNote: "Projet Gutenberg : domaine public aux États-Unis",
      language: asList(d.language)[0] || "?",
    };
  });
}

// ── Internet Archive : livres numérisés en accès libre (hors collections de prêt) ──
const IA_LENDING = "-collection:(inlibrary OR printdisabled OR lendinglibrary OR internetarchivebooks)";
const PUBLIC_DOMAIN_YEAR = 1930;

async function searchArchive(query: string, type: "author" | "title" | "subject", frenchOnly: boolean): Promise<BookResult[]> {
  const term = query.replace(/[()":]/g, " ").trim();
  const field = type === "author" ? `creator:(${term})` : type === "title" ? `title:(${term})` : `subject:(${term})`;
  const lang = frenchOnly ? " AND language:(fre OR french OR fra OR Français)" : "";
  const q = `${field} AND mediatype:texts AND format:("Text PDF") AND ${IA_LENDING}${lang}`;
  const params = new URLSearchParams({ q, rows: "20", output: "json", sort: "downloads desc" });
  for (const f of ["identifier", "title", "creator", "year", "language", "subject", "licenseurl"]) params.append("fl[]", f);
  const res = await fetch(`https://archive.org/advancedsearch.php?${params}`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return [];
  const data = await res.json();
  const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v ? [String(v)] : []);
  return (data.response?.docs || []).map((d: Record<string, unknown>) => {
    const id = String(d.identifier);
    const year = Number(d.year) || null;
    const license = String(d.licenseurl || "");
    const isPublicDomain = (year !== null && year < PUBLIC_DOMAIN_YEAR) || /publicdomain|creativecommons/.test(license);
    return {
      id: `ia-${id}`,
      title: String(d.title || "Sans titre"),
      authors: asList(d.creator),
      year,
      coverUrl: `https://archive.org/services/img/${id}`,
      subjects: asList(d.subject).slice(0, 4),
      description: isPublicDomain ? "Domaine public · Internet Archive" : "Accès libre sur Internet Archive · vérifie les droits avant réutilisation",
      source: "archive" as const,
      downloadLinks: [
        { format: "pdf", url: `https://archive.org/download/${id}`, label: "PDF" },
      ],
      readUrl: `https://archive.org/details/${id}`,
      isPublicDomain,
      rightsNote: year !== null && year < PUBLIC_DOMAIN_YEAR ? `Publié en ${year} (avant ${PUBLIC_DOMAIN_YEAR})`
        : /creativecommons/.test(license) ? "Licence Creative Commons : respecte ses conditions"
        : /publicdomain/.test(license) ? "Déclaré domaine public par Internet Archive"
        : "Accès libre sur Internet Archive, droits non vérifiés",
      language: asList(d.language)[0] || "?",
      styleSourceId: isPublicDomain ? `ia:${id}` : undefined,
    };
  });
}

// ── Wikisource : textes du domaine public transcrits (lecture et export PDF) ──
async function searchWikisource(query: string, lang: "fr" | "en", type: "author" | "title" | "subject"): Promise<BookResult[]> {
  // Sans les pages d'homonymie (listes de liens, pas des textes).
  // « Par titre » : le titre de la page doit contenir les mots cherchés (sinon toute page qui les cite remonte).
  const srsearch = `${type === "title" ? `intitle:${query.replace(/[()":]/g, " ")}` : query} -hastemplate:Homonymie -hastemplate:Disambiguation`;
  const params = new URLSearchParams({ action: "query", list: "search", srsearch, srnamespace: "0", srlimit: "15", format: "json" });
  const res = await fetch(`https://${lang}.wikisource.org/w/api.php?${params}`, { headers: WIKIMEDIA_HEADERS, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Wikisource HTTP ${res.status}`);
  const data = await res.json();
  return (data.query?.search || [])
    .filter((r: { title: string }) => !r.title.includes("/"))
    .slice(0, 8)
    .map((r: { title: string }) => {
      const page = encodeURIComponent(r.title.replace(/ /g, "_"));
      return {
        id: `ws-${lang}-${r.title}`,
        styleSourceId: `ws:${lang}:${r.title}`,
        title: r.title,
        authors: [],
        year: null,
        coverUrl: null,
        subjects: [],
        description: "Wikisource · texte du domaine public transcrit",
        source: "wikisource" as const,
        downloadLinks: [
          { format: "pdf", url: `https://ws-export.wmcloud.org/?format=pdf-a4&lang=${lang}&page=${page}`, label: "PDF" },
          { format: "epub", url: `https://ws-export.wmcloud.org/?format=epub&lang=${lang}&page=${page}`, label: "EPUB" },
        ],
        readUrl: `https://${lang}.wikisource.org/wiki/${page}`,
        isPublicDomain: true,
        rightsNote: "Wikisource : texte du domaine public ou sous licence libre",
        language: lang,
      };
    });
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") || "").trim();
  const type  = (searchParams.get("type") || "author") as "author" | "title" | "subject";

  if (!query || query.length < 2) {
    return NextResponse.json({ books: [] });
  }

  try {
    const frenchOnly = searchParams.get("lang") !== "all";
    const pdfOnly = searchParams.get("pdf") === "1";
    // Chaque source a son propre délai : une source lente ou en panne ne bloque pas les autres.
    // Même recherche refaite dans l'heure : réponse gardée ; source en échec : une seconde tentative.
    const ask = (name: string, fn: () => Promise<BookResult[]>): [string, Promise<BookResult[]>] =>
      [name, memo(`books:${name}|${type}|${frenchOnly}|${query.toLowerCase()}`, SEARCH_TTL, () => retry(fn), r => r.length > 0)];
    const sources: [string, Promise<BookResult[]>][] = [
      ask("Gutenberg", () => searchGutenberg(query, type, frenchOnly)),
      ask("Internet Archive", () => searchArchive(query, type, frenchOnly)),
      ask("Wikisource", () => searchWikisource(query, "fr", type)),
      ask("Open Library", () => searchOpenLibrary(query, type)),
    ];
    if (!frenchOnly) sources.push(ask("Wikisource (anglais)", () => searchWikisource(query, "en", type)));
    const settled = await Promise.allSettled(sources.map(([, p]) => p));
    const failed = sources.map(([name]) => name).filter((_, i) => settled[i].status === "rejected");

    const seen = new Set<string>();
    const books: BookResult[] = [];
    for (const b of settled.flatMap(r => (r.status === "fulfilled" ? r.value : []))) {
      if (pdfOnly && !b.downloadLinks.some(l => l.format === "pdf")) continue;
      const key = `${b.title.toLowerCase().trim()}|${b.authors.join(",").toLowerCase()}`;
      if (!seen.has(key)) { seen.add(key); books.push(b); }
    }

    // « Livres en français en priorité » : Open Library et Wikisource ne filtrent pas la langue, on trie donc ici.
    const isFrench = (b: BookResult) => /^(fr|fre|fra|french|fran[cç]ais)$/i.test(b.language);
    if (frenchOnly) books.sort((a, b) => Number(isFrench(b)) - Number(isFrench(a)));
    return NextResponse.json({ books: books.slice(0, 60), unavailable: failed });
  } catch (err: unknown) {
    return NextResponse.json({ books: [], error: String(err) });
  }
}
