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
