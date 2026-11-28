// Logique pure des tâches de voix off en arrière-plan (validation, chemins sûrs, progression).
// Aucun accès disque ici : testable avec `node --test lib/voiceJobs.test.ts`.
import path from "node:path";

export type JobStatus = "queued" | "running" | "done" | "error" | "cancelled";

export interface VoiceJob {
  id: string;
  bookId: string;
  bookTitle: string;
  chapterIndex: number;
  chapterTitle: string;
  voice: string;
  speed: number;
  language: string;
  chunks: string[];
  done: number; // morceaux déjà synthétisés
  status: JobStatus;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

/** Vue envoyée au navigateur : sans le texte des morceaux. */
export type VoiceJobView = Omit<VoiceJob, "chunks"> & { total: number; percent: number };

export const SAFE_ID = /^[\w-]{1,64}$/;
export const LANGUAGE = /^[a-z]{2}$/;
export const MAX_TEXT = 200_000; // un chapitre très long tient largement dedans
export const MAX_TITLE = 200;
export const MAX_CHAPTERS = 500;

export const isSafeId = (v: unknown): v is string => typeof v === "string" && SAFE_ID.test(v);
export const isActive = (s: JobStatus) => s === "queued" || s === "running";

export interface JobInput {
  bookId: string;
  bookTitle: string;
  chapterIndex: number;
  chapterTitle: string;
  text: string;
  voice: string;
  speed: number;
  language: string;
}

const cleanTitle = (v: unknown) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, MAX_TITLE) : "");

/** Valide le corps d'une demande de tâche ; renvoie un message d'erreur en français si invalide. */
export function parseJobInput(body: unknown): { ok: true; value: JobInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Corps JSON invalide" };
  const b = body as Record<string, unknown>;
  if (!isSafeId(b.bookId)) return { ok: false, error: "Identifiant de livre invalide" };
  const chapterIndex = b.chapterIndex;
  if (typeof chapterIndex !== "number" || !Number.isInteger(chapterIndex) || chapterIndex < 0 || chapterIndex >= MAX_CHAPTERS)
    return { ok: false, error: "Numéro de chapitre invalide" };
  const text = typeof b.text === "string" ? b.text.trim() : "";
  if (!text) return { ok: false, error: "Texte vide" };
  if (text.length > MAX_TEXT) return { ok: false, error: `Texte trop long (max ${MAX_TEXT} caractères)` };
  if (!isSafeId(b.voice)) return { ok: false, error: "Voix invalide" };
  const speed = Math.min(2, Math.max(0.5, Number(b.speed) || 1));
  const language = typeof b.language === "string" && LANGUAGE.test(b.language) ? b.language : "fr";
  return {
    ok: true,
    value: {
      bookId: b.bookId,
      bookTitle: cleanTitle(b.bookTitle),
      chapterIndex,
      chapterTitle: cleanTitle(b.chapterTitle) || `Chapitre ${chapterIndex + 1}`,
      text,
      voice: b.voice,
      speed,
      language,
    },
  };
}

/** Résout `parts` sous `root` et refuse tout chemin qui en sortirait. */
export function safeJoin(root: string, ...parts: string[]): string {
  const base = path.resolve(root);
  const full = path.resolve(base, ...parts);
  if (full !== base && !full.startsWith(base + path.sep)) throw new Error("Chemin hors du dossier audio");
  return full;
}

/** data/audio/<bookId>/<chapitre>.mp3 (chapitre numéroté à partir de 1). */
export function chapterAudioPath(root: string, bookId: string, chapterIndex: number): string {
  if (!isSafeId(bookId) || !Number.isInteger(chapterIndex) || chapterIndex < 0) throw new Error("Paramètres audio invalides");
  return safeJoin(root, bookId, `${chapterIndex + 1}.mp3`);
}

/** Dossier des morceaux intermédiaires d'une tâche (permet la reprise après redémarrage). */
export function chunkDir(root: string, jobId: string): string {
  if (!isSafeId(jobId)) throw new Error("Identifiant de tâche invalide");
  return safeJoin(root, ".parts", jobId);
}

export function progressPercent(done: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((Math.min(Math.max(done, 0), total) / total) * 100);
}

export function toView(job: VoiceJob): VoiceJobView {
  const { chunks, ...rest } = job;
  return { ...rest, total: chunks.length, percent: progressPercent(job.done, chunks.length) };
}

/** Après un redémarrage, une tâche « en cours » repart dans la file. */
export function recoverJobs(jobs: VoiceJob[]): VoiceJob[] {
  return jobs.map(j => (j.status === "running" ? { ...j, status: "queued" as const } : j));
}

/** Prochaine tâche à traiter : la plus ancienne en file. */
export function nextQueued(jobs: VoiceJob[]): VoiceJob | undefined {
  return jobs.filter(j => j.status === "queued").sort((a, b) => a.createdAt - b.createdAt)[0];
}
