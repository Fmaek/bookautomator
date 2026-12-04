import { NextRequest, NextResponse } from "next/server";
import { generateImage } from "@/lib/imageGen";

export const maxDuration = 120;

// ── Prompts cinématiques selon thème / type ────────────────────────────────────
const IMAGE_PROMPTS: Record<string, Record<string, string>> = {
  dark:   {
    teaser:      "cinematic dark moody abstract background, deep shadows, soft bokeh lights, dramatic atmosphere, photorealistic, no text, no people, no watermark",
    citation:    "minimal dark cinematic background, soft bokeh orbs, abstract depth, dark luxury, photorealistic, no text, no people",
    promo:       "dark dramatic cinematic background, energy particles, abstract motion blur, moody atmosphere, no text, no people",
    booktrailer: "epic dark cinematic scene, dramatic chiaroscuro lighting, cinematic depth of field, no text, no people",
    shorts:      "dark viral aesthetic background, neon accents bokeh, abstract high contrast, no text, no people",
  },
  gold:   {
    teaser:      "golden luxury cinematic background, warm light rays, sparkling bokeh gold particles, elegant atmosphere, no text, no people",
    citation:    "warm golden abstract background, soft luxurious light, cinematic bokeh, no text, no people",
    promo:       "golden luxury cinematic background, triumphant warm light rays, rich atmosphere, no text, no people",
    booktrailer: "epic golden cinematic light rays, dramatic warm atmosphere, luxury depth of field, no text, no people",
    shorts:      "gold shimmering aesthetic background, dynamic gold particles bokeh, high energy, no text, no people",
  },
  ocean:  {
    teaser:      "cinematic ocean depth, blue underwater light rays, abstract waves, calm dramatic atmosphere, no text, no people",
    citation:    "peaceful ocean cinematic background, soft turquoise waves, light caustics, no text, no people",
    promo:       "dynamic ocean cinematic background, deep blue energy, abstract water light, modern aesthetic, no text, no people",
    booktrailer: "epic underwater cinematic scene, dramatic ocean light shafts, deep blue atmosphere, no text, no people",
    shorts:      "ocean waves aerial cinematic background, cool blue bokeh, dynamic water motion, no text, no people",
  },
  fire:   {
    teaser:      "dramatic fire cinematic background, glowing embers, intense warm atmosphere, abstract flames, no text, no people",
    citation:    "minimal fire cinematic background, glowing orange bokeh embers, warm dramatic, no text, no people",
    promo:       "dynamic fire cinematic background, intense energy flames, dramatic red atmosphere, no text, no people",
    booktrailer: "epic fire cinematic scene, dramatic raging flames, intense atmospheric depth, no text, no people",
    shorts:      "fire viral aesthetic background, intense energy bokeh, dynamic sparks, no text, no people",
  },
  forest: {
    teaser:      "mystical forest cinematic background, golden light through trees, lush green bokeh, magical atmosphere, no text, no people",
    citation:    "peaceful forest cinematic background, soft green light, ethereal fog, calm mystical, no text, no people",
    promo:       "dynamic nature cinematic background, organic green energy, inspiring forest light, no text, no people",
    booktrailer: "epic forest cinematic scene, mystical light shafts, adventure atmosphere, no text, no people",
    shorts:      "forest viral aesthetic background, lush natural energy, organic motion bokeh, no text, no people",
  },
  rose:   {
    teaser:      "romantic soft pink cinematic background, gentle bokeh petals, dreamy atmosphere, elegant luxury, no text, no people",
    citation:    "romantic cinematic background, soft rose gold light, elegant pink bokeh, no text, no people",
    promo:       "elegant rose cinematic background, romantic warm light, inspiring pink atmosphere, no text, no people",
    booktrailer: "epic romantic cinematic scene, soft emotional light, pink rose atmosphere, no text, no people",
    shorts:      "rose viral aesthetic background, romantic energy bokeh, soft particles, no text, no people",
  },
};

function getImagePrompt(theme: string, videoType: string): string {
  return IMAGE_PROMPTS[theme]?.[videoType]
    ?? IMAGE_PROMPTS[theme]?.teaser
    ?? "cinematic abstract atmospheric background, bokeh, dramatic light, photorealistic, no text, no people";
}

// ── Image de fond : FLUX.1-schnell (Space Hugging Face, sans filigrane) ─────────
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { theme?: unknown; videoType?: unknown; customPrompt?: unknown; width?: unknown; height?: unknown } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Corps JSON invalide" }, { status: 400 });
  const prompt = (typeof body.customPrompt === "string" && body.customPrompt.trim())
    || getImagePrompt(typeof body.theme === "string" ? body.theme : "dark", typeof body.videoType === "string" ? body.videoType : "teaser");
  // Dimensions venues du client : un nombre positif, sinon le défaut (NaN casserait le calcul des côtés).
  const dim = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback);
  const width  = dim(body.width, 768);
  const height = dim(body.height, 1344); // portrait 9:16 par défaut
  try {
    const { image, type } = await generateImage(prompt, width, height, undefined, req.signal);
    return NextResponse.json({ imageBase64: image.toString("base64"), contentType: type, model: "FLUX.1-schnell", width, height });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Génération image échouée" }, { status: 503 });
  }
}
