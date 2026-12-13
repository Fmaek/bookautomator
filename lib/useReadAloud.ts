"use client";
// Lecture à voix haute avec la voix du navigateur (speechSynthesis), paragraphe par paragraphe :
// permet de surligner le paragraphe lu et évite la coupure des longs textes sous Chrome.
import { useCallback, useEffect, useRef, useState } from "react";
import { chunkText } from "./tts";
import { applyPronunciations, type PronRule } from "./pronunciation";

export type ReadStatus = "idle" | "playing" | "paused";

/**
 * `studioVoice` : lire avec VoiceStudio (synthèse paragraphe par paragraphe, les suivants préparés pendant la lecture).
 * `pauseMs` : silence entre deux paragraphes. `rules` : prononciation pour la voix du navigateur (côté serveur pour VoiceStudio).
 * `next` : paragraphes du chapitre suivant, dont le début est préparé pendant la fin de celui-ci. `onFinish` : fin naturelle.
 */
export interface SpeakOptions {
  lang: string; voiceName?: string; rate: number; pitch?: number; startAt?: number; studioVoice?: string;
  pauseMs?: number; rules?: PronRule[]; next?: string[]; onFinish?: () => void;
}

const AHEAD_UNITS = 2; // morceaux du chapitre suivant préparés d'avance
// Audio préparé pour le chapitre suivant ; repris par la lecture suivante (même voix, même texte), puis oublié.
const ahead = new Map<string, Promise<Blob>>();
const aheadKey = (voice: string, lang: string, text: string) => `${voice}|${lang}|${text}`;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

// Morceaux courts (quelques phrases) : le son démarre vite et la synthèse garde de l'avance sur la lecture.
const STUDIO_CHUNK = 350;
const STUDIO_FIRST_CHUNK = 160;
const PREFETCH = 3; // morceaux synthétisés d'avance
const BUSY_RETRY_MS = 10_000; // VoiceStudio occupé (HTTP 429) : on réessaie
const BUSY_MAX_TRIES = 30;

/** MP3 VoiceStudio d'un morceau de texte ; réessaie tant que VoiceStudio est occupé (HTTP 429). */
async function synthChunk(part: string, voice: string, lang: string, signal: AbortSignal): Promise<Blob> {
  let res: Response;
  for (let tries = 1; ; tries++) {
    res = await fetch("/api/voice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: part, voice, language: lang.split("-")[0], live: true }), // live : voix clonée via le GPU gratuit
      signal,
    });
    if (res.status !== 429 || tries >= BUSY_MAX_TRIES) break;
    await new Promise(r => setTimeout(r, BUSY_RETRY_MS));
    signal.throwIfAborted();
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `VoiceStudio : HTTP ${res.status}`);
  }
  return await res.blob();
}

export interface StudioUnit { para: number; text: string }

/** Découpe les paragraphes en morceaux à synthétiser ; `para` = paragraphe à surligner. Les premiers morceaux sont courts. */
export function studioUnits(paragraphs: string[], startAt = 0): StudioUnit[] {
  const units: StudioUnit[] = [];
  let queued = 0; // caractères déjà découpés : tant qu'il y en a peu (titre seul…), on garde des morceaux courts
  paragraphs.forEach((p, para) => {
    if (para < startAt) return;
    const first = queued < STUDIO_CHUNK ? STUDIO_FIRST_CHUNK : STUDIO_CHUNK;
    for (const text of chunkText(spokenText(p), STUDIO_CHUNK, first)) { units.push({ para, text }); queued += text.length; }
  });
  return units;
}

/** Paragraphes d'un chapitre (même découpage que l'affichage de la liseuse). */
export function splitParagraphs(text: string): string[] {
  return text.split(/\n\n+/).map(p => p.trim()).filter(Boolean);
}

/** Texte à prononcer : sans marques Markdown (#, *, puces). */
export function spokenText(paragraph: string): string {
  return paragraph.replace(/^#{1,6}\s+/gm, "").replace(/^[-*]\s+/gm, "").replace(/\*\*?([^*]+)\*\*?/g, "$1");
}

/** Voix installées dans le navigateur (chargées de façon asynchrone par Chrome). */
export function useBrowserVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    const load = () => setVoices(window.speechSynthesis.getVoices());
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);
  return voices;
}

export function pickVoice(voices: SpeechSynthesisVoice[], lang: string, name?: string) {
  const base = lang.split("-")[0];
  return voices.find(v => v.name === name) || voices.find(v => v.lang === lang) || voices.find(v => v.lang.startsWith(base));
}

