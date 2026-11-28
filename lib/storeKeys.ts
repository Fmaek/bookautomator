// Données des livres gardées sur le serveur (data/store/) plutôt que dans le navigateur, limité à ~5 Mo.
// Pur (sans réseau ni fichier) : partagé par le navigateur et le serveur, testable avec `node --test`.

/** Livres, versions de chapitres, instantanés du livre. Rien d'autre ne peut être écrit par cette voie. */
const STORE_KEY = /^bookautomator_(books|versions_[\w-]{1,64}_\d{1,4}|snapshots_[\w-]{1,64})$/;

export function isStoreKey(key: unknown): key is string {
  return typeof key === "string" && STORE_KEY.test(key);
}

export const MAX_STORE_VALUE_CHARS = 60_000_000; // ~60 Mo de JSON : bien au-delà d'une très grosse bibliothèque
