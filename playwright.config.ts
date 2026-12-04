import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

// Tests de bout en bout sur l'app déjà lancée (lanceur ou npm run dev / start) : npm run e2e
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 }, // en mode dev, recharger une page + relire /api/store dépasse parfois 5 s

  workers: 1, // un seul navigateur : les tests partagent la bibliothèque du PC
  reporter: "list",
  // Hors du projet : en mode dev, un fichier écrit dans le projet relance la compilation et recharge la page en boucle.
  outputDir: path.join(os.tmpdir(), "bookautomator-e2e"),
  use: {
    baseURL: process.env.E2E_URL || "http://localhost:3001",
    browserName: "chromium",
    headless: true,
    locale: "fr-FR",
    trace: "retain-on-failure",
  },
});
