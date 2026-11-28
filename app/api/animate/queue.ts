// File de rendu des livres animés : un seul travailleur, état persisté dans data/video/jobs.json.
// Chaque scène produit image → voix dans data/video/<id>/, puis Remotion anime le chapitre entier
// (remotion.mp4) et ffmpeg mixe le son (film.mp4). Un fichier déjà présent n'est pas refait, donc une
// tâche interrompue (redémarrage, erreur réseau) reprend où elle s'était arrêtée.
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  ambientPad, frameSize, moodColors, wordTimings,
  type AnimateInput, type AnimateJob, type AnimateStatus, type WordTiming,
} from "@/lib/animation";
import { renderChapterWithRemotion } from "./remotion";
import { speakFilmPiece } from "@/lib/speech";
import { chunkText } from "@/lib/tts";

const run = promisify(execFile);
export const VIDEO_ROOT = path.join(process.cwd(), "data", "video");
const STATE_FILE = path.join(VIDEO_ROOT, "jobs.json");
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";
const MAX_FINISHED_KEPT = 50;
const IMAGE_TRIES = 6;
const VOICE_EQ = "highpass=f=80,equalizer=f=3000:t=q:w=1:g=4,equalizer=f=250:t=q:w=1:g=-2";
const LOUDNESS = "loudnorm=I=-16:TP=-1.5:LRA=11";
const VOICE_CHUNK = 300;   // morceaux de voix : des phrases entières, rarement coupées aux virgules
const PIECE_GAP_S = 0.25;  // silence fixe entre deux morceaux, pour un débit régulier

interface QueueState { jobs: AnimateJob[]; loaded: boolean; working: boolean; current?: { id: string; controller: AbortController }; saving: Promise<void> }
// Singleton sur globalThis : le rechargement à chaud de Next ne doit pas lancer un second travailleur.
const g = globalThis as typeof globalThis & { __animateQueue?: QueueState };
const state: QueueState = (g.__animateQueue ??= { jobs: [], loaded: false, working: false, saving: Promise.resolve() });

const isActive = (s: AnimateStatus) => s === "queued" || s === "running";
export const jobDir = (id: string) => path.join(VIDEO_ROOT, id);
export const finalVideo = (id: string) => path.join(jobDir(id), "film.mp4");

async function load(): Promise<void> {
  if (state.loaded) return;
  try {
    const raw = JSON.parse(await fs.readFile(STATE_FILE, "utf8"));
    // Une tâche « en cours » au redémarrage repart dans la file.
    state.jobs = (Array.isArray(raw.jobs) ? raw.jobs : []).map((j: AnimateJob) => (j.status === "running" ? { ...j, status: "queued" } : j));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("Fichier des livres animés illisible (data/video/jobs.json)");
  }
  state.loaded = true;
}

function save(): Promise<void> {
  state.saving = state.saving.then(async () => {
    await fs.mkdir(VIDEO_ROOT, { recursive: true });
    await fs.writeFile(`${STATE_FILE}.tmp`, JSON.stringify({ jobs: state.jobs }), "utf8");
    await fs.rename(`${STATE_FILE}.tmp`, STATE_FILE);
  });
  return state.saving;
}

function update(id: string, patch: Partial<AnimateJob>): void {
  state.jobs = state.jobs.map(j => (j.id === id ? { ...j, ...patch, updatedAt: Date.now() } : j));
}

export async function listAnimateJobs(): Promise<AnimateJob[]> {
  await load();
  kick();
  return state.jobs;
}

export async function findAnimateJob(id: string): Promise<AnimateJob | undefined> {
  await load();
  return state.jobs.find(j => j.id === id);
}

export async function createAnimateJob(input: AnimateInput): Promise<AnimateJob> {
  await load();
  const now = Date.now();
  // Même graine pour toutes les images d'un film : style et personnages plus constants.
  const job: AnimateJob = { ...input, id: randomUUID(), status: "queued", done: 0, step: "En file", seed: Math.floor(Math.random() * 1e6), createdAt: now, updatedAt: now };
  const finished = state.jobs.filter(j => !isActive(j.status)).sort((a, b) => b.updatedAt - a.updatedAt).slice(MAX_FINISHED_KEPT);
  for (const old of finished) await fs.rm(jobDir(old.id), { recursive: true, force: true });
  state.jobs = [...state.jobs.filter(j => !finished.includes(j)), job];
  await save();
  kick();
  return job;
}

