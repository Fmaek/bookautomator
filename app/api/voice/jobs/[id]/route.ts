import { NextRequest, NextResponse } from "next/server";
import { isSafeId, toView } from "@/lib/voiceJobs";
import { cancelOrDelete, retryJob } from "../queue";

export const runtime = "nodejs";

const badId = () => NextResponse.json({ ok: false, error: "Identifiant de tâche invalide" }, { status: 400 });

/** Annule une tâche en cours ou en file ; supprime une tâche terminée et son MP3. */
export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/voice/jobs/[id]">) {
  const { id } = await ctx.params;
  if (!isSafeId(id)) return badId();
  const result = await cancelOrDelete(id);
  if (!result) return NextResponse.json({ ok: false, error: "Tâche introuvable" }, { status: 404 });
  return NextResponse.json({ ok: true, result });
}

/** Relance une tâche en erreur ou annulée. */
export async function POST(_req: NextRequest, ctx: RouteContext<"/api/voice/jobs/[id]">) {
  const { id } = await ctx.params;
  if (!isSafeId(id)) return badId();
  const job = await retryJob(id);
  if (!job) return NextResponse.json({ ok: false, error: "Tâche introuvable ou non relançable" }, { status: 404 });
  return NextResponse.json({ ok: true, job: toView(job) });
}
