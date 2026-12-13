// Appels navigateur vers VoiceStudio (/api/voice) et la file de voix off en arrière-plan (/api/voice/jobs).
// Partagé par l'Audiobook Studio et la liseuse.

export interface StudioVoice { id: string; name: string; custom: boolean }
// Miroir de VoiceJobView (lib/voiceJobs.ts) : on évite d'importer node:path côté navigateur.
export interface BgJob {
  id: string; bookId: string; chapterIndex: number; chapterTitle: string; voice: string;
  status: "queued" | "running" | "done" | "error" | "cancelled"; error?: string; done: number; total: number; percent: number;
}
export const JOB_POLL_MS = 5000;
export const STATUS_LABEL: Record<BgJob["status"], string> = {
  queued: "En file", running: "En cours", done: "Terminé", error: "Erreur", cancelled: "Annulé",
};
export const isActiveJob = (j: BgJob) => j.status === "queued" || j.status === "running";
export const jobAudioUrl = (id: string) => `/api/voice/jobs/${encodeURIComponent(id)}/audio`;

async function getJson(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

/** Voix VoiceStudio ; lève une Error lisible si VoiceStudio est injoignable. */
export async function fetchStudioVoices(): Promise<StudioVoice[]> {
  return (await getJson(await fetch("/api/voice"))).voices;
}

export async function fetchJobs(bookId?: string): Promise<BgJob[]> {
  const q = bookId ? `?bookId=${encodeURIComponent(bookId)}` : "";
  return (await getJson(await fetch(`/api/voice/jobs${q}`, { cache: "no-store" }))).jobs;
}

export interface QueueInput {
  bookId: string; bookTitle: string; chapterIndex: number; chapterTitle: string;
  text: string; voice: string; speed: number; language: string;
}

/** Ajoute un chapitre à la file serveur ; la génération continue même si on quitte la page. */
export async function queueChapterJob(input: QueueInput): Promise<BgJob> {
  const res = await fetch("/api/voice/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return (await getJson(res)).job;
}

/** Tâche la plus utile pour un chapitre : MP3 prêt d'abord, sinon tâche en cours (titre identique pour éviter un ancien ordre). */
export function jobForChapter(jobs: BgJob[], bookId: string, index: number, title: string): BgJob | undefined {
  const mine = jobs.filter(j => j.bookId === bookId && j.chapterIndex === index && j.chapterTitle === title);
  return mine.find(j => j.status === "done") || mine.find(isActiveJob);
}
