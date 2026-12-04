import { storeGet, storeRemove, storeSet } from "./serverStore";

export interface Book {
  id: string;
  title: string;
  category: string;
  description?: string;
  themes?: string;
  status: "brouillon" | "prêt" | "publié";
  pages: number;
  hasCover: boolean;
  coverDataUrl?: string;
  checklistPct: number;
  platforms: string[];
  chapters: { title: string; content: string; part?: string }[];
  genre?: string;
  frontMatter?: { title: string; content: string }[]; // préface, introduction, personnages…
  bible?: string; // personnages, lieux, règles, termes : envoyée avec chaque chapitre (Studio), enrichie à chaque chapitre écrit
  tags?: string[];
  authorName?: string;
  language?: string;
  wordCountTarget?: number;
  targetAudience?: string;
  price?: number;
  isbn?: string;
  kdpCategories?: string[]; // 2 catégories KDP max (Contrôle qualité)
  salesData?:{ date: string; units: number; revenue: number }[];
  // Problèmes de cohérence déjà corrigés : l'analyse suivante ne les remontre plus.
  resolvedIssues?: { chapter: number; problem: string; at: string }[];
  createdAt: string;
  updatedAt: string;
}

export interface ChapterVersion {
  content: string;
  savedAt: string;
  label?: string;
}

const KEY = "bookautomator_books";
const VERSIONS_KEY = "bookautomator_versions";

export function getBooks(): Book[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(storeGet(KEY) || "[]");
  } catch { return []; }
}

// Lecture stricte : ne jamais écraser une bibliothèque illisible avec une liste vide.
function readBooksForWrite(): Book[] {
  const raw = storeGet(KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch {
    try { localStorage.setItem(`${KEY}_backup_${Date.now()}`, raw); } catch { /* navigateur plein : la copie reste sur le serveur (.prev.json) */ }
    throw new Error("Bibliothèque illisible : une copie de secours a été créée, sauvegarde annulée.");
  }
}

/** Événement émis à chaque écriture : useBooks() relit la bibliothèque (l'événement « storage » ne couvre que les autres onglets). */
export const BOOKS_EVENT = "bookautomator:books";
export const BOOKS_KEY = KEY;

function writeBooks(books: Book[]): void {
  try {
    storeSet(KEY, JSON.stringify(books));
    window.dispatchEvent(new Event(BOOKS_EVENT));
  } catch (e) {
    if (e instanceof DOMException && e.name === "QuotaExceededError")
      throw new Error("Stockage du navigateur plein : supprime des livres ou des couvertures, puis réessaie.");
    throw e;
  }
}

/** Lève une Error lisible si le stockage est plein ou corrompu. */
export function saveBook(book: Book): void {
  const books = readBooksForWrite();
  const idx = books.findIndex(b => b.id === book.id);
  if (idx >= 0) books[idx] = book;
  else books.unshift(book);
  writeBooks(books);
}

/** Remplace toute la bibliothèque (restauration d'une sauvegarde). */
export function saveAllBooks(books: Book[]): void {
  readBooksForWrite(); // refuse d'écraser une bibliothèque illisible sans copie de secours
  writeBooks(books);
}

export function deleteBook(id: string): void {
  const books = readBooksForWrite(); // bibliothèque illisible : on n'écrase pas tout avec une liste vide
  const book = books.find(b => b.id === id);
  writeBooks(books.filter(b => b.id !== id));
  // Son historique de chapitres et ses instantanés partent avec lui (sinon ils restent orphelins dans data/store).
  for (let i = 0; i < (book?.chapters.length ?? 0); i++) storeRemove(versionsKey(id, i));
  storeRemove(`${SNAPSHOTS_KEY}_${id}`);
}

export function getBook(id: string): Book | null {
  return getBooks().find(b => b.id === id) || null;
}

export function newBook(title: string, category: string): Book {
  return {
    id: Date.now().toString(),
    title,
    category,
    status: "brouillon",
    pages: 0,
    hasCover: false,
    checklistPct: 0,
    platforms: [],
    chapters: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

// Chapter versioning
function versionsKey(bookId: string, chapterIdx: number) {
  return `${VERSIONS_KEY}_${bookId}_${chapterIdx}`;
}

export function saveChapterVersion(bookId: string, chapterIdx: number, content: string, label?: string): void {
  if (typeof window === "undefined") return;
  const key = versionsKey(bookId, chapterIdx);
  const versions: ChapterVersion[] = JSON.parse(storeGet(key) || "[]");
  versions.unshift({ content, savedAt: new Date().toISOString(), label });
  // Keep max 10 versions per chapter
  storeSet(key, JSON.stringify(versions.slice(0, 10)));
}

export function getChapterVersions(bookId: string, chapterIdx: number): ChapterVersion[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(storeGet(versionsKey(bookId, chapterIdx)) || "[]");
  } catch { return []; }
}

/**
 * Après ajout / suppression / réordonnancement de chapitres : `order[nouvelIndex] = ancienIndex` (null = nouveau chapitre).
 * Déplace l'historique de chaque chapitre ; celui des chapitres supprimés disparaît.
 */
export function remapChapterVersions(bookId: string, order: (number | null)[], oldCount: number): void {
  if (typeof window === "undefined") return;
  const old = Array.from({ length: oldCount }, (_, i) => storeGet(versionsKey(bookId, i)));
  for (let i = 0; i < Math.max(oldCount, order.length); i++) storeRemove(versionsKey(bookId, i));
  order.forEach((from, to) => {
    const raw = from === null ? null : old[from];
    if (raw) storeSet(versionsKey(bookId, to), raw);
  });
}

// Instantanés du livre entier (titre, auteur, pages liminaires, ordre des chapitres) pour pouvoir annuler.
/** `order` : réordonnancement appliqué après l'instantané (voir remapChapterVersions), pour le défaire. */
export interface BookSnapshot { book: Book; savedAt: string; label: string; order?: (number | null)[] }
const SNAPSHOTS_KEY = "bookautomator_snapshots";
const MAX_SNAPSHOTS = 3;

export function getBookSnapshots(bookId: string): BookSnapshot[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(storeGet(`${SNAPSHOTS_KEY}_${bookId}`) || "[]");
  } catch { return []; }
}

/** Mémorise l'état du livre avant une modification. Renvoie false si le stockage est plein (rien n'est perdu). */
export function saveBookSnapshot(book: Book, label: string, order?: (number | null)[]): boolean {
  if (typeof window === "undefined") return false;
  const list = [{ book, savedAt: new Date().toISOString(), label, order }, ...getBookSnapshots(book.id)];
  for (let n = MAX_SNAPSHOTS; n > 0; n--) {
    try {
      storeSet(`${SNAPSHOTS_KEY}_${book.id}`, JSON.stringify(list.slice(0, n)));
      return true;
    } catch { /* stockage plein : on réessaie avec moins d'instantanés */ }
  }
  return false;
}

/** Retire et renvoie l'instantané le plus récent. */
export function popBookSnapshot(bookId: string): BookSnapshot | null {
  const [last, ...rest] = getBookSnapshots(bookId);
  if (!last) return null;
  storeSet(`${SNAPSHOTS_KEY}_${bookId}`, JSON.stringify(rest));
  return last;
}

// Sales data helpers
export function addSaleEntry(bookId: string, entry: { date: string; units: number; revenue: number }): void {
  const book = getBook(bookId);
  if (!book) return;
  const sales = book.salesData || [];
  sales.push(entry);
  saveBook({ ...book, salesData: sales });
}
