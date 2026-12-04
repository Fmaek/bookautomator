// Côté serveur : synthèse d'une voix clonée via des Spaces Hugging Face (choix de l'auteur, 2026-11-21).
// 1. VoxCPM (openbmb/VoxCPM-Demo) : ne consomme pas le quota GPU gratuit du compte, ~10 s par morceau.
// 2. OmniVoice (k2-fsa/OmniVoice) en secours : ~2 s, mais quota ZeroGPU vite épuisé (compte puis anonyme).
// L'audio de référence du profil VoiceStudio est envoyé à ces Spaces.
import { VOICESTUDIO, CLONE_SETTINGS, languageName } from "./voiceStudio";
import { isMp3, isWav } from "./wav";

const auth = (): Record<string, string> => (process.env.HF_TOKEN ? { Authorization: `Bearer ${process.env.HF_TOKEN}` } : {});
// Délai gardé même quand l'appelant passe son signal d'annulation : sinon un Space muet bloque sans fin.
export const within = (ms: number, signal?: AbortSignal) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));
const REF_TTL_MS = 20 * 60_000; // les fichiers envoyés aux Spaces sont temporaires : on les renvoie régulièrement

interface Reference { audio: ArrayBuffer; text: string }
type FileRef = { path: string; meta: { _type: "gradio.FileData" } };

interface Provider {
  name: string;
  space: string;
  endpoint: string;
  identities: () => Record<string, string>[];
  data: (text: string, language: string, ref: FileRef, refText: string) => unknown[];
}

const PROVIDERS: Provider[] = [
  {
    name: "VoxCPM",
    space: process.env.HF_VOXCPM_SPACE || "https://openbmb-voxcpm-demo.hf.space",
    endpoint: "generate",
    identities: () => [{}],
    // texte, consigne de style, audio de référence, utiliser le texte de référence, texte de référence, CFG, normaliser, débruiter
    data: (text, _lang, ref, refText) => [text, "", ref, !!refText, refText, 2.0, true, false],
  },
  {
    name: "OmniVoice",
    space: process.env.HF_OMNIVOICE_SPACE || "https://k2-fsa-omnivoice.hf.space",
    endpoint: "_clone_fn",
    // Quota du compte (jeton) d'abord, puis quota anonyme : les deux s'ajoutent quand l'un est épuisé.
    identities: () => (process.env.HF_TOKEN ? [auth(), {}] : [{}]),
    data: (text, lang, ref, refText) => [text, languageName(lang), ref, refText, "",
      CLONE_SETTINGS.num_step, 2.0, true, CLONE_SETTINGS.speed, null, true, CLONE_SETTINGS.postprocess_output],
  },
];

const references = new Map<string, Reference & { at: number }>();
const uploads = new Map<string, { path: string; at: number }>();

/** Audio et texte de référence du profil VoiceStudio (gardés en mémoire un moment). */
async function reference(voice: string): Promise<Reference> {
  const cached = references.get(voice);
  if (cached && Date.now() - cached.at < REF_TTL_MS) return cached;
  const profile = await fetch(`${VOICESTUDIO}/profiles/${encodeURIComponent(voice)}`, { signal: AbortSignal.timeout(10_000) });
  if (!profile.ok) throw new Error(`Profil de voix introuvable dans VoiceStudio (HTTP ${profile.status})`);
  const { ref_text } = await profile.json() as { ref_text?: string };
  const audio = await fetch(`${VOICESTUDIO}/profiles/${encodeURIComponent(voice)}/audio`, { signal: AbortSignal.timeout(30_000) });
  if (!audio.ok) throw new Error("Audio de référence de la voix indisponible dans VoiceStudio");
  const entry = { audio: await audio.arrayBuffer(), text: ref_text || "", at: Date.now() };
  references.set(voice, entry);
  return entry;
}

/** Envoie l'audio de référence à un Space (une fois par période) et renvoie son chemin côté Space. */
async function upload(space: string, voice: string, ref: Reference, headers: Record<string, string>): Promise<FileRef> {
  const key = `${space}|${voice}`;
  const cached = uploads.get(key);
  if (!cached || Date.now() - cached.at >= REF_TTL_MS) {
    const form = new FormData();
    form.append("files", new Blob([ref.audio], { type: "audio/wav" }), "reference.wav");
    const up = await fetch(`${space}/gradio_api/upload`, { method: "POST", body: form, headers, signal: AbortSignal.timeout(60_000) });
    if (!up.ok) throw new Error(`Envoi de la voix refusé (HTTP ${up.status})`);
    const [path] = await up.json() as string[];
    uploads.set(key, { path, at: Date.now() });
  }
  return { path: uploads.get(key)!.path, meta: { _type: "gradio.FileData" } };
}

/** Résultat d'un appel Gradio : le flux se termine par « event: complete » (données) ou « event: error ». */
export function parseEvents(stream: string): string {
  for (const block of stream.split(/\n\n+/)) {
    const event = /^event: (\w+)/m.exec(block)?.[1];
    const data = /^data: (.*)$/m.exec(block)?.[1];
    if (event === "error") throw new Error(data && data !== "null" ? data.slice(0, 200) : "quota atteint ou Space occupé");
    if (event === "complete" && data) {
      const file = (JSON.parse(data) as unknown[]).find((x): x is { url: string } => !!x && typeof x === "object" && "url" in x && !!(x as { url?: string }).url);
      if (file) return file.url;
    }
  }
  throw new Error("réponse inattendue");
}

async function callProvider(p: Provider, text: string, voice: string, language: string, ref: Reference,
  headers: Record<string, string>, signal?: AbortSignal): Promise<Buffer> {
  const file = await upload(p.space, voice, ref, headers);
  const call = await fetch(`${p.space}/gradio_api/call/${p.endpoint}`, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ data: p.data(text, language, file, ref.text) }), signal: within(60_000, signal),
  });
  if (!call.ok) throw new Error(`HTTP ${call.status}`);
  const { event_id } = await call.json() as { event_id: string };
  const result = await fetch(`${p.space}/gradio_api/call/${p.endpoint}/${event_id}`, { headers, signal: within(300_000, signal) });
  const url = parseEvents(await result.text());
  const audio = await fetch(url, { headers, signal: within(60_000, signal) });
  const buf = Buffer.from(await audio.arrayBuffer());
  if (!audio.ok || !(isWav(buf) || isMp3(buf))) throw new Error("audio illisible");
  return buf;
}

/**
 * Audio (MP3 pour VoxCPM, WAV pour OmniVoice) de `text` dans la voix clonée `voice` (profil VoiceStudio).
 * `only` restreint les Spaces utilisés (ex. la file MP3 n'accepte que du MP3 pour assembler les morceaux). Lève une Error lisible.
 */
export async function synthCloneHF(text: string, voice: string, language: string, signal?: AbortSignal, only?: string[]): Promise<Buffer> {
  const ref = await reference(voice);
  const errors: string[] = [];
  for (const p of PROVIDERS.filter(x => !only || only.includes(x.name))) {
    for (const headers of p.identities()) {
      try {
        return await callProvider(p, text, voice, language, ref, headers, signal);
      } catch (e) {
        if (signal?.aborted) throw e;
        errors.push(`${p.name} : ${e instanceof Error ? e.message : "erreur"}`);
      }
    }
  }
  throw new Error(`Voix en ligne indisponible (${errors.join(" ; ")})`);
}
