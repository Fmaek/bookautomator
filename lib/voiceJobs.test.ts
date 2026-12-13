// Lancer : node --test lib/voiceJobs.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { parseJobInput, safeJoin, chapterAudioPath, chunkDir, progressPercent, recoverJobs, nextQueued, toView, type VoiceJob } from "./voiceJobs.ts";

const root = path.resolve("data/audio");
const valid = { bookId: "1712345678901", chapterIndex: 0, chapterTitle: "Début", text: "Bonjour.", voice: "nova", speed: 1, language: "fr" };

test("entrée valide acceptée, vitesse bornée", () => {
  const r = parseJobInput({ ...valid, speed: 9 });
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.value.speed, 2);
});

test("ids, voix et chapitre invalides refusés", () => {
  for (const bad of [
    { ...valid, bookId: "../etc" },
    { ...valid, bookId: "a/b" },
    { ...valid, voice: "nova; rm" },
    { ...valid, voice: "x".repeat(65) },
    { ...valid, chapterIndex: -1 },
    { ...valid, chapterIndex: 1.5 },
    { ...valid, text: "   " },
    null,
  ]) assert.equal(parseJobInput(bad).ok, false, JSON.stringify(bad));
});

test("chemins audio confinés au dossier racine", () => {
  assert.equal(chapterAudioPath(root, "abc", 2), path.join(root, "abc", "3.mp3"));
  assert.throws(() => chapterAudioPath(root, "..", 0));
  assert.throws(() => safeJoin(root, "..", "secret"));
  assert.throws(() => safeJoin(root, "/etc/passwd"));
  assert.throws(() => chunkDir(root, "../x"));
});

test("progression", () => {
  assert.equal(progressPercent(0, 0), 0);
  assert.equal(progressPercent(1, 3), 33);
  assert.equal(progressPercent(5, 3), 100);
});

const job = (id: string, status: VoiceJob["status"], createdAt: number): VoiceJob => ({
  id, bookId: "b", bookTitle: "", chapterIndex: 0, chapterTitle: "", voice: "nova", speed: 1, language: "fr",
  chunks: ["a", "b"], done: 1, status, createdAt, updatedAt: createdAt,
});

test("reprise : running repasse en file, la plus ancienne d'abord", () => {
  const jobs = recoverJobs([job("a", "done", 1), job("b", "queued", 3), job("c", "running", 2)]);
  assert.equal(jobs[2].status, "queued");
  assert.equal(nextQueued(jobs)?.id, "c");
});

test("la vue ne contient pas le texte", () => {
  const v = toView(job("a", "running", 1));
  assert.equal("chunks" in v, false);
  assert.equal(v.total, 2);
  assert.equal(v.percent, 50);
});