/** Annule une tâche active ; supprime une tâche terminée et ses fichiers. */
export async function cancelOrDeleteAnimate(id: string): Promise<"cancelled" | "deleted" | null> {
  await load();
  const job = state.jobs.find(j => j.id === id);
  if (!job) return null;
  if (isActive(job.status)) {
    update(id, { status: "cancelled", step: "Annulé" });
    if (state.current?.id === id) state.current.controller.abort();
    await save();
    return "cancelled";
  }
  state.jobs = state.jobs.filter(j => j.id !== id);
  await save();
  await fs.rm(jobDir(id), { recursive: true, force: true });
  return "deleted";
}

function kick(): void {
  if (state.working) return;
  state.working = true;
  work().finally(() => { state.working = false; });
}

async function work(): Promise<void> {
  for (let job = state.jobs.find(j => j.status === "queued"); job; job = state.jobs.find(j => j.status === "queued")) {
    try {
      await render(job.id);
    } catch (e) {
      if (state.jobs.find(j => j.id === job!.id)?.status === "running")
        update(job.id, { status: "error", error: (e instanceof Error ? e.message : "Erreur inconnue").slice(0, 300) });
      await save().catch(() => {});
    }
  }
}

const exists = (p: string) => fs.stat(p).then(s => s.size > 0, () => false);