export function useReadAloud(voices: SpeechSynthesisVoice[]) {
  const [status, setStatus] = useState<ReadStatus>("idle");
  const [index, setIndex] = useState(-1);
  const [total, setTotal] = useState(0);
  const [buffering, setBuffering] = useState(false); // VoiceStudio prépare le paragraphe en cours
  const [error, setError] = useState("");
  const session = useRef(0); // invalide les événements des lectures annulées
  const audio = useRef<HTMLAudioElement | null>(null); // non nul = lecture VoiceStudio
  const abort = useRef<AbortController | null>(null);
  const paused = useRef(false); // pause demandée pendant qu'un paragraphe se prépare

  const releaseStudio = () => {
    abort.current?.abort();
    abort.current = null;
    if (audio.current) {
      audio.current.pause();
      if (audio.current.src.startsWith("blob:")) URL.revokeObjectURL(audio.current.src);
      audio.current = null;
    }
    setBuffering(false);
  };

  const stop = useCallback(() => {
    session.current++;
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
    releaseStudio();
    setStatus("idle");
    setIndex(-1);
  }, []);

  const speakStudio = (paragraphs: string[], opts: SpeakOptions & { studioVoice: string }, id: number) => {
    const ctrl = new AbortController();
    abort.current = ctrl;
    const el = new Audio();
    audio.current = el;
    const units = studioUnits(paragraphs, Math.max(0, Math.min(opts.startAt ?? 0, paragraphs.length - 1)));
    const pending = new Map<number, Promise<Blob>>();
    // VoiceStudio ne synthétise qu'un morceau à la fois : chaque morceau attend le précédent.
    let chain: Promise<unknown> = Promise.resolve();
    const fetchUnit = (i: number) => {
      if (i >= units.length) return;
      if (!pending.has(i)) {
        const key = aheadKey(opts.studioVoice, opts.lang, units[i].text);
        const ready = ahead.get(key);
        ahead.delete(key);
        const p = ready ?? chain.catch(() => {}).then(() => synthChunk(units[i].text, opts.studioVoice, opts.lang, ctrl.signal));
        if (!ready) chain = p;
        p.catch(() => {}); // erreur traitée quand on atteint ce morceau
        pending.set(i, p);
      }
    };
    // Début du chapitre suivant préparé à la suite (hors annulation : il servira si la lecture enchaîne).
    let aheadDone = false;
    const prepareNext = () => {
      if (aheadDone || !opts.next?.length) return;
      aheadDone = true;
      ahead.clear();
      for (const u of studioUnits(opts.next).slice(0, AHEAD_UNITS)) {
        const p = chain.catch(() => {}).then(() => synthChunk(u.text, opts.studioVoice, opts.lang, new AbortController().signal));
        chain = p;
        p.catch(() => {});
        ahead.set(aheadKey(opts.studioVoice, opts.lang, u.text), p);
      }
    };
    const play = async (i: number) => {
      if (id !== session.current) return;
      if (i >= units.length) { releaseStudio(); setStatus("idle"); setIndex(-1); opts.onFinish?.(); return; }
      for (let k = i; k <= i + PREFETCH; k++) fetchUnit(k);
      if (i + PREFETCH >= units.length - 1) prepareNext();
      setIndex(units[i].para);
      setBuffering(true);
      let blob: Blob;
      try {
        blob = await pending.get(i)!;
      } catch (e) {
        if (id !== session.current) return;
        setError(e instanceof Error ? e.message : "VoiceStudio injoignable");
        releaseStudio(); setStatus("idle"); setIndex(-1);
        return;
      }
      if (id !== session.current) return;
      pending.delete(i);
      setBuffering(false);
      // Respiration entre deux paragraphes (pas entre les morceaux d'un même paragraphe).
      if (opts.pauseMs && i > 0 && units[i].para !== units[i - 1].para) {
        await wait(opts.pauseMs);
        if (id !== session.current) return;
      }
      if (el.src.startsWith("blob:")) URL.revokeObjectURL(el.src);
      el.src = URL.createObjectURL(blob);
      el.playbackRate = opts.rate;
      el.onended = () => play(i + 1);
      if (!paused.current) await el.play().catch(() => play(i + 1));
    };
    play(0);
  };

  const speak = useCallback((paragraphs: string[], opts: SpeakOptions) => {
    if (typeof window === "undefined" || !paragraphs.length) return;
    window.speechSynthesis?.cancel();
    releaseStudio();
    paused.current = false;
    setError("");
    const id = ++session.current;
    setTotal(paragraphs.length);
    setStatus("playing");
    if (opts.studioVoice) { speakStudio(paragraphs, { ...opts, studioVoice: opts.studioVoice }, id); return; }
    if (!window.speechSynthesis) return;
    const voice = pickVoice(voices, opts.lang, opts.voiceName);
    const say = (i: number) => {
      if (id !== session.current) return;
      if (i >= paragraphs.length) { setStatus("idle"); setIndex(-1); opts.onFinish?.(); return; }
      const u = new SpeechSynthesisUtterance(applyPronunciations(spokenText(paragraphs[i]), opts.rules ?? []));
      u.lang = opts.lang;
      if (voice) u.voice = voice;
      u.rate = opts.rate;
      u.pitch = opts.pitch ?? 1;
      u.onend = () => (opts.pauseMs ? setTimeout(() => say(i + 1), opts.pauseMs) : say(i + 1));
      u.onerror = e => {
        if (id !== session.current) return;
        if (e.error === "interrupted" || e.error === "canceled") return;
        say(i + 1); // paragraphe illisible : on continue
      };
      setIndex(i);
      window.speechSynthesis.speak(u);
    };
    say(Math.max(0, Math.min(opts.startAt ?? 0, paragraphs.length - 1)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- speakStudio/releaseStudio n'utilisent que des refs et des setters stables
  }, [voices]);

  const pause = useCallback(() => {
    paused.current = true;
    if (audio.current) audio.current.pause(); else window.speechSynthesis.pause();
    setStatus("paused");
  }, []);
  const resume = useCallback(() => {
    paused.current = false;
    // Morceau précédent déjà fini (le suivant se prépare encore) : ne pas le rejouer, play() en cours le lancera.
    if (audio.current) { if (audio.current.src && !audio.current.ended) audio.current.play().catch(() => {}); } else window.speechSynthesis.resume();
    setStatus("playing");
  }, []);
  /** Vitesse VoiceStudio modifiable en pleine lecture (sans resynthèse). */
  const setStudioRate = useCallback((r: number) => { if (audio.current) audio.current.playbackRate = r; }, []);

  useEffect(() => () => { session.current++; window.speechSynthesis?.cancel(); releaseStudio(); }, []);

  const progress = total && index >= 0 ? Math.round((index / total) * 100) : 0;
  return { status, index, total, progress, buffering, error, speak, pause, resume, stop, setStudioRate };
}
