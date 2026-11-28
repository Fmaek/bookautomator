// Côté navigateur : livres, versions de chapitres et instantanés gardés sur le serveur (data/store/), plus
// dans le stockage du navigateur (limité à ~5 Mo). Une copie en mémoire, chargée une fois au démarrage
// (voir StoreGate), permet de lire sans attendre : le reste du code garde ses lectures synchrones.
// Chaque écriture part au serveur dans l'ordre ; en cas d'échec, elle est réessayée et la page prévient
// avant de se fermer tant que quelque chose n'est pas enregistré.
import { isStoreKey } from "./storeKeys";
import { mergeById } from "./backup";
import type { Book } from "./books";

const BOOKS_STORE_KEY = "bookautomator_books"; // même clé que lib/books (import direct impossible : books importe ce module)

export const STORE_EVENT = "bookautomator:store"; // données chargées ou modifiées dans un autre onglet
export const STORE_STATUS_EVENT = "bookautomator:store-status"; // enregistrement en attente ou en erreur

const memory = new Map<string, string>();
let hydrated = false;
let hydrating: Promise<"ready" | "unauthenticated"> | null = null;
const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("bookautomator-store") : null;

const pending = new Map<string, string | null>(); // null = suppression
let flushing = false;
let lastError: string | null = null;
const MAX_RETRY_MS = 30_000;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

function localGet(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** Lecture synchrone. Avant le chargement (ou pour une clé non gérée), lit l'ancien stockage du navigateur. */
export function storeGet(key: string): string | null {
  if (!isStoreKey(key) || !hydrated) return localGet(key);
  return memory.get(key) ?? null;
}

export function storeSet(key: string, value: string): void {
  if (!isStoreKey(key) || !hydrated) { localStorage.setItem(key, value); return; }
  memory.set(key, value);
  pending.set(key, value);
  void flush();
}

export function storeRemove(key: string): void {
  if (!isStoreKey(key) || !hydrated) { try { localStorage.removeItem(key); } catch { /* rien à retirer */ } return; }
  memory.delete(key);
  pending.set(key, null);
  void flush();
}

/** Ce qui reste à enregistrer, et la dernière erreur (affichées par StoreGate). */
export function storeStatus(): { unsaved: number; error: string | null } {
  return { unsaved: pending.size + (flushing ? 1 : 0), error: lastError };
}
const emitStatus = () => window.dispatchEvent(new Event(STORE_STATUS_EVENT));

async function send(key: string, value: string | null): Promise<void> {
  const res = await fetch(`/api/store?key=${encodeURIComponent(key)}`,
    value === null ? { method: "DELETE" } : { method: "PUT", headers: { "Content-Type": "application/json" }, body: value });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `HTTP ${res.status}`);
  }
}

async function flush(): Promise<void> {
  if (flushing) return;
  flushing = true;
  emitStatus();
  let failures = 0;
  try {
    while (pending.size) {
      const [key, value] = pending.entries().next().value as [string, string | null];
      pending.delete(key);
      try {
        await send(key, value);
        failures = 0;
        lastError = null;
        channel?.postMessage({ key });
      } catch (e) {
        // Une écriture plus récente de la même clé a pu arriver entre-temps : elle passe en priorité.
        if (!pending.has(key)) pending.set(key, value);
        failures++;
        lastError = `Enregistrement sur le serveur impossible (${e instanceof Error ? e.message : "réseau"}) : nouvel essai automatique.`;
        emitStatus();
        await wait(Math.min(MAX_RETRY_MS, 1000 * 2 ** failures));
      }
    }
  } finally {
    flushing = false;
    emitStatus();
  }
}

async function fetchAll(): Promise<Record<string, string> | "unauthenticated"> {
  const res = await fetch("/api/store", { cache: "no-store" });
  if (res.status === 401) return "unauthenticated";
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data.items as Record<string, string>;
}

/**
 * Charge la bibliothèque du serveur. Première fois : ce qui est encore dans le navigateur y est envoyé, puis effacé
 * du navigateur seulement après confirmation (rien n'est perdu si l'envoi échoue).
 */
export function hydrateStore(): Promise<"ready" | "unauthenticated"> {
  if (hydrating) return hydrating;
  hydrating = (async () => {
    const items = await fetchAll();
    if (items === "unauthenticated") { hydrating = null; return "unauthenticated" as const; }
    for (const [k, v] of Object.entries(items)) if (isStoreKey(k)) memory.set(k, v);
    const localKeys = (() => { try { return Object.keys(localStorage).filter(isStoreKey); } catch { return []; } })();
    for (const key of localKeys) {
      let value = localGet(key);
      if (value === null) continue;
      if (memory.has(key)) {
        // Bibliothèque déjà sur le serveur (venue d'un autre navigateur) : fusion livre par livre, le plus récent gagne.
        // Versions et instantanés en double : le serveur fait foi, la copie locale reste en place.
        if (key !== BOOKS_STORE_KEY) continue;
        try {
          const merged = mergeById(JSON.parse(memory.get(key)!) as Book[], JSON.parse(value) as Book[], b => b.updatedAt || "");
          if (!merged.added && !merged.updated) { localStorage.removeItem(key); continue; }
          value = JSON.stringify(merged.items);
        } catch { continue; } // copie illisible : on la laisse dans le navigateur, sans rien écraser
      }
      memory.set(key, value);
      try {
        await send(key, value);
        localStorage.removeItem(key);
      } catch {
        pending.set(key, value); // copie locale gardée, réessai en arrière-plan
      }
    }
    hydrated = true;
    if (pending.size) void flush();
    window.dispatchEvent(new Event(STORE_EVENT));
    return "ready" as const;
  })();
  hydrating.catch(() => { hydrating = null; });
  return hydrating;
}

// Un autre onglet a enregistré : on relit le serveur (sauf les clés qu'on est soi-même en train d'envoyer).
if (channel) {
  channel.onmessage = async () => {
    if (!hydrated) return;
    const items = await fetchAll().catch(() => null);
    if (!items || items === "unauthenticated") return;
    for (const [k, v] of Object.entries(items)) if (isStoreKey(k) && !pending.has(k)) memory.set(k, v);
    window.dispatchEvent(new Event(STORE_EVENT));
  };
}

// Fermer l'onglet pendant un enregistrement : le navigateur demande confirmation.
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", e => {
    if (pending.size || flushing) { e.preventDefault(); e.returnValue = ""; }
  });
}
