import assert from "node:assert/strict";
import { test } from "node:test";
import { CUT_FRAMES, cutsFor, pickCut } from "./cuts";

test("la transition suit ce que montre d'abord la scène qui arrive", () => {
  assert.equal(pickCut("Le corps de Mamadou Diarra repose, figé, au centre du compartiment."), "choc");
  assert.equal(pickCut("Awa ouvre le carnet de bord, la main tremblante. Un parfum de jasmin flotte."), "page");
  assert.equal(pickCut("Un parfum de jasmin flotte, comme un souvenir d'enfance."), "souvenir");
  assert.equal(pickCut("Le train file vers Saint-Louis à toute vapeur."), "fouet");
  assert.equal(pickCut("La nuit tombe sur la ville endormie."), "nuit"); // « nuit » vient avant « tombe »
  assert.equal(pickCut("Elle sourit à son reflet."), "plongee");
});

test("les accents ne trompent pas la détection (pas de faux mot au milieu d'un autre)", () => {
  assert.equal(pickCut("Elle écrivit trois lignes."), "page");
  assert.equal(pickCut("Un départ précipité."), "fouet");
  assert.equal(pickCut("Il comporte une erreur."), "plongee"); // « mort » à l'intérieur d'un mot : ignoré
});

test("cutsFor : titre → 1re scène en plongée, chaque scène selon son texte, fin en nuit", () => {
  const cuts = cutsFor(["Elle sourit.", "Un cri déchire le wagon.", "Il relit la lettre."]);
  assert.deepEqual(cuts, ["plongee", "choc", "page", "nuit"]);
  assert.ok(cuts.every(c => CUT_FRAMES[c] > 0));
});
