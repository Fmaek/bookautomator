import { test } from "node:test";
import assert from "node:assert/strict";
import { memo, retry } from "./memo.ts";

test("memo garde une valeur et ne rappelle pas la source", async () => {
  let calls = 0;
  const fn = async () => ++calls;
  assert.equal(await memo("a", 60_000, fn), 1);
  assert.equal(await memo("a", 60_000, fn), 1);
  assert.equal(calls, 1);
});

test("memo ne garde pas une valeur refusée ni une erreur", async () => {
  let calls = 0;
  await memo("b", 60_000, async () => { calls++; return null; }, v => v !== null);
  await memo("b", 60_000, async () => { calls++; return null; }, v => v !== null);
  assert.equal(calls, 2);
  await assert.rejects(memo("c", 60_000, async () => { throw new Error("x"); }));
  assert.equal(await memo("c", 60_000, async () => 5), 5);
});

test("retry relance puis abandonne", async () => {
  let n = 0;
  assert.equal(await retry(async () => { if (++n < 2) throw new Error("x"); return "ok"; }, 2, 1), "ok");
  await assert.rejects(retry(async () => { throw new Error("toujours"); }, 2, 1), /toujours/);
});