/** Illustration de la scène (service gratuit Pollinations) ; il refuse parfois (402/502/429) : on réessaie en patientant. */
async function fetchImage(prompt: string, w: number, h: number, seed: number, signal: AbortSignal): Promise<Buffer> {
  let last = "";
  for (let i = 0; i < IMAGE_TRIES; i++) {
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}?width=${w}&height=${h}&seed=${seed}&model=flux&nologo=true`;
    try {
      const res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]) });
      const buf = Buffer.from(await res.arrayBuffer());
      if (res.ok && buf.length > 5000) return buf;
      last = `HTTP ${res.status}`;
    } catch (e) {
      if (signal.aborted) throw e;
      last = e instanceof Error ? e.message : "réseau";
    }
    await new Promise(r => setTimeout(r, 8_000 * (i + 1)));
  }
  throw new Error(`Image impossible à générer (${last}) : réessaie plus tard.`);
}

async function duration(file: string): Promise<number> {
  const { stdout } = await run(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  const d = parseFloat(stdout);
  if (!Number.isFinite(d) || d <= 0) throw new Error("Durée de la voix off illisible");
  return d;
}

async function ffmpeg(args: string[], cwd: string, signal: AbortSignal): Promise<void> {
  try {
    await run(FFMPEG, ["-v", "error", "-y", ...args], { cwd, signal, maxBuffer: 16 * 1024 * 1024 });
  } catch (e) {
    if (signal.aborted) throw e;
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT") throw new Error("ffmpeg est introuvable : installe-le (winget install Gyan.FFmpeg) puis relance BookAutomator.");
    throw new Error(`Montage impossible : ${String((e as { stderr?: string }).stderr || (e as Error).message).slice(0, 200)}`);
  }
}

async function render(id: string): Promise<void> {
  update(id, { status: "running", error: undefined });
  await save();
  const dir = jobDir(id);
  await fs.mkdir(dir, { recursive: true });
  const controller = new AbortController();
  state.current = { id, controller };
  const signal = controller.signal;
  try {
    const job = state.jobs.find(j => j.id === id)!;
    const { w, h } = frameSize(job.format);

    // Image de la scène suivante demandée pendant la voix off de la scène en cours.
    const prefetched = new Map<number, Promise<Buffer>>();
    const prefetch = async (k: number) => {
      if (k >= job.scenes.length || prefetched.has(k)) return;
      if (await exists(path.join(dir, `s${k}.jpg`))) return;
      const p = fetchImage(job.scenes[k].image, w, h, job.seed, signal);
      p.catch(() => {}); // l'échec est traité quand la scène l'attend
      prefetched.set(k, p);
    };

    const animated = path.join(dir, "remotion.mp4");
    const words: WordTiming[][] = [];
    for (let i = 0; i < job.scenes.length; i++) {
      if (state.jobs.find(j => j.id === id)?.status !== "running") return; // annulée entre deux scènes
      const scene = job.scenes[i];
      const n = `Scène ${i + 1}/${job.scenes.length}`;
      const [img, mp3] = ["jpg", "mp3"].map(ext => path.join(dir, `s${i}.${ext}`));
      if (!(await exists(img))) {
        update(id, { step: `${n} : image` }); await save();
        try {
          await fs.writeFile(img, await (prefetched.get(i) ?? fetchImage(scene.image, w, h, job.seed, signal)));
        } catch (e) {
          if (signal.aborted) throw e;
          // Générateur d'images indisponible : carte d'ambiance aux couleurs de la scène, le film continue.
          const [c0, c1] = moodColors(scene.image);
          await ffmpeg(["-f", "lavfi", "-i", `gradients=s=${w}x${h}:c0=${c0}:c1=${c1}:x0=0:y0=0:x1=${w}:y1=${h}:nb_colors=2`,
            "-vf", "noise=alls=7:allf=u,vignette=PI/4", "-frames:v", "1", `s${i}.jpg`], dir, signal);
          const cur = state.jobs.find(j => j.id === id);
          update(id, { fallbackImages: [...(cur?.fallbackImages ?? []), i] });
        }
      }
      prefetched.delete(i);
      await prefetch(i + 1);
      // Une scène lit plusieurs paragraphes : voix par morceaux (même découpe que la file de voix off),
      // chaque morceau gardé sur disque pour reprendre, puis assemblé. Leurs durées calent les sous-titres.
      const pieces = chunkText(scene.narration, VOICE_CHUNK, VOICE_CHUNK);
      const parts: { text: string; seconds: number }[] = [];
      for (let k = 0; k < pieces.length; k++) {
        const part = path.join(dir, `s${i}_v${k}.mp3`);
        if (!(await exists(part))) {
          update(id, { step: `${n} : voix off ${k + 1}/${pieces.length}` }); await save();
          const locked = state.jobs.find(j => j.id === id)?.voiceEngine;
          const { audio, engine } = await speakFilmPiece(pieces[k], job.voice, job.language, locked, signal);
          await fs.writeFile(part, audio);
          if (!locked) { update(id, { voiceEngine: engine }); await save(); }
        }
        parts.push({ text: pieces[k], seconds: await duration(part) + (k < pieces.length - 1 ? PIECE_GAP_S : 0) });
      }
      if (!(await exists(mp3))) {
        // Morceaux mis bout à bout avec un silence fixe entre eux, réencodés en un seul MP3
        // (OmniVoice rend du WAV, VoxCPM du MP3 : un film n'en utilise qu'un, mais le format est unifié ici).
        const inputs = pieces.flatMap((_, k) => ["-i", `s${i}_v${k}.mp3`]);
        const chain = pieces.map((_, k) =>
          `[${k}:a]aresample=44100,aformat=channel_layouts=mono${k < pieces.length - 1 ? `,apad=pad_dur=${PIECE_GAP_S}` : ""}[p${k}]`).join(";");
        const graph = `${chain};${pieces.map((_, k) => `[p${k}]`).join("")}concat=n=${pieces.length}:v=0:a=1[a]`;
        await ffmpeg([...inputs, "-filter_complex", graph, "-map", "[a]", "-c:a", "libmp3lame", "-q:a", "3", `s${i}.mp3`], dir, signal);
      }
      words.push(job.subtitles ? wordTimings(parts) : []);
      update(id, { done: i + 1 });
      await save();
    }
    // Animation du chapitre entier (titre, parallaxe, transitions, sous-titres mot à mot, carton de fin).
    if (!(await exists(animated))) {
      update(id, { step: "Animation : préparation" }); await save();
      let shown = -1;
      await renderChapterWithRemotion(job, dir, words, animated, ratio => {
        const pct = Math.floor(ratio * 100);
        if (pct >= shown + 5) { shown = pct; update(id, { step: `Animation : ${pct} %` }); void save(); }
      }, signal);
    }
    update(id, { step: "Mixage du son" }); await save();
    // Voix éclaircie (présence vers 3 kHz) ; nappe d'ambiance adoucie et
    // réverbérée, avec fondus (environ -32 dB, sous la voix) ; puis le tout normalisé à -16 LUFS, le niveau des vidéos en ligne.
    const music = job.music ?? "none";
    if (music === "none") {
      await ffmpeg(["-i", "remotion.mp4", "-c:v", "copy",
        "-af", `${VOICE_EQ},${LOUDNESS}`, "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2", "-movflags", "+faststart", "film.mp4"], dir, signal);
    } else {
      const filmSeconds = await duration(animated);
      const fadeOut = Math.max(0, filmSeconds - 3).toFixed(2);
      await ffmpeg(["-i", "remotion.mp4",
        "-f", "lavfi", "-i", `aevalsrc='${ambientPad(music)}':s=44100:d=${filmSeconds.toFixed(2)}`,
        "-filter_complex",
        `[0:a]${VOICE_EQ},asplit=2[voice][sc0];[sc0]aformat=channel_layouts=stereo[sc];` +
        `[1:a]lowpass=f=1400,aecho=0.8:0.7:600|1100:0.25|0.2,volume=0.25,afade=t=in:d=3,afade=t=out:st=${fadeOut}:d=3,aformat=channel_layouts=stereo[pad0];` +
        // La nappe s'efface (≈ -11 dB) dès que la voix parle et revient entre les phrases : plus de « souffle » continu sous la voix.
        `[pad0][sc]sidechaincompress=threshold=0.015:ratio=20:attack=15:release=700:knee=4[pad];` +
        `[voice][pad]amix=inputs=2:duration=first:normalize=0,${LOUDNESS}[a]`,
        "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-ac", "2", "-movflags", "+faststart", "film.mp4"], dir, signal);
    }
    update(id, { status: "done", step: "Terminé" });
    await save();
  } finally {
    if (state.current?.id === id) state.current = undefined;
  }
}

// ── Film du livre entier : les films des chapitres, dans l'ordre (chacun s'ouvre sur son titre animé) ──
export const bookFilmPath = (bookId: string, format: AnimateJob["format"]) =>
  path.join(VIDEO_ROOT, "books", `${bookId}-${format === "9:16" ? "9x16" : "16x9"}.mp4`);

/**
 * Assemble le dernier film terminé de chaque chapitre (même format). Renvoie les chapitres inclus.
 * Tous sortent du même rendu (H.264 25 i/s, AAC 44,1 kHz stéréo) : la concaténation copie sans réencoder.
 */
export async function assembleBookFilm(bookId: string, format: AnimateJob["format"]): Promise<{ chapters: number[]; file: string }> {
  await load();
  const latest = new Map<number, AnimateJob>();
  for (const j of state.jobs) {
    if (j.bookId !== bookId || j.status !== "done" || j.format !== format) continue;
    const prev = latest.get(j.chapterIndex);
    if (!prev || j.createdAt > prev.createdAt) latest.set(j.chapterIndex, j);
  }
  const jobs = [...latest.values()].sort((a, b) => a.chapterIndex - b.chapterIndex);
  if (!jobs.length) throw new Error("Aucun film de chapitre terminé dans ce format.");
  const out = bookFilmPath(bookId, format);
  const work = path.join(path.dirname(out), `${path.basename(out, ".mp4")}-parts`);
  await fs.mkdir(work, { recursive: true });
  const controller = new AbortController();
  const lines = jobs.map(j => `file '${finalVideo(j.id).replace(/\\/g, "/")}'`);
  await fs.writeFile(path.join(work, "list.txt"), lines.join("\n"), "utf8");
  const tmp = `${out}.part.mp4`;
  await ffmpeg(["-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "-movflags", "+faststart", tmp], work, controller.signal);
  await fs.rename(tmp, out);
  return { chapters: jobs.map(j => j.chapterIndex), file: out };
}

/** Relance une tâche en erreur ou annulée : les scènes déjà rendues sont gardées. */
export async function retryAnimateJob(id: string): Promise<AnimateJob | null> {
  await load();
  const job = state.jobs.find(j => j.id === id);
  if (!job || isActive(job.status) || job.status === "done") return null;
  update(id, { status: "queued", error: undefined, step: "En file" });
  await save();
  kick();
  return state.jobs.find(j => j.id === id)!;
}
