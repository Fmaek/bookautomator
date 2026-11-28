import assert from "node:assert/strict";
import { test } from "node:test";
import words from "../demo/words.json";
import { chunkWords } from "./chunk";

const w = (text: string, i: number) => ({
  text,
  startMs: i * 100,
  endMs: i * 100 + 100,
});

test("une page ne chevauche jamais deux phrases", () => {
  const pages = chunkWords(["Il", "part.", "Elle", "reste."].map(w), 8);
  assert.deepEqual(
    pages.map((p) => p.map((x) => x.text).join(" ")),
    ["Il part.", "Elle reste."],
  );
});

test("phrase longue coupée en parts égales, sans mot orphelin", () => {
  const pages = chunkWords("a b c d e f g h i.".split(" ").map(w), 8);
  assert.deepEqual(
    pages.map((p) => p.length),
    [5, 4],
  );
});

test("tous les mots de la démo sont conservés, dans l'ordre, sans page > max", () => {
  for (const scene of words) {
    for (const max of [5, 8]) {
      const pages = chunkWords(scene, max);
      assert.deepEqual(pages.flat(), scene);
      assert.ok(pages.every((p) => p.length >= 2 && p.length <= max));
    }
  }
});
