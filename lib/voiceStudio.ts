// Côté serveur : moteur actif de VoiceStudio et choix du moteur pour chaque voix.
// Le moteur actif (ex. Supertonic-3, rapide) peut ne pas savoir cloner : les voix perso (profils clonés)
// sont alors envoyées à un moteur de clonage, via le champ `model` de /v1/audio/speech.

export const VOICESTUDIO = process.env.VOICESTUDIO_URL || "http://localhost:3900";
// shortcut: moteur de clonage fixe (déjà installé) ; le rendre réglable si d'autres moteurs de clonage sont installés.
export const CLONE_ENGINE = process.env.VOICESTUDIO_CLONE_ENGINE || "moss-tts-nano";
export const VOICE_ID = /^[\w-]{1,64}$/;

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
  cache = { at: Date.now(), engine };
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
