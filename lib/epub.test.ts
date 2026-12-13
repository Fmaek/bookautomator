// Lancer : node --test lib/epub.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { epubImageFile } from "./epub.ts";

test("nom de fichier et type MIME des illustrations EPUB", () => {
  assert.deepEqual(epubImageFile(0, "image/png"), { href: "images/ch1.png", mediaType: "image/png" });
  assert.deepEqual(epubImageFile(2, "image/jpeg"), { href: "images/ch3.jpg", mediaType: "image/jpeg" });
  assert.deepEqual(epubImageFile(1, "IMAGE/JPG; charset=binary"), { href: "images/ch2.jpg", mediaType: "image/jpeg" });
  assert.equal(epubImageFile(0, "image/webp"), null);
  assert.equal(epubImageFile(0, ""), null);
});
