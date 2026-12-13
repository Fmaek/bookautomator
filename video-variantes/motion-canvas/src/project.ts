import { makeProject } from "@motion-canvas/core";
import livre from "./scenes/livre?scene";
import audio from "../public/narration.wav";

export default makeProject({
  scenes: [livre],
  audio,
});
