import { NextRequest, NextResponse } from "next/server";
import { generateImage } from "@/lib/imageGen";

export const maxDuration = 300;

/**
 * Couverture (portrait 2:3) générée par FLUX, sans filigrane.
 * `portrait=1` : photo carrée d'auteur (page Persona), le prompt décrit la personne.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const prompt = (searchParams.get("prompt") || "Professional book cover").slice(0, 1000);
  const seedParam = Number(searchParams.get("seed"));
  const seed = Number.isFinite(seedParam) && seedParam > 0 ? Math.floor(seedParam) : undefined;
  const portrait = searchParams.get("portrait") === "1";

  const full = portrait
    ? `${prompt}. Professional portrait photo, high quality, realistic.`
    : `Professional book cover illustration, no text, no letters, no words. ${prompt}. Cinematic lighting, dramatic atmosphere, portrait format, bestseller quality.`;

  try {
    const { image, type } = await generateImage(full, 512, portrait ? 512 : 768, seed, req.signal);
    return new NextResponse(new Uint8Array(image), {
      headers: { "Content-Type": type, "Cache-Control": "public, max-age=3600" },
    });
  } catch (err: unknown) {
    if (req.signal.aborted) return new NextResponse(null, { status: 499 });
    return NextResponse.json({ error: err instanceof Error ? err.message : "Génération impossible" }, { status: 502 });
  }
}
