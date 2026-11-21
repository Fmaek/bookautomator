// File de voix off côté serveur : un seul travailleur (CPU), état persisté dans data/audio/jobs.json.
// Chaque morceau synthétisé est écrit sur disque : après un redémarrage, la tâche reprend au morceau suivant.
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Agent, fetch as undiciFetch } from "undici";
import { chunkText } from "@/lib/tts";
import { VOICESTUDIO, CLONE_SETTINGS, engineFor } from "@/lib/voiceStudio";
import { isWav, mergeWav } from "@/lib/wav";
import { synthCloneHF } from "@/lib/hfVoice";
import {
  chapterAudioPath, chunkDir, isActive, nextQueued, recoverJobs, safeJoin,
  type JobInput, type VoiceJob,
} from "@/lib/voiceJobs";

export const AUDIO_ROOT = path.join(process.cwd(), "data", "audio");
const STATE_FILE = path.join(AUDIO_ROOT, "jobs.json");
// Sur CPU, un morceau peut prendre plusieurs minutes avant les premiers octets.
const SLOW_SYNTHESIS = new Agent({ headersTimeout: 15 * 60_000, bodyTimeout: 15 * 60_000 });
const MAX_FINISHED_KEPT = 200;

interface QueueState {
  jobs: VoiceJob[];
  loaded: boolean;
  working: boolean;
  current?: { id: string; controller: AbortController };
  saving: Promise<void>;
}

// Singleton sur globalThis : le rechargement à chaud de Next ne doit pas lancer un second travailleur.
const g = globalThis as typeof globalThis & { __voiceQueue?: QueueState };
const state: QueueState = (g.__voiceQueue ??= { jobs: [], loaded: false, working: false, saving: Promise.resolve() });

async function load(): Promise<void> {
  if (state.loaded) return;
  try {
    const raw = JSON.parse(await fs.readFile(STATE_FILE, "utf8"));
    state.jobs = recoverJobs(Array.isArray(raw.jobs) ? raw.jobs : []);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("Fichier des tâches audio illisible (data/audio/jobs.json)");
  }
  state.loaded = true;
}

/** Écriture atomique et sérialisée de l'état. */
function save(): Promise<void> {
  state.saving = state.saving.then(async () => {
    await fs.mkdir(AUDIO_ROOT, { recursive: true });
    const tmp = `${STATE_FILE}.tmp`;
    await fs.writeFile(tmp, JSON.stringify({ jobs: state.jobs }), "utf8");
    await fs.rename(tmp, STATE_FILE);
  });
  return state.saving;
}

function update(id: string, patch: Partial<VoiceJob>): void {
  state.jobs = state.jobs.map(j => (j.id === id ? { ...j, ...patch, updatedAt: Date.now() } : j));
}

export async function listJobs(): Promise<VoiceJob[]> {
  await load();
  kick();
  return state.jobs;
}

export async function createJob(input: JobInput): Promise<VoiceJob> {
  await load();
  const clash = state.jobs.find(j => j.bookId === input.bookId && j.chapterIndex === input.chapterIndex && isActive(j.status));
  if (clash) throw Object.assign(new Error("Ce chapitre est déjà en cours de génération"), { status: 409 });
  // Voix clonée (OmniVoice) : 150 caractères, le modèle prononce moins bien les morceaux longs (écoute du 2026-11-21).
  // Voix prêtes : 300 caractères, sous le délai de 15 min par morceau.
  const max = (await engineFor(input.voice)) ? 150 : 300;
  const chunks = chunkText(input.text, max, max);
  const { bookId, bookTitle, chapterIndex, chapterTitle, voice, speed, language } = input;
  const now = Date.now();
  const job: VoiceJob = { bookId, bookTitle, chapterIndex, chapterTitle, voice, speed, language, id: randomUUID(), chunks, done: 0, status: "queued", createdAt: now, updatedAt: now };
  // On oublie les plus anciennes tâches terminées pour que jobs.json reste petit.
  const finished = state.jobs.filter(j => !isActive(j.status)).sort((a, b) => b.updatedAt - a.updatedAt).slice(MAX_FINISHED_KEPT);
  state.jobs = [...state.jobs.filter(j => !finished.includes(j)), job];
  await save();
  kick();
  return job;
}

