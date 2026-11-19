import { NextRequest, NextResponse } from "next/server";
import { Agent, fetch as undiciFetch } from "undici";

// VoiceStudio tourne en local ; sur CPU un morceau de texte peut prendre plusieurs minutes.
export const maxDuration = 900;

// Le fetch de Node abandonne au bout de 5 min sans en-têtes de réponse : trop court pour une synthèse sur CPU.
const SLOW_SYNTHESIS = new Agent({ headersTimeout: 15 * 60_000, bodyTimeout: 15 * 60_000 });

const VOICESTUDIO = process.env.VOICESTUDIO_URL || "http://localhost:3900";
const MAX_CHARS = 4000; // l'API accepte 4096 caractères par appel
const VOICE_ID = /^[\w-]{1,64}$/;
const LANGUAGE = /^[a-z]{2}$/;

const unreachable = () => NextResponse.json(
  { ok: false, error: `VoiceStudio est injoignable (${VOICESTUDIO}). Lance l'application VoiceStudio puis réessaie.` },
  { status: 503 },
);

/** Voix disponibles : tes voix (profils clonés) d'abord, puis les voix génériques du moteur. */
export async function GET() {
  try {
    const res = await fetch(`${VOICESTUDIO}/v1/audio/voices`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return NextResponse.json({ ok: false, error: `VoiceStudio a répondu HTTP ${res.status}` }, { status: 502 });
    const data = await res.json();
    const voices = (Array.isArray(data.voices) ? data.voices : [])
      .map((v: { id?: string; voice_id?: string; name?: string; type?: string }) => ({
        id: String(v.id || v.voice_id || ""),
        name: String(v.name || v.id || ""),
        custom: v.type === "profile",
      }))
      .filter((v: { id: string }) => VOICE_ID.test(v.id))
      .sort((a: { custom: boolean }, b: { custom: boolean }) => Number(b.custom) - Number(a.custom));
    return NextResponse.json({ ok: true, voices });
  } catch {
    return unreachable();
  }
}

/** Synthèse d'un morceau de texte → MP3. */
export async function POST(req: NextRequest) {
  let body: { text?: unknown; voice?: unknown; speed?: unknown; language?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Corps JSON invalide" }, { status: 400 });
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX_CHARS)
    return NextResponse.json({ ok: false, error: `Texte vide ou trop long (max ${MAX_CHARS} caractères)` }, { status: 400 });
  const voice = typeof body.voice === "string" && VOICE_ID.test(body.voice) ? body.voice : "alloy";
  const speed = Math.min(2, Math.max(0.5, Number(body.speed) || 1));
  const language = typeof body.language === "string" && LANGUAGE.test(body.language) ? body.language : "fr";

  try {
    const res = await undiciFetch(`${VOICESTUDIO}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: text, voice, speed, language, response_format: "mp3" }),
      signal: req.signal, // arrêter la génération si l'utilisateur annule
      dispatcher: SLOW_SYNTHESIS,
    });
    if (!res.ok || !res.body) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      return NextResponse.json({ ok: false, error: `Synthèse refusée par VoiceStudio (HTTP ${res.status}) ${detail}` }, { status: 502 });
    }
    const audio = await res.arrayBuffer();
    return new NextResponse(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return new NextResponse(null, { status: 499 });
    const code = (e as { cause?: { code?: string } })?.cause?.code || "";
    if (code.includes("TIMEOUT"))
      return NextResponse.json({ ok: false, error: "VoiceStudio met trop de temps sur ce morceau (plus de 15 min). Choisis une voix plus légère ou active le GPU dans VoiceStudio." }, { status: 504 });
    return unreachable();
  }
}
