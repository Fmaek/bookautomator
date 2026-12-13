import type { Word } from "../types";

/** Coupe en « pages » : une phrase à la fois, découpée en parts égales (pas de mot orphelin). */
export const chunkWords = (words: readonly Word[], maxWords: number): Word[][] => {
  const sentences = words.reduce<Word[][]>((acc, w, i) => {
    const prev = words[i - 1];
    const fresh = !prev || /[.!?;:]$/.test(prev.text);
    return fresh ? [...acc, [w]] : [...acc.slice(0, -1), [...acc[acc.length - 1], w]];
  }, []);
  return sentences.flatMap((s) => {
    const parts = Math.ceil(s.length / maxWords);
    const size = Math.ceil(s.length / parts);
    return Array.from({ length: parts }, (_, k) => s.slice(k * size, (k + 1) * size));
  });
};
