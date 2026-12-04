import { fileStream } from "@/lib/fileStream";
import { promises as fs } from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import { finalVideo, findAnimateJob } from "../../../queue";

export const runtime = "nodejs";

const SAFE_ID = /^[\w-]{1,64}$/;

/** Film terminé (MP4). Le chemin vient de l'état serveur, jamais du client. ?download=1 pour enregistrer. */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/animate/jobs/[id]/video">) {
  const { id } = await ctx.params;
  if (!SAFE_ID.test(id)) return NextResponse.json({ ok: false, error: "Identifiant invalide" }, { status: 400 });
  const job = await findAnimateJob(id);
  if (!job || job.status !== "done") return NextResponse.json({ ok: false, error: "Vidéo pas encore prête" }, { status: 404 });
  const file = finalVideo(id);
  let size: number;
  try { size = (await fs.stat(file)).size; } catch { return NextResponse.json({ ok: false, error: "Fichier vidéo introuvable" }, { status: 404 }); }
  const headers: Record<string, string> = { "Content-Type": "video/mp4", "Content-Length": String(size), "Accept-Ranges": "bytes", "Cache-Control": "no-store" };
  // Lecture par plages : le lecteur vidéo du navigateur peut avancer dans le film sans tout recharger.
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") || "");
  if (range) {
    // « bytes=-N » : les N derniers octets (et non les N premiers).
    const start = range[1] ? Number(range[1]) : range[2] ? Math.max(0, size - Number(range[2])) : 0;
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const stream = fileStream(file, { start, end });
    return new NextResponse(stream, { status: 206, headers: { ...headers, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${size}` } });
  }
  if (req.nextUrl.searchParams.get("download") === "1") {
    const name = `${job.bookTitle || "livre"} - ${job.chapterIndex + 1}. ${job.chapterTitle}.mp4`;
    headers["Content-Disposition"] = `attachment; filename="livre-anime.mp4"; filename*=UTF-8''${encodeURIComponent(name)}`;
  }
  return new NextResponse(fileStream(file), { headers });
}
