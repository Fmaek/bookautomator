import { test, expect, type Page } from "@playwright/test";

// Parcours principal sans IA (aucun quota) : importer un livre, le lire, modifier un chapitre,
// vérifier que la modification survit au rechargement (stockage serveur), ouvrir l'écoute, puis supprimer le livre.
// Le livre de test porte un titre unique et est toujours retiré à la fin, même en cas d'échec.

const TITLE = `Livre E2E ${Date.now()}`;
const TEXT = [
  "Premier chapitre",
  "Le matin se levait sur la ville. Clara ouvrit la fenêtre et respira l'air froid.",
  "Elle savait que cette journée serait différente des autres.",
  "Deuxième chapitre",
  "Le train partit à l'heure. Clara regardait défiler les champs, une lettre serrée dans la main.",
].join("\n\n");

type StoredBook = { id: string; title: string; chapters: { title: string; content: string }[] };

async function storedBooks(page: Page): Promise<StoredBook[]> {
  const data = await (await page.request.get("/api/store")).json();
  return JSON.parse(data.items?.bookautomator_books || "[]");
}

async function removeTestBook(page: Page) {
  const books = await storedBooks(page);
  const left = books.filter(b => b.title !== TITLE);
  if (left.length !== books.length)
    await page.request.put("/api/store?key=bookautomator_books", { data: JSON.stringify(left), headers: { "Content-Type": "application/json" } });
}

test.afterEach(async ({ page }) => { await removeTestBook(page); });

test("importer, lire, modifier, écouter puis supprimer un livre", async ({ page }) => {
  // 1. Import depuis la bibliothèque
  await page.goto("/library");
  await page.getByRole("button", { name: "Importer", exact: true }).click();
  await page.getByPlaceholder("Mon livre importé").fill(TITLE);
  await page.getByPlaceholder(/Colle ici le texte/).fill(TEXT);
  await page.getByRole("button", { name: "Importer le livre" }).click();
  await expect(page.getByText(TITLE)).toBeVisible();

  // Enregistré sur le serveur, découpé en 2 chapitres
  await expect.poll(async () => (await storedBooks(page)).find(b => b.title === TITLE)?.chapters.length).toBe(2);
  const book = (await storedBooks(page)).find(b => b.title === TITLE)!;

  // 2. Lecture
  await page.goto(`/read/${book.id}`);
  await expect(page.getByText("Le matin se levait sur la ville.")).toBeVisible();

  // 3. Modification du chapitre, puis rechargement
  await page.getByRole("button", { name: "Modifier", exact: true }).click();
  await page.locator("textarea").fill(`${TEXT.split("\n\n")[1]}\n\nUne phrase ajoutée par le test.`);
  await page.getByRole("button", { name: /Sauvegarder/ }).click();
  await expect(page.getByRole("button", { name: "Modifier", exact: true })).toBeVisible(); // sortie du mode édition
  await expect.poll(async () => (await storedBooks(page)).find(b => b.id === book.id)?.chapters[0].content).toContain("Une phrase ajoutée par le test.");
  await page.reload();
  await expect(page.getByText("Une phrase ajoutée par le test.")).toBeVisible();

  // 4. Barre d'écoute
  await page.getByRole("button", { name: "Écouter" }).first().click();
  await expect(page.getByRole("region", { name: "Lecture à voix haute" })).toBeVisible();

  // 5. Suppression depuis la bibliothèque
  await page.goto("/library");
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: `Supprimer ${TITLE}` }).click();
  await expect(page.getByText(TITLE)).toHaveCount(0);
  await expect.poll(async () => (await storedBooks(page)).some(b => b.id === book.id)).toBe(false);
  // Ni historique de chapitre ni instantané orphelin
  await expect.poll(async () => Object.keys((await (await page.request.get("/api/store")).json()).items).filter(k => k.includes(book.id))).toEqual([]);
});
