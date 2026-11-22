import { AbsoluteFill } from "remotion";
import type { Scene } from "../types";
import { Captions } from "./Captions";
import { ParallaxImage } from "./ParallaxImage";
import { Particles } from "./Particles";

type Props = {
  readonly scene: Scene;
  readonly index: number;
  readonly durationInFrames: number;
};

export const StoryScene: React.FC<Props> = ({
  scene,
  index,
  durationInFrames,
}) => (
  <AbsoluteFill style={{ backgroundColor: "#07060a", overflow: "hidden" }}>
    <ParallaxImage
      src={scene.imageSrc}
      index={index}
      durationInFrames={durationInFrames}
    />
    <Particles seed={`scene-${index}`} />
    <Captions words={scene.words} />
  </AbsoluteFill>
);
