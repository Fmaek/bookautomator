// Lancer : node --test lib/issues.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { sameIssue } from "./issues.ts";

const corrige = { chapter: 1, problem: "Le parfum de jasmin est mentionné plusieurs fois sans progression narrative." };

test("le même problème reformulé est reconnu", () => {
  assert.ok(sameIssue(corrige, { chapter: 1, problem: "Répétition : le jasmin (parfum) revient plusieurs fois, sans progression." }));
});

test("un autre problème ou un autre chapitre n'est pas confondu", () => {
  assert.equal(sameIssue(corrige, { chapter: 1, problem: "Moussa Keita change d'âge entre deux scènes." }), false);
  assert.equal(sameIssue(corrige, { chapter: 2, problem: "Le parfum de jasmin est mentionné plusieurs fois sans progression narrative." }), false);
});
