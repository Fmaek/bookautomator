import { createReadStream, promises as fs } from "node:fs";
import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import { chapterAudioPath, isSafeId } from "@/lib/voiceJobs";
import { isWav } from "@/lib/wav";
import { AUDIO_ROOT, findJob } from "../../queue";

export const runtime = "nodejs";

/** MP3 d'une tâche terminée. Le chemin vient de l'état serveur (ids validés), jamais du client. ?download=1 pour enregistrer. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/voice/jobs/[id]/audio">) {
  const { id } = await ctx.params;
  if (!isSafeId(id)) return NextResponse.json({ ok: false, error: "Identifiant de tâche invalide" }, { status: 400 });
  const job = await findJob(id);
  if (!job || job.status !== "done") return NextResponse.json({ ok: false, error: "Audio pas encore prêt" }, { status: 404 });
  const file = chapterAudioPath(AUDIO_ROOT, job.bookId, job.chapterIndex);
  let size: number;
  try {
    size = (await fs.stat(file)).size;
  } catch {
    return NextResponse.json({ ok: false, error: "Fichier audio introuvable sur le disque" }, { status: 404 });
  }
  // Voix clonée → WAV, voix prête → MP3 (même nom de fichier sur le disque) : le type vient des premiers octets.
  const head = Buffer.alloc(12);
  const fh = await fs.open(file, "r");
  try { await fh.read(head, 0, 12, 0); } finally { await fh.close(); }
  const ext = isWav(head) ? "wav" : "mp3";
  const headers: Record<string, string> = { "Content-Type": ext === "wav" ? "audio/wav" : "audio/mpeg", "Content-Length": String(size), "Cache-Control": "no-store" };
  if (req.nextUrl.searchParams.get("download") === "1") {
    const name = `${job.bookTitle || "livre"} - ${job.chapterIndex + 1}. ${job.chapterTitle}.${ext}`;
    headers["Content-Disposition"] = `attachment; filename="chapitre-${job.chapterIndex + 1}.${ext}"; filename*=UTF-8''${encodeURIComponent(name)}`;
  }
  const stream = Readable.toWeb(createReadStream(file)) as ReadableStream;
  return new NextResponse(stream, { headers });
}
