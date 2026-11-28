// Lancer : node --test lib/rateLimit.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRateLimiter, ruleFor } from "./rateLimit.ts";

const rule = { prefix: "/api/x", limit: 3, windowMs: 60_000 };

test("bloque au-delà du seuil puis libère quand la fenêtre glisse", () => {
  let t = 0;
  const rl = createRateLimiter(() => t);
  for (let i = 0; i < 3; i++) { assert.deepEqual(rl.hit(["ip:a"], rule), { ok: true }); t += 1000; }
  assert.deepEqual(rl.hit(["ip:a"], rule), { ok: false, retryAfterSec: 57 });
  t = 60_000; // la 1re requête (t=0) sort de la fenêtre
  assert.deepEqual(rl.hit(["ip:a"], rule), { ok: true });
  assert.equal(rl.hit(["ip:a"], rule).ok, false);
});

test("les clés et les routes sont comptées séparément", () => {
  const rl = createRateLimiter(() => 0);
  for (let i = 0; i < 3; i++) rl.hit(["ip:a"], rule);
  assert.equal(rl.hit(["ip:a"], rule).ok, false);
  assert.equal(rl.hit(["ip:b"], rule).ok, true);
  assert.equal(rl.hit(["ip:a"], { ...rule, prefix: "/api/y" }).ok, true);
});

test("une session bloquée l'est même depuis une autre IP", () => {
  const rl = createRateLimiter(() => 0);
  for (let i = 0; i < 3; i++) rl.hit([`ip:${i}`, "s:moi"], rule);
  assert.equal(rl.hit(["ip:9", "s:moi"], rule).ok, false);
});

test("un livre de 20 chapitres (3 appels / chapitre, ~5 s chacun) passe sous la limite /api/write", () => {
  let t = 0;
  const rl = createRateLimiter(() => t);
  const write = ruleFor("/api/write")!;
  for (let call = 0; call < 60; call++) { assert.equal(rl.hit(["ip:a"], write).ok, true); t += 5000; }
});

test("ruleFor respecte les limites de segment", () => {
  assert.equal(ruleFor("/api/voice/clone")?.prefix, "/api/voice");
  assert.equal(ruleFor("/api/voiceover"), undefined);
  assert.equal(ruleFor("/studio"), undefined);
  assert.equal(ruleFor("/api/write")?.limit, 60);
});
