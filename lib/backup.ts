// Sauvegarde / restauration de la bibliothèque (livres + styles) dans un fichier JSON.
// Les livres ne vivent que dans le navigateur : ce fichier est la seule copie de secours.
import type { Book } from "./books";
import type { SavedStyle } from "./styles";

/** Illustration d'un chapitre (stockée à part dans le navigateur), encodée en data URL dans la sauvegarde. */
export interface BackupIllustration { bookId: string; index: number; dataUrl: string }

export interface LibraryBackup {
  app: "bookautomator";
  version: 1;
  exportedAt: string;
  books: Book[];
  styles: SavedStyle[];
  illustrations?: BackupIllustration[]; // facultatif : les sauvegardes d'avant n'en ont pas
}

const MAX_IMAGE_CHARS = 12_000_000; // ~9 Mo d'image : au-delà, ce n'est pas une illustration de chapitre

export function makeBackup(books: Book[], styles: SavedStyle[], now = new Date(), illustrations: BackupIllustration[] = []): LibraryBackup {
  return { app: "bookautomator", version: 1, exportedAt: now.toISOString(), books, styles, illustrations };
}

/** Lit un fichier de sauvegarde ; lève une Error en français si ce n'en est pas un. */
export function parseBackup(text: string): LibraryBackup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Ce fichier n'est pas une sauvegarde BookAutomator (JSON illisible).");
  }
  const d = data as Partial<LibraryBackup>;
  if (!d || d.app !== "bookautomator" || !Array.isArray(d.books))
    throw new Error("Ce fichier n'est pas une sauvegarde BookAutomator.");
  const books = d.books.filter((b): b is Book =>
    !!b && typeof b.id === "string" && typeof b.title === "string" && Array.isArray(b.chapters));
  const styles = (Array.isArray(d.styles) ? d.styles : []).filter((s): s is SavedStyle =>
    !!s && typeof s.id === "string" && typeof s.styleDescription === "string");
  // Seules des images rattachées à un livre de la sauvegarde sont gardées (un fichier modifié ne doit rien injecter d'autre).
  const ids = new Set(books.map(b => b.id));
  const illustrations = (Array.isArray(d.illustrations) ? d.illustrations : []).filter((x): x is BackupIllustration =>
    !!x && typeof x.bookId === "string" && ids.has(x.bookId) && Number.isInteger(x.index) && x.index >= 0 && x.index < 1000 &&
    typeof x.dataUrl === "string" && /^data:image\/(png|jpeg|webp|gif);base64,/.test(x.dataUrl) && x.dataUrl.length <= MAX_IMAGE_CHARS);
  return { app: "bookautomator", version: 1, exportedAt: String(d.exportedAt || ""), books, styles, illustrations };
}

/** Fusion par identifiant : ajoute les absents, remplace seulement par une version plus récente. */
export function mergeById<T extends { id: string }>(existing: T[], incoming: T[], stamp: (x: T) => string) {
  const byId = new Map(existing.map(x => [x.id, x]));
  let added = 0, updated = 0;
  for (const item of incoming) {
    const current = byId.get(item.id);
    if (!current) { byId.set(item.id, item); added++; }
    else if (stamp(item) > stamp(current)) { byId.set(item.id, item); updated++; }
  }
  return { items: [...byId.values()], added, updated };
}
