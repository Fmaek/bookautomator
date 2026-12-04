import { test } from "node:test";
import assert from "node:assert/strict";
import { fallbackChapterPost, scheduleDates, MAX_POST_CHARS } from "./chapterPost.ts";

test("le texte de secours cite le début du chapitre sans dépasser la limite", () => {
  const content = "Première phrase du chapitre. ".repeat(100);
  const t = fallbackChapterPost("Mon livre", 2, { title: "La tempête", content });
  assert.match(t, /Chapitre 3 : La tempête/);
  assert.match(t, /Première phrase du chapitre\./);
  assert.match(t, /…/);
  assert.ok(t.length < MAX_POST_CHARS);
});

test("un chapitre court est repris en entier, sans points de suspension", () => {
  const t = fallbackChapterPost("L", 0, { title: "Court", content: "Juste ça." });
  assert.match(t, /Juste ça\./);
  assert.doesNotMatch(t, /…/);
});

test("une date par chapitre, au format local sans fuseau, espacées de l'intervalle", () => {
  const d = scheduleDates(new Date(2026, 11, 31, 18, 30), 3, 24);
  assert.deepEqual(d, ["2026-12-31T18:30:00", "2027-01-01T18:30:00", "2027-01-02T18:30:00"]);
});
