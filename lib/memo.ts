// Côté serveur : petit cache mémoire à durée de vie, pour ne pas reposer la même question aux catalogues
// (Open Library, Gutenberg, Internet Archive, Wikisource) à chaque recherche ou vérification.
// shortcut: cache perdu au redémarrage du serveur, suffisant pour une app locale ; passer au disque si besoin.

const MAX_ENTRIES = 1000;
const store = new Map<string, { at: number; value: unknown }>();

/** Valeur gardée `ttlMs` ; une erreur ou une valeur refusée par `keep` n'est pas gardée (on réessaiera). */
export async function memo<T>(key: string, ttlMs: number, fn: () => Promise<T>, keep: (v: T) => boolean = () => true): Promise<T> {
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await fn();
  if (keep(value)) {
    store.delete(key); // réinsérée en dernier : la plus ancienne part en premier
    store.set(key, { at: Date.now(), value });
    if (store.size > MAX_ENTRIES) store.delete(store.keys().next().value!);
  }
  return value;
}

/** Relance une source qui a échoué (coupure réseau, 5xx passager) avant d'abandonner. */
export async function retry<T>(fn: () => Promise<T>, tries = 2, delayMs = 1500): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= tries) throw e;
      await new Promise(r => setTimeout(r, delayMs * i));
    }
  }
}
