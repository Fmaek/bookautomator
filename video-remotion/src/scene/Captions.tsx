import {
  AbsoluteFill,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { textFont } from "../fonts";
import type { Word } from "../types";
import { chunkWords } from "./chunk";

const ACTIVE = "#f3c969";

export const Captions: React.FC<{
  readonly words: readonly Word[];
  /** Image où démarre la voix : les horodatages des mots en partent. */
  readonly voiceFrom: number;
}> = ({ words, voiceFrom }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const portrait = height > width;
  const ms = ((frame - voiceFrom) / fps) * 1000;
  const pages = chunkWords(words, portrait ? 5 : 8);
  const page =
    [...pages].reverse().find((pg) => pg[0].startMs <= ms) ?? pages[0];
  if (!page || ms < page[0].startMs - 200) return null; // rien avant la voix (pendant la transition)

  const pageAge = ms - page[0].startMs;
  const enter = interpolate(pageAge, [0, 220], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const fontSize = portrait ? 54 : 42;

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        paddingBottom: portrait ? 330 : 64,
        paddingLeft: portrait ? 56 : 120,
        paddingRight: portrait ? 56 : 120,
        background:
          "linear-gradient(to top, rgba(5,4,8,0.78) 0%, rgba(5,4,8,0.35) 28%, transparent 48%)",
      }}
    >
      <div
        style={{
          fontFamily: textFont,
          fontWeight: 700,
          fontSize,
          lineHeight: 1.25,
          textAlign: "center",
          textWrap: "balance",
          color: "white",
          textShadow: "0 3px 18px rgba(0,0,0,0.85)",
          opacity: enter,
          transform: `translateY(${(1 - enter) * 18}px)`,
        }}
      >
        {page.map((w, i) => {
          const spoken = ms >= w.startMs;
          const current = spoken && ms < w.endMs;
          const pop = current
            ? interpolate(ms - w.startMs, [0, 120], [1.14, 1.06], {
                extrapolateRight: "clamp",
              })
            : 1;
          return (
            <span
              key={`${w.startMs}-${i}`}
              style={{
                display: "inline-block",
                margin: `0 ${fontSize * 0.2}px`,
                color: current ? ACTIVE : "white",
                opacity: spoken ? 1 : 0.38,
                transform: `scale(${pop})`,
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
