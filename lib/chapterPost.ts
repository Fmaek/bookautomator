// Publication d'un chapitre sur les réseaux : texte de secours et dates de programmation.

/** Limite commune la plus basse qui garde le texte entier (TikTok et Instagram coupent à 2200). */
export const MAX_POST_CHARS = 2200;

/** Texte sans IA : titre du chapitre + début du chapitre (le texte de l'auteur, jamais inventé). */
export function fallbackChapterPost(bookTitle: string, index: number, chapter: { title: string; content: string }, excerptChars = 450): string {
  const flat = chapter.content.replace(/\s+/g, " ").trim();
  let excerpt = flat.slice(0, excerptChars);
  if (flat.length > excerptChars) {
    const cut = Math.max(excerpt.lastIndexOf(". "), excerpt.lastIndexOf(" "));
    excerpt = (cut > excerptChars * 0.6 ? excerpt.slice(0, cut + 1) : excerpt).trim() + " …";
  }
  return `📖 « ${bookTitle} » — Chapitre ${index + 1} : ${chapter.title}\n\n${excerpt}\n\nLa suite dans le livre 👇\n\n#livre #lecture #booktok #extrait`;
}

/** Une date par chapitre, à partir de `start`, espacées de `everyHours`. Format local attendu par le serveur social (ISO sans fuseau). */
export function scheduleDates(start: Date, count: number, everyHours: number): string[] {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(start.getTime() + i * everyHours * 3_600_000);
    const p = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`;
  });
}
