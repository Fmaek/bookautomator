// Lancer : node --test lib/bible.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeBible, BIBLE_ADDITIONS_HEADER, MAX_BIBLE_CHARS } from "./bible.ts";

test("ajoute les faits nouveaux sous un en-tête unique, sans doublon", () => {
  const b1 = mergeBible("Clara, 34 ans, libraire.", ["Marc, frère de Clara, pilote", "- Marc, frère de Clara, pilote"]);
  assert.equal(b1, `Clara, 34 ans, libraire.\n\n${BIBLE_ADDITIONS_HEADER}\n- Marc, frère de Clara, pilote`);
  const b2 = mergeBible(b1, ["La ville s'appelle Verne", "marc, frère de clara, pilote"]);
  assert.equal(b2.split(BIBLE_ADDITIONS_HEADER).length, 2);
  assert.ok(b2.endsWith("- Marc, frère de Clara, pilote\n- La ville s'appelle Verne"));
});

test("ignore ce qui n'est pas une liste de textes ou ce qui est déjà dans la bible", () => {
  assert.equal(mergeBible("Clara, libraire", null), "Clara, libraire");
  assert.equal(mergeBible("Clara, libraire", [42, "", "Clara, libraire"]), "Clara, libraire");
});

test("reste sous la taille maximale en retirant les ajouts les plus anciens", () => {
  let bible = "Bible d'origine.";
  for (let i = 0; i < 200; i++) bible = mergeBible(bible, [`Fait numéro ${i} ${"x".repeat(80)}`]);
  assert.ok(bible.length <= MAX_BIBLE_CHARS);
  assert.ok(bible.startsWith("Bible d'origine."));
  assert.ok(bible.includes("Fait numéro 199"));
  assert.ok(!bible.includes("Fait numéro 0 "));
});
