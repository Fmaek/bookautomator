// Lancer : node --test lib/corpus.test.ts  (Node ≥ 23, types retirés nativement)
import { test } from "node:test";
import assert from "node:assert/strict";
import { stripGutenberg, toParagraphs, computeStats, samplePassages, pickExcerpts, wikisourceParagraphs } from "./corpus.ts";

const para = (i: number) => `Ceci est le paragraphe numéro ${i}. Il contient deux phrases\nrepliées sur plusieurs lignes comme dans Gutenberg.`;
const body = Array.from({ length: 60 }, (_, i) => (i % 10 === 5 ? `— Réplique ${i} ? demanda-t-il.` : para(i))).join("\n\n");
const raw = `The Project Gutenberg eBook\nLicence blabla\n*** START OF THE PROJECT GUTENBERG EBOOK TEST ***\n\nCHAPITRE PREMIER\n\n${body}\n\n*** END OF THE PROJECT GUTENBERG EBOOK TEST ***\nLicence finale`;

test("stripGutenberg retire en-tête et licence", () => {
  const out = stripGutenberg(raw);
  assert.ok(!out.includes("Licence"));
  assert.ok(out.startsWith("CHAPITRE PREMIER"));
});

test("toParagraphs rejoint les lignes et écarte les titres", () => {
  const ps = toParagraphs(stripGutenberg(raw));
  assert.equal(ps.length, 54); // 60 - 6 répliques trop courtes (< 40 caractères)
  assert.ok(!ps.some(p => p.includes("\n")));
  assert.ok(!ps.some(p => p.startsWith("CHAPITRE")));
});

test("toParagraphs recolle les césures OCR sans toucher aux vrais tirets", () => {
  const [p] = toParagraphs("Il rentra par les bou-\nlevards extérieurs et lui dit : dé-\npêche-toi, c'est peut-être tard.");
  assert.ok(p.includes("boulevards"));
  assert.ok(p.includes("dépêche-toi"));
  assert.ok(p.includes("peut-être"));
});

test("computeStats donne des mesures cohérentes", () => {
  const s = computeStats(["Une phrase courte. Une autre phrase ici.", "— Bonjour ! dit-elle. Ça va ?"]);
  assert.equal(s.dialogueRatio, 0.5);
  assert.ok(s.avgSentenceWords > 1 && s.avgSentenceWords < 6);
  assert.ok(s.exclamationPer1000 > 0 && s.questionPer1000 > 0);
});

test("samplePassages et pickExcerpts respectent les tailles et évitent les bords", () => {
  const ps = Array.from({ length: 100 }, (_, i) => (i % 7 === 0 ? `— Dialogue ${i}, assez long pour compter comme paragraphe.` : para(i).replace("\n", " ")));
  const passages = samplePassages(ps, 5, 400);
  assert.equal(passages.length, 5);
  assert.ok(!passages[0].includes("numéro 0."));
  assert.ok(passages.every(p => p.length <= 400 * 1.6 + 1));
  const ex = pickExcerpts(ps, 300);
  assert.ok(ex.length >= 2 && ex.length <= 3);
});

test("wikisourceParagraphs garde le texte des <p>, sans balises, notes ni entités", () => {
  const html = `<div class="headertemplate">Victor Hugo</div><p>En 1815, M.&#160;Charles-François-Bienvenu Myriel était évêque de <a href="/x">Digne</a>.<sup class="reference">[1]</sup></p><p>Court.</p>`;
  assert.deepEqual(wikisourceParagraphs(html), ["En 1815, M. Charles-François-Bienvenu Myriel était évêque de Digne."]);
});
