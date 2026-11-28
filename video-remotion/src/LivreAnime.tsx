import { Audio } from "@remotion/media";
import { getAudioDurationInSeconds } from "@remotion/media-utils";
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import {
  AbsoluteFill,
  CalculateMetadataFunction,
  Sequence,
  staticFile,
} from "remotion";
import { EndCard } from "./cards/EndCard";
import { TitleCard } from "./cards/TitleCard";
import { type Cut, CUT_FRAMES, cutsFor } from "./cuts";
import { FilmGrain } from "./fx/FilmGrain";
import { StoryScene } from "./scene/StoryScene";
import { CUT_SFX, cutPresentation } from "./transitions/CutPresentation";
import type { LivreAnimeProps } from "./types";

export const FPS = 25; // même cadence que les films de l'app (lib/animation.ts), pour les assembler sans réencodage
const TAIL_SECONDS = 0.6; // respiration après chaque narration
const TITLE_FRAMES = 105;
const END_FRAMES = 105;

/**
 * Chaque scène commence par sa transition d'entrée (`CUT_FRAMES`) ; la voix démarre une fois l'image posée,
 * donc deux voix ne se chevauchent jamais, même sous une transition longue (souvenir, nuit).
 */
export const calculateLivreAnimeMetadata: CalculateMetadataFunction<
  LivreAnimeProps
> = async ({ props }) => {
  const cuts = cutsFor(props.scenes.map((s) => s.narration));
  const seconds = await Promise.all(
    props.scenes.map((s) => getAudioDurationInSeconds(staticFile(s.audioSrc))),
  );
  const sceneFrames = seconds.map(
    (s, i) => CUT_FRAMES[cuts[i]] + Math.ceil((s + TAIL_SECONDS) * FPS),
  );
  const overlap = cuts.reduce((n, c) => n + CUT_FRAMES[c], 0);
  const durationInFrames =
    TITLE_FRAMES + sceneFrames.reduce((a, b) => a + b, 0) + END_FRAMES - overlap;
  return { durationInFrames, props: { ...props, sceneFrames } };
};

/** Le son de la transition, calé pour que son pic tombe sur la coupe. */
const CutSound: React.FC<{ readonly cut: Cut }> = ({ cut }) => (
  <Sequence from={CUT_SFX[cut].from} layout="none" name={`Son ${cut}`}>
    <Audio src={staticFile(`sfx/${cut}.wav`)} volume={CUT_SFX[cut].volume} />
  </Sequence>
);

export const LivreAnime: React.FC<LivreAnimeProps> = ({
  chapterLabel,
  chapterTitle,
  bookTitle,
  scenes,
  sceneFrames,
}) => {
  const cuts = cutsFor(scenes.map((s) => s.narration));
  const frames = sceneFrames ?? scenes.map(() => 10 * FPS);
  const transition = (i: number) => (
    <TransitionSeries.Transition
      key={`t${i}`}
      presentation={cutPresentation(cuts[i], i)}
      timing={linearTiming({ durationInFrames: CUT_FRAMES[cuts[i]] })}
    />
  );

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
        {scenes.map((scene, i) => {
          const lead = CUT_FRAMES[cuts[i]];
          return [
            transition(i),
            <TransitionSeries.Sequence
              key={`s${i}`}
              name={`Scène ${i + 1} (${cuts[i]})`}
              durationInFrames={frames[i]}
            >
              <StoryScene
                scene={scene}
                index={i}
                durationInFrames={frames[i]}
                voiceFrom={lead}
              />
              <CutSound cut={cuts[i]} />
              <Sequence from={lead} layout="none" name="Voix">
                <Audio src={staticFile(scene.audioSrc)} />
              </Sequence>
            </TransitionSeries.Sequence>,
          ];
        })}
        {transition(scenes.length)}
        <TransitionSeries.Sequence name="Fin" durationInFrames={END_FRAMES}>
          <EndCard
            label={chapterLabel}
            book={bookTitle}
            imageSrc={scenes[scenes.length - 1].imageSrc}
          />
          <CutSound cut={cuts[scenes.length]} />
        </TransitionSeries.Sequence>
      </TransitionSeries>
      <FilmGrain />
    </AbsoluteFill>
  );
};
