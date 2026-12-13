"use client";
import { useState, useEffect, useRef } from "react";
import { Headphones, Play, Pause, Square, Download, ChevronLeft, ChevronRight, Volume2, Globe, Mic, Loader2, Upload, Sparkles } from "lucide-react";
import { chunkText } from "@/lib/tts";
import { useBrowserVoices, useReadAloud, splitParagraphs } from "@/lib/useReadAloud";
import { fetchStudioVoices, fetchJobs, queueChapterJob, jobAudioUrl, isActiveJob, JOB_POLL_MS, STATUS_LABEL, type StudioVoice, type BgJob } from "@/lib/voiceClient";
import { useBooks } from "@/lib/useBooks";

const LANG_OPTIONS = [
  { code: "fr-FR", label: "Français (France)" },
  { code: "fr-CA", label: "Français (Canada)" },
  { code: "en-US", label: "English (US)" },
  { code: "en-GB", label: "English (UK)" },
  { code: "es-ES", label: "Español" },
  { code: "de-DE", label: "Deutsch" },
  { code: "pt-BR", label: "Português" },
  { code: "it-IT", label: "Italiano" },
  { code: "ar-SA", label: "العربية" },
];

type Engine = "voicestudio" | "browser";
const BUSY_RETRY_MS = 10_000;

