import { createReadStream, promises as fs } from "node:fs";
import { Readable } from "node:stream";
import { NextRequest, NextResponse } from "next/server";
import { chapterAudioPath, isSafeId } from "@/lib/voiceJobs";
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
  const headers: Record<string, string> = { "Content-Type": "audio/mpeg", "Content-Length": String(size), "Cache-Control": "no-store" };
  if (req.nextUrl.searchParams.get("download") === "1") {
    const name = `${job.bookTitle || "livre"} - ${job.chapterIndex + 1}. ${job.chapterTitle}.mp3`;
    headers["Content-Disposition"] = `attachment; filename="chapitre-${job.chapterIndex + 1}.mp3"; filename*=UTF-8''${encodeURIComponent(name)}`;
  }
  const stream = Readable.toWeb(createReadStream(file)) as ReadableStream;
  return new NextResponse(stream, { headers });
}
