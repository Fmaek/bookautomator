// Limite de débit en fenêtre glissante, sans dépendance : utilisable dans proxy.ts (runtime Node.js) et testable avec une horloge injectée.
// shortcut: compteurs en mémoire, propres à chaque instance du serveur ; remplacer par un stockage partagé (Redis/Upstash) si déploiement multi-instances (Vercel, plusieurs workers).

export type RateRule = { prefix: string; limit: number; windowMs: number };

const MINUTE = 60_000;

// Seuils pensés pour un usage humain : le studio écrit un chapitre en 1 à 3 appels /api/write séquentiels
// (chapitre, relance éventuelle, résumé), chacun prenant plusieurs secondes ; une boucle folle dépasse vite.
export const RATE_RULES: RateRule[] = [
  { prefix: "/api/write", limit: 60, windowMs: MINUTE },
  { prefix: "/api/style-corpus", limit: 20, windowMs: MINUTE },
  { prefix: "/api/illustration", limit: 20, windowMs: MINUTE },
  { prefix: "/api/generate-cover", limit: 20, windowMs: MINUTE },
  { prefix: "/api/generate-music", limit: 20, windowMs: MINUTE },
  { prefix: "/api/wan-video", limit: 20, windowMs: MINUTE },
  { prefix: "/api/voice", limit: 20, windowMs: MINUTE }, // couvre aussi /api/voice/clone
  { prefix: "/api/video-script", limit: 30, windowMs: MINUTE },
  { prefix: "/api/trends", limit: 30, windowMs: MINUTE },
  { prefix: "/api/search-books", limit: 30, windowMs: MINUTE },
  { prefix: "/api/auth/login", limit: 10, windowMs: MINUTE }, // freine la force brute sur le mot de passe
];

/** Règle applicable au chemin (préfixe exact ou sous-chemin), sinon undefined. */
export function ruleFor(pathname: string, rules: RateRule[] = RATE_RULES): RateRule | undefined {
  return rules.find(r => pathname === r.prefix || pathname.startsWith(r.prefix + "/"));
}

export type RateResult = { ok: true } | { ok: false; retryAfterSec: number };

const SWEEP_THRESHOLD = 10_000;

export function createRateLimiter(now: () => number = Date.now) {
  const hits = new Map<string, number[]>();

  const recent = (key: string, windowMs: number, t: number) => (hits.get(key) ?? []).filter(ts => t - ts < windowMs);

  /** Compte une requête pour toutes les clés ; refuse (sans compter) si l'une d'elles a atteint la limite. */
  function hit(keys: string[], rule: RateRule): RateResult {
    const t = now();
    if (hits.size > SWEEP_THRESHOLD) {
      for (const [k, list] of hits) if (!list.some(ts => t - ts < rule.windowMs)) hits.delete(k);
    }
    const scoped = keys.map(k => `${rule.prefix}|${k}`);
    const lists = scoped.map(k => recent(k, rule.windowMs, t));
    const full = lists.filter(l => l.length >= rule.limit);
    if (full.length > 0) {
      const oldest = Math.min(...full.map(l => l[l.length - rule.limit]));
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil((oldest + rule.windowMs - t) / 1000)) };
    }
    scoped.forEach((k, i) => hits.set(k, [...lists[i], t]));
    return { ok: true };
  }

  return { hit };
}
