// Lancer : node --test lib/structures.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { FICTION_STRUCTURES, NONFICTION_STRUCTURES, findStructure, phaseAt, pickBetween } from "./structures.ts";

test("chaque structure a des phases croissantes qui finissent à 1 et des id uniques", () => {
  for (const list of [FICTION_STRUCTURES, NONFICTION_STRUCTURES]) {
    assert.equal(new Set(list.map(s => s.id)).size, list.length);
    for (const st of list) {
      const ends = st.phases.map(ph => ph.until);
      assert.deepEqual(ends, [...ends].sort((a, b) => a - b), st.id);
      assert.equal(ends[ends.length - 1], 1, st.id);
    }
  }
});

test("findStructure retombe sur Auto pour un id inconnu ou d'un autre type", () => {
  assert.equal(findStructure("kishotenketsu", true).id, "kishotenketsu");
  assert.equal(findStructure("kishotenketsu", false).id, "auto");
  assert.equal(findStructure(undefined, true).id, "auto");
});

test("phaseAt suit la progression quel que soit le nombre de chapitres", () => {
  const three = findStructure("three-acts", true);
  assert.equal(phaseAt(three, 1, 8), "Acte I — Mise en place");
  assert.equal(phaseAt(three, 4, 8), "Acte II — Confrontation");
  assert.equal(phaseAt(three, 8, 8), "Acte III — Climax et résolution");
  assert.equal(phaseAt(three, 20, 20), "Acte III — Climax et résolution");
});

test("pickBetween reste dans les bornes et varie", () => {
  const seen = new Set<number>();
  for (let i = 0; i < 200; i++) {
    const n = pickBetween(7, 22);
    assert.ok(n >= 7 && n <= 22);
    seen.add(n);
  }
  assert.ok(seen.size > 5);
  assert.equal(pickBetween(3, 9, () => 0), 3);
  assert.equal(pickBetween(3, 9, () => 0.9999), 9);
});
