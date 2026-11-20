import { NextRequest, NextResponse } from "next/server";
import { isSafeId, parseJobInput, toView } from "@/lib/voiceJobs";
import { createJob, listJobs } from "./queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Liste des tâches (option : ?bookId=…), la plus récente d'abord. Relance aussi la file après un redémarrage. */
export async function GET(req: NextRequest) {
  const bookId = req.nextUrl.searchParams.get("bookId");
  if (bookId !== null && !isSafeId(bookId)) return NextResponse.json({ ok: false, error: "Identifiant de livre invalide" }, { status: 400 });
  try {
    const jobs = (await listJobs())
      .filter(j => !bookId || j.bookId === bookId)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(toView);
    return NextResponse.json({ ok: true, jobs });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Erreur" }, { status: 500 });
  }
}

/** Crée une tâche de voix off pour un chapitre. */
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Corps JSON invalide" }, { status: 400 });
  }
  const parsed = parseJobInput(body);
  if (!parsed.ok) return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  try {
    const job = await createJob(parsed.value);
    return NextResponse.json({ ok: true, job: toView(job) }, { status: 201 });
  } catch (e) {
    const status = (e as { status?: number }).status || 500;
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Erreur" }, { status });
  }
}
