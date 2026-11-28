// Découpage d'un chapitre en morceaux lisibles par le moteur vocal (limite ~4096 caractères par appel).
// Le premier morceau est court pour que la lecture démarre vite, même sur un PC sans GPU.

/** Coupe en phrases, puis regroupe jusqu'à `max` caractères ; `firstMax` borne le tout premier morceau. */
export function chunkText(text: string, max = 1200, firstMax = 300): string[] {
  const sentences = text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?…»])\s+(?=[«—A-ZÀ-ÖØ-Þ0-9])/u)
    .filter(Boolean);
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    const limit = chunks.length === 0 ? firstMax : max;
    // Une phrase plus longue que la limite est coupée sur les virgules ou, à défaut, sur les espaces.
    const pieces = sentence.length > max ? splitLong(sentence, max) : [sentence];
    for (const piece of pieces) {
      if (current && current.length + 1 + piece.length > limit) {
        chunks.push(current);
        current = piece;
      } else {
        current = current ? `${current} ${piece}` : piece;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function splitLong(sentence: string, max: number): string[] {
  const out: string[] = [];
  let rest = sentence;
  while (rest.length > max) {
    const cut = Math.max(rest.lastIndexOf(", ", max), rest.lastIndexOf(" ", max));
    const at = cut > max / 2 ? cut + 1 : max;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}
