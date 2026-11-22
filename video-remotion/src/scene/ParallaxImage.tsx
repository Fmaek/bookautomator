import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  staticFile,
  useCurrentFrame,
} from "remotion";

/**
 * Parallaxe 2,5D à partir d'une seule image :
 * - arrière-plan : même image floue, plus grande, qui glisse dans un sens ;
 * - plan principal : image nette au centre (bords fondus par un masque) qui
 *   glisse dans l'autre sens et zoome → effet de profondeur de champ ;
 * - balayage lumineux + étalonnage teinté par scène.
 */
type Camera = {
  readonly zoom: [number, number];
  readonly mid: [number, number]; // déplacement du plan net (% de l'image)
  readonly back: [number, number]; // déplacement de l'arrière-plan (sens opposé)
  readonly tint: string;
};

const CAMERAS: readonly Camera[] = [
  {
    zoom: [1.16, 1.3],
    mid: [-2.5, 0.8],
    back: [3, -1],
    tint: "rgba(255,170,90,0.20)",
  }, // avancée lente
  {
    zoom: [1.3, 1.17],
    mid: [2.5, 0],
    back: [-3.5, 0],
    tint: "rgba(70,140,170,0.22)",
  }, // travelling + recul
  {
    zoom: [1.18, 1.32],
    mid: [0, -2.5],
    back: [0, 3],
    tint: "rgba(200,120,180,0.16)",
  }, // montée
];

type Props = {
  readonly src: string;
  readonly index: number;
  readonly durationInFrames: number;
};

export const ParallaxImage: React.FC<Props> = ({
  src,
  index,
  durationInFrames,
}) => {
  const frame = useCurrentFrame();
  const cam = CAMERAS[index % CAMERAS.length];
  const p = interpolate(frame, [0, durationInFrames], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.inOut(Easing.sin),
  });
  const zoom = interpolate(p, [0, 1], cam.zoom);
  const sweep = interpolate(frame, [0, durationInFrames], [-60, 160]);
  const cover: React.CSSProperties = {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    objectFit: "cover",
  };

  return (
    <AbsoluteFill>
      <Img
        src={staticFile(src)}
        style={{
          ...cover,
          transform: `scale(${1.45 + p * 0.06}) translate(${cam.back[0] * p}%, ${cam.back[1] * p}%)`,
          filter: "blur(16px) brightness(0.5) saturate(1.25)",
        }}
      />
      <Img
        src={staticFile(src)}
        style={{
          ...cover,
          transform: `scale(${zoom}) translate(${cam.mid[0] * p}%, ${cam.mid[1] * p}%)`,
          maskImage:
            "radial-gradient(ellipse 58% 66% at 50% 48%, black 52%, transparent 100%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 58% 66% at 50% 48%, black 52%, transparent 100%)",
          filter: "contrast(1.06) saturate(1.08)",
        }}
      />
      <AbsoluteFill
        style={{ background: cam.tint, mixBlendMode: "soft-light" }}
      />
      <AbsoluteFill
        style={{
          background: `linear-gradient(115deg, transparent ${sweep - 25}%, rgba(255,225,170,0.16) ${sweep}%, transparent ${sweep + 25}%)`,
          mixBlendMode: "screen",
        }}
      />
    </AbsoluteFill>
  );
};
