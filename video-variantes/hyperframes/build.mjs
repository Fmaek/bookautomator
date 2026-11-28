// Génère le livre animé HyperFrames depuis les mêmes données que le prototype Remotion :
// video-remotion/src/demo/scenes.json (texte, image, voix) + words.json (mot à mot).
// Écrit index.html, compositions/scene-*.html, title.html, end.html et copie les médias.
// Usage : node build.mjs  (puis npm run treat pour l'étalonnage HyperFrames)
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DEMO = join("..", "..", "video-remotion");
const scenes = JSON.parse(readFileSync(join(DEMO, "src/demo/scenes.json"), "utf8"));
const words = JSON.parse(readFileSync(join(DEMO, "src/demo/words.json"), "utf8"));

const CHAPTER = "Chapitre 1";
const BOOK = "Le train de Saint-Louis";
const TITLE_DUR = 4.5;
const END_DUR = 4;
const TAIL = 1.0; // respiration après la voix
const OVERLAP = 0.6; // la scène suivante entre pendant les 0,6 dernières secondes
const MAX_WORDS = 7;

const r = (n) => Math.round(n * 1000) / 1000;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const audioSeconds = (file) =>
  Number(
    execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file])
      .toString()
      .trim(),
  );

// Une phrase par page, coupée en parts égales (même règle que Remotion, chunk.ts).
const pagesOf = (ws) => {
  const sentences = [];
  ws.forEach((w, i) => {
    if (i === 0 || /[.!?;:]$/.test(ws[i - 1].text)) sentences.push([]);
    sentences[sentences.length - 1].push(w);
  });
  return sentences.flatMap((s) => {
    const parts = Math.ceil(s.length / MAX_WORDS);
    const size = Math.ceil(s.length / parts);
    return Array.from({ length: parts }, (_, k) => s.slice(k * size, (k + 1) * size));
  });
};

mkdirSync("assets", { recursive: true });
mkdirSync("compositions", { recursive: true });

// Mouvement de caméra et entrée différents par scène.
const CAMS = [
  { from: { scale: 1.08, x: 30, y: 10 }, to: { scale: 1.2, x: -40, y: -10 }, back: { x: -50 } },
  { from: { scale: 1.22, x: -30, y: 0 }, to: { scale: 1.1, x: 40, y: 0 }, back: { x: 60 } },
  { from: { scale: 1.1, x: 0, y: 30 }, to: { scale: 1.24, x: 0, y: -30 }, back: { y: -50 } },
];
const ENTRANCES = [
  // iris qui s'ouvre depuis le centre
  (id) => `tl.fromTo("#${id}-stage", { clipPath: "circle(0% at 50% 45%)" }, { clipPath: "circle(120% at 50% 45%)", duration: 0.6, ease: "power2.in" }, 0);`,
  // whip : arrive en glissant vite depuis la droite
  (id) => `tl.fromTo("#${id}-stage", { x: 1920 }, { x: 0, duration: 0.5, ease: "power4.out" }, 0);`,
  // fondu flou : l'image se met au point
  (id) =>
    `tl.fromTo("#${id}-stage", { opacity: 0 }, { opacity: 1, duration: 0.6, ease: "power2.out" }, 0);\n` +
    `    tl.fromTo("#${id}-mid", { "--hf-color-grading-blur": 0.7 }, { "--hf-color-grading-blur": 0, duration: 1.2, ease: "power2.out" }, 0);`,
];

