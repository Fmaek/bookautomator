import { NextRequest, NextResponse } from "next/server";
import { readAll, removeKey, writeKey } from "@/lib/storeFiles";
import { isStoreKey, MAX_STORE_VALUE_CHARS } from "@/lib/storeKeys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Toute la bibliothèque enregistrée sur ce PC : { items: { clé: JSON en texte } }. */
export async function GET() {
  try {
    return NextResponse.json({ ok: true, items: await readAll() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Lecture impossible" }, { status: 500 });
  }
}

/** Enregistre une clé (?key=…) ; le corps est le JSON à garder, vérifié avant écriture. */
export async function PUT(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("key");
  if (!isStoreKey(key)) return NextResponse.json({ ok: false, error: "Clé de stockage refusée" }, { status: 400 });
  const value = await req.text();
  if (value.length > MAX_STORE_VALUE_CHARS) return NextResponse.json({ ok: false, error: "Données trop volumineuses" }, { status: 413 });
  try { JSON.parse(value); } catch { return NextResponse.json({ ok: false, error: "JSON invalide : rien n'a été écrit" }, { status: 400 }); }
  try {
    await writeKey(key, value);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Écriture impossible" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("key");
  if (!isStoreKey(key)) return NextResponse.json({ ok: false, error: "Clé de stockage refusée" }, { status: 400 });
  try {
    await removeKey(key);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Suppression impossible" }, { status: 500 });
  }
}
