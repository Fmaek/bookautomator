// Lancer : node --test lib/studioOptions.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStudioPrefill, subStylesFor } from "./studioOptions.ts";

test("parseStudioPrefill garde seulement les choix que le Studio sait afficher", () => {
  const p = parseStudioPrefill({
    title: "La nuit des baobabs", category: "Roman / Fiction", description: "Concept",
    subStyles: ["Psychologique", "Style inventé", "1ère personne"], genre: "Genre inventé",
    structureId: "three-acts", chapterCount: 12, partCount: "3", twistCount: 9,
    characters: [{ name: "Awa", role: "Protagoniste", desc: "Inspectrice" }, {}], twists: ["Le père est vivant"],
    categoryFocus: "ignoré en fiction", styleId: "../x",
  });
  assert.ok(p);
  assert.deepEqual(p.subStyles, ["Psychologique", "1ère personne"]);
  assert.equal(p.genre, "");
  assert.equal(p.structureId, "three-acts");
  assert.equal(p.chapterCount, "12");
  assert.equal(p.partCount, "3");
  assert.equal(p.twistCount, "");
  assert.equal(p.characters.length, 1);
  assert.equal(p.categoryFocus, "");
  assert.equal(p.styleId, undefined);
});

test("parseStudioPrefill refuse une catégorie inconnue ou un titre vide", () => {
  assert.equal(parseStudioPrefill({ title: "X", category: "Inconnue" }), null);
  assert.equal(parseStudioPrefill({ title: "", category: "Essai" }), null);
  const essai = parseStudioPrefill({ title: "X", category: "Essai", structureId: "three-acts", genre: "Drame", twists: ["a"] });
  assert.ok(essai && essai.structureId === "auto" && essai.genre === "" && essai.twists.length === 0);
});

test("subStylesFor donne les styles de chaque famille", () => {
  assert.ok(subStylesFor("Roman / Fiction").includes("Psychologique"));
  assert.ok(subStylesFor("Cuisine").includes("Cuisines africaines"));
});
