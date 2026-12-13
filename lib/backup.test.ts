// Lancer : node --test lib/backup.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeBackup, parseBackup, mergeById } from "./backup.ts";

const book = (id: string, updatedAt: string, title = id) => ({
  id, title, category: "Roman / Fiction", status: "brouillon", pages: 1, hasCover: false, checklistPct: 0,
  platforms: [], chapters: [{ title: "Un", content: "Texte" }], createdAt: updatedAt, updatedAt,
}) as never;

test("aller-retour : une sauvegarde se relit à l'identique", () => {
  const backup = makeBackup([book("a", "2026-01-01")], [], new Date("2026-11-19T00:00:00Z"));
  const back = parseBackup(JSON.stringify(backup));
  assert.equal(back.books.length, 1);
  assert.equal(back.exportedAt, "2026-11-19T00:00:00.000Z");
});

test("refuse un fichier qui n'est pas une sauvegarde", () => {
  assert.throws(() => parseBackup("pas du json"), /JSON illisible/);
  assert.throws(() => parseBackup(JSON.stringify({ books: [] })), /pas une sauvegarde/);
});

test("ignore les entrées mal formées", () => {
  const back = parseBackup(JSON.stringify({ app: "bookautomator", books: [book("a", "1"), { id: 3 }, null], styles: [{ id: "s" }] }));
  assert.equal(back.books.length, 1);
  assert.equal(back.styles.length, 0);
});

test("fusion : ajoute les absents, garde la version la plus récente", () => {
  const existing = [book("a", "2026-01-02", "local récent"), book("b", "2026-01-01", "local ancien")];
  const incoming = [book("a", "2026-01-01", "fichier ancien"), book("b", "2026-01-05", "fichier récent"), book("c", "2026-01-01")];
  const { items, added, updated } = mergeById(existing, incoming, (x: { updatedAt: string }) => x.updatedAt);
  assert.equal(added, 1);
  assert.equal(updated, 1);
  const titles = Object.fromEntries((items as { id: string; title: string }[]).map(x => [x.id, x.title]));
  assert.deepEqual(titles, { a: "local récent", b: "fichier récent", c: "c" });
});

test("illustrations : gardées seulement si rattachées à un livre et en image valide", () => {
  const img = "data:image/png;base64,iVBORw0KGgo=";
  const raw = JSON.stringify(makeBackup([book("a", "2026-01-01")], [], new Date(), [
    { bookId: "a", index: 0, dataUrl: img },
    { bookId: "inconnu", index: 0, dataUrl: img },
    { bookId: "a", index: 1, dataUrl: "javascript:alert(1)" },
    { bookId: "a", index: -1, dataUrl: img },
  ]));
  assert.deepEqual(parseBackup(raw).illustrations, [{ bookId: "a", index: 0, dataUrl: img }]);
  assert.deepEqual(parseBackup(JSON.stringify(makeBackup([book("a", "x")], []))).illustrations, []);
});
