// Lancer : node --test lib/storeKeys.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { isStoreKey } from "./storeKeys.ts";

test("isStoreKey n'accepte que les clés de livres, de versions et d'instantanés", () => {
  for (const ok of ["bookautomator_books", "bookautomator_versions_1795060818705_0", "bookautomator_snapshots_test-reprise"]) assert.ok(isStoreKey(ok), ok);
  for (const bad of ["bookautomator_styles", "bookautomator_books/../x", "../etc/passwd", "bookautomator_versions_a", "", 42, "bookautomator_snapshots_a b"]) assert.ok(!isStoreKey(bad), String(bad));
});
