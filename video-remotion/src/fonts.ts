import { loadFont as loadCormorant } from "@remotion/google-fonts/CormorantGaramond";
import { loadFont as loadLora } from "@remotion/google-fonts/Lora";

export const { fontFamily: displayFont } = loadCormorant("normal", {
  weights: ["500", "700"],
  subsets: ["latin", "latin-ext"],
});
export const { fontFamily: textFont } = loadLora("normal", {
  weights: ["500", "700"],
  subsets: ["latin", "latin-ext"],
});