/** Annule une tâche active ; supprime une tâche terminée (et son MP3). */
export async function cancelOrDelete(id: string): Promise<"cancelled" | "deleted" | null> {
  await load();
  const job = state.jobs.find(j => j.id === id);
  if (!job) return null;
  if (isActive(job.status)) {
    update(id, { status: "cancelled" });
    if (state.current?.id === id) state.current.controller.abort();
    await save();
    await fs.rm(chunkDir(AUDIO_ROOT, id), { recursive: true, force: true });
    return "cancelled";
  }
  state.jobs = state.jobs.filter(j => j.id !== id);
  await save();
  if (job.status === "done") await fs.rm(chapterAudioPath(AUDIO_ROOT, job.bookId, job.chapterIndex), { force: true });
  return "deleted";
}

export async function findJob(id: string): Promise<VoiceJob | undefined> {
  await load();
  return state.jobs.find(j => j.id === id);
}

function kick(): void {
  if (state.working) return;
  state.working = true;
  work().finally(() => { state.working = false; });
}

async function work(): Promise<void> {
  for (let job = nextQueued(state.jobs); job; job = nextQueued(state.jobs)) {
    try {
      await runJob(job.id);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Erreur inconnue";
      // Une annulation pendant la synthèse lève une AbortError : le statut est déjà « cancelled ».
      if (state.jobs.find(j => j.id === job!.id)?.status === "running") update(job.id, { status: "error", error: message.slice(0, 300) });
      await save().catch(() => {});
    }
  }
}

async function runJob(id: string): Promise<void> {
  update(id, { status: "running", error: undefined });
  await save();
  const dir = chunkDir(AUDIO_ROOT, id);
  await fs.mkdir(dir, { recursive: true });
  const controller = new AbortController();
  state.current = { id, controller };
  try {
    for (;;) {
      const job = state.jobs.find(j => j.id === id);
      if (!job || job.status !== "running") return; // annulée entre deux morceaux
      if (job.done >= job.chunks.length) break;
      const audio = await synthesize(job, job.chunks[job.done], controller.signal);
      await fs.writeFile(safeJoin(dir, `${job.done}.mp3`), audio);
      update(id, { done: job.done + 1 });
      await save();
    }
    const job = state.jobs.find(j => j.id === id)!;
    // MP3 (voix prêtes) : les trames se concatènent. WAV (voix clonées) : un seul en-tête pour tous les échantillons.
    // shortcut: le fichier garde le nom .mp3 même quand il contient du WAV ; la route audio sert le bon type d'après le contenu.
    const parts = await Promise.all(job.chunks.map((_, i) => fs.readFile(safeJoin(dir, `${i}.mp3`))));
    const out = chapterAudioPath(AUDIO_ROOT, job.bookId, job.chapterIndex);
    await fs.mkdir(path.dirname(out), { recursive: true });
    await fs.writeFile(`${out}.tmp`, isWav(parts[0]) ? mergeWav(parts) : Buffer.concat(parts));
    await fs.rename(`${out}.tmp`, out);
    update(id, { status: "done" });
    await save();
    await fs.rm(dir, { recursive: true, force: true });
  } finally {
    if (state.current?.id === id) state.current = undefined;
  }
}

async function synthesize(job: VoiceJob, text: string, signal: AbortSignal): Promise<Buffer> {
  const engine = await engineFor(job.voice);
  if (engine) {
    // Voix clonée : VoxCPM en ligne (MP3, sans quota GPU) d'abord, VoiceStudio sur CPU en secours.
    // Tout reste en MP3 pour que les morceaux d'un même chapitre s'assemblent toujours.
    try {
      return await synthCloneHF(text, job.voice, job.language, signal, ["VoxCPM"]);
    } catch (e) {
      if (signal.aborted) throw e;
    }
  }
  let res;
  try {
    res = await undiciFetch(`${VOICESTUDIO}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: engine, input: text, voice: job.voice, language: job.language, response_format: "mp3",
        speed: engine ? CLONE_SETTINGS.speed : job.speed,
      }),
      signal,
      dispatcher: SLOW_SYNTHESIS,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new Error(`VoiceStudio injoignable (${VOICESTUDIO}) ou trop lent : relance la tâche quand il tourne.`);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`Synthèse refusée par VoiceStudio (HTTP ${res.status}) ${detail}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 100) throw new Error("VoiceStudio a renvoyé un audio vide");
  return buf;
}

/** Relance une tâche en erreur ou annulée là où elle s'était arrêtée (morceaux déjà faits conservés si présents). */
export async function retryJob(id: string): Promise<VoiceJob | null> {
  await load();
  const job = state.jobs.find(j => j.id === id);
  if (!job || isActive(job.status) || job.status === "done") return null;
  // Après une annulation, les morceaux ont été supprimés : on repart de zéro.
  update(id, { status: "queued", error: undefined, ...(job.status === "cancelled" ? { done: 0 } : {}) });
  await save();
  kick();
  return state.jobs.find(j => j.id === id)!;
}
