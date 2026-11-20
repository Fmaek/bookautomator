// Lancer : node --test lib/session.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { authConfig, passwordMatches, safeEqual, signSession, verifySession, SESSION_TTL_MS } from "./session.ts";

const SECRET = "secret-de-test-0123456789";

test("un jeton signé est accepté puis expire après 30 jours", async () => {
  const token = await signSession(SECRET, 1000);
  assert.ok(await verifySession(SECRET, token, 2000));
  assert.equal(await verifySession(SECRET, token, 1000 + SESSION_TTL_MS), null);
});

test("un jeton falsifié ou signé avec une autre clé est refusé", async () => {
  const token = await signSession(SECRET, 0);
  const [exp, sid, sig] = token.split(".");
  assert.equal(await verifySession("autre-cle", token, 1), null);
  assert.equal(await verifySession(SECRET, `${Number(exp) + 1}.${sid}.${sig}`, 1), null);
  assert.equal(await verifySession(SECRET, `${exp}.autre.${sig}`, 1), null);
  assert.equal(await verifySession(SECRET, "n.importe.quoi", 1), null);
  assert.equal(await verifySession(SECRET, undefined, 1), null);
  assert.equal(await verifySession("", token, 1), null);
});

test("comparaisons de mot de passe", async () => {
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(safeEqual("abc", "abcd"), false);
  assert.equal(await passwordMatches("motdepasse", "motdepasse", SECRET), true);
  assert.equal(await passwordMatches("motdepass", "motdepasse", SECRET), false);
  assert.equal(await passwordMatches("", "motdepasse", SECRET), false);
});

test("configuration : off, on, ou mal configurée", () => {
  assert.equal(authConfig({}).mode, "off");
  assert.equal(authConfig({ APP_SECRET: "x" }).mode, "off");
  assert.equal(authConfig({ APP_PASSWORD: "p" }).mode, "misconfigured");
  assert.deepEqual(authConfig({ APP_PASSWORD: "p", APP_SECRET: "s" }), { mode: "on", password: "p", secret: "s" });
});
