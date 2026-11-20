// Illustrations des livres, stockées dans IndexedDB (localStorage est limité à ~5 Mo).
// Clé : `${bookId}:${chapterIndex}`, valeur : Blob. IndexedDB absent ou en erreur → null, jamais d'exception.

const DB_NAME = "bookautomator";
const STORE = "illustrations";

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  dbPromise ??= new Promise(resolve => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { dbPromise = null; resolve(null); };
    } catch { dbPromise = null; resolve(null); }
  });
  return dbPromise;
}

/** Exécute une requête sur le store ; renvoie null si IndexedDB est indisponible ou échoue. */
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
}

const key = (bookId: string, idx: number) => `${bookId}:${idx}`;

export async function saveIllustration(bookId: string, idx: number, blob: Blob): Promise<boolean> {
  return (await run("readwrite", s => s.put(blob, key(bookId, idx)))) !== null;
}

export async function getIllustration(bookId: string, idx: number): Promise<Blob | null> {
  const v = await run<unknown>("readonly", s => s.get(key(bookId, idx)));
  return v instanceof Blob ? v : null;
}

export function getBookIllustrations(bookId: string, count: number): Promise<(Blob | null)[]> {
  return Promise.all(Array.from({ length: count }, (_, i) => getIllustration(bookId, i)));
}

export async function deleteBookIllustrations(bookId: string): Promise<void> {
  // Bornes de clé : toutes les chaînes « bookId:… » (« ; » suit « : » en ASCII).
  await run("readwrite", s => s.delete(IDBKeyRange.bound(`${bookId}:`, `${bookId};`, false, true)));
}

/**
 * Suit les chapitres réordonnés / supprimés : `order[nouvelIndex] = ancienIndex` (null = nouveau chapitre, sans image).
 * Les illustrations des chapitres supprimés sont effacées.
 */
export async function remapIllustrations(bookId: string, order: (number | null)[], oldCount: number): Promise<void> {
  const old = await getBookIllustrations(bookId, oldCount);
  await deleteBookIllustrations(bookId);
  await Promise.all(order.map((from, to) => {
    const blob = from === null ? null : old[from];
    return blob ? saveIllustration(bookId, to, blob) : Promise.resolve(true);
  }));
}

/** Blob → data URL (pour l'iframe srcDoc de la version livre). */
export function blobToDataUrl(blob: Blob): Promise<string | null> {
  return new Promise(resolve => {
    const r = new FileReader();
    r.onload = () => resolve(typeof r.result === "string" ? r.result : null);
    r.onerror = () => resolve(null);
    r.readAsDataURL(blob);
  });
}
