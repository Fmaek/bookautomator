// Prépare les données de la démo pour Motion Canvas (une seule piste audio par projet) :
// - src/timing.json : minutage des scènes + mots horodatés ;
// - public/narration.wav : les 3 voix placées à leurs instants exacts ;
// - src/assets/s{i}.jpg : les illustrations.
// Usage : node prepare.mjs
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEMO = join("..", "..", "video-remotion");
const scenes = JSON.parse(readFileSync(join(DEMO, "src/demo/scenes.json"), "utf8"));
const words = JSON.parse(readFileSync(join(DEMO, "src/demo/words.json"), "utf8"));

const TITLE = 4;
const END = 4;
const LEAD = 0.4; // la carte entre, puis la voix démarre
const TAIL = 1.0;
const r = (n) => Math.round(n * 1000) / 1000;
const seconds = (f) =>
  Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString());

mkdirSync("src/assets", { recursive: true });
mkdirSync("public", { recursive: true });
let t = TITLE;
const timed = scenes.map((s, i) => {
  copyFileSync(join(DEMO, "public", s.imageSrc), join("src/assets", `s${i}.jpg`));
  const audio = join(DEMO, "public", s.audioSrc);
  const len = r(LEAD + seconds(audio) + TAIL);
  const item = { start: r(t), len, lead: LEAD, audio, words: words[i] };
  t += len;
  return item;
});
const total = r(t + END);

// Mixage : chaque voix retardée à son départ de scène + LEAD.
const inputs = timed.flatMap((s) => ["-i", s.audio]);
const delays = timed.map((s, i) => `[${i}:a]adelay=${Math.round((s.start + LEAD) * 1000)}:all=1[a${i}]`);
const mix = `${delays.join(";")};${timed.map((_, i) => `[a${i}]`).join("")}amix=inputs=${timed.length}:normalize=0,apad,atrim=0:${total}[out]`;
execFileSync("ffmpeg", ["-v", "error", "-y", ...inputs, "-filter_complex", mix, "-map", "[out]", "-ar", "48000", "public/narration.wav"]);

writeFileSync(
  "src/timing.json",
  JSON.stringify({ title: TITLE, end: END, total, scenes: timed.map(({ audio, ...s }) => s) }, null, 1),
);
console.log({ total, starts: timed.map((s) => s.start) });
