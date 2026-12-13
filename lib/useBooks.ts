"use client";
// Bibliothèque de livres (gardée sur le serveur, copie en mémoire : lib/serverStore) lue comme un store externe : pas d'effet ni de setState au montage,
// rendu serveur vide, et mise à jour automatique après chaque sauvegarde (même onglet ou autre onglet).
import { useSyncExternalStore } from "react";
import { BOOKS_EVENT, BOOKS_KEY, type Book } from "./books";
import { STORE_EVENT, storeGet } from "./serverStore";

const EMPTY: Book[] = [];
let cache: { raw: string | null; books: Book[] } = { raw: null, books: EMPTY };

// Même chaîne stockée → même tableau : useSyncExternalStore exige un instantané stable.
function snapshot(): Book[] {
  let raw: string | null = null;
  try { raw = storeGet(BOOKS_KEY); } catch { /* stockage indisponible */ }
  if (raw === cache.raw) return cache.books;
  let books = EMPTY;
  try { books = raw ? JSON.parse(raw) : EMPTY; } catch { /* bibliothèque illisible : liste vide */ }
  cache = { raw, books };
  return books;
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => { if (e.key === BOOKS_KEY || e.key === null) onChange(); };
  window.addEventListener(BOOKS_EVENT, onChange);
  window.addEventListener(STORE_EVENT, onChange); // chargement du serveur, ou autre onglet
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(BOOKS_EVENT, onChange);
    window.removeEventListener(STORE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function useBooks(): Book[] {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}
