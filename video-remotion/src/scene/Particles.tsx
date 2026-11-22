import {
  AbsoluteFill,
  random,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

const COUNT = 46;

/** Poussières en suspension sur trois profondeurs : les proches sont grosses, floues et rapides. */
export const Particles: React.FC<{ readonly seed: string }> = ({ seed }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();

  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      {Array.from({ length: COUNT }, (_, i) => {
        const depth = random(`${seed}-d-${i}`); // 0 = loin, 1 = près
        const size = 2 + depth * depth * 12;
        const speed = 0.15 + depth * 1.1;
        const x0 = random(`${seed}-x-${i}`) * width;
        const y0 = random(`${seed}-y-${i}`) * height;
        const y = (((y0 - frame * speed) % height) + height) % height;
        const x = x0 + Math.sin(frame / (40 + i) + i) * (8 + depth * 30);
        const twinkle = 0.5 + 0.5 * Math.sin(frame / 12 + i * 1.7);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x,
              top: y,
              width: size,
              height: size,
              borderRadius: "50%",
              background: "rgba(255,226,170,1)",
              opacity: (0.18 + depth * 0.4) * twinkle,
              filter: `blur(${depth > 0.7 ? depth * 4 : 0.5}px)`,
              boxShadow: `0 0 ${size * 2}px rgba(255,200,120,0.6)`,
            }}
          />
        );
      })}
    </AbsoluteFill>
  );
};
