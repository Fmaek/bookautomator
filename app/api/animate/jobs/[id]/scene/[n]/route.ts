import { promises as fs } from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { findAnimateJob, jobDir } from "../../../../queue";

export const runtime = "nodejs";

const SAFE_ID = /^[\w-]{1,64}$/;

/** Image d'une scène déjà générée (aperçu pendant le rendu). */
export async function GET(_req: NextRequest, ctx: RouteContext<"/api/animate/jobs/[id]/scene/[n]">) {
  const { id, n } = await ctx.params;
  const index = Number(n);
  if (!SAFE_ID.test(id) || !Number.isInteger(index) || index < 0 || index > 100) return NextResponse.json({ ok: false, error: "Paramètres invalides" }, { status: 400 });
  if (!(await findAnimateJob(id))) return NextResponse.json({ ok: false, error: "Livre animé introuvable" }, { status: 404 });
  try {
    const img = await fs.readFile(path.join(jobDir(id), `s${index}.webp`));
    return new NextResponse(new Uint8Array(img), { headers: { "Content-Type": "image/webp", "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false, error: "Image pas encore prête" }, { status: 404 });
  }
}
