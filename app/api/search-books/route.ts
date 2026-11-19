import { NextRequest, NextResponse } from "next/server";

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
    // Public domain: published before 1928 (or author likely dead 70+ years)
    const isPublicDomain = year !== null && year < 1928;

    const downloadLinks: { format: string; url: string; label: string }[] = [];
    if (doc.has_fulltext && doc.public_scan_b && doc.ia && doc.ia.length > 0) {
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
      isPublicDomain,
      language: langs.includes("fre") || langs.includes("fra") ? "fr" : langs[0] || "?",
    });
  }
  return results;
}

async function searchGutenberg(query: string): Promise<BookResult[]> {
  const url = `https://gutendex.com/books/?search=${encodeURIComponent(query)}&languages=fr`;
  // gutendex répond souvent en 15-30 s.
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) return [];
  const data = await res.json();

  return (data.results || []).slice(0, 15).map((book: {
    id: number;
    title: string;
    authors: { name: string }[];
    subjects: string[];
    formats: Record<string, string>;
    bookshelves: string[];
  }) => {
    const formats = book.formats || {};
    const downloadLinks: { format: string; url: string; label: string }[] = [];
    if (formats["application/epub+zip"]) downloadLinks.push({ format: "epub", url: formats["application/epub+zip"], label: "EPUB" });
    if (formats["application/pdf"])       downloadLinks.push({ format: "pdf",  url: formats["application/pdf"],       label: "PDF"  });
    if (formats["text/plain"])            downloadLinks.push({ format: "txt",  url: formats["text/plain"],            label: "TXT"  });
    const cover = formats["image/jpeg"] || null;

    return {
      id: `gut-${book.id}`,
      styleSourceId: `gut-${book.id}`,
      title: book.title,
      authors: (book.authors || []).map((a: { name: string }) => a.name),
      year: null,
      coverUrl: cover,
      subjects: (book.subjects || []).slice(0, 4),
      description: (book.bookshelves || []).join(", "),
      source: "gutenberg" as const,
      downloadLinks,
      readUrl: `https://www.gutenberg.org/ebooks/${book.id}`,
      isPublicDomain: true,
      language: "fr",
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
      language: asList(d.language)[0] || "?",
      styleSourceId: isPublicDomain ? `ia:${id}` : undefined,
    };
  });
}

// ── Wikisource : textes du domaine public transcrits (lecture et export PDF) ──
async function searchWikisource(query: string): Promise<BookResult[]> {
  const params = new URLSearchParams({ action: "query", list: "search", srsearch: query, srnamespace: "0", srlimit: "15", format: "json" });
  const res = await fetch(`https://fr.wikisource.org/w/api.php?${params}`, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.query?.search || [])
    .filter((r: { title: string }) => !r.title.includes("/"))
    .slice(0, 8)
    .map((r: { title: string }) => {
      const page = encodeURIComponent(r.title.replace(/ /g, "_"));
      return {
        id: `ws-${r.title}`,
        title: r.title,
        authors: [],
        year: null,
        coverUrl: null,
        subjects: [],
        description: "Wikisource · texte du domaine public transcrit",
        source: "wikisource" as const,
        downloadLinks: [
          { format: "pdf", url: `https://ws-export.wmcloud.org/?format=pdf-a4&lang=fr&page=${page}`, label: "PDF" },
          { format: "epub", url: `https://ws-export.wmcloud.org/?format=epub&lang=fr&page=${page}`, label: "EPUB" },
        ],
        readUrl: `https://fr.wikisource.org/wiki/${page}`,
        isPublicDomain: true,
        language: "fr",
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
    // Chaque source a son propre délai : une source lente (gutendex) ne bloque plus les autres.
    const settled = await Promise.allSettled([
      searchGutenberg(query),
      searchArchive(query, type, frenchOnly),
      searchWikisource(query),
      searchOpenLibrary(query, type),
    ]);
    const [gut, ia, ws, ol] = settled.map(r => (r.status === "fulfilled" ? r.value : []));
    const failed = ["Gutenberg", "Internet Archive", "Wikisource", "Open Library"].filter((_, i) => settled[i].status === "rejected");

    const seen = new Set<string>();
    const books: BookResult[] = [];
    for (const b of [...gut, ...ia, ...ws, ...ol]) {
      if (pdfOnly && !b.downloadLinks.some(l => l.format === "pdf")) continue;
      const key = `${b.title.toLowerCase().trim()}|${b.authors.join(",").toLowerCase()}`;
      if (!seen.has(key)) { seen.add(key); books.push(b); }
    }

    return NextResponse.json({ books: books.slice(0, 60), unavailable: failed });
  } catch (err: unknown) {
    return NextResponse.json({ books: [], error: String(err) });
  }
}