const sceneFile = (i, dur) => {
  const id = `scene-${i}`;
  const cam = CAMS[i % CAMS.length];
  const pages = pagesOf(words[i]);
  const capHtml = pages
    .map((page, k) => {
      const start = page[0].startMs / 1000;
      const end = k + 1 < pages.length ? pages[k + 1][0].startMs / 1000 : dur - OVERLAP;
      const spans = page
        .map((w, j) => `<span id="${id}-w${k}-${j}" class="w">${esc(w.text)}</span>`)
        .join(" ");
      return `    <div id="${id}-cap${k}" class="clip cap" data-start="${r(start)}" data-duration="${r(end - start)}" data-track-index="3">${spans}</div>`;
    })
    .join("\n");
  const capTweens = pages
    .flatMap((page, k) => [
      `tl.fromTo("#${id}-cap${k}", { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.25, ease: "power2.out" }, ${r(page[0].startMs / 1000)});`,
      ...page.flatMap((w, j) => {
        const sel = `#${id}-w${k}-${j}`;
        const t = w.startMs / 1000;
        const d = Math.max(0.14, (w.endMs - w.startMs) / 1000); // > durée du surlignage : pas de tweens qui se chevauchent
        return [
          `tl.fromTo("${sel}", { color: "rgba(255,255,255,0.35)", scale: 1 }, { color: "#f3c969", scale: 1.08, duration: 0.12, ease: "power2.out" }, ${r(t)});`,
          `tl.to("${sel}", { color: "#ffffff", scale: 1, duration: 0.2, ease: "power1.out" }, ${r(t + d)});`,
        ];
      }),
    ])
    .join("\n    ");

  return `<template>
  <style>
    #root { position: absolute; inset: 0; overflow: hidden; background: #07060a; }
    #${id}-stage { position: absolute; inset: 0; overflow: hidden; }
    .${id}-wrap { position: absolute; inset: 0; }
    .${id}-wrap img { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; object-fit: cover; }
    #${id}-back-wrap { opacity: 0.55; }
    #${id}-mid-wrap {
      -webkit-mask-image: radial-gradient(ellipse 60% 68% at 50% 48%, black 50%, transparent 100%);
      mask-image: radial-gradient(ellipse 60% 68% at 50% 48%, black 50%, transparent 100%);
    }
    #${id}-shade { position: absolute; inset: 0; background: linear-gradient(to top, rgba(5,4,8,0.85) 0%, rgba(5,4,8,0.3) 30%, transparent 50%); }
    .cap {
      position: absolute; left: 160px; right: 160px; bottom: 120px; text-align: center;
      font-family: "EB Garamond", serif; font-weight: 700; font-size: 64px; line-height: 1.2;
      color: #fff; text-shadow: 0 4px 24px rgba(0,0,0,0.9); text-wrap: balance;
    }
    .cap .w { display: inline-block; margin: 0 0.1em; }
  </style>
  <div id="root" data-composition-id="${id}" data-width="1920" data-height="1080">
    <div id="${id}-stage">
      <div id="${id}-back-wrap" class="${id}-wrap" data-layout-allow-overflow>
        <img id="${id}-back" class="clip" src="assets/s${i}.jpg" data-start="0" data-duration="${r(dur)}" data-track-index="0" alt="" />
      </div>
      <div id="${id}-mid-wrap" class="${id}-wrap" data-layout-allow-overflow>
        <img id="${id}-mid" class="clip" src="assets/s${i}.jpg" data-start="0" data-duration="${r(dur)}" data-track-index="1" alt="" />
      </div>
      <div id="${id}-shade" class="clip" data-start="0" data-duration="${r(dur)}" data-track-index="2"></div>
    </div>
${capHtml}
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
    ${ENTRANCES[i % ENTRANCES.length](id)}
    tl.fromTo("#${id}-mid-wrap", ${JSON.stringify(cam.from)}, { ...${JSON.stringify(cam.to)}, duration: ${r(dur)}, ease: "sine.inOut" }, 0);
    tl.fromTo("#${id}-back-wrap", { scale: 1.35, x: 0, y: 0 }, { scale: 1.42, ...${JSON.stringify(cam.back)}, duration: ${r(dur)}, ease: "sine.inOut" }, 0);
    ${capTweens}
    window.__timelines["${id}"] = tl;
  </script>
</template>
`;
};

const cardStyles = (id) => `
    #root { position: absolute; inset: 0; overflow: hidden; background: #07060a; }
    #${id}-bg-wrap { position: absolute; inset: 0; }
    #${id}-bg { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; object-fit: cover; }
    #${id}-dim { position: absolute; inset: 0; background: rgba(7,6,10,0.55); }`;

