// Côté serveur : un fichier JSON par clé dans data/store/ (livres, versions de chapitres, instantanés).
// Écriture atomique (fichier temporaire puis renommage) ; la version précédente reste en <clé>.prev.json.
import { promises as fs } from "node:fs";
import path from "node:path";
import { isStoreKey } from "./storeKeys";

const ROOT = path.join(process.cwd(), "data", "store");
const fileOf = (key: string) => path.join(ROOT, `${key}.json`);

/** Toutes les clés enregistrées, avec leur contenu brut (JSON en texte). */
export async function readAll(): Promise<Record<string, string>> {
  let names: string[] = [];
  try { names = await fs.readdir(ROOT); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
  const out: Record<string, string> = {};
  for (const name of names) {
    if (!name.endsWith(".json") || name.endsWith(".prev.json")) continue;
    const key = name.slice(0, -".json".length);
    if (!isStoreKey(key)) continue;
    try { out[key] = await fs.readFile(path.join(ROOT, name), "utf8"); } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; // supprimée entre readdir et la lecture : elle n'existe plus
    }
  }
  return out;
}

// Écritures à la file : deux enregistrements rapprochés ne doivent pas se mélanger.
let chain: Promise<unknown> = Promise.resolve();
function queued<T>(job: () => Promise<T>): Promise<T> {
  const run = chain.then(job, job);
  chain = run.catch(() => {});
  return run;
}

export function writeKey(key: string, value: string): Promise<void> {
  if (!isStoreKey(key)) return Promise.reject(new Error("Clé de stockage refusée"));
  return queued(async () => {
    await fs.mkdir(ROOT, { recursive: true });
    const file = fileOf(key);
    await fs.copyFile(file, `${file.slice(0, -".json".length)}.prev.json`).catch(() => {}); // pas encore de fichier : rien à garder
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, value, "utf8");
    await fs.rename(tmp, file);
  });
}

export function removeKey(key: string): Promise<void> {
  if (!isStoreKey(key)) return Promise.reject(new Error("Clé de stockage refusée"));
  return queued(() => fs.rm(fileOf(key), { force: true }));
}
