// Lancer : node --test lib/fallback.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { withFallback } from "./fallback.ts";

class RateLimit extends Error {}
const isRateLimit = (e: unknown) => e instanceof RateLimit;

test("utilise le premier modèle quand il répond", async () => {
  const tried: string[] = [];
  const r = await withFallback(["a", "b"], async m => { tried.push(m); return m; }, isRateLimit);
  assert.equal(r, "a");
  assert.deepEqual(tried, ["a"]);
});

test("bascule sur le suivant en cas de limite de débit", async () => {
  const tried: string[] = [];
  const r = await withFallback(["a", "b", "c"], async m => { tried.push(m); if (m !== "c") throw new RateLimit(); return m; }, isRateLimit);
  assert.equal(r, "c");
  assert.deepEqual(tried, ["a", "b", "c"]);
});

test("ne bascule pas sur une autre erreur", async () => {
  const tried: string[] = [];
  await assert.rejects(withFallback(["a", "b"], async m => { tried.push(m); throw new Error("400"); }, isRateLimit), /400/);
  assert.deepEqual(tried, ["a"]);
});

test("le dernier modèle est marqué et son erreur remonte", async () => {
  const last: boolean[] = [];
  await assert.rejects(withFallback(["a", "b"], async (_m, isLast) => { last.push(isLast); throw new RateLimit(); }, isRateLimit), RateLimit);
  assert.deepEqual(last, [false, true]);
});
