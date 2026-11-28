// Côté serveur : dictionnaire de prononciation partagé par toutes les voix (liseuse, MP3 de chapitre, livre animé).
import { promises as fs } from "node:fs";
import path from "node:path";
import { applyPronunciations, parsePronRules, type PronRule } from "./pronunciation";

const FILE = path.join(process.cwd(), "data", "pronunciations.json");

export async function readPronRules(): Promise<PronRule[]> {
  try {
    return parsePronRules(JSON.parse(await fs.readFile(FILE, "utf8")).rules);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error("Dictionnaire de prononciation illisible (data/pronunciations.json)");
  }
}

export async function writePronRules(raw: unknown): Promise<PronRule[]> {
  const rules = parsePronRules(raw);
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  // Écriture atomique : un fichier à moitié écrit ne doit pas vider le dictionnaire.
  const tmp = `${FILE}.tmp`;
  await fs.writeFile(tmp, JSON.stringify({ rules }, null, 2), "utf8");
  await fs.rename(tmp, FILE);
  return rules;
}

/** Texte prêt à être lu : un dictionnaire illisible ne doit jamais bloquer la voix. */
export async function pronounce(text: string): Promise<string> {
  try { return applyPronunciations(text, await readPronRules()); } catch { return text; }
}
