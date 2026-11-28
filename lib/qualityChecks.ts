// Contrôle qualité : les points vérifiables sans IA, à partir des données du livre (instantané, sans quota).
// Les points sur le contenu (accroche, orthographe, conclusion…) restent à l'analyse IA (action checklist_auto).
import type { Book } from "./books";

export interface QcResult { id: string; pass: boolean; note: string; fix?: string }
/** Information que l'auteur doit fournir lui-même pour compléter un point. */
export type QcAsk = "authorName" | "price" | "isbn";

export const KDP_COVER = { w: 1600, h: 2560 };
export const LOCAL_CHECK_IDS = ["c5", "cv1", "cv3", "t1", "t2", "t3", "m1", "m2", "m3", "m4", "l1"];

const words = (s?: string) => (s || "").split(/\s+/).filter(Boolean).length;
export const hasCopyright = (b: Book) => (b.frontMatter || []).some(p => /copyright|droits|©/i.test(`${p.title} ${p.content}`));

export function localChecks(book: Book, cover?: { w: number; h: number }): QcResult[] {
  const blurb = words(book.description);
  const tags = book.tags?.length ?? 0;
  const price = book.price;
  const author = book.authorName?.trim();
  const missingMeta = [!author && "auteur", blurb < 50 && "description", tags < 3 && "mots-clés"].filter(Boolean);
  return [
    { id: "c5", pass: book.chapters.length > 0, note: "Table des matières générée automatiquement (version livre et EPUB)." },
    cover
      ? { id: "cv1", pass: cover.w >= KDP_COVER.w && cover.h >= KDP_COVER.h, note: `Couverture de ${cover.w}×${cover.h} px.`,
          fix: `KDP demande au moins ${KDP_COVER.w}×${KDP_COVER.h} px : importe ou exporte une couverture finale à cette taille.` }
      : { id: "cv1", pass: false, note: "Aucune couverture.", fix: "Crée la couverture dans la page Couverture." },
    { id: "cv3", pass: !!author, note: author ? `Auteur : ${author}.` : "Nom d'auteur manquant.", fix: "Renseigne ton nom d'auteur." },
    { id: "t1", pass: book.chapters.some(c => c.content.trim()), note: "L'export EPUB est disponible depuis la version livre." },
    { id: "t2", pass: missingMeta.length === 0, note: missingMeta.length ? `Manque : ${missingMeta.join(", ")}.` : "Titre, auteur, description, catégorie et mots-clés renseignés." },
    { id: "t3", pass: !!book.isbn?.trim(), note: book.isbn?.trim() ? `ISBN ${book.isbn}.` : "Pas d'ISBN.", fix: "Saisis ton ISBN, ou laisse vide : Draft2Digital en donne un gratuit." },
    {
      id: "m1", pass: typeof price === "number" && price >= 0.99, note: typeof price === "number" ? `Prix : ${price.toFixed(2)} €.` : "Prix non défini.",
      fix: "Choisis un prix (2,99 € à 9,99 € = 70 % de redevances sur KDP).",
    },
    { id: "m2", pass: blurb >= 80, note: blurb ? `Description de ${blurb} mots.` : "Pas de description de vente.", fix: "Rédige une description de 200 à 300 mots." },
    { id: "m3", pass: tags >= 3, note: tags ? `${tags} mot(s)-clé(s).` : "Aucun mot-clé.", fix: "Ajoute jusqu'à 7 mots-clés KDP." },
    { id: "m4", pass: (book.kdpCategories?.length ?? 0) > 0, note: book.kdpCategories?.length ? book.kdpCategories.join(" · ") : "Aucune catégorie KDP.", fix: "Choisis 2 catégories KDP de niche." },
    { id: "l1", pass: hasCopyright(book), note: hasCopyright(book) ? "Page de copyright présente." : "Pas de page de copyright.", fix: "Ajoute une page « © année Nom. Tous droits réservés. »" },
  ];
}

/** Ce qu'il faut demander à l'auteur avant de pouvoir tout compléter. */
export function missingInfo(book: Book): QcAsk[] {
  const ask: QcAsk[] = [];
  if (!book.authorName?.trim()) ask.push("authorName");
  if (typeof book.price !== "number") ask.push("price");
  if (!book.isbn?.trim()) ask.push("isbn");
  return ask;
}

export function copyrightPage(author: string, year = new Date().getFullYear()) {
  return { title: "Copyright", content: `© ${year} ${author}. Tous droits réservés.\n\nToute reproduction, même partielle, est interdite sans l'accord écrit de l'auteur.` };
}
