import { Audio } from "@remotion/media";
import { getAudioDurationInSeconds } from "@remotion/media-utils";
import {
  linearTiming,
  type TransitionPresentation,
  TransitionSeries,
} from "@remotion/transitions";
import { clockWipe } from "@remotion/transitions/clock-wipe";
import { fade } from "@remotion/transitions/fade";
import { iris } from "@remotion/transitions/iris";
import { wipe } from "@remotion/transitions/wipe";
import {
  AbsoluteFill,
  CalculateMetadataFunction,
  staticFile,
  useVideoConfig,
} from "remotion";
import { EndCard } from "./cards/EndCard";
import { TitleCard } from "./cards/TitleCard";
import { FilmGrain } from "./fx/FilmGrain";
import { StoryScene } from "./scene/StoryScene";
import type { LivreAnimeProps } from "./types";

export const FPS = 25; // même cadence que les films de l'app (lib/animation.ts), pour les assembler sans réencodage
const TAIL_SECONDS = 0.6; // respiration après chaque narration
const TITLE_FRAMES = 105;
const END_FRAMES = 105;
const TRANSITION_FRAMES = 15; // < TAIL_SECONDS : la voix suivante ne chevauche pas la précédente

export const calculateLivreAnimeMetadata: CalculateMetadataFunction<
  LivreAnimeProps
> = async ({ props }) => {
  const seconds = await Promise.all(
    props.scenes.map((s) => getAudioDurationInSeconds(staticFile(s.audioSrc))),
  );
  const sceneFrames = seconds.map((s) => Math.ceil((s + TAIL_SECONDS) * FPS));
  const transitions = props.scenes.length + 1; // titre→1re scène … dernière→fin
  const durationInFrames =
    TITLE_FRAMES +
    sceneFrames.reduce((a, b) => a + b, 0) +
    END_FRAMES -
    transitions * TRANSITION_FRAMES;
  return { durationInFrames, props: { ...props, sceneFrames } };
};

const timing = linearTiming({ durationInFrames: TRANSITION_FRAMES });

/** Varie la transition à chaque coupe. */
const useTransitions = () => {
  const { width, height } = useVideoConfig();
  return [
    fade(),
    wipe({ direction: "from-left" }),
    clockWipe({ width, height }),
    wipe({ direction: "from-top-right" }),
    iris({ width, height }),
  ] as TransitionPresentation<Record<string, unknown>>[];
};

export const LivreAnime: React.FC<LivreAnimeProps> = ({
  chapterLabel,
  chapterTitle,
  bookTitle,
  scenes,
  sceneFrames,
}) => {
  const presentations = useTransitions();
  const frames = sceneFrames ?? scenes.map(() => 10 * FPS);
  const cut = (i: number) => presentations[i % presentations.length];

  return (
    <AbsoluteFill style={{ backgroundColor: "#07060a" }}>
      <TransitionSeries>
        <TransitionSeries.Sequence name="Titre" durationInFrames={TITLE_FRAMES}>
          <TitleCard
            label={chapterLabel}
            title={chapterTitle}
            book={bookTitle}
            imageSrc={scenes[0].imageSrc}
          />
        </TransitionSeries.Sequence>
        {scenes.map((scene, i) => [
          <TransitionSeries.Transition
            key={`t${i}`}
            presentation={cut(i)}
            timing={timing}
          />,
          <TransitionSeries.Sequence
            key={`s${i}`}
            name={`Scène ${i + 1}`}
            durationInFrames={frames[i]}
          >
            <StoryScene scene={scene} index={i} durationInFrames={frames[i]} />
            <Audio src={staticFile(scene.audioSrc)} />
          </TransitionSeries.Sequence>,
        ])}
        <TransitionSeries.Transition
          presentation={cut(scenes.length)}
          timing={timing}
        />
        <TransitionSeries.Sequence name="Fin" durationInFrames={END_FRAMES}>
          <EndCard
            label={chapterLabel}
            book={bookTitle}
            imageSrc={scenes[scenes.length - 1].imageSrc}
          />
        </TransitionSeries.Sequence>
      </TransitionSeries>
      <FilmGrain />
    </AbsoluteFill>
  );
};
