import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { displayFont, textFont } from "../fonts";
import { Backdrop } from "./Backdrop";

const GOLD = "#e9c27a";

type Props = {
  readonly label: string;
  readonly title: string;
  readonly book: string;
  readonly imageSrc: string;
};

/** Ouverture : étiquette espacée, filet doré qui se déploie, titre lettre par lettre. */
export const TitleCard: React.FC<Props> = ({
  label,
  title,
  book,
  imageSrc,
}) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const portrait = height > width;
  const fade = (from: number) =>
    interpolate(frame, [from, from + 18], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  const line = spring({
    frame: frame - 10,
    fps,
    config: { damping: 200 },
    durationInFrames: 30,
  });

  return (
    <AbsoluteFill>
      <Backdrop src={imageSrc} />
      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          textAlign: "center",
          padding: 48,
        }}
      >
        <div
          style={{
            fontFamily: textFont,
            color: GOLD,
            fontSize: portrait ? 30 : 26,
            letterSpacing: `${interpolate(fade(0), [0, 1], [0.1, 0.45])}em`,
            textTransform: "uppercase",
            opacity: fade(0),
          }}
        >
          {label}
        </div>
        <div
          style={{
            width: portrait ? 260 : 340,
            height: 2,
            margin: "26px 0 30px",
            background: `linear-gradient(90deg, transparent, ${GOLD}, transparent)`,
            transform: `scaleX(${line})`,
          }}
        />
        <div
          style={{
            fontFamily: displayFont,
            fontWeight: 700,
            fontSize: portrait ? 92 : 104,
            lineHeight: 1.02,
            color: "#fbf3e4",
            textShadow: "0 6px 40px rgba(0,0,0,0.8)",
            maxWidth: portrait ? 600 : 1100,
          }}
        >
          {/* Lettres groupées par mot : le titre ne se coupe qu'entre deux mots (format vertical). */}
          {title.split(" ").map((word, w, words) => {
            const offset = words.slice(0, w).join(" ").length + (w ? 1 : 0);
            return (
              <span key={w} style={{ display: "inline-block", whiteSpace: "nowrap" }}>
                {[...(w < words.length - 1 ? `${word} ` : word)].map((ch, k) => {
                  const s = spring({
                    frame: frame - 18 - (offset + k) * 1.6,
                    fps,
                    config: { damping: 18, mass: 0.6 },
                  });
                  return (
                    <span
                      key={k}
                      style={{
                        display: "inline-block",
                        whiteSpace: "pre",
                        opacity: s,
                        transform: `translateY(${(1 - s) * 40}px) rotate(${(1 - s) * -8}deg)`,
                        filter: `blur(${(1 - s) * 8}px)`,
                      }}
                    >
                      {ch}
                    </span>
                  );
                })}
              </span>
            );
          })}
        </div>
        <div
          style={{
            fontFamily: displayFont,
            fontStyle: "italic",
            fontWeight: 500,
            color: "rgba(251,243,228,0.75)",
            fontSize: portrait ? 36 : 32,
            marginTop: 34,
            opacity: fade(55),
          }}
        >
          {book}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
