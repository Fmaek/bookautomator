// Lancer : node --test lib/llmUsage.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUsage } from "./llmUsage.ts";

test("addUsage cumule par maillon et repart de zéro le lendemain (UTC)", () => {
  const d1 = new Date("2026-11-21T10:00:00Z");
  const a = addUsage(null, "openai/gpt-oss-120b", 1200, d1);
  const b = addUsage(a, "openai/gpt-oss-120b", 800, d1);
  const c = addUsage(b, "ollama:gemma3:4b", 300, d1);
  assert.deepEqual(c.byModel["openai/gpt-oss-120b"], { tokens: 2000, requests: 2 });
  assert.equal(c.last?.model, "ollama:gemma3:4b");
  assert.deepEqual(a.byModel["openai/gpt-oss-120b"], { tokens: 1200, requests: 1 }); // pas de mutation
  const next = addUsage(c, "openai/gpt-oss-120b", 50, new Date("2026-11-22T00:00:01Z"));
  assert.equal(next.date, "2026-11-22");
  assert.deepEqual(next.byModel, { "openai/gpt-oss-120b": { tokens: 50, requests: 1 } });
});
