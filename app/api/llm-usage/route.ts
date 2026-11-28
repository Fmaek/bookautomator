import { NextResponse } from "next/server";
import { llmChain, ollamaReady } from "@/lib/llm";
import { readUsage } from "@/lib/llmUsage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Consommation de l'IA aujourd'hui, maillon par maillon, pour la jauge de la barre latérale. */
export async function GET() {
  try {
    const [usage, ollama] = await Promise.all([readUsage(), ollamaReady()]);
    const links = llmChain().map(l => {
      const used = usage.byModel[l.id] ?? { tokens: 0, requests: 0 };
      const ratio = l.dailyTokens ? used.tokens / l.dailyTokens : l.dailyRequests ? used.requests / l.dailyRequests : 0;
      return { ...l, ...used, left: Math.max(0, Math.round((1 - ratio) * 100)), ready: l.provider === "ollama" ? ollama : true };
    });
    return NextResponse.json({ ok: true, date: usage.date, links, last: usage.last ?? null });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Erreur" }, { status: 500 });
  }
}
