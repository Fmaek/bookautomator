// Six transitions de montage, chacune avec sa cause dans le récit (voir cuts.ts) et son propre tempo :
// arrivée lente sur une longue fin de courbe, sortie qui accélère, flou de mouvement au pic de vitesse.
import type {
  TransitionPresentation,
  TransitionPresentationComponentProps,
} from "@remotion/transitions";
import { useId } from "react";
import { AbsoluteFill, Easing, random } from "remotion";
import type { Cut } from "../cuts";

type Props = { readonly kind: Cut; readonly seed: number };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const inCubic = Easing.in(Easing.cubic);
const outExpo = Easing.out(Easing.exp);
const outCubic = Easing.out(Easing.cubic);
const inOut = Easing.inOut(Easing.cubic);

const Fill: React.FC<{ style?: React.CSSProperties; children?: React.ReactNode }> = ({ style, children }) => (
  <AbsoluteFill style={style}>{children}</AbsoluteFill>
);

const CutComponent: React.FC<TransitionPresentationComponentProps<Props>> = ({
  children,
  presentationDirection,
  presentationProgress: p,
  passedProps: { kind, seed },
}) => {
  const exiting = presentationDirection === "exiting";
  const blurId = `whip${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  switch (kind) {
    // On traverse l'image : la scène qui part s'envole vers la caméra, la suivante se pose en douceur.
    case "plongee": {
      if (exiting) {
        const e = inCubic(p);
        return <Fill style={{ transform: `scale(${1 + 0.9 * e})`, filter: `blur(${14 * e}px)`, opacity: 1 - p * p }}>{children}</Fill>;
      }
      const o = outExpo(p);
      return <Fill style={{ transform: `scale(${1.18 - 0.18 * o})`, filter: `blur(${(1 - o) * 10}px)`, opacity: clamp01(p * 1.6) }}>{children}</Fill>;
    }

    // Choc : coupe franche au 1er tiers, éclair, poussée et secousse qui s'amortissent.
    case "choc": {
      const hit = 0.3;
      if (exiting) return <Fill style={{ opacity: p < hit ? 1 : 0, transform: `scale(${1 + 0.06 * (p / hit)})` }}>{children}</Fill>;
      const q = clamp01((p - hit) / (1 - hit));
      const amp = 38 * (1 - q);
      const step = Math.floor(p * 40);
      const dx = (random(`${seed}-x-${step}`) - 0.5) * amp;
      const dy = (random(`${seed}-y-${step}`) - 0.5) * amp;
      return (
        <Fill style={{ opacity: p < hit ? 0 : 1 }}>
          <Fill style={{ transform: `translate(${dx}px, ${dy}px) scale(${1.14 - 0.14 * outCubic(q)})` }}>{children}</Fill>
          <Fill style={{ background: "#fff6e8", opacity: p < hit ? 0 : clamp01(1 - q * 2.2), mixBlendMode: "screen" }} />
        </Fill>
      );
    }

    // Page : la scène qui part tourne comme une page de livre, la suivante sort de son ombre.
    case "page": {
      if (exiting) {
        const e = inOut(p);
        return (
          <Fill style={{ zIndex: 2, transformOrigin: "0% 50%", transform: `perspective(1600px) rotateY(${100 * e}deg)`, backfaceVisibility: "hidden" }}>
            {children}
            <Fill style={{ background: `linear-gradient(to left, rgba(0,0,0,${0.65 * e}), rgba(0,0,0,${0.15 * e}) 60%, transparent)` }} />
          </Fill>
        );
      }
      return (
        <Fill>
          {children}
          <Fill style={{ background: "#000", opacity: 0.6 * (1 - p) }} />
        </Fill>
      );
    }

    // Souvenir : tout se trouble, une fuite de lumière chaude traverse, l'image suivante revient au net.
    case "souvenir": {
      const s = inOut(p);
      if (exiting) return <Fill style={{ opacity: 1 - s, filter: `blur(${18 * p}px)`, transform: `scale(${1 + 0.05 * p})` }}>{children}</Fill>;
      const glow = Math.sin(Math.PI * p);
      const x = -20 + 140 * p;
      return (
        <Fill>
          <Fill style={{ opacity: s, filter: `blur(${18 * (1 - p)}px)`, transform: `scale(${1.05 - 0.05 * p})` }}>{children}</Fill>
          <Fill
            style={{
              opacity: 0.85 * glow,
              mixBlendMode: "screen",
              background: `radial-gradient(ellipse 55% 90% at ${x}% 40%, rgba(255,190,110,0.95), rgba(255,120,60,0.35) 45%, transparent 70%),
                radial-gradient(ellipse 35% 60% at ${x + 30}% 75%, rgba(255,235,190,0.7), transparent 60%)`,
            }}
          />
        </Fill>
      );
    }

    // Fouet : panoramique éclair, flou horizontal au pic de vitesse, raccord dans le même sens.
    case "fouet": {
      const dir = seed % 2 === 0 ? 1 : -1;
      const blur = 45 * Math.sin(Math.PI * p);
      const x = exiting ? -dir * 100 * inCubic(p) : dir * 100 * (1 - outCubic(p));
      return (
        <Fill style={{ transform: `translateX(${x}%)`, filter: `url(#${blurId})` }}>
          <svg width={0} height={0} style={{ position: "absolute" }}>
            <filter id={blurId} x="-20%" y="0%" width="140%" height="100%">
              <feGaussianBlur stdDeviation={`${blur} 0`} />
            </filter>
          </svg>
          {children}
        </Fill>
      );
    }

    // Nuit : on s'enfonce dans le noir, un temps de silence, puis l'image suivante émerge.
    case "nuit": {
      if (exiting) return <Fill>{children}<Fill style={{ background: "#000", opacity: clamp01(p / 0.45) }} /></Fill>;
      const reveal = outCubic(clamp01((p - 0.55) / 0.45));
      return (
        <Fill style={{ opacity: p < 0.55 ? 0 : 1 }}>
          {children}
          <Fill style={{ background: "#000", opacity: 1 - reveal }} />
        </Fill>
      );
    }
  }
};

export const cutPresentation = (kind: Cut, seed: number): TransitionPresentation<Props> => ({
  component: CutComponent,
  props: { kind, seed },
});

/** Son de chaque transition : départ (image après le début de la transition) pour que le pic tombe sur la coupe. */
export const CUT_SFX: Record<Cut, { from: number; volume: number }> = {
  plongee: { from: 0, volume: 0.55 },
  choc: { from: 3, volume: 0.9 },
  page: { from: 2, volume: 0.7 },
  souvenir: { from: 0, volume: 0.6 },
  fouet: { from: 0, volume: 0.6 },
  nuit: { from: 0, volume: 0.6 },
};
