// Lancer : node --test lib/tts.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { chunkText } from "./tts.ts";

const sentence = (i: number) => `Voici la phrase numéro ${i}, qui raconte un petit bout de l'histoire du train.`;

test("aucun texte perdu et ordre conservé", () => {
  const text = Array.from({ length: 60 }, (_, i) => sentence(i)).join(" ");
  const chunks = chunkText(text, 500, 120);
  assert.equal(chunks.join(" "), text);
});

test("premier morceau court, les autres sous la limite", () => {
  const text = Array.from({ length: 60 }, (_, i) => sentence(i)).join(" ");
  const chunks = chunkText(text, 500, 120);
  assert.ok(chunks[0].length <= 120);
  assert.ok(chunks.every(c => c.length <= 500));
  assert.ok(chunks.length > 5);
});

test("une phrase géante est coupée sous la limite", () => {
  const giant = Array.from({ length: 200 }, () => "mot").join(", ") + ".";
  const chunks = chunkText(giant, 300, 100);
  assert.ok(chunks.every(c => c.length <= 300));
  assert.equal(chunks.join(" ").replace(/\s+/g, " "), giant);
});

test("texte vide", () => {
  assert.deepEqual(chunkText("   "), []);
});