const titleFile = () => `<template>
  <style>${cardStyles("title")}
    #title-label { position: absolute; top: 330px; width: 100%; text-align: center;
      font-family: "Playfair Display", serif; font-size: 34px; letter-spacing: 0.5em; color: #e9c27a; }
    #title-book { position: absolute; top: 720px; width: 100%; text-align: center;
      font-family: "EB Garamond", serif; font-style: italic; font-size: 44px; color: rgba(251,243,228,0.8); }
  </style>
  <div id="root" data-composition-id="title" data-width="1920" data-height="1080">
    <div id="title-bg-wrap" data-layout-allow-overflow><img id="title-bg" class="clip" src="assets/s0.jpg" data-start="0" data-duration="${TITLE_DUR}" data-track-index="0" alt="" /></div>
    <div id="title-dim" class="clip" data-start="0" data-duration="${TITLE_DUR}" data-track-index="1"></div>
    <div id="title-label" class="clip" data-start="0.2" data-duration="${TITLE_DUR - 0.2}" data-track-index="2">${CHAPTER.toUpperCase()}</div>
    <div id="title-book" class="clip" data-start="2.6" data-duration="${r(TITLE_DUR - 2.6)}" data-track-index="2">${BOOK}</div>
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
    tl.fromTo("#title-bg-wrap", { scale: 1.4 }, { scale: 1.5, duration: ${TITLE_DUR}, ease: "none" }, 0);
    tl.fromTo("#title-label", { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 0.9, ease: "power2.out" }, 0.2);
    tl.fromTo("#title-book", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }, 2.6);
    window.__timelines["title"] = tl;
  </script>
</template>
`;

const TEASE = [..."À suivre…"];
const endFile = (lastImage) => `<template>
  <style>${cardStyles("end")}
    #end-fade { position: absolute; inset: 0; }
    #end-head { position: absolute; top: 400px; width: 100%; text-align: center;
      font-family: "EB Garamond", serif; font-weight: 700; font-size: 110px; color: #fbf3e4; }
    #end-tease { position: absolute; top: 560px; width: 100%; text-align: center;
      font-family: "EB Garamond", serif; font-style: italic; font-size: 64px; color: #e9c27a; }
    #end-tease .ch { display: inline-block; }
    #end-sign { position: absolute; bottom: 90px; width: 100%; text-align: center;
      font-family: "Playfair Display", serif; font-size: 30px; letter-spacing: 0.3em; color: rgba(251,243,228,0.6); }
  </style>
  <div id="root" data-composition-id="end" data-width="1920" data-height="1080">
    <div id="end-fade">
      <div id="end-bg-wrap" data-layout-allow-overflow><img id="end-bg" class="clip" src="assets/${lastImage}" data-start="0" data-duration="${END_DUR}" data-track-index="0" alt="" /></div>
      <div id="end-dim" class="clip" data-start="0" data-duration="${END_DUR}" data-track-index="1"></div>
      <div id="end-head" class="clip" data-start="0.3" data-duration="${END_DUR - 0.3}" data-track-index="2">Fin du ${CHAPTER.toLowerCase()}</div>
      <div id="end-tease" class="clip" data-start="1" data-duration="${END_DUR - 1}" data-track-index="2">${TEASE.map((c, k) => `<span id="end-c${k}" class="ch">${c === " " ? "&nbsp;" : c}</span>`).join("")}</div>
      <div id="end-sign" class="clip" data-start="1.4" data-duration="${r(END_DUR - 1.4)}" data-track-index="2">${BOOK.toUpperCase()} · BOOKAUTOMATOR</div>
    </div>
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
    tl.fromTo("#end-fade", { opacity: 0 }, { opacity: 1, duration: 0.6, ease: "power1.out" }, 0);
    tl.fromTo("#end-bg-wrap", { scale: 1.45 }, { scale: 1.55, duration: ${END_DUR}, ease: "none" }, 0);
    tl.fromTo("#end-head", { opacity: 0, y: 30 }, { opacity: 1, y: 0, duration: 0.7, ease: "power3.out" }, 0.3);
    ${TEASE.map((_, k) => `tl.fromTo("#end-c${k}", { opacity: 0 }, { opacity: 1, duration: 0.05 }, ${r(1 + k * 0.09)});`).join("\n    ")}
    tl.fromTo("#end-sign", { opacity: 0 }, { opacity: 1, duration: 0.5 }, 1.4);
    window.__timelines["end"] = tl;
  </script>
</template>
`;

