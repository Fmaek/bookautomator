// Lancer : node --test lib/bookLayout.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { renderBookHtml, layoutKind, bodyLines, frenchTypography, RENDERERS, conventionsFor, sectionNumber } from "./bookLayout.ts";

test("le type d'œuvre choisit la mise en page", () => {
  assert.equal(layoutKind("Roman / Fiction"), "prose");
  assert.equal(layoutKind("Poésie / Recueil"), "poetry");
  assert.equal(layoutKind("Théâtre"), "theatre");
  assert.equal(layoutKind("Scénario (film / série)"), "screenplay");
  assert.equal(layoutKind("BD / Roman graphique"), "comic");
  assert.equal(layoutKind("Livre enfant (3-8 ans)"), "kids");
  assert.equal(layoutKind("Essai"), "prose");
});

test("le titre répété en tête du chapitre est retiré", () => {
  assert.deepEqual(bodyLines({ title: "Crépuscule sur les rails", content: "Crépuscule sur les rails\nLe wagon siffle." }), ["Le wagon siffle."]);
  assert.deepEqual(bodyLines({ title: "Crépuscule sur les rails", content: "Crépuscule sur les rails Le wagon siffle." }), ["Le wagon siffle."]);
  assert.deepEqual(bodyLines({ title: "La nuit", content: "La nuitée fut longue." }), ["La nuitée fut longue."]);
});

test("typographie française : espaces fines et apostrophe courbe", () => {
  assert.equal(frenchTypography("« Viens ! » dit-il : c'est l'heure ?"), "« Viens ! » dit-il : c’est l’heure ?");
  assert.equal(frenchTypography("https://exemple.fr"), "https://exemple.fr");
});

test("tout le texte est échappé (pas d'injection HTML)", () => {
  const html = renderBookHtml({ title: "<script>alert(1)</script>", category: "Roman / Fiction",
    chapters: [{ title: "<img src=x onerror=alert(1)>", content: "Bonjour <b>toi</b>" }] });
  assert.ok(!html.includes("<script>alert(1)"));
  assert.ok(!html.includes("<img src=x"));
  assert.ok(html.includes("&lt;b&gt;toi&lt;/b&gt;"));
});

const three = [{ title: "Un", content: "Texte.", part: "Le départ" }, { title: "Deux", content: "Suite.", part: "Le départ" }, { title: "Trois", content: "Fin.", part: "L'arrivée" }];

test("roman : numéro seul, parties, sommaire au début, personnages prévus, « Fin »", () => {
  assert.deepEqual(conventionsFor("Roman / Fiction").front, ["personnages"]);
  const html = renderBookHtml({ title: "Le train", category: "Roman / Fiction", authorName: "Awa Ndiaye", chapters: three }, { year: 2026, paged: false });
  assert.ok(html.includes("© 2026 Awa Ndiaye"));
  assert.ok(!html.includes("Chapitre 3"));
  assert.ok(html.includes('class="num">3<'));
  assert.equal((html.match(/class="part-page/g) || []).length, 2);
  assert.ok(html.includes("Deuxième partie"));
  assert.ok(html.indexOf("<h2>Sommaire</h2>") < html.indexOf('id="s1"'));
  assert.ok(!html.includes("first-line"));
  assert.equal((html.match(/class="the-end">Fin/g) || []).length, 1);
});

test("livre pratique : « Chapitre N » et sommaire en tête", () => {
  const html = renderBookHtml({ title: "Vendre", category: "Business & Entrepreneuriat", chapters: three }, { paged: false });
  assert.ok(html.includes('class="num">Chapitre 2<'));
  assert.ok(html.indexOf("<h2>Sommaire</h2>") < html.indexOf('id="s1"'));
  assert.ok(!html.includes('class="the-end"'));
});

test("conventions par type d'œuvre", () => {
  assert.equal(sectionNumber(conventionsFor("Essai"), 4), "IV");
  assert.equal(sectionNumber(conventionsFor("Théâtre"), 2), "Scène 2");
  assert.equal(sectionNumber(conventionsFor("Nouvelles / Recueil"), 2), "");
  assert.equal(conventionsFor("Théâtre").newPage, false);
  assert.equal(conventionsFor("Scénario (film / série)").toc, "none");
  assert.deepEqual(conventionsFor("Théâtre").front, ["personnages"]);
  assert.deepEqual(conventionsFor("Poésie / Recueil").front, ["preface"]);
  const theatre = renderBookHtml({ title: "La palabre", category: "Théâtre", chapters: three }, { paged: false });
  assert.ok(!theatre.includes("section new-page"));
  assert.ok(theatre.includes("Rideau"));
});

test("pages liminaires : préface et liste des personnages", () => {
  const html = renderBookHtml({ title: "La palabre", category: "Théâtre", chapters: three,
    frontMatter: [{ title: "Personnages", content: "LE CHEF, vieux et rusé\nAWA — veuve tenace" }, { title: "Préface", content: "Cette pièce est née d'une palabre." }] }, { paged: false });
  assert.ok(html.includes("<h2>Personnages</h2>"));
  assert.ok(html.includes("LE CHEF</span>, vieux et rusé"));
  assert.ok(html.includes("<h2>Préface</h2>"));
});

test("pagination : Paged.js, folios et table paginée", () => {
  const html = renderBookHtml({ title: "Le train", category: "Roman / Fiction", chapters: three });
  assert.ok(html.includes("paged.polyfill"));
  assert.ok(html.includes("counter(page)"));
  assert.ok(html.includes("target-counter(attr(href), page)"));
  assert.ok(html.includes('href="#s2"'));
});

test("théâtre : répliques, noms et didascalies", () => {
  const html = RENDERERS.theatre({ title: "S1", content: "ACTE I – SCÈNE 1\n(Place du village.)\nLE CHEF (lentement)\nLe conseil s'ouvre.\nAWA : Je refuse !" });
  assert.ok(html.includes('class="act"'));
  assert.ok(html.includes('class="stage">Place du village.'));
  assert.ok(html.includes('class="cue">LE CHEF <span class="stage-inline">lentement'));
  assert.ok(html.includes('class="cue">AWA</p>'));
  assert.ok(html.includes('class="speech">Je refuse !'));
});

test("scénario : en-têtes de scène, personnages, dialogues", () => {
  const html = RENDERERS.screenplay({ title: "Seq", content: "INT. GARE – NUIT\nAwa entre.\nAWA\n(bas)\nQui est là ?\n\nLe train part." });
  assert.ok(html.includes('class="slug">INT. GARE – NUIT'));
  assert.ok(html.includes('class="character">AWA'));
  assert.ok(html.includes('class="paren">(bas)'));
  assert.ok(html.includes('class="dialog">Qui est là ?'));
  assert.ok(html.includes('class="action">Le train part.'));
});

test("le markdown des anciens livres disparaît", () => {
  const html = RENDERERS.prose({ title: "C", content: "**Plan séquence – le médecin**  \nLe Dr Ba *hésite*.\n## Titre" });
  assert.ok(!html.includes("**") && !html.includes("##") && !/\*[^ ]/.test(html));
  assert.ok(html.includes("Plan séquence – le médecin"));
});

test("poésie : vers et strophes conservés", () => {
  const html = RENDERERS.poetry({ title: "La crue", content: "Vers un\nVers deux\n\nVers trois" });
  assert.equal((html.match(/class="stanza"/g) || []).length, 2);
  assert.ok(html.includes("Vers un<br>Vers deux"));
});
