import { NextRequest, NextResponse } from "next/server";
import { parseAnimateInput } from "@/lib/animation";
import { createAnimateJob, listAnimateJobs } from "../queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SAFE_ID = /^[\w-]{1,64}$/;

/** Livres animés (option : ?bookId=…), le plus récent d'abord. Relance aussi la file après un redémarrage. */
export async function GET(req: NextRequest) {
  const bookId = req.nextUrl.searchParams.get("bookId");
  if (bookId !== null && !SAFE_ID.test(bookId)) return NextResponse.json({ ok: false, error: "Identifiant de livre invalide" }, { status: 400 });
  try {
    const jobs = (await listAnimateJobs())
      .filter(j => !bookId || j.bookId === bookId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(({ scenes, ...rest }) => ({ ...rest, total: scenes.length, scenes: scenes.map(s => ({ narration: s.narration.slice(0, 140), camera: s.camera })) }));
    return NextResponse.json({ ok: true, jobs });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Erreur" }, { status: 500 });
  }
}

/** Lance le rendu d'un livre animé à partir d'un storyboard validé. */
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Corps JSON invalide" }, { status: 400 });
  }
  const parsed = parseAnimateInput(body);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  try {
    const job = await createAnimateJob(parsed.value);
    return NextResponse.json({ ok: true, id: job.id }, { status: 201 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Erreur" }, { status: 500 });
  }
}