// Minutage global.
const durations = scenes.map((s, i) => {
  copyFileSync(join(DEMO, "public", s.imageSrc), join("assets", `s${i}.jpg`));
  copyFileSync(join(DEMO, "public", s.audioSrc), join("assets", `s${i}.mp3`));
  return audioSeconds(join("assets", `s${i}.mp3`)) + TAIL;
});
let t = TITLE_DUR - OVERLAP;
const starts = durations.map((d) => {
  const s = t;
  t += d - OVERLAP;
  return r(s);
});
const endStart = r(t);
const total = r(endStart + END_DUR);

writeFileSync("compositions/title.html", titleFile());
writeFileSync("compositions/end.html", endFile(`s${scenes.length - 1}.jpg`));
scenes.forEach((_, i) => writeFileSync(`compositions/scene-${i}.html`, sceneFile(i, durations[i])));

const host = (id, start, dur, track, z) =>
  `<div id="${id}" class="clip" data-composition-id="${id}" data-composition-src="compositions/${id}.html" data-start="${start}" data-duration="${dur}" data-track-index="${track}" data-track-kind="graphics" data-width="1920" data-height="1080" style="z-index:${z}"></div>`;
const hosts = [
  host("title", 0, TITLE_DUR, 1, 1),
  host("hw-write-title", 0.6, r(TITLE_DUR - 0.6), 2, 2),
  ...scenes.map((_, i) => host(`scene-${i}`, starts[i], r(durations[i]), 3 + (i % 2), 3 + i)),
  // Fuite de lumière organique sur la coupe scène 2 → scène 3.
  host("organic-light-leak-overlay", r(starts[2] - 0.8), 2, 6, 20),
  host("end", endStart, END_DUR, 5, 10),
  ...scenes.map(
    (_, i) =>
      `<audio id="vo-${i}" src="assets/s${i}.mp3" data-start="${r(starts[i] + (i === 0 ? 0 : OVERLAP / 2))}" data-track-index="${8 + i}" data-volume="1"></audio>`,
  ),
].join("\n      ");

writeFileSync(
  "index.html",
  `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 1920px; height: 1080px; overflow: hidden; background: #07060a; }
      #root { position: relative; width: 100%; height: 100%; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="1920" data-height="1080">
      ${hosts}
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      window.__timelines["main"] = gsap.timeline({ paused: true });
    </script>
  </body>
</html>
`,
);
// Étalonnage, grain, vignettage et flou par les traitements natifs HyperFrames (pas de filtre CSS).
const LOOK = { preset: "deep-contrast", intensity: 0.35, details: { vignette: 0.35, grain: 0.3 } };
const SOFT = { effects: { blur: 0.6 }, adjust: { exposure: -0.35 }, details: { grain: 0.3 } };
// Le JSON passe par un fichier : en argument, le shell Windows (npx.cmd) en retire les guillemets.
const treat = (file, selector, grading) => {
  const json = join(tmpdir(), `hf-grading-${process.pid}.json`);
  writeFileSync(json, JSON.stringify(grading));
  execFileSync(
    "npx",
    ["hyperframes@0.9.79", "media-treatment", "--file", file, "--selector", `"${selector}"`, "--grading", `"${json}"`, "--apply", "--json"],
    { shell: true, stdio: "pipe" },
  );
};
scenes.forEach((_, i) => {
  treat(`compositions/scene-${i}.html`, `#scene-${i}-mid`, LOOK);
  treat(`compositions/scene-${i}.html`, `#scene-${i}-back`, SOFT);
});
treat("compositions/title.html", "#title-bg", SOFT);
treat("compositions/end.html", "#end-bg", SOFT);

console.log(JSON.stringify({ total, starts, endStart, durations: durations.map(r) }));
