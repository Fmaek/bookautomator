// Lancer : node --test lib/repetition.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { opening, repeatedOpenings, chapterOpening } from "./repetition.ts";

const P = (start: string) => `${start} une phrase assez longue pour compter comme un vrai paragraphe du chapitre.`;

test("opening ignore guillemets, tirets de dialogue et casse", () => {
  assert.equal(opening("« Le wagon grince, dit-il."), "le wagon");
  assert.equal(opening("— Awa, attends !"), "awa, attends");
});

test("signale une attaque répétée 3 fois", () => {
  const text = [P("Le wagon siffle"), P("Awa avance"), P("Le wagon grince"), P("Un bruit"), P("Le wagon tangue")].join("\n\n");
  assert.deepEqual(repeatedOpenings(text), ["le wagon"]);
});

test("signale deux paragraphes consécutifs identiques", () => {
  const text = [P("Elle marche"), P("Elle marche encore"), P("Puis rien")].join("\n\n");
  assert.deepEqual(repeatedOpenings(text), ["elle marche"]);
});

test("signale un chapitre qui s'ouvre comme un précédent", () => {
  const text = [P("Le wagon se balance"), P("Awa respire")].join("\n\n");
  assert.equal(chapterOpening(text), "le wagon");
  assert.deepEqual(repeatedOpenings(text, ["le wagon"]), ["le wagon"]);
  assert.deepEqual(repeatedOpenings(text, ["la nuit"]), []);
});

test("un texte varié ne déclenche rien", () => {
  const text = [P("La pluie tombe"), P("Awa se retourne"), P("« Qui est là ?"), P("Personne ne répond")].join("\n\n");
  assert.deepEqual(repeatedOpenings(text), []);
});
