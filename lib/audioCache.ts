// Côté serveur : audio déjà généré gardé sur disque (data/voice-cache/), pour qu'une phrase relue soit instantanée
// et ne consomme plus de quota (GPU gratuit Hugging Face, VoiceStudio). Clé = voix + langue + vitesse + mode + texte.
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

const ROOT = path.join(process.cwd(), "data", "voice-cache");
const MAX_FILES = 4000; // ~ quelques livres lus en entier ; au-delà, les plus anciens partent
const PRUNE_EVERY = 50; // on ne fait le ménage qu'une écriture sur 50

export function audioKey(parts: (string | number)[]): string {
  return createHash("sha256").update(parts.join("\u0000")).digest("hex");
}

export async function getAudio(key: string): Promise<{ audio: Buffer; type: "audio/wav" | "audio/mpeg" } | null> {
  for (const [ext, type] of [["mp3", "audio/mpeg"], ["wav", "audio/wav"]] as const) {
    const file = path.join(ROOT, `${key}.${ext}`);
    try {
      const audio = await fs.readFile(file);
      const now = new Date();
      await fs.utimes(file, now, now).catch(() => {}); // relu = gardé plus longtemps
      return { audio, type };
    } catch { /* pas en cache dans ce format */ }
  }
  return null;
}

let writes = 0;
export async function putAudio(key: string, audio: Buffer, wav: boolean): Promise<void> {
  try {
    await fs.mkdir(ROOT, { recursive: true });
    const file = path.join(ROOT, `${key}.${wav ? "wav" : "mp3"}`);
    await fs.writeFile(`${file}.tmp`, audio);
    await fs.rename(`${file}.tmp`, file);
    if (++writes % PRUNE_EVERY === 0) await prune();
  } catch { /* le cache est un confort : un échec d'écriture ne doit pas casser la lecture */ }
}

async function prune(): Promise<void> {
  const names = (await fs.readdir(ROOT)).filter(n => /\.(mp3|wav)$/.test(n));
  if (names.length <= MAX_FILES) return;
  const stats = await Promise.all(names.map(async n => ({ n, t: (await fs.stat(path.join(ROOT, n))).mtimeMs })));
  stats.sort((a, b) => a.t - b.t);
  for (const { n } of stats.slice(0, names.length - MAX_FILES)) await fs.rm(path.join(ROOT, n), { force: true });
}
