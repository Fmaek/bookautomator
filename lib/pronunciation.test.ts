// Lancer : node --test lib/pronunciation.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyPronunciations, parsePronRules } from "./pronunciation.ts";

test("applyPronunciations remplace des mots entiers, sans tenir compte des majuscules", () => {
  const rules = parsePronRules([{ from: "Ndèye", to: "N-dèye" }, { from: "Awa", to: "A-oua" }, { from: "St-Louis", to: "Saint-Louis" }]);
  assert.equal(applyPronunciations("NDÈYE et Awa vont à St-Louis.", rules), "N-dèye et A-oua vont à Saint-Louis.");
  assert.equal(applyPronunciations("Awanda reste intacte.", rules), "Awanda reste intacte.");
  assert.equal(applyPronunciations("Rien à changer.", []), "Rien à changer.");
});

test("parsePronRules nettoie : vides, identiques et doublons écartés (le dernier gagne)", () => {
  const rules = parsePronRules([{ from: " Awa ", to: "A-oua" }, { from: "", to: "x" }, { from: "même", to: "même" }, { from: "awa", to: "Aoua" }, "n'importe quoi"]);
  assert.deepEqual(rules, [{ from: "awa", to: "Aoua" }]);
});