export default function AudiobookPage() {
  const books = useBooks();
  const [selectedId, setSelectedId] = useState("");
  const [chapterIdx, setChapterIdx] = useState(0);
  const [lang, setLang] = useState("fr-FR");
  const [rate, setRate] = useState(1);
  const [engine, setEngine] = useState<Engine>("voicestudio");

  // ── Voix du navigateur (secours, sans installation) ──
  const voices = useBrowserVoices();
  const reader = useReadAloud(voices);
  const playing = reader.status === "playing";
  const [selectedVoice, setSelectedVoice] = useState("");
  const [pitch, setPitch] = useState(1);

  // ── VoiceStudio (voix réalistes et voix perso, en local) ──
  const [studioVoices, setStudioVoices] = useState<StudioVoice[]>([]);
  const [studioVoice, setStudioVoice] = useState("");
  const [studioError, setStudioError] = useState("");
  const [clips, setClips] = useState<string[]>([]);
  const [playIdx, setPlayIdx] = useState(0);
  const [gen, setGen] = useState({ running: false, done: 0, total: 0 });
  const blobsRef = useRef<Blob[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const clipUrlsRef = useRef<string[]>([]); // URLs des morceaux, libérées au changement et en quittant la page
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // ── Voix off en arrière-plan (file serveur, survit au rechargement) ──
  const [jobs, setJobs] = useState<BgJob[]>([]);
  const [jobMsg, setJobMsg] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const hasActiveJobs = jobs.some(isActiveJob);

  // ── Ajouter ma voix ──
  const [cloneName, setCloneName] = useState("");
  const [cloneFile, setCloneFile] = useState<File | null>(null);
  const [cloneText, setCloneText] = useState("");
  const [cloneConsent, setCloneConsent] = useState(false);
  const [cloning, setCloning] = useState(false);
  const [cloneMsg, setCloneMsg] = useState("");

  const loadStudioVoices = async (selectId?: string) => {
    try {
      const list = await fetchStudioVoices();
      setStudioVoices(list);
      setStudioError("");
      setStudioVoice(prev => selectId || prev || list[0]?.id || "");
    } catch (e) {
      setStudioError(e instanceof Error ? e.message : "VoiceStudio injoignable");
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture initiale après montage (localStorage, URL ou serveur local, absents au rendu serveur)
    loadStudioVoices();
    loadJobs();
    return () => { abortRef.current?.abort(); clipUrlsRef.current.forEach(url => URL.revokeObjectURL(url)); };
  }, []);

  // Suivi des tâches : toutes les 5 s tant qu'une tâche est en file ou en cours.
  useEffect(() => {
    if (!hasActiveJobs) return;
    const id = setInterval(loadJobs, JOB_POLL_MS);
    return () => clearInterval(id);
  }, [hasActiveJobs]);

  // Quand un nouveau morceau arrive alors que la lecture attendait, on enchaîne.
  useEffect(() => {
    const audio = audioRef.current;
    if (audio && audio.ended && playIdx < clips.length - 1) setPlayIdx(i => i + 1);
  }, [clips.length, playIdx]);

  const book = books.find(b => b.id === selectedId);
  const chapter = book?.chapters[chapterIdx];
  const langVoices = voices.filter(v => v.lang.startsWith(lang.split("-")[0]));
  const otherVoices = voices.filter(v => !v.lang.startsWith(lang.split("-")[0])).slice(0, 8);
  const wordCount = chapter?.content.split(/\s+/).filter(Boolean).length || 0;

  // ── Navigateur ──
  const stopBrowser = reader.stop;
  const progress = reader.progress;

  const speakBrowser = () => {
    if (!chapter?.content) return;
    if (reader.status === "paused") return reader.resume();
    reader.speak(splitParagraphs(chapter.content), { lang, voiceName: selectedVoice, rate, pitch });
  };

  const pauseResume = () => (playing ? reader.pause() : reader.resume());

  // ── VoiceStudio ──
  const resetStudio = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    clipUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    clipUrlsRef.current = [];
    blobsRef.current = [];
    setClips([]);
    setPlayIdx(0);
    setGen({ running: false, done: 0, total: 0 });
  };

  const stopAll = () => { stopBrowser(); resetStudio(); };

  /** Génère la voix off morceau par morceau ; la lecture commence dès le premier. */
  const generateVoiceOver = async () => {
    if (!chapter?.content || !studioVoice) return;
    resetStudio();
    // Morceaux courts : sur CPU, ~1 min de calcul par 100 caractères ; la lecture enchaîne plus vite.
    const parts = chunkText(chapter.content, 600, 250);
    const controller = new AbortController();
    abortRef.current = controller;
    setGen({ running: true, done: 0, total: parts.length });
    setStudioError("");
    for (let i = 0; i < parts.length; i++) {
      try {
        const res = await fetch("/api/voice", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: parts[i], voice: studioVoice, speed: rate, language: lang.split("-")[0] }),
          signal: controller.signal,
        });
        if (res.status === 429) {
          // VoiceStudio occupé (une synthèse à la fois, ex. file en arrière-plan) : on attend puis on refait ce morceau.
          setStudioError("VoiceStudio est occupé (génération en arrière-plan ?) : nouvel essai dans 10 s…");
          await new Promise(r => setTimeout(r, BUSY_RETRY_MS));
          if (controller.signal.aborted) return;
          i--;
          continue;
        }
        setStudioError("");
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        const blob = await res.blob();
        blobsRef.current.push(blob);
        const url = URL.createObjectURL(blob);
        clipUrlsRef.current.push(url);
        setClips(prev => [...prev, url]);
        setGen(g => ({ ...g, done: i + 1 }));
      } catch (e) {
        if (controller.signal.aborted) return;
        setStudioError(`Morceau ${i + 1}/${parts.length} : ${e instanceof Error ? e.message : "erreur"}`);
        break;
      }
    }
    setGen(g => ({ ...g, running: false }));
  };

  const downloadMp3 = () => {
    if (!blobsRef.current.length || !book || !chapter) return;
    const url = URL.createObjectURL(new Blob(blobsRef.current, { type: "audio/mpeg" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${book.title} - ${chapterIdx + 1}. ${chapter.title}.mp3`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); // révoquée trop tôt, certains navigateurs annulent le téléchargement
  };

  async function loadJobs() {
    try {
      setJobs(await fetchJobs());
    } catch (e) {
      setJobMsg(e instanceof Error ? e.message : "Liste des tâches indisponible");
    }
  }

  /** Envoie les chapitres à la file serveur ; la génération continue même si on quitte la page. */
  const queueChapters = async (indexes: number[]) => {
    if (!book || !studioVoice) return;
    setSubmitting(true);
    setJobMsg("");
    const errors: string[] = [];
    let queued = 0;
    for (const i of indexes) {
      const c = book.chapters[i];
      if (!c || c.content.trim().split(/\s+/).length < 3) continue;
      try {
        await queueChapterJob({
          bookId: book.id, bookTitle: book.title, chapterIndex: i, chapterTitle: c.title,
          text: c.content, voice: studioVoice, speed: rate, language: lang.split("-")[0],
        });
        queued++;
      } catch (e) {
        errors.push(`Chapitre ${i + 1} : ${e instanceof Error ? e.message : "erreur"}`);
      }
    }
    setSubmitting(false);
    setJobMsg([queued ? `✓ ${queued} chapitre(s) ajouté(s) à la file. Tu peux quitter la page.` : "", ...errors].filter(Boolean).join(" · "));
    await loadJobs();
  };

  const jobAction = async (id: string, method: "DELETE" | "POST", confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    const res = await fetch(`/api/voice/jobs/${encodeURIComponent(id)}`, { method });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) setJobMsg(data.error || `HTTP ${res.status}`);
    await loadJobs();
  };

  const submitClone = async () => {
    if (!cloneFile || !cloneName.trim() || !cloneConsent) return;
    setCloning(true);
    setCloneMsg("");
    const form = new FormData();
    form.set("name", cloneName.trim());
    form.set("ref_audio", cloneFile);
    form.set("ref_text", cloneText);
    form.set("consent", "yes");
    try {
      const res = await fetch("/api/voice/clone", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setCloneMsg(`✓ Voix « ${data.name} » ajoutée et sélectionnée.`);
      setCloneName(""); setCloneFile(null); setCloneText(""); setCloneConsent(false);
      await loadStudioVoices(data.id);
    } catch (e) {
      setCloneMsg(e instanceof Error ? e.message : "Ajout impossible");
    } finally {
      setCloning(false);
    }
  };

  const exportScript = () => {
    if (!book) return;
    const text = book.chapters.map(c => `=== ${c.title} ===\n\n${c.content}`).join("\n\n\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `${book.title}-audiobook-script.txt`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const card = "bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6 space-y-4";
  const field = "w-full bg-[#111] border border-white/10 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500/50";
  const myVoices = studioVoices.filter(v => v.custom);
  const genericVoices = studioVoices.filter(v => !v.custom);

  return (
    <div className="p-4 md:p-8 min-h-screen">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-600 flex items-center justify-center">
            <Headphones size={20} className="text-white" />
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-white">Audiobook Studio</h1>
        </div>
        <p className="text-white/50">Voix off réalistes avec VoiceStudio · Ta propre voix · Export MP3</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-8">
        <div className="space-y-5">
          <div className={card}>
            <h2 className="text-white font-semibold">Livre & Chapitre</h2>
            <select value={selectedId} onChange={e => { setSelectedId(e.target.value); setChapterIdx(0); stopAll(); }} className={field} aria-label="Livre">
              <option value="">Choisir un livre...</option>
              {books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
            </select>
            {book && book.chapters.length > 0 && (
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {book.chapters.map((c, i) => (
                  <button key={i} aria-pressed={i === chapterIdx} onClick={() => { setChapterIdx(i); stopAll(); }}
                    className={`w-full text-left px-3 py-2 rounded-xl text-sm transition-all border ${i === chapterIdx ? "bg-emerald-500/20 border-emerald-500/30 text-emerald-300" : "border-white/5 text-white/50 hover:border-white/10 hover:text-white"}`}>
                    <span className="text-white/30 mr-2">{i + 1}.</span>{c.title}
                    {c.content.length < 50 && <span className="text-white/25 text-xs ml-2">(vide)</span>}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className={card}>
            <h2 className="text-white font-semibold flex items-center gap-2"><Volume2 size={15} /> Voix</h2>

            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Moteur de voix">
              {([["voicestudio", "VoiceStudio (réaliste)"], ["browser", "Voix du navigateur"]] as const).map(([id, label]) => (
                <button key={id} role="radio" aria-checked={engine === id} onClick={() => { setEngine(id); stopAll(); }}
                  className={`py-2 px-3 rounded-xl text-xs border transition-all ${engine === id ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-300 font-medium" : "border-white/[0.06] text-white/40 hover:text-white"}`}>
                  {label}
                </button>
              ))}
            </div>

            <div>
              <label htmlFor="lang" className="text-white/60 text-xs mb-1.5 flex items-center gap-1"><Globe size={11} /> Langue de lecture</label>
              <select id="lang" value={lang} onChange={e => { setLang(e.target.value); setSelectedVoice(""); stopAll(); }} className={field}>
                {LANG_OPTIONS.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
            </div>

            {engine === "voicestudio" ? (
              <div>
                <label htmlFor="studio-voice" className="text-white/60 text-xs mb-1.5 block">Voix VoiceStudio</label>
                {studioError && !studioVoices.length ? (
                  <div className="text-amber-300/80 text-xs p-3 bg-amber-500/8 border border-amber-500/15 rounded-lg space-y-2">
                    <p>{studioError}</p>
                    <button onClick={() => loadStudioVoices()} className="underline">Réessayer</button>
                  </div>
                ) : (
                  <select id="studio-voice" value={studioVoice} onChange={e => setStudioVoice(e.target.value)} className={field}>
                    {myVoices.length > 0 && (
                      <optgroup label="Mes voix">
                        {myVoices.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                      </optgroup>
                    )}
                    <optgroup label="Voix génériques">
                      {genericVoices.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </optgroup>
                  </select>
                )}
              </div>
            ) : (
              <>
                {langVoices.length === 0 && (
                  <p className="text-amber-400/70 text-xs p-2 bg-amber-500/8 border border-amber-500/15 rounded-lg">
                    Aucune voix {LANG_OPTIONS.find(l2 => l2.code === lang)?.label} installée sur ce navigateur — la voix par défaut sera utilisée.
                  </p>
                )}
                <select value={selectedVoice} onChange={e => setSelectedVoice(e.target.value)} className={field} aria-label="Voix du navigateur">
                  <option value="">Voix automatique</option>
                  {langVoices.length > 0 && <optgroup label="Voix de la langue">{langVoices.map(v => <option key={v.name} value={v.name}>{v.name}</option>)}</optgroup>}
                  {otherVoices.length > 0 && <optgroup label="Autres voix">{otherVoices.map(v => <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>)}</optgroup>}
                </select>
                <div>
                  <label className="text-white/60 text-xs mb-1.5 block">Hauteur : {pitch}</label>
                  <input type="range" min="0.5" max="2" step="0.1" value={pitch} onChange={e => setPitch(Number(e.target.value))} className="w-full accent-emerald-500" aria-label="Hauteur de la voix" />
                </div>
              </>
            )}

            <div>
              <label className="text-white/60 text-xs mb-1.5 block">Vitesse : {rate}x</label>
              <input type="range" min="0.5" max="2" step="0.1" value={rate} onChange={e => setRate(Number(e.target.value))} className="w-full accent-emerald-500" aria-label="Vitesse de lecture" />
            </div>
          </div>

          {engine === "voicestudio" && (
            <div className={card}>
              <h2 className="text-white font-semibold flex items-center gap-2"><Mic size={15} /> Ajouter ma voix</h2>
              <p className="text-white/40 text-xs">Un enregistrement clair de 10 à 30 secondes suffit. Le clonage reste sur ta machine (VoiceStudio).</p>
              <input value={cloneName} onChange={e => setCloneName(e.target.value)} placeholder="Nom de la voix (ex : Ma voix narrateur)" className={field} aria-label="Nom de la voix" />
              <label className="flex items-center gap-2 px-4 py-2.5 border border-dashed border-white/15 rounded-xl text-white/50 text-sm cursor-pointer hover:border-emerald-500/40">
                <Upload size={14} />
                <span className="truncate">{cloneFile ? cloneFile.name : "Choisir un enregistrement audio (wav, mp3, m4a…)"}</span>
                <input type="file" accept="audio/*" className="sr-only" onChange={e => setCloneFile(e.target.files?.[0] || null)} />
              </label>
              <textarea value={cloneText} onChange={e => setCloneText(e.target.value)} rows={2} aria-label="Transcription de l'enregistrement"
                placeholder="Optionnel : ce qui est dit dans l'enregistrement (améliore la ressemblance)" className={`${field} resize-none`} />
              <label className="flex items-start gap-2 text-white/60 text-xs cursor-pointer">
                <input type="checkbox" checked={cloneConsent} onChange={e => setCloneConsent(e.target.checked)} className="accent-emerald-500 mt-0.5" />
                C&apos;est ma voix, ou j&apos;ai l&apos;accord explicite de la personne enregistrée.
              </label>
              <button onClick={submitClone} disabled={cloning || !cloneFile || !cloneName.trim() || !cloneConsent}
                className="w-full flex items-center justify-center gap-2 py-2.5 bg-emerald-500/20 border border-emerald-500/30 hover:bg-emerald-500/30 disabled:opacity-40 text-emerald-300 rounded-xl text-sm">
                {cloning ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {cloning ? "Création de la voix…" : "Créer ma voix"}
              </button>
              {cloneMsg && <p className={`text-xs ${cloneMsg.startsWith("✓") ? "text-emerald-400" : "text-red-300"}`}>{cloneMsg}</p>}
            </div>
          )}

          <button onClick={exportScript} disabled={!book}
            className="w-full flex items-center justify-center gap-2 py-3 bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-40 text-white/60 rounded-xl text-sm">
            <Download size={14} /> Exporter le script texte (.txt)
          </button>
        </div>

        <div className="space-y-5">
          {chapter ? (
            <>
              <div className={card}>
                <div>
                  <h3 className="text-white font-semibold mb-1">{chapter.title}</h3>
                  <p className="text-white/40 text-xs">{wordCount} mots · ~{Math.max(1, Math.round(wordCount / (rate * 150)))} min d&apos;écoute</p>
                </div>

                {engine === "voicestudio" ? (
                  <div className="space-y-3">
                    <div className="flex gap-2">
                      <button onClick={generateVoiceOver} disabled={gen.running || !studioVoice || wordCount < 3}
                        className="flex-1 flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 disabled:opacity-40 text-white rounded-xl text-sm font-medium">
                        {gen.running ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                        {gen.running ? `Génération ${gen.done}/${gen.total}…` : clips.length ? "Régénérer la voix off" : "Générer la voix off"}
                      </button>
                      {(gen.running || clips.length > 0) && (
                        <button onClick={resetStudio} className="px-4 bg-white/5 hover:bg-white/10 rounded-xl" aria-label="Arrêter">
                          <Square size={16} className="text-white/60" />
                        </button>
                      )}
                    </div>
                    {gen.total > 0 && (
                      <div className="w-full bg-white/5 rounded-full h-1.5" role="progressbar" aria-valuenow={gen.done} aria-valuemax={gen.total}>
                        <div className="h-1.5 rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all" style={{ width: `${(gen.done / gen.total) * 100}%` }} />
                      </div>
                    )}
                    {gen.running && gen.done === 0 && (
                      <p className="text-white/35 text-xs">Premier morceau en cours… Sans carte graphique, VoiceStudio peut mettre une à deux minutes par morceau. La lecture démarre dès qu&apos;il est prêt.</p>
                    )}
                    {clips.length > 0 && (
                      <>
                        <audio ref={audioRef} src={clips[playIdx]} controls autoPlay className="w-full"
                          onEnded={() => { if (playIdx < clips.length - 1) setPlayIdx(playIdx + 1); }} />
                        <p className="text-white/35 text-xs">Morceau {playIdx + 1}/{gen.total}</p>
                        <button onClick={downloadMp3} disabled={gen.running}
                          className="w-full flex items-center justify-center gap-2 py-2.5 bg-emerald-500/15 border border-emerald-500/25 hover:bg-emerald-500/25 disabled:opacity-40 text-emerald-300 rounded-xl text-sm">
                          <Download size={14} /> {gen.running ? "MP3 disponible à la fin de la génération" : "Télécharger le chapitre en MP3"}
                        </button>
                      </>
                    )}
                    {studioError && studioVoices.length > 0 && <p className="text-red-300 text-xs">{studioError}</p>}
                  </div>
                ) : (
                  <>
                    <div className="w-full bg-white/5 rounded-full h-1.5">
                      <div className="h-1.5 rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-300" style={{ width: `${progress}%` }} />
                    </div>
                    <div className="flex items-center justify-center gap-4">
                      <button onClick={() => { setChapterIdx(Math.max(0, chapterIdx - 1)); stopAll(); }} disabled={chapterIdx === 0}
                        className="p-3 bg-white/5 hover:bg-white/10 disabled:opacity-30 rounded-xl" aria-label="Chapitre précédent">
                        <ChevronLeft size={18} className="text-white" />
                      </button>
                      <button onClick={playing ? pauseResume : speakBrowser} disabled={wordCount < 3}
                        className="p-4 bg-gradient-to-r from-emerald-500 to-teal-500 disabled:opacity-40 rounded-2xl shadow-lg shadow-emerald-500/20" aria-label={playing ? "Pause" : "Lecture"}>
                        {playing ? <Pause size={22} className="text-white" /> : <Play size={22} className="text-white" />}
                      </button>
                      <button onClick={stopBrowser} className="p-3 bg-white/5 hover:bg-white/10 rounded-xl" aria-label="Arrêter">
                        <Square size={18} className="text-white/60" />
                      </button>
                      <button onClick={() => { setChapterIdx(Math.min((book?.chapters.length || 1) - 1, chapterIdx + 1)); stopAll(); }}
                        disabled={chapterIdx >= (book?.chapters.length || 1) - 1}
                        className="p-3 bg-white/5 hover:bg-white/10 disabled:opacity-30 rounded-xl" aria-label="Chapitre suivant">
                        <ChevronRight size={18} className="text-white" />
                      </button>
                    </div>
                  </>
                )}
              </div>

              {engine === "voicestudio" && book && (
                <div className={card}>
                  <div>
                    <h3 className="text-white font-semibold">Génération en arrière-plan</h3>
                    <p className="text-white/40 text-xs">Continue même si tu quittes ou recharges la page. Les MP3 sont conservés sur ce PC (dossier data/audio).</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button onClick={() => queueChapters([chapterIdx])} disabled={submitting || !studioVoice || wordCount < 3}
                      className="py-2.5 bg-emerald-500/20 border border-emerald-500/30 hover:bg-emerald-500/30 disabled:opacity-40 text-emerald-300 rounded-xl text-sm">
                      Générer en arrière-plan
                    </button>
                    <button onClick={() => queueChapters(book.chapters.map((_, i) => i))} disabled={submitting || !studioVoice}
                      className="py-2.5 bg-white/5 border border-white/10 hover:bg-white/10 disabled:opacity-40 text-white/70 rounded-xl text-sm">
                      Tout le livre ({book.chapters.length} ch.)
                    </button>
                  </div>
                  {jobMsg && <p className={`text-xs ${jobMsg.startsWith("✓") ? "text-emerald-400" : "text-red-300"}`}>{jobMsg}</p>}
                  {jobs.filter(j => j.bookId === book.id).length > 0 && (
                    <ul className="space-y-2" aria-label="Tâches de voix off">
                      {jobs.filter(j => j.bookId === book.id).map(j => {
                        const active = isActiveJob(j);
                        const audioUrl = jobAudioUrl(j.id);
                        return (
                          <li key={j.id} className="p-3 rounded-xl border border-white/[0.06] bg-white/[0.02] space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className="text-white/70 truncate">{j.chapterIndex + 1}. {j.chapterTitle}</span>
                              <span className={j.status === "error" ? "text-red-300" : j.status === "done" ? "text-emerald-400" : "text-white/40"}>
                                {STATUS_LABEL[j.status]}{active ? ` · ${j.done}/${j.total}` : ""}
                              </span>
                            </div>
                            {active && (
                              <div className="w-full bg-white/5 rounded-full h-1" role="progressbar" aria-valuenow={j.percent} aria-valuemax={100} aria-label={`Progression du chapitre ${j.chapterIndex + 1}`}>
                                <div className="h-1 rounded-full bg-emerald-400 transition-all" style={{ width: `${j.percent}%` }} />
                              </div>
                            )}
                            {j.error && <p className="text-red-300/80 text-xs">{j.error}</p>}
                            {j.status === "done" && <audio src={audioUrl} controls preload="none" className="w-full" />}
                            <div className="flex gap-3 text-xs">
                              {j.status === "done" && <a href={`${audioUrl}?download=1`} className="text-emerald-300 underline flex items-center gap-1"><Download size={12} /> MP3</a>}
                              {(j.status === "error" || j.status === "cancelled") && <button onClick={() => jobAction(j.id, "POST")} className="text-white/60 underline">Relancer</button>}
                              <button onClick={() => jobAction(j.id, "DELETE", j.status === "done" ? `Supprimer le MP3 du chapitre ${j.chapterIndex + 1} ? Il faudra le régénérer.` : undefined)} className="text-white/40 underline hover:text-red-300">
                                {active ? "Annuler" : "Supprimer"}
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}

              <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-5">
                <h3 className="text-white/60 text-sm mb-3">Contenu du chapitre</h3>
                <div className="max-h-80 overflow-y-auto">
                  <p className="text-white/50 text-sm leading-relaxed whitespace-pre-line">{chapter.content || "Ce chapitre est vide."}</p>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-16 text-center">
              <Headphones size={48} className="text-white/10 mx-auto mb-4" />
              <p className="text-white/30 text-sm">Sélectionne un livre et un chapitre</p>
              <p className="text-white/20 text-xs mt-1">pour générer sa voix off</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
