// Lancer : node --test lib/richText.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRichText } from "./richText.ts";

test("titres, éléments numérotés, champs et puces", () => {
  const blocks = parseRichText([
    "PLAN DE LA FORMATION",
    "1. Module d'ouverture",
    "Durée : 20 min",
    "- Vidéo d'accueil",
    "- Quiz",
    "2) Passer à l'action",
    "Un paragraphe qui explique",
    "sur deux lignes.",
  ].join("\n"));
  assert.deepEqual(blocks.map(b => b.type), ["heading", "item", "item"]);
  const first = blocks[1];
  assert.equal(first.type === "item" && first.title, "Module d'ouverture");
  assert.deepEqual(first.type === "item" && first.body.map(b => b.type), ["field", "bullets"]);
  const second = blocks[2];
  assert.deepEqual(second.type === "item" && second.body, [{ type: "para", text: "Un paragraphe qui explique sur deux lignes." }]);
});

test("un texte en prose reste en paragraphes", () => {
  const blocks = parseRichText("Il était une fois un livre.\nIl parlait de voyages.\n\nFin de l'histoire, vraiment.");
  assert.deepEqual(blocks, [
    { type: "para", text: "Il était une fois un livre. Il parlait de voyages." },
    { type: "para", text: "Fin de l'histoire, vraiment." },
  ]);
});

test("retire les marques markdown restantes", () => {
  assert.deepEqual(parseRichText("## Résumé :\n**Titre** : Mon livre"), [
    { type: "heading", text: "Résumé" },
    { type: "field", label: "Titre", value: "Mon livre" },
  ]);
});

test("tableaux markdown, séparateurs et numéros emoji", () => {
  const blocks = parseRichText(["1️⃣ Saturation", "---", "| Segment | Niveau |", "|---|---|", "| Polar | Moyen |", "| True crime | Faible |"].join("\n"));
  assert.deepEqual(blocks, [
    { type: "item", num: "1", title: "Saturation", body: [] },
    { type: "table", head: ["Segment", "Niveau"], rows: [["Polar", "Moyen"], ["True crime", "Faible"]] },
  ]);
});
