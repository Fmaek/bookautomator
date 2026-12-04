import { fileStream } from "@/lib/fileStream";
import { promises as fs } from "node:fs";
import { NextRequest, NextResponse } from "next/server";
import { assembleBookFilm, bookFilmPath } from "../queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 600;

const SAFE_ID = /^[\w-]{1,64}$/;
const formatOf = (v: unknown) => (v === "9:16" ? "9:16" : "16:9") as "9:16" | "16:9";

/** Assemble le film du livre entier à partir des films de chapitres déjà terminés. */
export async function POST(req: NextRequest) {
  let body: { bookId?: unknown; format?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "Corps JSON invalide" }, { status: 400 }); }
  if (typeof body.bookId !== "string" || !SAFE_ID.test(body.bookId)) return NextResponse.json({ ok: false, error: "Identifiant de livre invalide" }, { status: 400 });
  try {
    const { chapters } = await assembleBookFilm(body.bookId, formatOf(body.format));
    return NextResponse.json({ ok: true, chapters });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Assemblage impossible" }, { status: 500 });
  }
}

/** Film du livre entier (MP4, lecture par plages). ?download=1 pour l'enregistrer. */
export async function GET(req: NextRequest) {
  const bookId = req.nextUrl.searchParams.get("bookId") || "";
  if (!SAFE_ID.test(bookId)) return NextResponse.json({ ok: false, error: "Identifiant de livre invalide" }, { status: 400 });
  const file = bookFilmPath(bookId, formatOf(req.nextUrl.searchParams.get("format")));
  let size: number;
  try { size = (await fs.stat(file)).size; } catch { return NextResponse.json({ ok: false, error: "Film du livre pas encore assemblé" }, { status: 404 }); }
  const headers: Record<string, string> = { "Content-Type": "video/mp4", "Content-Length": String(size), "Accept-Ranges": "bytes", "Cache-Control": "no-store" };
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.get("range") || "");
  if (range) {
    // « bytes=-N » : les N derniers octets (et non les N premiers).
    const start = range[1] ? Number(range[1]) : range[2] ? Math.max(0, size - Number(range[2])) : 0;
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new NextResponse(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    return new NextResponse(fileStream(file, { start, end }),
      { status: 206, headers: { ...headers, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${size}` } });
  }
  if (req.nextUrl.searchParams.get("download") === "1") headers["Content-Disposition"] = `attachment; filename="livre-anime-complet.mp4"`;
  return new NextResponse(fileStream(file), { headers });
}
