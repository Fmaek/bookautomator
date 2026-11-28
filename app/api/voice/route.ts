import { NextRequest, NextResponse } from "next/server";
import { Agent, fetch as undiciFetch } from "undici";
import { VOICESTUDIO, VOICE_ID, activeEngine, engineFor } from "@/lib/voiceStudio";
import { synthCloneHF } from "@/lib/hfVoice";
import { isWav } from "@/lib/wav";
import { pronounce } from "@/lib/pronunciationStore";
import { audioKey, getAudio, putAudio } from "@/lib/audioCache";

// VoiceStudio tourne en local ; sur CPU un morceau de texte peut prendre plusieurs minutes.
export const maxDuration = 900;

// Le fetch de Node abandonne au bout de 5 min sans en-têtes de réponse : trop court pour une synthèse sur CPU.
const SLOW_SYNTHESIS = new Agent({ headersTimeout: 15 * 60_000, bodyTimeout: 15 * 60_000 });

const MAX_CHARS = 4000; // l'API accepte 4096 caractères par appel
const LANGUAGE = /^[a-z]{2}$/;

const unreachable = () => NextResponse.json(
  { ok: false, error: `VoiceStudio est injoignable (${VOICESTUDIO}). Lance l'application VoiceStudio puis réessaie.` },
  { status: 503 },
);

/** « M1 » → « Homme 1 », « F3 » → « Femme 3 » (noms des voix prêtes de Supertonic). */
function presetName(id: string): string {
  const m = /^([MF])(\d+)$/.exec(id);
  return m ? `${m[1] === "M" ? "Homme" : "Femme"} ${m[2]}` : id;
}

/**
 * Voix disponibles : tes voix (profils clonés) d'abord — lues par le moteur de clonage si le moteur actif ne sait pas
 * cloner —, puis les voix prêtes du moteur actif ; à défaut, les voix génériques (alias OpenAI).
 */
export async function GET() {
  try {
    const [res, engine] = await Promise.all([
      fetch(`${VOICESTUDIO}/v1/audio/voices`, { signal: AbortSignal.timeout(10_000) }),
      activeEngine(),
    ]);
    if (!res.ok) return NextResponse.json({ ok: false, error: `VoiceStudio a répondu HTTP ${res.status}` }, { status: 502 });
    const data = await res.json();
    if (engine?.presets.length) {
      const profiles = (Array.isArray(data.voices) ? data.voices : [])
        .filter((v: { type?: string; id?: string }) => v.type === "profile" && VOICE_ID.test(String(v.id || "")))
        .map((v: { id: string; name?: string }) => ({ id: v.id, name: String(v.name || v.id), custom: true }));
      const presets = engine.presets.map(id => ({ id, name: presetName(id), custom: false }));
      return NextResponse.json({ ok: true, voices: [...profiles, ...presets] });
    }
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
  const raw = typeof body.text === "string" ? body.text.trim() : "";
  if (!raw || raw.length > MAX_CHARS)
    return NextResponse.json({ ok: false, error: `Texte vide ou trop long (max ${MAX_CHARS} caractères)` }, { status: 400 });
  const text = await pronounce(raw); // dictionnaire de prononciation (noms propres…)
  const voice = typeof body.voice === "string" && VOICE_ID.test(body.voice) ? body.voice : "alloy";
  const speed = Math.min(2, Math.max(0.5, Number(body.speed) || 1));
  const language = typeof body.language === "string" && LANGUAGE.test(body.language) ? body.language : "fr";
  // Déjà généré (même voix, même texte) : relu depuis le disque, instantané et sans quota.
  // La clé ne dépend que de la demande (pas du moteur détecté, qui peut varier juste après le démarrage de VoiceStudio).
  const asksLive = (body as { live?: unknown }).live === true;
  const cacheKey = audioKey(["voice-route", voice, language, speed, asksLive ? "live" : "studio", text]);
  const cached = await getAudio(cacheKey);
  if (cached) return new NextResponse(new Uint8Array(cached.audio), { headers: { "Content-Type": cached.type, "Cache-Control": "no-store" } });

  const engine = await engineFor(voice);
  const live = engine && asksLive;

  // Liseuse (live) avec une voix clonée : GPU gratuit Hugging Face (~2 s, WAV lu morceau par morceau).
  // Pas de secours sur CPU ici : plusieurs minutes par phrase bloqueraient la lecture.
  if (live) {
    try {
      const audio = await synthCloneHF(text, voice, language, req.signal);
      void putAudio(cacheKey, audio, isWav(audio));
      return new NextResponse(new Uint8Array(audio), { headers: { "Content-Type": isWav(audio) ? "audio/wav" : "audio/mpeg", "Cache-Control": "no-store" } });
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return new NextResponse(null, { status: 499 });
      return NextResponse.json({ ok: false, error: `${e instanceof Error ? e.message : "GPU gratuit indisponible"}. Réessaie plus tard ou génère le MP3 du chapitre.` }, { status: 503 });
    }
  }

  try {
    const res = await undiciFetch(`${VOICESTUDIO}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: engine, input: text, voice, speed, language, response_format: "mp3" }),
      signal: req.signal, // arrêter la génération si l'utilisateur annule
      dispatcher: SLOW_SYNTHESIS,
    });
    if (!res.ok || !res.body) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      // 429 = VoiceStudio occupé (une synthèse à la fois) : on le transmet pour que le client réessaie.
      return NextResponse.json({ ok: false, error: `Synthèse refusée par VoiceStudio (HTTP ${res.status}) ${detail}` }, { status: res.status === 429 ? 429 : 502 });
    }
    const audio = Buffer.from(await res.arrayBuffer());
    void putAudio(cacheKey, audio, false);
    return new NextResponse(new Uint8Array(audio), { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") return new NextResponse(null, { status: 499 });
    const code = (e as { cause?: { code?: string } })?.cause?.code || "";
    if (code.includes("TIMEOUT"))
      return NextResponse.json({ ok: false, error: "VoiceStudio met trop de temps sur ce morceau (plus de 15 min). Choisis une voix plus légère ou active le GPU dans VoiceStudio." }, { status: 504 });
    return unreachable();
  }
}
