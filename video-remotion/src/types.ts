export type Word = {
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
};

export type Scene = {
  readonly narration: string;
  readonly imageSrc: string;
  readonly audioSrc: string;
  /** Horodatage mot à mot (scripts/word_timings.py). */
  readonly words: readonly Word[];
};

export type LivreAnimeProps = {
  readonly chapterLabel: string;
  readonly chapterTitle: string;
  readonly bookTitle: string;
  readonly scenes: readonly Scene[];
  /** Calculé par calculateMetadata : durée de chaque scène en images. */
  readonly sceneFrames?: readonly number[];
};
