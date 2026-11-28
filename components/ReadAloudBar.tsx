"use client";
// Barre « Écouter » de la liseuse : VoiceStudio en direct (paragraphe par paragraphe, surligné), voix du navigateur,
// ou MP3 du chapitre déjà généré par la file d'arrière-plan.
import { useEffect, useRef, useState } from "react";
import { Play, Pause, Square, Loader2, X } from "lucide-react";
import type { useReadAloud } from "@/lib/useReadAloud";
import type { PronRule } from "@/lib/pronunciation";
import {
  fetchStudioVoices, fetchJobs, queueChapterJob, jobForChapter, jobAudioUrl, isActiveJob, JOB_POLL_MS,
  type StudioVoice, type BgJob,
} from "@/lib/voiceClient";

type Reader = ReturnType<typeof useReadAloud>;
const VOICE_KEY = "bookautomator_reader_voice"; // dernière voix VoiceStudio choisie dans la liseuse
const PAUSE_KEY = "bookautomator_reader_pause";
const AUTONEXT_KEY = "bookautomator_reader_autonext";
const PAUSES = [[0, "aucune"], [400, "courte"], [800, "moyenne"], [1500, "longue"]] as const;

function savedVoice(): string {
  try { return localStorage.getItem(VOICE_KEY) || ""; } catch { return ""; }
}
function savedPref(key: string, fallback: string): string {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function savePref(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* préférence non mémorisée */ }
}
type Engine = "browser" | "voicestudio";

interface Props {
  reader: Reader;
  voices: SpeechSynthesisVoice[];
  paragraphs: string[];
  lang: string;
  book: { id: string; title: string };
  chapter: { title: string; content: string };
  chapterIdx: number;
  onClose: () => void;
  /** Chapitre suivant : son début est préparé pendant la fin de celui-ci, et la lecture peut enchaîner. */
  nextParagraphs?: string[];
  onNextChapter?: () => void;
  /** Ouvre un autre chapitre sans arrêter la lecture (reprise là où on s'était arrêté). */
  onJumpToChapter?: (index: number) => void;
}

type ReadingPos = { chapter: number; para: number };
const posKey = (bookId: string) => `bookautomator_reader_pos_${bookId}`;
function savedPos(bookId: string): ReadingPos | null {
  try {
    const p = JSON.parse(localStorage.getItem(posKey(bookId)) || "null");
    return p && Number.isInteger(p.chapter) && Number.isInteger(p.para) ? p : null;
  } catch { return null; }
}

