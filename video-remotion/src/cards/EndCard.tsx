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
const TEASER = "À suivre…";

type Props = {
  readonly label: string;
  readonly book: string;
  readonly imageSrc: string;
};

/** Carton de fin : « Fin du chapitre », « À suivre… » tapé à la machine, signature. */
export const EndCard: React.FC<Props> = ({ label, book, imageSrc }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const portrait = height > width;
  const rise = spring({ frame: frame - 8, fps, config: { damping: 200 } });
  const typed = Math.max(0, Math.floor((frame - 34) / 3));
  const sign = interpolate(frame, [70, 90], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill>
      <Backdrop src={imageSrc} />
      <AbsoluteFill
        style={{
          justifyContent: "center",
          alignItems: "center",
          textAlign: "center",
        }}
      >
        <div
          style={{
            fontFamily: displayFont,
            fontWeight: 700,
            fontSize: portrait ? 78 : 84,
            color: "#fbf3e4",
            opacity: rise,
            transform: `translateY(${(1 - rise) * 30}px)`,
          }}
        >
          Fin du {label.toLowerCase()}
        </div>
        <div
          style={{
            fontFamily: displayFont,
            fontStyle: "italic",
            fontSize: portrait ? 52 : 48,
            color: GOLD,
            marginTop: 18,
            minHeight: 60,
          }}
        >
          {TEASER.slice(0, typed)}
        </div>
        <div
          style={{
            position: "absolute",
            bottom: portrait ? 160 : 60,
            fontFamily: textFont,
            fontSize: portrait ? 24 : 20,
            letterSpacing: "0.3em",
            textTransform: "uppercase",
            color: "rgba(251,243,228,0.6)",
            opacity: sign,
          }}
        >
          {book} · BookAutomator
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
