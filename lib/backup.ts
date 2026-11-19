// Sauvegarde / restauration de la bibliothèque (livres + styles) dans un fichier JSON.
// Les livres ne vivent que dans le navigateur : ce fichier est la seule copie de secours.
import type { Book } from "./books";
import type { SavedStyle } from "./styles";

export interface LibraryBackup {
  app: "bookautomator";
  version: 1;
  exportedAt: string;
  books: Book[];
  styles: SavedStyle[];
}

export function makeBackup(books: Book[], styles: SavedStyle[], now = new Date()): LibraryBackup {
  return { app: "bookautomator", version: 1, exportedAt: now.toISOString(), books, styles };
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
  return { app: "bookautomator", version: 1, exportedAt: String(d.exportedAt || ""), books, styles };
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
