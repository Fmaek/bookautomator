// Côté serveur : voix off en MP3 pour un texte, partagée par la file des chapitres audio et le livre animé.
// Voix clonée : VoxCPM en ligne (sans quota GPU) puis VoiceStudio sur CPU en secours. Voix prête : VoiceStudio.
// Toujours du MP3, pour que les morceaux d'un même chapitre s'assemblent.
import { Agent, fetch as undiciFetch } from "undici";
import { VOICESTUDIO, CLONE_SETTINGS, engineFor } from "./voiceStudio";
import { synthCloneHF } from "./hfVoice";
import { pronounce } from "./pronunciationStore";
import { audioKey, getAudio, putAudio } from "./audioCache";

// Sur CPU, un morceau peut prendre plusieurs minutes avant les premiers octets.
const SLOW_SYNTHESIS = new Agent({ headersTimeout: 15 * 60_000, bodyTimeout: 15 * 60_000 });

export async function speakMp3(raw: string, voice: string, language: string, speed: number, signal: AbortSignal): Promise<Buffer> {
  const text = await pronounce(raw); // dictionnaire de prononciation (noms propres…)
  // Même phrase déjà dite par cette voix (relance d'un film, chapitre refait) : relue depuis le disque.
  const key = audioKey(["speak-mp3", voice, language, speed, text]);
  const cached = await getAudio(key);
  if (cached && cached.type === "audio/mpeg") return cached.audio;
  const audio = await synthesize(text, voice, language, speed, signal);
  void putAudio(key, audio, false);
  return audio;
}

// Moteurs de voix clonée, dans l'ordre où la liseuse les essaie (lib/hfVoice.ts, PROVIDERS).
const CLONE_ENGINES = ["VoxCPM", "OmniVoice"];
const LOCKED_TRIES = 3;

/**
 * Morceau de voix off d'un film : la même voix que la liseuse, sans mélange de moteurs dans un film.
 * Voix clonée : `engine` vide → premier moteur qui répond (VoxCPM puis OmniVoice), renvoyé pour être imposé
 * aux morceaux suivants ; `engine` donné → ce moteur seul, réessayé, jamais remplacé. Voix prête : VoiceStudio, vitesse 1.
 * L'audio peut être du MP3 (VoxCPM, VoiceStudio) ou du WAV (OmniVoice) : ffmpeg réencode à l'assemblage.
 */
export async function speakFilmPiece(raw: string, voice: string, language: string, engine: string | undefined,
  signal: AbortSignal): Promise<{ audio: Buffer; engine: string }> {
  const text = await pronounce(raw);
  if (!(await engineFor(voice))) return { audio: await speakMp3(raw, voice, language, 1, signal), engine: "VoiceStudio" };
  const candidates = engine ? Array(LOCKED_TRIES).fill(engine) : CLONE_ENGINES;
  const errors: string[] = [];
  for (const name of candidates) {
    const key = audioKey(["film-voice", name, voice, language, text]);
    const cached = await getAudio(key);
    if (cached) return { audio: cached.audio, engine: name };
    try {
      const audio = await synthCloneHF(text, voice, language, signal, [name]);
      void putAudio(key, audio, false);
      return { audio, engine: name };
    } catch (e) {
      if (signal.aborted) throw e;
      errors.push(e instanceof Error ? e.message : "erreur");
    }
  }
  throw new Error(engine
    ? `La voix ${engine} de ce film ne répond plus (${errors.at(-1)}) : relance la tâche plus tard, la même voix sera gardée.`
    : `Voix clonée indisponible (${errors.join(" ; ")})`);
}

async function synthesize(text: string, voice: string, language: string, speed: number, signal: AbortSignal): Promise<Buffer> {
  const engine = await engineFor(voice);
  if (engine) {
    try {
      return await synthCloneHF(text, voice, language, signal, ["VoxCPM"]);
    } catch (e) {
      if (signal.aborted) throw e;
    }
  }
  let res;
  try {
    res = await undiciFetch(`${VOICESTUDIO}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: engine, input: text, voice, language, response_format: "mp3",
        speed: engine ? CLONE_SETTINGS.speed : speed,
      }),
      signal,
      dispatcher: SLOW_SYNTHESIS,
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new Error(`VoiceStudio injoignable (${VOICESTUDIO}) ou trop lent : relance la tâche quand il tourne.`);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`Synthèse refusée par VoiceStudio (HTTP ${res.status}) ${detail}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 100) throw new Error("VoiceStudio a renvoyé un audio vide");
  return buf;
}
