"use client";
import { use, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Printer, Sparkles } from "lucide-react";
import { getBook, saveBook, type Book } from "@/lib/books";
import { getBookIllustrations, blobToDataUrl } from "@/lib/illustrations";
import { renderBookHtml, conventionsFor, frontTitle, TRIM_SIZES, type TrimSize } from "@/lib/bookLayout";

/** Version « vrai livre » : pages réelles (Paged.js), folios, pages liminaires selon le type d'œuvre. */
export default function BookPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [book, setBook] = useState<Book | null | undefined>(undefined);
  const [trim, setTrim] = useState<TrimSize>("a5");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const [images, setImages] = useState<(string | null)[]>([]);

  useEffect(() => {
    const b = getBook(id);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture initiale après montage (localStorage, URL ou serveur local, absents au rendu serveur)
    setBook(b);
    if (b) document.title = `${b.title} — version livre`;
    if (!b) return;
    let cancelled = false;
    // Illustrations sauvegardées (IndexedDB) → data URL, seul format accepté dans l'iframe srcDoc.
    getBookIllustrations(id, b.chapters.length)
      .then(blobs => Promise.all(blobs.map(bl => bl ? blobToDataUrl(bl) : null)))
      .then(urls => { if (!cancelled) setImages(urls); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [id]);

  const html = useMemo(() => book ? renderBookHtml(
    { title: book.title, category: book.category, authorName: book.authorName, genre: book.genre, frontMatter: book.frontMatter,
      chapters: book.chapters.map((c, i) => images[i] ? { ...c, imageUrl: images[i]! } : c) },
    { trim },
  ) : "", [book, trim, images]);

  if (book === undefined) return <p className="p-8 text-white/40">Mise en page…</p>;
  if (book === null) return <p className="p-8 text-white/60">Livre introuvable dans ta bibliothèque.</p>;

  const conv = conventionsFor(book.category);
  const missingFront = conv.front.filter(k => !book.frontMatter?.some(p => p.title === frontTitle(k)));

  /** Rédige les pages liminaires attendues pour ce type d'œuvre (préface, introduction, personnages…). */
  const generateFront = async () => {
    setGenerating(true);
    setError("");
    try {
      const res = await fetch("/api/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "front_matter", title: book.title, category: book.category, genre: book.genre, pieces: missingFront,
          chapters: book.chapters.map(c => ({ title: c.title, excerpt: c.content.slice(0, 400) })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.pieces) || !data.pieces.length) throw new Error(data.error || `HTTP ${res.status}`);
      // Relu après l'appel IA : le livre a pu être modifié entre-temps (liseuse, Studio), on n'écrase pas ces changements.
      const current = getBook(book.id) ?? book;
      const updated: Book = { ...current, frontMatter: [...(current.frontMatter || []), ...data.pieces], updatedAt: new Date().toISOString() };
      saveBook(updated);
      setBook(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Génération impossible");
    } finally {
      setGenerating(false);
    }
  };

  const btn = "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-colors";
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#e9e6df]">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-[#1f1d1a] text-white/80 text-xs">
        <Link href={`/read/${book.id}`} className={`${btn} border-white/15 hover:bg-white/10`}><ArrowLeft size={12} /> Liseuse</Link>
        <span className="font-medium text-white truncate max-w-[40vw]">{book.title}</span>
        <span className="flex-1" />
        {missingFront.length > 0 && (
          <button onClick={generateFront} disabled={generating} className={`${btn} border-amber-400/40 text-amber-200 hover:bg-amber-400/10 disabled:opacity-50`}>
            {generating ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
            Ajouter {missingFront.map(frontTitle).join(" et ").toLowerCase()}
          </button>
        )}
        <label className="flex items-center gap-1.5">Format
          <select value={trim} onChange={e => setTrim(e.target.value as TrimSize)} className="bg-[#2c2a26] border border-white/15 rounded-lg px-2 py-1">
            {(Object.keys(TRIM_SIZES) as TrimSize[]).map(k => <option key={k} value={k}>{TRIM_SIZES[k].label}</option>)}
          </select>
        </label>
        <button onClick={() => frameRef.current?.contentWindow?.print()} className={`${btn} bg-violet-600 border-violet-600 text-white hover:bg-violet-700`}>
          <Printer size={12} /> Imprimer / PDF
        </button>
      </div>
      {error && <p className="px-3 py-1.5 text-xs text-red-700 bg-red-100">{error}</p>}
      {/* key : un nouveau format relance la pagination complète */}
      <iframe key={trim + (book.frontMatter?.length || 0) + ":" + images.filter(Boolean).length} ref={frameRef} srcDoc={html} title="Version livre" className="flex-1 w-full border-0" />
    </div>
  );
}
