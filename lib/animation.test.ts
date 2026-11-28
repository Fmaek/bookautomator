// Lancer : node --test lib/animation.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ambientPad, cameraFilter, frameSize, moodColors, parseAnimateInput, groupPassages, segmentChapter, subtitlesFor, subtitlesForParts, wordTimings } from "./animation.ts";

test("parseAnimateInput valide et nettoie une demande, refuse les identifiants dangereux", () => {
  const ok = parseAnimateInput({ bookId: "123", voice: "79ecfa4e", chapterIndex: 0, format: "9:16",
    scenes: [{ narration: "Texte", image: "a train", camera: "inconnue" }] });
  assert.ok(ok.ok && ok.value.format === "9:16" && ok.value.scenes[0].camera === "zoom-in" && ok.value.subtitles);
  assert.equal(parseAnimateInput({ bookId: "../etc", voice: "x", chapterIndex: 0, scenes: [{ narration: "a", image: "b" }] }).ok, false);
  assert.equal(parseAnimateInput({ bookId: "1", voice: "x", chapterIndex: 0, scenes: [] }).ok, false);
});

test("segmentChapter garde tout le texte, dans l'ordre, en segments bornés", () => {
  const chapter = "Premier paragraphe court.\n\nDeuxième paragraphe. Il a deux phrases.\n\n" + "Une phrase assez longue pour remplir. ".repeat(20);
  const segs = segmentChapter(chapter, 120);
  assert.ok(segs.every(s => s.length <= 120));
  assert.equal(segs.join(" ").replace(/\s+/g, " "), chapter.replace(/\s+/g, " ").trim());
});

test("cameraFilter dure exactement le nombre d'images demandé, au bon format", () => {
  const f = cameraFilter("zoom-in", 250, 1280, 720);
  assert.match(f, /d=250:s=1280x720:fps=25$/);
  assert.match(cameraFilter("pan-left", 100, 720, 1280), /x='\(iw-iw\/zoom\)\*\(1-on\/100\)'/);
  assert.deepEqual(frameSize("9:16"), { w: 720, h: 1280 });
});

test("subtitlesFor couvre exactement la durée de la voix, sans perdre de mot", () => {
  const text = "Le train ralentit enfin. Awa regarde par la fenêtre : la ville dort encore, et le fleuve brille sous la lune.";
  const srt = subtitlesFor(text, 7.5);
  const times = [...srt.matchAll(/--> (\d\d):(\d\d):(\d\d),(\d{3})/g)].map(m => +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000);
  assert.equal(times[times.length - 1], 7.5);
  const words = srt.split("\n").filter(l => l && !/^\d+$/.test(l) && !l.includes("-->")).join(" ");
  assert.equal(words, text);
});

test("groupPassages couvre tous les passages dans l'ordre, sans en sauter", () => {
  assert.deepEqual(groupPassages(10, [4, "8", 4, 0, 11, 2.5, "x"], 40), [[0, 3], [3, 7], [7, 10]]);
  assert.deepEqual(groupPassages(3, [], 40), [[0, 3]]);
  const many = groupPassages(100, Array.from({ length: 99 }, (_, i) => i + 2), 30);
  assert.ok(many.length <= 30 && many[0][0] === 0 && many.at(-1)![1] === 100);
  assert.ok(many.every(([a, b], i) => a < b && (i === 0 || many[i - 1][1] === a)));
});

test("subtitlesForParts recale chaque morceau de voix sur sa durée mesurée", () => {
  const srt = subtitlesForParts([{ text: "Premier morceau.", seconds: 2 }, { text: "Second morceau.", seconds: 3 }]);
  assert.match(srt, /1\n00:00:00,000 --> 00:00:02,000\nPremier morceau\./);
  assert.match(srt, /2\n00:00:02,000 --> 00:00:05,000\nSecond morceau\./);
});

test("moodColors choisit des couleurs d'après l'ambiance de la scène", () => {
  assert.deepEqual(moodColors("a train station at night, dim lamps"), ["0x0b1026", "0x2c3e75"]);
  assert.deepEqual(moodColors("fishermen on the river at dawn"), ["0x3a1c3f", "0xe08a3c"]);
  assert.deepEqual(moodColors("a quiet kitchen"), ["0x2a1a2e", "0xc98a4b"]);
});

test("parseAnimateInput accepte une musique connue, sinon aucune ; ambientPad produit une expression ffmpeg", () => {
  const base = { bookId: "1", voice: "x", chapterIndex: 0, scenes: [{ narration: "a", image: "b" }] };
  const a = parseAnimateInput({ ...base, music: "warm" });
  const b = parseAnimateInput({ ...base, music: "rock" });
  assert.ok(a.ok && a.value.music === "warm" && b.ok && b.value.music === "none");
  assert.match(ambientPad("calm"), /^\(sin\(2\*PI\*110\*t\)/);
});

test("wordTimings garde chaque mot dans l'ordre et cale chaque morceau de voix sur sa durée", () => {
  const words = wordTimings([{ text: "Le  chat dort.", seconds: 3 }, { text: "Il rêve", seconds: 2 }]);
  assert.deepEqual(words.map(w => w.text), ["Le", "chat", "dort.", "Il", "rêve"]);
  assert.equal(words[0].startMs, 0);
  assert.equal(words[3].startMs, 3000); // le 2e morceau démarre à la fin mesurée du 1er
  assert.equal(words[4].endMs, 5000);
  assert.ok(words.every((w, i) => w.endMs > w.startMs && (i === 0 || w.startMs >= words[i - 1].endMs)));
  assert.ok(words[1].endMs - words[1].startMs > words[0].endMs - words[0].startMs); // mot plus long, plus de temps
});
