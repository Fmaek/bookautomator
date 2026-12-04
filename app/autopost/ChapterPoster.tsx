"use client";
// Publier un chapitre en un clic (texte d'accroche IA + couverture), ou programmer tout le livre, un chapitre par intervalle.
import { useRef, useState } from "react";
import { BookOpen, CalendarClock, Loader2, Send, Square } from "lucide-react";
import type { Book } from "@/lib/books";
import { callWrite, errorMessage } from "@/lib/api";
import { fallbackChapterPost, scheduleDates } from "@/lib/chapterPost";

type Results = Record<string, { ok: boolean; error?: string }>;

interface Props {
  book: Book;
  server: string;
  platforms: string[];
  includeCover: boolean;
  connected: boolean;
  onResults: (r: Results) => void;
  onQueued: () => void;
}

function tomorrowAt18(): string {
  const d = new Date(Date.now() + 86_400_000);
  d.setHours(18, 0, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T18:00`;
}

export default function ChapterPoster({ book, server, platforms, includeCover, connected, onResults, onQueued }: Props) {
  const [busy, setBusy] = useState<number | "all" | null>(null);
  const [msg, setMsg] = useState("");
  const [lastText, setLastText] = useState("");
  const [start, setStart] = useState(tomorrowAt18);
  const [everyHours, setEveryHours] = useState(24);
  const stopRef = useRef(false);

  const chapters = book.chapters.map((c, i) => ({ ...c, i })).filter(c => c.content?.trim());
  const ready = connected && platforms.length > 0 && busy === null;

  /** Texte IA ; en cas d'échec, le début du chapitre (jamais de texte vide ni inventé). */
  const postText = async (i: number): Promise<{ text: string; note: string }> => {
    const ch = book.chapters[i];
    try {
      const { text } = await callWrite<{ text: string }>({
        action: "chapter_post", bookTitle: book.title, category: book.category,
        chapterIndex: i, chapterTitle: ch.title, content: ch.content,
      });
      return { text, note: "" };
    } catch (e) {
      return { text: fallbackChapterPost(book.title, i, ch), note: ` (extrait brut : l'IA a échoué — ${errorMessage(e)})` };
    }
  };

  const media = () => (includeCover && book.coverDataUrl ? { image_base64: book.coverDataUrl } : {});

  const publishOne = async (i: number) => {
    setBusy(i); setMsg(`Chapitre ${i + 1} : rédaction du post…`);
    try {
      const { text, note } = await postText(i);
      setLastText(text);
      setMsg(`Chapitre ${i + 1} : publication${note}…`);
      const res = await fetch(`${server}/api/book/post`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, platforms, ...media() }),
      });
      const data = await res.json() as { results?: Results };
      onResults(data.results ?? { _error: { ok: false, error: `HTTP ${res.status}` } });
      setMsg(`Chapitre ${i + 1} : terminé${note}.`);
    } catch (e) {
      onResults({ _error: { ok: false, error: errorMessage(e) } });
      setMsg("");
    }
    setBusy(null);
  };

  const scheduleAll = async () => {
    if (!start) return;
    stopRef.current = false;
    setBusy("all");
    const dates = scheduleDates(new Date(start), chapters.length, everyHours);
    let done = 0, fallbacks = 0;
    try {
      for (const [k, ch] of chapters.entries()) {
        if (stopRef.current) break;
        setMsg(`Programmation : chapitre ${ch.i + 1} (${k + 1}/${chapters.length})…`);
        const { text, note } = await postText(ch.i);
        if (note) fallbacks++;
        const res = await fetch(`${server}/api/book/queue`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          // shortcut: la couverture est recopiée dans chaque post de la file ; à dédoublonner si la file devient lourde.
          body: JSON.stringify({ title: `${book.title} — ch. ${ch.i + 1}`, text, platforms, scheduled_at: dates[k], ...media() }),
        });
        if (!res.ok) throw new Error(`ajout à la file refusé (HTTP ${res.status})`);
        done++;
      }
      setMsg(`${done} chapitre(s) programmé(s), le premier le ${new Date(dates[0]).toLocaleString("fr-FR")}${fallbacks ? ` — ${fallbacks} en extrait brut (IA indisponible)` : ""}. Visibles dans l'onglet File.`);
    } catch (e) {
      setMsg(`Arrêt après ${done} chapitre(s) : ${errorMessage(e)}`);
    }
    onQueued();
    setBusy(null);
  };

  if (!chapters.length) return null;

  return (
    <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 space-y-3">
      <div className="flex items-center gap-2 text-white/70 text-sm font-medium">
        <BookOpen size={14} /> Publier les chapitres en un clic
      </div>
      <p className="text-white/35 text-xs">
        L&apos;IA écrit une accroche et cite un passage du chapitre, puis publie sur les plateformes cochées
        {includeCover && book.coverDataUrl ? ", avec la couverture (en courte vidéo pour TikTok)" : ""}. Sur X, seuls les 280 premiers caractères partent.
      </p>
      {!connected && <p className="text-amber-300/80 text-xs">Serveur social hors ligne : lance social_server.py.</p>}
      {connected && !platforms.length && <p className="text-amber-300/80 text-xs">Coche au moins une plateforme.</p>}

      <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
        {chapters.map(ch => (
          <div key={ch.i} className="flex items-center gap-2 px-3 py-2 bg-white/[0.03] rounded-xl">
            <span className="text-white/30 text-xs w-6 shrink-0">{ch.i + 1}</span>
            <span className="flex-1 text-white/80 text-sm truncate">{ch.title}</span>
            <button onClick={() => publishOne(ch.i)} disabled={!ready}
              aria-label={`Publier le chapitre ${ch.i + 1}`}
              className="flex items-center gap-1.5 px-3 py-1 bg-violet-500/20 border border-violet-500/30 text-violet-200 rounded-lg text-xs hover:bg-violet-500/30 disabled:opacity-40">
              {busy === ch.i ? <Loader2 size={11} className="animate-spin" /> : <Send size={11} />} Publier
            </button>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-2 pt-1 border-t border-white/[0.06]">
        <label className="text-white/40 text-xs flex flex-col gap-1">
          Premier post
          <input type="datetime-local" value={start} onChange={e => setStart(e.target.value)}
            className="bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-white text-xs focus:outline-none" />
        </label>
        <label className="text-white/40 text-xs flex flex-col gap-1">
          Puis toutes les
          <select value={everyHours} onChange={e => setEveryHours(Number(e.target.value))}
            className="bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-white text-xs focus:outline-none">
            <option value={12}>12 h</option>
            <option value={24}>24 h (1 par jour)</option>
            <option value={48}>2 jours</option>
            <option value={168}>semaine</option>
          </select>
        </label>
        {busy === "all" ? (
          <button onClick={() => { stopRef.current = true; }}
            className="flex items-center gap-1.5 px-3 py-2 bg-red-500/20 border border-red-500/30 text-red-200 rounded-xl text-xs">
            <Square size={11} /> Arrêter
          </button>
        ) : (
          <button onClick={scheduleAll} disabled={!ready || !start}
            className="flex items-center gap-1.5 px-3 py-2 bg-white/5 border border-white/10 text-white/70 rounded-xl text-xs hover:bg-white/10 disabled:opacity-40">
            <CalendarClock size={12} /> Programmer les {chapters.length} chapitres
          </button>
        )}
      </div>

      {msg && <p className="text-white/50 text-xs" role="status">{msg}</p>}
      {lastText && (
        <details className="text-xs">
          <summary className="text-white/40 cursor-pointer">Texte du dernier post</summary>
          <p className="mt-1 whitespace-pre-wrap text-white/60">{lastText}</p>
        </details>
      )}
    </div>
  );
}