export default function ReadAloudBar({ reader, voices, paragraphs, lang, book, chapter, chapterIdx, onClose, nextParagraphs, onNextChapter, onJumpToChapter }: Props) {
  const [resumePos] = useState<ReadingPos | null>(() => savedPos(book.id)); // lu une fois, à l'ouverture de la barre
  const resumeAt = useRef<number | null>(null); // paragraphe de départ quand on rouvre un autre chapitre pour reprendre
  // Position de lecture mémorisée à chaque paragraphe lu.
  useEffect(() => {
    if (reader.status === "idle" || reader.index < 0) return;
    try { localStorage.setItem(posKey(book.id), JSON.stringify({ chapter: chapterIdx, para: reader.index })); } catch { /* non mémorisé */ }
  }, [reader.status, reader.index, chapterIdx, book.id]);
  const [pauseMs, setPauseMs] = useState(() => Number(savedPref(PAUSE_KEY, "400")) || 0);
  const [autoNext, setAutoNext] = useState(() => savedPref(AUTONEXT_KEY, "1") === "1");
  const [rules, setRules] = useState<PronRule[]>([]);
  const [showPron, setShowPron] = useState(false);
  const [draft, setDraft] = useState<PronRule[]>([]);
  const [pronMsg, setPronMsg] = useState("");
  const continueNext = useRef(false); // fin de chapitre atteinte : relancer la lecture sur le suivant
  const [engine, setEngine] = useState<Engine>("voicestudio");
  const [rate, setRate] = useState(1);
  const [voiceName, setVoiceName] = useState("");
  const [studioVoices, setStudioVoices] = useState<StudioVoice[] | null>(null);
  const [studioVoice, setStudioVoice] = useState("");
  const [studioError, setStudioError] = useState("");
  const [jobs, setJobs] = useState<BgJob[]>([]);
  const [msg, setMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const base = lang.split("-")[0];
  const langVoices = voices.filter(v => v.lang.startsWith(base));
  const job = jobForChapter(jobs, book.id, chapterIdx, chapter.title);
  const jobActive = job ? isActiveJob(job) : false;

  // VoiceStudio : voix + tâches de ce livre, chargées seulement si on choisit ce moteur.
  useEffect(() => {
    if (engine !== "voicestudio" || studioVoices) return;
    fetchStudioVoices()
      .then(list => {
        setStudioVoices(list);
        // Dernière voix choisie, sinon une voix prête (rapide), sinon la première.
        const saved = savedVoice();
        setStudioVoice(list.find(v => v.id === saved)?.id || list.find(v => !v.custom)?.id || list[0]?.id || "");
      })
      .catch(e => { setStudioVoices([]); setStudioError(e instanceof Error ? e.message : "VoiceStudio injoignable"); });
  }, [engine, studioVoices]);

  useEffect(() => {
    if (engine !== "voicestudio") return;
    const load = () => fetchJobs(book.id).then(setJobs).catch(e => setMsg(e instanceof Error ? e.message : "Liste des tâches indisponible"));
    load();
    if (!jobActive) return;
    const id = setInterval(load, JOB_POLL_MS);
    return () => clearInterval(id);
  }, [engine, book.id, jobActive]);

  useEffect(() => { if (audioRef.current) audioRef.current.playbackRate = rate; }, [rate, job?.id]);

  // Dictionnaire de prononciation (partagé avec la voix off et le livre animé, côté serveur).
  useEffect(() => {
    fetch("/api/pronunciations", { cache: "no-store" }).then(r => r.json())
      .then(d => { if (d.ok) setRules(d.rules); }).catch(() => {});
  }, []);

  const chain = autoNext && onNextChapter && nextParagraphs?.length;
  const start = (from = 0, r = rate, name = voiceName) =>
    reader.speak(paragraphs, {
      lang, voiceName: name, rate: r, startAt: from, studioVoice: engine === "voicestudio" ? studioVoice : undefined,
      pauseMs, rules, next: chain ? nextParagraphs : undefined,
      onFinish: chain ? () => { continueNext.current = true; onNextChapter!(); } : undefined,
    });

  // Chapitre suivant affiché après une fin de lecture : on enchaîne (son début est déjà prêt).
  useEffect(() => {
    if (resumeAt.current !== null) { const p = resumeAt.current; resumeAt.current = null; start(p); return; }
    if (!continueNext.current) return;
    continueNext.current = false;
    start(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- relance seulement quand le chapitre change
  }, [chapterIdx]);

  const savePron = async () => {
    setPronMsg("");
    try {
      const res = await fetch("/api/pronunciations", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rules: draft }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ok) throw new Error(d.error || `HTTP ${res.status}`);
      setRules(d.rules);
      setDraft(d.rules);
      setPronMsg(`✓ ${d.rules.length} mot(s) enregistré(s), pour toutes les voix.`);
    } catch (e) { setPronMsg(e instanceof Error ? e.message : "Enregistrement impossible"); }
  };

  // Changer la vitesse ou la voix en pleine lecture : on reprend au paragraphe en cours.
  const restartIfPlaying = (r: number, name: string) => {
    if (reader.status !== "idle") start(Math.max(0, reader.index), r, name);
  };

  const switchEngine = (e: Engine) => { reader.stop(); setEngine(e); };

  const queue = async () => {
    if (!studioVoice) return;
    setSubmitting(true);
    setMsg("");
    try {
      await queueChapterJob({
        bookId: book.id, bookTitle: book.title, chapterIndex: chapterIdx, chapterTitle: chapter.title,
        text: chapter.content, voice: studioVoice, speed: 1, language: base,
      });
      setMsg("✓ Chapitre ajouté à la file. Tu peux continuer à lire ou quitter la page.");
      setJobs(await fetchJobs(book.id));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Ajout impossible");
    } finally {
      setSubmitting(false);
    }
  };

  const playing = reader.status === "playing";
  const controls = (
    <>
      <button onClick={() => (playing ? reader.pause() : reader.status === "paused" ? reader.resume() : start())}
        disabled={!paragraphs.length || (engine === "voicestudio" && !studioVoice)}
        className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-500 hover:bg-purple-600 disabled:opacity-40 text-white rounded-lg font-medium">
        {playing ? <><Pause size={12} /> Pause</> : <><Play size={12} /> {reader.status === "paused" ? "Reprendre" : "Écouter"}</>}
      </button>
      <button onClick={reader.stop} disabled={reader.status === "idle"} aria-label="Arrêter la lecture"
        className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 disabled:opacity-30 text-white/60 rounded-lg">
        <Square size={11} /> Stop
      </button>
      {reader.status === "idle" && resumePos && resumePos.para > 0 && (resumePos.chapter === chapterIdx ? resumePos.para < paragraphs.length : !!onJumpToChapter) && (
        <button onClick={() => {
          if (resumePos.chapter === chapterIdx) start(resumePos.para);
          else { resumeAt.current = resumePos.para; onJumpToChapter!(resumePos.chapter); }
        }} disabled={engine === "voicestudio" && !studioVoice}
          className="px-3 py-1.5 bg-white/5 hover:bg-white/10 disabled:opacity-30 text-purple-200 rounded-lg">
          Reprendre {resumePos.chapter === chapterIdx ? "" : `au chapitre ${resumePos.chapter + 1}, `}au paragraphe {resumePos.para + 1}
        </button>
      )}
      {reader.status !== "idle" && <span className="text-white/35">Paragraphe {reader.index + 1}/{reader.total}</span>}
      {reader.buffering && reader.status === "playing" && (
        <span className="text-white/45 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> VoiceStudio prépare le paragraphe…</span>
      )}
    </>
  );

  const field = "bg-[#111] border border-white/10 rounded-lg px-2 py-1.5 text-white text-xs focus:outline-none focus:border-purple-500/50";

  return (
    <div className="px-6 py-3 border-b border-white/5 bg-purple-500/[0.04] flex flex-wrap items-center gap-3 text-xs shrink-0" role="region" aria-label="Lecture à voix haute">
      <div className="flex rounded-lg overflow-hidden border border-white/10" role="radiogroup" aria-label="Moteur de voix">
        {([["browser", "Voix du navigateur"], ["voicestudio", "VoiceStudio"]] as const).map(([id, label]) => (
          <button key={id} role="radio" aria-checked={engine === id} onClick={() => switchEngine(id)}
            className={`px-3 py-1.5 ${engine === id ? "bg-purple-500/30 text-purple-200" : "text-white/40 hover:text-white"}`}>{label}</button>
        ))}
      </div>

      {engine === "browser" ? (
        <>
          <select value={voiceName} onChange={e => { setVoiceName(e.target.value); restartIfPlaying(rate, e.target.value); }} className={field} aria-label="Voix">
            <option value="">Voix automatique</option>
            {(langVoices.length ? langVoices : voices).map(v => <option key={v.name} value={v.name}>{v.name}</option>)}
          </select>
          {controls}
          {!voices.length && <span className="text-amber-300/70">Aucune voix installée dans ce navigateur.</span>}
        </>
      ) : studioVoices === null ? (
        <span className="text-white/40 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Connexion à VoiceStudio…</span>
      ) : !studioVoices.length ? (
        <span className="text-amber-300/80">{studioError || "Aucune voix VoiceStudio"} — utilise la voix du navigateur.</span>
      ) : (
        <>
          <select value={studioVoice} aria-label="Voix VoiceStudio" className={field}
            onChange={e => {
              setStudioVoice(e.target.value);
              reader.stop();
              try { localStorage.setItem(VOICE_KEY, e.target.value); } catch { /* préférence non mémorisée */ }
            }}>
            {studioVoices.map(v => <option key={v.id} value={v.id}>{v.custom ? `★ ${v.name}` : v.name}</option>)}
          </select>
          {controls}
          {studioVoices.find(v => v.id === studioVoice)?.custom && (
            <span className="text-white/35">Voix perso : lue via le GPU gratuit Hugging Face (ta voix de référence y est envoyée).</span>
          )}
          {job?.status === "done" ? (
            <audio ref={audioRef} src={jobAudioUrl(job.id)} controls className="h-8 min-w-64" aria-label="MP3 du chapitre"
              onPlay={reader.stop} onLoadedMetadata={e => { e.currentTarget.playbackRate = rate; }} />
          ) : jobActive && job ? (
            <span className="text-white/50 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> MP3 du chapitre en préparation… {job.percent}%</span>
          ) : (
            <button onClick={queue} disabled={submitting || !studioVoice || chapter.content.trim().split(/\s+/).length < 3}
              className="px-3 py-1.5 bg-emerald-500/20 border border-emerald-500/30 hover:bg-emerald-500/30 disabled:opacity-40 text-emerald-300 rounded-lg">
              {submitting ? "Ajout…" : "Générer le MP3 du chapitre"}
            </button>
          )}
        </>
      )}

      <label className="flex items-center gap-2 text-white/50 ml-auto">
        Vitesse {rate.toFixed(1)}x
        <input type="range" min="0.5" max="2" step="0.1" value={rate} aria-label="Vitesse de lecture"
          onChange={e => { const r = Number(e.target.value); setRate(r); if (engine === "browser") restartIfPlaying(r, voiceName); else reader.setStudioRate(r); }}
          className="w-24 accent-purple-500" />
      </label>
      <label className="flex items-center gap-1.5 text-white/50">
        Pause entre paragraphes
        <select value={pauseMs} onChange={e => { const v = Number(e.target.value); setPauseMs(v); savePref(PAUSE_KEY, String(v)); }} className={field} aria-label="Pause entre paragraphes">
          {PAUSES.map(([ms, label]) => <option key={ms} value={ms}>{label}</option>)}
        </select>
      </label>
      {onNextChapter && nextParagraphs?.length ? (
        <label className="flex items-center gap-1.5 text-white/50 cursor-pointer">
          <input type="checkbox" checked={autoNext} onChange={e => { setAutoNext(e.target.checked); savePref(AUTONEXT_KEY, e.target.checked ? "1" : "0"); }} className="accent-purple-500" />
          Enchaîner le chapitre suivant
        </label>
      ) : null}
      <button onClick={() => { setDraft(rules.length ? rules : [{ from: "", to: "" }]); setPronMsg(""); setShowPron(v => !v); }} aria-expanded={showPron}
        className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-white/60" title="Corriger la façon dont les voix lisent un mot ou un nom">
        Prononciation{rules.length ? ` (${rules.length})` : ""}
      </button>
      <button onClick={() => { reader.stop(); onClose(); }} className="p-1 hover:bg-white/10 rounded" aria-label="Fermer la lecture à voix haute">
        <X size={13} className="text-white/40" />
      </button>
      {showPron && (
        <div className="w-full p-3 rounded-xl border border-white/10 bg-black/20 space-y-2" role="group" aria-label="Dictionnaire de prononciation">
          <p className="text-white/45">Écris le mot tel qu&apos;il est dans le livre, puis comme il doit se dire (ex. « Ndèye » → « N-dèye »). Vaut pour toutes les voix, la voix off et le livre animé.</p>
          {draft.map((r, i) => (
            <div key={i} className="flex items-center gap-2">
              <input value={r.from} onChange={e => setDraft(d => d.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))}
                placeholder="Mot écrit" aria-label={`Mot écrit ${i + 1}`} className={`${field} flex-1`} />
              <span className="text-white/30">→</span>
              <input value={r.to} onChange={e => setDraft(d => d.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))}
                placeholder="Se prononce" aria-label={`Prononciation ${i + 1}`} className={`${field} flex-1`} />
              <button onClick={() => setDraft(d => d.filter((_, j) => j !== i))} aria-label={`Retirer le mot ${i + 1}`} className="p-1 text-white/30 hover:text-red-300"><X size={12} /></button>
            </div>
          ))}
          <div className="flex items-center gap-2">
            <button onClick={() => setDraft(d => [...d, { from: "", to: "" }])} className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-white/60">+ Ajouter un mot</button>
            <button onClick={savePron} className="px-3 py-1 rounded-lg bg-purple-500 hover:bg-purple-600 text-white font-medium">Enregistrer</button>
            {pronMsg && <span className={pronMsg.startsWith("✓") ? "text-emerald-400" : "text-red-300"}>{pronMsg}</span>}
          </div>
        </div>
      )}
      {reader.error && <p className="w-full text-red-300">{reader.error}</p>}
      {msg && <p className={`w-full ${msg.startsWith("✓") ? "text-emerald-400" : "text-red-300"}`}>{msg}</p>}
    </div>
  );
}
