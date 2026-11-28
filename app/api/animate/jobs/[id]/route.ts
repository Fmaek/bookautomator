import { NextRequest, NextResponse } from "next/server";
import { cancelOrDeleteAnimate, retryAnimateJob } from "../../queue";

export const runtime = "nodejs";

const SAFE_ID = /^[\w-]{1,64}$/;

/** Annule un rendu en cours, ou supprime un livre animé terminé (et ses fichiers). */
export async function DELETE(_req: NextRequest, ctx: RouteContext<"/api/animate/jobs/[id]">) {
  const { id } = await ctx.params;
  if (!SAFE_ID.test(id)) return NextResponse.json({ ok: false, error: "Identifiant invalide" }, { status: 400 });
  const result = await cancelOrDeleteAnimate(id);
  if (!result) return NextResponse.json({ ok: false, error: "Livre animé introuvable" }, { status: 404 });
  return NextResponse.json({ ok: true, result });
}

/** Relance un rendu en erreur ou annulé (les scènes déjà faites sont gardées). */
export async function POST(_req: NextRequest, ctx: RouteContext<"/api/animate/jobs/[id]">) {
  const { id } = await ctx.params;
  if (!SAFE_ID.test(id)) return NextResponse.json({ ok: false, error: "Identifiant invalide" }, { status: 400 });
  const job = await retryAnimateJob(id);
  if (!job) return NextResponse.json({ ok: false, error: "Rien à relancer" }, { status: 409 });
  return NextResponse.json({ ok: true });
}
