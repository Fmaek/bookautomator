import {
  AbsoluteFill,
  Img,
  interpolate,
  staticFile,
  useCurrentFrame,
} from "remotion";

/** Fond des cartons : image de la scène très floutée et assombrie, qui respire. */
export const Backdrop: React.FC<{ readonly src: string }> = ({ src }) => {
  const frame = useCurrentFrame();
  const scale = interpolate(frame, [0, 120], [1.5, 1.6]);
  return (
    <AbsoluteFill style={{ backgroundColor: "#07060a", overflow: "hidden" }}>
      <Img
        src={staticFile(src)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: `scale(${scale})`,
          filter: "blur(22px) brightness(0.32) saturate(1.3)",
        }}
      />
    </AbsoluteFill>
  );
};
