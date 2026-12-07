"use client";
// Livre animé : un chapitre devient un film (une scène par passage, voix off, image animée calée sur la narration).
// 1. storyboard proposé par l'IA et modifiable ; 2. rendu en arrière-plan côté serveur (ffmpeg) ; 3. lecture et téléchargement.
import { useEffect, useState } from "react";
import { Clapperboard, Loader2, Sparkles, Trash2, Download, RotateCcw, X, Film } from "lucide-react";
import { useBooks } from "@/lib/useBooks";
import { callWrite, errorMessage } from "@/lib/api";
import { fetchStudioVoices, type StudioVoice } from "@/lib/voiceClient";
import { CAMERAS, MAX_CHAPTER_CHARS, MUSICS, type Camera, type Music, type Scene, type VideoFormat } from "@/lib/animation";

interface JobView {
  id: string; bookId: string; chapterIndex: number; chapterTitle: string; format: VideoFormat;
  status: "queued" | "running" | "done" | "error" | "cancelled"; done: number; total: number; step: string; error?: string; createdAt: number;
  fallbackImages?: number[];
}

const MUSIC_LABEL: Record<Music, string> = { none: "aucune", calm: "calme", warm: "chaleureuse", tense: "tendue" };

const CAMERA_LABEL: Record<Camera, string> = { "zoom-in": "Zoom avant", "zoom-out": "Zoom arrière", "pan-left": "Travelling gauche", "pan-right": "Travelling droite" };
const POLL_MS = 4000;
const field = "bg-[#111] border border-white/10 rounded-xl px-3 py-2 text-white text-sm focus:outline-none focus:border-fuchsia-500/50";

