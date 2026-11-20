// Lancer : node --test lib/rename.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { renameInText, countByRule, renameInBook, previewRename, matchCase, nameParts } from "./rename.ts";

const r = (from: string, to: string) => [{ from, to }];

test("mots entiers uniquement : Léa ne touche pas Léandre", () => {
  assert.equal(renameInText("Léa et Léandre parlent à Léa.", r("Léa", "Nina")), "Nina et Léandre parlent à Nina.");
  assert.equal(renameInText("Alléa, Léas, Léa-Rose", r("Léa", "Nina")), "Alléa, Léas, Nina-Rose");
});

test("insensible à la casse, casse préservée", () => {
  assert.equal(renameInText("léa dort. Léa rêve.", r("Léa", "Nina")), "nina dort. Nina rêve.");
  assert.equal(matchCase("Awa", "bernard"), "bernard");
});

test("majuscules du théâtre et du scénario", () => {
  assert.equal(renameInText("LÉA. — Bonjour.\nLéa sort.", r("Léa", "Nina")), "NINA. — Bonjour.\nNina sort.");
  assert.equal(renameInText("AWA, veuve tenace", r("Awa", "Fatou")), "FATOU, veuve tenace");
});

test("élisions : d'Awa, l'Awa, apostrophe courbe, accord de/d'", () => {
  assert.equal(renameInText("la case d'Awa et l'Awa d’hier", r("Awa", "Inès")), "la case d'Inès et l'Inès d’hier");
  assert.equal(renameInText("la case d'Awa", r("Awa", "Bernard")), "la case de Bernard");
  assert.equal(renameInText("la case de Bernard", r("Bernard", "Awa")), "la case d'Awa");
  assert.equal(renameInText("la case d’Awa", r("Awa", "Bernard")), "la case de Bernard");
  assert.equal(renameInText("le fils de Bernard", r("Bernard", "Moussa")), "le fils de Moussa");
  assert.equal(renameInText("dé Bernard", r("Bernard", "Awa")), "dé Awa");
});

test("accents : Hélène n'est pas Helene, É/é même lettre", () => {
  assert.equal(renameInText("Helene et Hélène et HÉLÈNE", r("Hélène", "Zoé")), "Helene et Zoé et ZOÉ");
  // forme décomposée (NFD) normalisée
  assert.equal(renameInText("Hélène", r("Hélène", "Zoé")), "Zoé");
});

test("nom composé : nom complet d'abord, prénom seul au choix, pas d'effet domino", () => {
  const text = "Mamadou Diarra arrive. Mamadou sourit. Mamadou\nDiarra regarde.";
  assert.equal(renameInText(text, r("Mamadou Diarra", "Moussa Keita")), "Moussa Keita arrive. Mamadou sourit. Moussa Keita regarde.");
  const all = [{ from: "Mamadou Diarra", to: "Moussa Keita" }, { from: "Mamadou", to: "Moussa" }];
  assert.equal(renameInText(text, all), "Moussa Keita arrive. Moussa sourit. Moussa Keita regarde.");
  assert.deepEqual(countByRule(text, all), [2, 1]);
  assert.deepEqual(nameParts("Mamadou Diarra"), ["Mamadou", "Diarra"]);
  assert.deepEqual(nameParts("Awa"), []);
  // le nouveau nom contient l'ancien : une seule passe
  assert.equal(renameInText("Awa et Awa", r("Awa", "Awa Traoré")), "Awa Traoré et Awa Traoré");
});

test("aucune occurrence : texte inchangé, aperçu vide", () => {
  const book = { title: "Le fleuve", chapters: [{ title: "Un", content: "Rien ici." }] };
  assert.equal(renameInText("Rien ici.", r("Awa", "Fatou")), "Rien ici.");
  assert.deepEqual(previewRename(book, r("Awa", "Fatou")), []);
  const res = renameInBook(book, r("Awa", "Fatou"));
  assert.deepEqual(res.changedChapters, []);
  assert.equal(res.book.chapters[0].content, "Rien ici.");
  assert.equal(renameInText("x", r("  ", "Fatou")), "x");
});

test("plusieurs chapitres, titres, pages liminaires et titre du livre", () => {
  const book = {
    title: "Le secret d'Awa",
    chapters: [
      { title: "Awa part", content: "Awa marche. AWA crie." },
      { title: "Le fleuve", content: "Personne." },
      { title: "Retour", content: "On parle d'Awa." },
    ],
    frontMatter: [{ title: "Personnages", content: "AWA — veuve tenace\nLE CHEF" }],
  };
  const rules = r("Awa", "Fatou");
  const rows = previewRename(book, rules);
  assert.deepEqual(rows.map(x => [x.where, x.index, x.total]), [["title", -1, 1], ["front", 0, 1], ["chapter", 0, 3], ["chapter", 2, 1]]);
  const { book: out, changedChapters, changedFront } = renameInBook(book, rules);
  assert.equal(out.title, "Le secret de Fatou");
  assert.equal(out.chapters[0].title, "Fatou part");
  assert.equal(out.chapters[0].content, "Fatou marche. FATOU crie.");
  assert.equal(out.chapters[2].content, "On parle de Fatou.");
  assert.equal(out.frontMatter?.[0].content, "FATOU — veuve tenace\nLE CHEF");
  assert.deepEqual(changedChapters, [0, 2]);
  assert.deepEqual(changedFront, [0]);
  assert.equal(book.chapters[0].content, "Awa marche. AWA crie."); // original intact
});
