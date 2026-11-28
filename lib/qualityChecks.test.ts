import { test } from "node:test";
import assert from "node:assert/strict";
import { localChecks, missingInfo, copyrightPage, hasCopyright } from "./qualityChecks.ts";
import type { Book } from "./books.ts";

const base: Book = { id: "1", title: "T", category: "Roman", status: "brouillon", pages: 1, hasCover: false, checklistPct: 0, platforms: [],
  chapters: [{ title: "Un", content: "Du texte." }], createdAt: "", updatedAt: "" };
const byId = (b: Book, cover?: { w: number; h: number }) => Object.fromEntries(localChecks(b, cover).map(r => [r.id, r.pass]));

test("un livre sans métadonnées échoue sur auteur, prix, description, mots-clés, copyright", () => {
  const r = byId(base);
  for (const id of ["cv1", "cv3", "t2", "m1", "m2", "m3", "m4", "l1"]) assert.equal(r[id], false, id);
  assert.equal(r.c5, true);
  assert.deepEqual(missingInfo(base), ["authorName", "price", "isbn"]);
});

test("un livre complet passe tous les points locaux", () => {
  const full: Book = { ...base, authorName: "Ana", price: 4.99, isbn: "978", description: "mot ".repeat(120), tags: ["a", "b", "c"],
    kdpCategories: ["Fiction > Polar"], frontMatter: [copyrightPage("Ana", 2026)] };
  const r = byId(full, { w: 1600, h: 2560 });
  assert.ok(Object.values(r).every(Boolean), JSON.stringify(r));
  assert.ok(hasCopyright(full));
  assert.deepEqual(missingInfo(full), []);
});

test("une couverture trop petite pour KDP échoue", () => {
  assert.equal(byId({ ...base, hasCover: true }, { w: 512, h: 768 }).cv1, false);
});
