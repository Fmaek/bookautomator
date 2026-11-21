// Côté serveur : moteur actif de VoiceStudio et choix du moteur pour chaque voix.
// Le moteur actif (ex. Supertonic-3, rapide) peut ne pas savoir cloner : les voix perso (profils clonés)
// sont alors envoyées à un moteur de clonage, via le champ `model` de /v1/audio/speech.

export const VOICESTUDIO = process.env.VOICESTUDIO_URL || "http://localhost:3900";
// OmniVoice : seul moteur testé qui reproduit fidèlement une voix clonée (MOSS-TTS-Nano saute et déforme des mots).
// Lent sur CPU (~1 min par phrase) : réservé aux MP3 générés en arrière-plan.
export const CLONE_ENGINE = process.env.VOICESTUDIO_CLONE_ENGINE || "omnivoice";
export const VOICE_ID = /^[\w-]{1,64}$/;

// Réglages validés à l'écoute pour une voix clonée (OmniVoice sur CPU) : langue forcée, débit naturel, calcul allégé.
export const CLONE_SETTINGS = { speed: 1.15, num_step: 16, postprocess_output: false } as const;
const LANGUAGE_NAMES: Record<string, string> = { fr: "French", en: "English", es: "Spanish", de: "German", it: "Italian", pt: "Portuguese" };
/** « fr » → « French » : OmniVoice prononce mal quand la langue reste en détection automatique. */
export const languageName = (code: string): string => LANGUAGE_NAMES[code] || code;

export interface ActiveEngine { id: string; presets: string[]; cloning: boolean }

// Voix génériques acceptées par VoiceStudio (alias OpenAI) : elles ne sont pas des voix clonées.
const OPENAI_ALIASES = new Set(["alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse", "marin", "cedar", "default"]);
const CACHE_MS = 30_000; // évite une requête /engines/tts par morceau de texte
let cache: { at: number; engine: ActiveEngine | null } | null = null;

/** Moteur actif : ses voix prêtes (ex. Supertonic-3 : M1…F5) et s'il sait cloner. null si VoiceStudio ne répond pas. */
export async function activeEngine(): Promise<ActiveEngine | null> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.engine;
  let engine: ActiveEngine | null = null;
  try {
    const res = await fetch(`${VOICESTUDIO}/engines/tts`, { signal: AbortSignal.timeout(10_000) });
    if (res.ok) {
      const data = await res.json();
      const b = (Array.isArray(data.backends) ? data.backends : []).find((x: { id?: string }) => x.id === data.active);
      if (b) engine = {
        id: String(b.id),
        presets: (Array.isArray(b.preset_voices) ? b.preset_voices : []).map(String).filter((v: string) => VOICE_ID.test(v)),
        cloning: b.supports_cloning !== false,
      };
    }
  } catch { /* VoiceStudio injoignable : engine reste null */ }
  // Un échec (VoiceStudio en train de démarrer) n'est pas gardé : sinon une voix clonée passerait pour une voix prête.
  cache = engine ? { at: Date.now(), engine } : null;
  return engine;
}

/**
 * Moteur à demander pour cette voix (champ `model`), ou undefined pour le moteur actif :
 * une voix clonée va au moteur de clonage quand le moteur actif ne sait pas cloner.
 */
export async function engineFor(voice: string): Promise<string | undefined> {
  const engine = await activeEngine();
  if (!engine || engine.cloning) return undefined;
  const isClone = !engine.presets.includes(voice) && !OPENAI_ALIASES.has(voice.toLowerCase());
  return isClone ? CLONE_ENGINE : undefined;
}
