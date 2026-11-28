// Lancer : node --test lib/issues.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { chaptersConcerned, sameIssue } from "./issues.ts";

const corrige = { chapter: 1, problem: "Le parfum de jasmin est mentionné plusieurs fois sans progression narrative." };

test("le même problème reformulé est reconnu", () => {
  assert.ok(sameIssue(corrige, { chapter: 1, problem: "Répétition : le jasmin (parfum) revient plusieurs fois, sans progression." }));
});

test("un autre problème ou un autre chapitre n'est pas confondu", () => {
  assert.equal(sameIssue(corrige, { chapter: 1, problem: "Moussa Keita change d'âge entre deux scènes." }), false);
  assert.equal(sameIssue(corrige, { chapter: 2, problem: "Le parfum de jasmin est mentionné plusieurs fois sans progression narrative." }), false);
});

test("chaptersConcerned vise les chapitres où le problème se voit, sinon tous", () => {
  const chapters = ["Aïssatou quitta Dakar.", "Dans le car, Aminata relut la lettre.", "", "Fatou trouva la maison fermée."];
  assert.deepEqual(chaptersConcerned("Le prénom change : Aminata puis Fatou au lieu d'Aïssatou.", chapters), [0, 1, 3]);
  assert.deepEqual(chaptersConcerned("La phrase « relut la lettre » contredit la suite.", chapters), [1]);
  assert.deepEqual(chaptersConcerned("Le ton change sans transition.", chapters), [0, 1, 3]);
  assert.deepEqual(chaptersConcerned("Kofi disparaît sans explication.", chapters), [0, 1, 3]);
});
