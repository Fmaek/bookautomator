import { AbsoluteFill } from "remotion";
import type { Scene } from "../types";
import { Captions } from "./Captions";
import { ParallaxImage } from "./ParallaxImage";
import { Particles } from "./Particles";

type Props = {
  readonly scene: Scene;
  readonly index: number;
  readonly durationInFrames: number;
  /** Image où démarre la voix (après la transition d'entrée) : les sous-titres s'y calent. */
  readonly voiceFrom: number;
};

export const StoryScene: React.FC<Props> = ({
  scene,
  index,
  durationInFrames,
  voiceFrom,
}) => (
  <AbsoluteFill style={{ backgroundColor: "#07060a", overflow: "hidden" }}>
    <ParallaxImage
      src={scene.imageSrc}
      index={index}
      durationInFrames={durationInFrames}
    />
    <Particles seed={`scene-${index}`} />
    <Captions words={scene.words} voiceFrom={voiceFrom} />
  </AbsoluteFill>
);
