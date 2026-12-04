// Lancer : node --test lib/paragraphEdits.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyParagraphEdits, chunkParagraphs, paragraphDiff } from "./paragraphEdits.ts";

const chapter = "Un parfum de jasmin flotte.\n\nAwa note tout.\n\nLe jasmin revient.";

test("remplace seulement les paragraphes désignés", () => {
  const r = applyParagraphEdits(chapter, [{ p: 3, text: "Le train repart." }]);
  assert.equal(r.content, "Un parfum de jasmin flotte.\n\nAwa note tout.\n\nLe train repart.");
  assert.equal(r.changed, 1);
});

test("texte vide = paragraphe supprimé ; numéro hors limites et texte identique ignorés", () => {
  const r = applyParagraphEdits(chapter, [{ p: 1, text: "" }, { p: 9, text: "x" }, { p: 2, text: "Awa note tout." }]);
  assert.equal(r.content, "Awa note tout.\n\nLe jasmin revient.");
  assert.equal(r.changed, 1);
});

test("paragraphDiff montre seulement les paragraphes changés, par paires avant → après", () => {
  const before = "Un.\n\nDeux.\n\nTrois.\n\nQuatre.";
  const after = "Un.\n\nDeux corrigé.\n\nTrois.\n\nCinq ajouté.";
  assert.deepEqual(paragraphDiff(before, after), [
    { before: "Deux.", after: "Deux corrigé." },
    { before: "Quatre.", after: "Cinq ajouté." },
  ]);
  assert.deepEqual(paragraphDiff("A.\n\nB.", "A."), [{ before: "B.", after: null }]);
  assert.deepEqual(paragraphDiff("A.", "A."), []);
});

test("chunkParagraphs : morceaux bornés en paragraphes entiers, sans rien perdre", () => {
  const text = ["a".repeat(30), "b".repeat(30), "c".repeat(30)].join("\n\n");
  const chunks = chunkParagraphs(text, 64);
  assert.deepEqual(chunks, [`${"a".repeat(30)}\n\n${"b".repeat(30)}`, "c".repeat(30)]);
  assert.ok(chunks.every(c => c.length <= 64));
});

test("chunkParagraphs : un paragraphe trop long est coupé à un espace", () => {
  const long = Array.from({ length: 30 }, (_, i) => `mot${i}`).join(" ");
  const chunks = chunkParagraphs(`début\n\n${long}`, 40);
  assert.ok(chunks.every(c => c.length <= 40));
  assert.equal(chunks.join(" ").replace(/\s+/g, " "), `début ${long}`);
});
