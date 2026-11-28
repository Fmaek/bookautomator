import { NextRequest, NextResponse } from "next/server";
import { readPronRules, writePronRules } from "@/lib/pronunciationStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Dictionnaire de prononciation (liste de { from, to }). */
export async function GET() {
  try {
    return NextResponse.json({ ok: true, rules: await readPronRules() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Erreur" }, { status: 500 });
  }
}

/** Remplace tout le dictionnaire ; les règles invalides sont écartées. */
export async function PUT(req: NextRequest) {
  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ ok: false, error: "Corps JSON invalide" }, { status: 400 }); }
  const rules = (body as { rules?: unknown })?.rules;
  if (!Array.isArray(rules)) return NextResponse.json({ ok: false, error: "« rules » doit être une liste" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, rules: await writePronRules(rules) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Enregistrement impossible" }, { status: 500 });
  }
}