export default function AnimatePage() {
  const books = useBooks();
  const [bookId, setBookId] = useState("");
  const [chapterIdx, setChapterIdx] = useState(0);
  const [scope, setScope] = useState<"chapter" | "book">("chapter");
  const [progress, setProgress] = useState("");
  const [format, setFormat] = useState<VideoFormat>("16:9");
  const [subtitles, setSubtitles] = useState(true);
  const [music, setMusic] = useState<Music>("calm");
  const [bookFilm, setBookFilm] = useState<{ state: "idle" | "building" | "ready" | "error"; msg?: string; stamp?: number }>({ state: "idle" });
  const [voices, setVoices] = useState<StudioVoice[] | null>(null);
  const [voice, setVoice] = useState("");
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [planning, setPlanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [error, setError] = useState("");

  const book = books.find(b => b.id === bookId) || books[0];
  const chapter = book?.chapters[chapterIdx];
  const active = jobs.some(j => j.status === "queued" || j.status === "running");

  useEffect(() => {
    fetchStudioVoices()
      .then(list => { setVoices(list); setVoice(list.find(v => v.custom)?.id || list[0]?.id || ""); }) // ta voix clonée d'abord
      .catch(e => { setVoices([]); setError(e instanceof Error ? e.message : "VoiceStudio injoignable"); });
  }, []);

  // Films du livre ; rafraîchis tant qu'un rendu tourne.
  useEffect(() => {
    if (!book) return;
    let stop = false;
    const load = () => fetch(`/api/animate/jobs?bookId=${encodeURIComponent(book.id)}`, { cache: "no-store" })
      .then(r => r.json()).then(d => { if (!stop && d.ok) setJobs(d.jobs); }).catch(() => {});
    load();
    const id = active ? setInterval(load, POLL_MS) : undefined;
    return () => { stop = true; if (id) clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- l'id suffit : l'objet livre change à chaque sauvegarde
  }, [book?.id, active]);

  const refresh = async () => {
    if (!book) return;
    const d = await fetch(`/api/animate/jobs?bookId=${encodeURIComponent(book.id)}`, { cache: "no-store" }).then(r => r.json()).catch(() => null);
    if (d?.ok) setJobs(d.jobs);
  };

  const storyboard = (c: { title: string; content: string }) => callWrite<{ scenes: Scene[] }>({
    action: "video_scenes", bookTitle: book?.title, category: book?.category, chapterTitle: c.title, content: c.content,
  }).then(d => d.scenes);

  const createJob = async (index: number, title: string, list: Scene[]) => {
    if (!book) return;
    const res = await fetch("/api/animate/jobs", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookId: book.id, bookTitle: book.title, chapterIndex: index, chapterTitle: title,
        format, voice, language: "fr", subtitles, music, scenes: list }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok || !d.ok) throw new Error(d.error || `HTTP ${res.status}`);
  };

  // Ce chapitre : storyboard modifiable avant le rendu.
  const plan = async () => {
    if (!book || !chapter?.content.trim()) return;
    setPlanning(true); setError(""); setScenes([]);
    try { setScenes(await storyboard(chapter)); } catch (e) { setError(errorMessage(e)); }
    setPlanning(false);
  };

  // Tout le livre : un film par chapitre, dans l'ordre, lancés directement (un appel IA par chapitre).
  const animateBook = async () => {
    if (!book || !voice) return;
    setPlanning(true); setError(""); setScenes([]);
    const chapters = book.chapters.map((c, i) => ({ c, i })).filter(({ c }) => c.content.trim());
    let current = "";
    try {
      for (const [k, { c, i }] of chapters.entries()) {
        current = `Chapitre ${i + 1} « ${c.title} »`;
        setProgress(`Chapitre ${k + 1}/${chapters.length} : découpage en scènes…`);
        await createJob(i, c.title, await storyboard(c));
        await refresh();
      }
    } catch (e) { setError(`${current} : ${errorMessage(e)} Les chapitres déjà lancés continuent.`); }
    setProgress(""); setPlanning(false);
  };

  const editScene = (i: number, patch: Partial<Scene>) => setScenes(prev => prev.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  const start = async () => {
    if (!book || !chapter || !scenes.length || !voice) return;
    setStarting(true); setError("");
    try {
      await createJob(chapterIdx, chapter.title, scenes);
      setScenes([]);
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Lancement impossible"); }
    setStarting(false);
  };

  const assembleBook = async () => {
    if (!book) return;
    setBookFilm({ state: "building" });
    try {
      const res = await fetch("/api/animate/book", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookId: book.id, format }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) throw new Error(d.error || `HTTP ${res.status}`);
      const missing = book.chapters.length - d.chapters.length;
      setBookFilm({ state: "ready", stamp: Date.now(),
        msg: `${d.chapters.length} chapitre(s) assemblé(s)${missing > 0 ? ` ; ${missing} chapitre(s) sans film terminé dans ce format ne sont pas inclus.` : "."}` });
    } catch (e) { setBookFilm({ state: "error", msg: e instanceof Error ? e.message : "Assemblage impossible" }); }
  };

  const act = async (j: JobView, method: "DELETE" | "POST") => {
    if (method === "DELETE" && j.status === "done" && !window.confirm(`Supprimer le film du chapitre ${j.chapterIndex + 1} ? Il faudra refaire le rendu.`)) return;
    setError("");
    const res = await fetch(`/api/animate/jobs/${encodeURIComponent(j.id)}`, { method }).catch(() => null);
    const d = await res?.json().catch(() => ({}));
    if (!res?.ok || !d?.ok) setError(d?.error || "Action impossible : serveur injoignable.");
    await refresh();
  };

  return (
    <div className="p-4 md:p-8 min-h-screen">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-fuchsia-500 to-violet-600 flex items-center justify-center">
            <Clapperboard size={20} className="text-white" />
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-white">Livre animé</h1>
        </div>
        <p className="text-white/50">Le livre lu en entier, mot pour mot, avec une image d&apos;ambiance qui change au fil de l&apos;histoire.</p>
      </div>

      {!books.length ? (
        <p className="text-white/40">Crée d&apos;abord un livre dans le Studio.</p>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-6">
          {/* ── Réglages + storyboard ── */}
          <div className="space-y-4">
            <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 space-y-3">
              <label className="block text-white/50 text-xs">Livre
                <select value={book?.id} onChange={e => { setBookId(e.target.value); setChapterIdx(0); setScenes([]); setBookFilm({ state: "idle" }); }} className={`${field} w-full mt-1`}>
                  {books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
                </select>
              </label>
              <label className="block text-white/50 text-xs">Chapitre
                <select value={chapterIdx} onChange={e => { setChapterIdx(Number(e.target.value)); setScenes([]); }} className={`${field} w-full mt-1`}>
                  {book?.chapters.map((c, i) => <option key={i} value={i}>{i + 1}. {c.title}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <fieldset className="text-white/50 text-xs">
                  <legend className="mb-1">Lecture intégrale</legend>
                  {([["chapter", "Ce chapitre"], ["book", "Tout le livre"]] as const).map(([v, l]) => (
                    <label key={v} className="flex items-center gap-2 text-white/80 text-sm"><input type="radio" name="scope" checked={scope === v} onChange={() => { setScope(v); setScenes([]); }} className="accent-fuchsia-500" /> {l}</label>
                  ))}
                </fieldset>
                <fieldset className="text-white/50 text-xs">
                  <legend className="mb-1">Format</legend>
                  {([["16:9", "Horizontal 16:9"], ["9:16", "Vertical 9:16 (Reels, TikTok)"]] as const).map(([v, l]) => (
                    <label key={v} className="flex items-center gap-2 text-white/80 text-sm"><input type="radio" name="format" checked={format === v} onChange={() => { setFormat(v); setBookFilm({ state: "idle" }); }} className="accent-fuchsia-500" /> {l}</label>
                  ))}
                </fieldset>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-white/50 text-xs flex-1 min-w-40">Voix off
                  {voices === null ? <p className="text-white/40 text-sm mt-2 flex items-center gap-2"><Loader2 size={12} className="animate-spin" /> VoiceStudio…</p> : (
                    <select value={voice} onChange={e => setVoice(e.target.value)} className={`${field} w-full mt-1`} disabled={!voices.length}>
                      {voices.map(v => <option key={v.id} value={v.id}>{v.custom ? `★ ${v.name}` : v.name}</option>)}
                    </select>
                  )}
                </label>
                <label className="flex items-center gap-2 text-white/70 text-sm pb-2"><input type="checkbox" checked={subtitles} onChange={e => setSubtitles(e.target.checked)} className="accent-fuchsia-500" /> Sous-titres</label>
                <label className="text-white/50 text-xs">Musique d&apos;ambiance
                  <select value={music} onChange={e => setMusic(e.target.value as Music)} className={`${field} w-full mt-1`} aria-label="Musique d'ambiance">
                    {MUSICS.map(m => <option key={m} value={m}>{MUSIC_LABEL[m]}</option>)}
                  </select>
                </label>
              </div>
              <button onClick={scope === "book" ? animateBook : plan} disabled={planning || !voice || (scope === "chapter" && !chapter?.content.trim())}
                className="w-full flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-fuchsia-500 to-violet-600 hover:opacity-90 disabled:opacity-40 text-white rounded-xl font-semibold">
                {planning ? <Loader2 size={16} className="animate-spin" /> : scope === "book" ? <Film size={16} /> : <Sparkles size={16} />}
                {planning ? (progress || "Découpage en scènes…") : scope === "book" ? `Lancer le film de tout le livre (${book?.chapters.filter(c => c.content.trim()).length ?? 0} chapitres)` : "Créer le storyboard"}
              </button>
              {scope === "chapter" && (chapter?.content.length ?? 0) > MAX_CHAPTER_CHARS && (
                <p className="text-amber-300/80 text-xs">Chapitre très long : seuls les {MAX_CHAPTER_CHARS.toLocaleString("fr-FR")} premiers caractères seront lus. Découpe-le dans le Studio pour tout garder.</p>
              )}
              {scope === "book" && !planning && <p className="text-white/35 text-xs">Un film par chapitre, lu en entier, rendu à la suite en arrière-plan.</p>}
              {error && <p className="text-red-300 text-sm">{error}</p>}
            </div>

            {scenes.length > 0 && (
              <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-white font-semibold text-sm">Storyboard · {scenes.length} scènes</h2>
                  <span className="text-white/35 text-xs">Modifie ce que tu veux avant le rendu</span>
                </div>
                <ol className="space-y-2 max-h-[55vh] overflow-y-auto pr-1">
                  {scenes.map((s, i) => (
                    <li key={i} className="p-3 rounded-xl border border-white/10 bg-black/20 space-y-2">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-lg bg-fuchsia-500/20 text-fuchsia-200 text-xs font-bold flex items-center justify-center">{i + 1}</span>
                        <select value={s.camera} onChange={e => editScene(i, { camera: e.target.value as Camera })} className={`${field} py-1 text-xs`} aria-label={`Mouvement de caméra, scène ${i + 1}`}>
                          {CAMERAS.map(c => <option key={c} value={c}>{CAMERA_LABEL[c]}</option>)}
                        </select>
                        <button onClick={() => setScenes(prev => prev.filter((_, j) => j !== i))} className="ml-auto p-1 text-white/30 hover:text-red-300" aria-label={`Retirer la scène ${i + 1}`}><X size={14} /></button>
                      </div>
                      <textarea value={s.narration} onChange={e => editScene(i, { narration: e.target.value })} rows={5} aria-label={`Narration, scène ${i + 1}`}
                        className={`${field} w-full resize-y`} />
                      <details>
                        <summary className="text-white/35 text-xs cursor-pointer">Description de l&apos;image</summary>
                        <textarea value={s.image} onChange={e => editScene(i, { image: e.target.value })} rows={3} aria-label={`Description de l'image, scène ${i + 1}`}
                          className={`${field} w-full mt-1 text-xs resize-y`} />
                      </details>
                    </li>
                  ))}
                </ol>
                <button onClick={start} disabled={starting || !voice}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-emerald-500/20 border border-emerald-500/30 hover:bg-emerald-500/30 disabled:opacity-40 text-emerald-200 rounded-xl font-semibold">
                  {starting ? <Loader2 size={16} className="animate-spin" /> : <Film size={16} />} Lancer le rendu du film
                </button>
                <p className="text-white/30 text-xs">Le rendu continue en arrière-plan, même si tu quittes la page.</p>
              </div>
            )}
          </div>

          {/* ── Films ── */}
          <div className="space-y-4 min-w-0">
            <h2 className="text-white font-semibold flex items-center gap-2"><Film size={15} className="text-fuchsia-300" /> Films de « {book?.title} »</h2>
            {jobs.some(j => j.status === "done") && (
              <section className="bg-white/[0.03] border border-fuchsia-500/20 rounded-2xl p-4 space-y-3" aria-label="Film du livre entier">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-white font-medium text-sm">Film du livre entier</p>
                    <p className="text-white/40 text-xs">Les chapitres terminés au format {format}, dans l&apos;ordre, chacun annoncé par son titre.</p>
                  </div>
                  <button onClick={assembleBook} disabled={bookFilm.state === "building"}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium bg-fuchsia-500/20 border border-fuchsia-500/30 hover:bg-fuchsia-500/30 disabled:opacity-50 text-fuchsia-100">
                    {bookFilm.state === "building" ? <><Loader2 size={13} className="animate-spin" /> Assemblage…</> : <><Clapperboard size={13} /> {bookFilm.state === "ready" ? "Réassembler" : "Assembler le film"}</>}
                  </button>
                </div>
                {bookFilm.msg && <p className={`text-xs ${bookFilm.state === "error" ? "text-red-300" : "text-white/50"}`}>{bookFilm.msg}</p>}
                {bookFilm.state === "ready" && book && (
                  <>
                    <video src={`/api/animate/book?bookId=${book.id}&format=${encodeURIComponent(format)}&t=${bookFilm.stamp}`} controls className="w-full rounded-xl bg-black" />
                    <a href={`/api/animate/book?bookId=${book.id}&format=${encodeURIComponent(format)}&download=1`} className="inline-flex items-center gap-1.5 text-xs text-fuchsia-200 hover:underline"><Download size={12} /> Télécharger le film du livre</a>
                  </>
                )}
              </section>
            )}
            {!jobs.length && <p className="text-white/30 text-sm">Aucun film pour ce livre.</p>}
            {jobs.map(j => {
              const running = j.status === "queued" || j.status === "running";
              return (
                <article key={j.id} className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-white font-medium text-sm truncate">{j.chapterIndex + 1}. {j.chapterTitle}</p>
                      <p className="text-white/35 text-xs">{j.format} · {j.total} scènes · {new Date(j.createdAt).toLocaleString("fr-FR")}</p>
                      {!!j.fallbackImages?.length && (
                        <p className="text-amber-300/80 text-xs">{j.fallbackImages.length} scène(s) avec un fond d&apos;ambiance : le générateur d&apos;images en ligne ne répondait pas.</p>
                      )}
                    </div>
                    <div className="flex gap-1 shrink-0">
                      {(j.status === "error" || j.status === "cancelled") && (
                        <button onClick={() => act(j, "POST")} className="p-1.5 hover:bg-white/10 rounded-lg" title="Relancer" aria-label="Relancer le rendu"><RotateCcw size={14} className="text-white/50" /></button>
                      )}
                      {j.status === "done" && (
                        <a href={`/api/animate/jobs/${j.id}/video?download=1`} className="p-1.5 hover:bg-white/10 rounded-lg" title="Télécharger" aria-label="Télécharger la vidéo"><Download size={14} className="text-white/50" /></a>
                      )}
                      <button onClick={() => act(j, "DELETE")} className="p-1.5 hover:bg-red-500/10 rounded-lg"
                        title={running ? "Annuler" : "Supprimer"} aria-label={running ? "Annuler le rendu" : "Supprimer la vidéo"}>
                        <Trash2 size={14} className="text-white/40" />
                      </button>
                    </div>
                  </div>
                  {j.status === "done" ? (
                    <video src={`/api/animate/jobs/${j.id}/video`} controls className={`w-full rounded-xl bg-black ${j.format === "9:16" ? "max-h-[70vh] object-contain" : ""}`} />
                  ) : (
                    <>
                      <div className="h-2 rounded-full bg-white/10 overflow-hidden" role="progressbar" aria-label="Avancement du rendu" aria-valuemin={0} aria-valuemax={j.total} aria-valuenow={j.done}>
                        <div className="h-full bg-gradient-to-r from-fuchsia-500 to-violet-500 transition-all" style={{ width: `${Math.round((j.done / Math.max(1, j.total)) * 100)}%` }} />
                      </div>
                      <p className={`text-xs flex items-center gap-2 ${j.status === "error" ? "text-red-300" : "text-white/50"}`}>
                        {j.status === "running" && <Loader2 size={11} className="animate-spin" />}
                        {j.status === "error" ? j.error : `${j.step} (${j.done}/${j.total})`}
                      </p>
                      {j.done > 0 && (
                        <div className="flex gap-2 overflow-x-auto pb-1">
                          {Array.from({ length: j.done }, (_, i) => (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img key={i} src={`/api/animate/jobs/${j.id}/scene/${i}`} alt={`Scène ${i + 1}`} className="h-16 rounded-lg border border-white/10 shrink-0" />
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
