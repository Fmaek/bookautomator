// Côté serveur : images générées par FLUX.1-schnell (Space Hugging Face gratuit, sans filigrane).
// Remplace Pollinations, qui ajoute un logo et refuse désormais les appels anonymes (HTTP 402).
// Avec HF_TOKEN (.env.local), le Space compte sur le quota GPU gratuit du compte (quelques secondes par image).
import { parseEvents } from "./hfVoice";

const SPACE = "https://black-forest-labs-flux-1-schnell.hf.space";
const STEPS = 4; // FLUX schnell : 4 étapes suffisent
const MAX_SIDE = 1024;
const TRIES = 2;

const headers = (): Record<string, string> => (process.env.HF_TOKEN ? { Authorization: `Bearer ${process.env.HF_TOKEN}` } : {});
/** Le Space attend des côtés multiples de 32, entre 256 et 2048 : on garde les proportions demandées. */
const side = (n: number) => Math.min(MAX_SIDE, Math.max(256, Math.round(n / 32) * 32));

export interface GeneratedImage { image: Buffer; type: string }

export async function generateImage(prompt: string, width: number, height: number, seed?: number, signal?: AbortSignal): Promise<GeneratedImage> {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const data = [prompt.slice(0, 1500), seed ?? 0, seed === undefined, side(width * scale), side(height * scale), STEPS];
  let last = "";
  for (let i = 0; i < TRIES; i++) {
    try {
      const call = await fetch(`${SPACE}/gradio_api/call/infer`, {
        method: "POST", headers: { "Content-Type": "application/json", ...headers() },
        body: JSON.stringify({ data }), signal: signal ?? AbortSignal.timeout(30_000),
      });
      if (!call.ok) throw new Error(`HTTP ${call.status}`);
      const { event_id } = await call.json() as { event_id: string };
      const result = await fetch(`${SPACE}/gradio_api/call/infer/${event_id}`, { headers: headers(), signal: signal ?? AbortSignal.timeout(180_000) });
      const file = await fetch(parseEvents(await result.text()), { headers: headers(), signal: signal ?? AbortSignal.timeout(60_000) });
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
