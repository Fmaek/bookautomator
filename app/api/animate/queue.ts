// File de rendu des livres animés : un seul travailleur, état persisté dans data/video/jobs.json.
// Chaque scène produit image → voix → sous-titres → clip MP4 dans data/video/<id>/ ; un fichier déjà présent
// n'est pas refait, donc une tâche interrompue (redémarrage, erreur réseau) reprend où elle s'était arrêtée.
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  cameraFilter, frameSize, subtitlesForParts, FPS, SCENE_PAD_S,
  type AnimateInput, type AnimateJob, type AnimateStatus,
} from "@/lib/animation";
import { speakMp3 } from "@/lib/speech";
import { chunkText } from "@/lib/tts";
import { engineFor } from "@/lib/voiceStudio";

const run = promisify(execFile);
export const VIDEO_ROOT = path.join(process.cwd(), "data", "video");
const STATE_FILE = path.join(VIDEO_ROOT, "jobs.json");
const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";
const MAX_FINISHED_KEPT = 50;
const IMAGE_TRIES = 6;
const VOICE_MASTER = "highpass=f=80,equalizer=f=3000:t=q:w=1:g=4,equalizer=f=250:t=q:w=1:g=-2,loudnorm=I=-16:TP=-1.5:LRA=11";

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
    const voiceChunk = (await engineFor(job.voice)) ? 150 : 300; // voix clonée : morceaux courts

    for (let i = 0; i < job.scenes.length; i++) {
      if (state.jobs.find(j => j.id === id)?.status !== "running") return; // annulée entre deux scènes
      const scene = job.scenes[i];
      const n = `Scène ${i + 1}/${job.scenes.length}`;
      const [img, mp3, srt, clip] = ["jpg", "mp3", "srt", "mp4"].map(ext => path.join(dir, `s${i}.${ext}`));
      if (await exists(clip)) { update(id, { done: i + 1 }); continue; }
      if (!(await exists(img))) {
        update(id, { step: `${n} : image` }); await save();
        await fs.writeFile(img, await fetchImage(scene.image, w, h, job.seed, signal));
      }
      // Une scène lit plusieurs paragraphes : voix par morceaux (même découpe que la file de voix off),
      // chaque morceau gardé sur disque pour reprendre, puis assemblé. Leurs durées calent les sous-titres.
      const pieces = chunkText(scene.narration, voiceChunk, voiceChunk);
      const parts: { text: string; seconds: number }[] = [];
      for (let k = 0; k < pieces.length; k++) {
        const part = path.join(dir, `s${i}_v${k}.mp3`);
        if (!(await exists(part))) {
          update(id, { step: `${n} : voix off ${k + 1}/${pieces.length}` }); await save();
          await fs.writeFile(part, await speakMp3(pieces[k], job.voice, job.language, 1, signal));
        }
        parts.push({ text: pieces[k], seconds: await duration(part) });
      }
      if (!(await exists(mp3))) {
        await fs.writeFile(path.join(dir, `s${i}_voice.txt`), pieces.map((_, k) => `file 's${i}_v${k}.mp3'`).join("\n"));
        // Ré-encodé : les morceaux peuvent venir de moteurs différents (VoxCPM ou VoiceStudio en secours).
        await ffmpeg(["-f", "concat", "-safe", "0", "-i", `s${i}_voice.txt`, "-c:a", "libmp3lame", "-q:a", "3", `s${i}.mp3`], dir, signal);
      }
      update(id, { step: `${n} : image animée` }); await save();
      const voice = await duration(mp3);
      const total = voice + SCENE_PAD_S;
      const frames = Math.round(total * FPS);
      let video = `[0:v]${cameraFilter(scene.camera, frames, w, h)},fade=t=in:st=0:d=0.5,fade=t=out:st=${(total - 0.5).toFixed(2)}:d=0.5`;
      if (job.subtitles) {
        await fs.writeFile(srt, subtitlesForParts(parts), "utf8");
        const size = job.format === "9:16" ? 12 : 16;
        const margin = job.format === "9:16" ? 70 : 24;
        video += `,subtitles=s${i}.srt:force_style='FontName=Arial,FontSize=${size},PrimaryColour=&H00FFFFFF,BackColour=&H99000000,BorderStyle=3,Outline=1,Shadow=0,MarginV=${margin},Alignment=2'`;
      }
      await ffmpeg([
        "-loop", "1", "-i", `s${i}.jpg`, "-i", `s${i}.mp3`,
        "-filter_complex", `${video}[v];[1:a]apad=pad_dur=${SCENE_PAD_S}[a]`,
        "-map", "[v]", "-map", "[a]", "-t", total.toFixed(2),
        "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-r", String(FPS), "-c:a", "aac", "-ar", "44100", "-ac", "2",
        `s${i}.mp4`,
      ], dir, signal);
      update(id, { done: i + 1 });
      await save();
    }
    update(id, { step: "Assemblage du film" }); await save();
    const list = job.scenes.map((_, i) => `file 's${i}.mp4'`).join("\n");
    await fs.writeFile(path.join(dir, "list.txt"), list, "utf8");
    // Voix éclaircie (présence vers 3 kHz) puis volume normalisé à -16 LUFS, le niveau des vidéos en ligne.
    await ffmpeg(["-f", "concat", "-safe", "0", "-i", "list.txt", "-c:v", "copy",
      "-af", VOICE_MASTER, "-c:a", "aac", "-b:a", "160k", "-ar", "44100", "-movflags", "+faststart", "film.mp4"], dir, signal);
    update(id, { status: "done", step: "Terminé" });
    await save();
  } finally {
    if (state.current?.id === id) state.current = undefined;
  }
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
