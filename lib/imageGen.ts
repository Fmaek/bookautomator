// Côté serveur : images générées par FLUX.1-schnell (Space Hugging Face gratuit, sans filigrane).
// Remplace Pollinations, qui ajoute un logo et refuse désormais les appels anonymes (HTTP 402).
// Avec HF_TOKEN (.env.local), le Space compte sur le quota GPU gratuit du compte (quelques secondes par image).
import { parseEvents, within } from "./hfVoice";

const SPACE = "https://black-forest-labs-flux-1-schnell.hf.space";
const STEPS = 4; // FLUX schnell : 4 étapes suffisent
const MAX_SIDE = 1024;
const TRIES = 2;

// Le quota GPU gratuit du jeton s'épuise vite (« event: error ») alors que le quota anonyme reste disponible :
// 1er essai avec le jeton, le suivant sans.
const headers = (withToken = true): Record<string, string> =>
  (withToken && process.env.HF_TOKEN ? { Authorization: `Bearer ${process.env.HF_TOKEN}` } : {});
/** Le Space attend des côtés multiples de 32, entre 256 et 2048 : on garde les proportions demandées. */
const side = (n: number) => Math.min(MAX_SIDE, Math.max(256, Math.round(n / 32) * 32));

export interface GeneratedImage { image: Buffer; type: string }

export async function generateImage(prompt: string, width: number, height: number, seed?: number, signal?: AbortSignal): Promise<GeneratedImage> {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const data = [prompt.slice(0, 1500), seed ?? 0, seed === undefined, side(width * scale), side(height * scale), STEPS];
  let last = "";
  for (let i = 0; i < TRIES; i++) {
    const h = headers(i === 0);
    try {
      const call = await fetch(`${SPACE}/gradio_api/call/infer`, {
        method: "POST", headers: { "Content-Type": "application/json", ...h },
        body: JSON.stringify({ data }), signal: within(30_000, signal),
      });
      if (!call.ok) throw new Error(`HTTP ${call.status}`);
      const { event_id } = await call.json() as { event_id: string };
      const result = await fetch(`${SPACE}/gradio_api/call/infer/${event_id}`, { headers: h, signal: within(180_000, signal) });
      const file = await fetch(parseEvents(await result.text()), { headers: h, signal: within(60_000, signal) });
      const image = Buffer.from(await file.arrayBuffer());
      if (!file.ok || image.length < 2000) throw new Error("image vide");
      return { image, type: file.headers.get("content-type")?.startsWith("image/") ? file.headers.get("content-type")! : "image/webp" };
    } catch (e) {
      if (signal?.aborted) throw e;
      last = e instanceof Error ? e.message : "réseau";
    }
  }
  throw new Error(`Génération d'image indisponible (${last}). Réessaie dans quelques minutes.`);
}
