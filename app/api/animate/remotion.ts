// Rendu d'un chapitre animé avec la composition Remotion de video-remotion/ (titre animé, parallaxe,
// transitions, sous-titres mot à mot, carton de fin). Le projet est empaqueté une fois par processus ;
// les médias du chapitre sont copiés dans le dossier servi au navigateur de rendu, le temps du rendu.
import { promises as fs } from "node:fs";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { makeCancelSignal, renderMedia, selectComposition } from "@remotion/renderer";
import type { AnimateJob, WordTiming } from "@/lib/animation";

const PROJECT = path.join(process.cwd(), "video-remotion");
const g = globalThis as typeof globalThis & { __remotionServeUrl?: Promise<string> };

function serveUrl(): Promise<string> {
  g.__remotionServeUrl ??= (async () => {
    try {
      await fs.access(path.join(PROJECT, "node_modules", "remotion"));
    } catch {
      throw new Error("Remotion n'est pas installé : lance « npm --prefix video-remotion install » puis relance BookAutomator.");
    }
    return bundle({ entryPoint: path.join(PROJECT, "src", "index.ts") });
  })();
  g.__remotionServeUrl.catch(() => { g.__remotionServeUrl = undefined; }); // un échec sera retenté au prochain rendu
  return g.__remotionServeUrl;
}

/**
 * Rend `out` (MP4 H.264 + AAC) à partir des images s{i}.webp et voix s{i}.mp3 du dossier `dir`.
 * `words[i]` : horodatage mot à mot de la scène i (vide = pas de sous-titres).
 */
export async function renderChapterWithRemotion(
  job: AnimateJob, dir: string, words: WordTiming[][], out: string,
  onProgress: (ratio: number) => void, signal: AbortSignal,
): Promise<void> {
  const root = await serveUrl();
  const media = `animate-${job.id}`; // shortcut: écrit dans le dossier public du paquet, un seul rendu à la fois (file à un travailleur)
  const staging = path.join(root, "public", media);
  await fs.mkdir(staging, { recursive: true });
  const { cancelSignal, cancel } = makeCancelSignal();
  const onAbort = () => cancel();
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    for (let i = 0; i < job.scenes.length; i++) {
      await fs.copyFile(path.join(dir, `s${i}.webp`), path.join(staging, `s${i}.webp`));
      await fs.copyFile(path.join(dir, `s${i}.mp3`), path.join(staging, `s${i}.mp3`));
    }
    const inputProps = {
      chapterLabel: `Chapitre ${job.chapterIndex + 1}`,
      chapterTitle: job.chapterTitle || `Chapitre ${job.chapterIndex + 1}`,
      bookTitle: job.bookTitle,
      scenes: job.scenes.map((s, i) => ({
        narration: s.narration, imageSrc: `${media}/s${i}.webp`, audioSrc: `${media}/s${i}.mp3`, words: words[i] ?? [],
      })),
    };
    const id = job.format === "9:16" ? "LivreAnime-9x16" : "LivreAnime-16x9";
    const composition = await selectComposition({ serveUrl: root, id, inputProps });
    const tmp = `${out}.part.mp4`;
    await renderMedia({
      composition, serveUrl: root, codec: "h264", outputLocation: tmp, inputProps, cancelSignal,
      onProgress: ({ progress }) => onProgress(progress),
    });
    await fs.rename(tmp, out);
  } finally {
    signal.removeEventListener("abort", onAbort);
    await fs.rm(staging, { recursive: true, force: true });
  }
}
