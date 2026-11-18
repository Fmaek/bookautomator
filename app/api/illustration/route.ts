import { NextRequest, NextResponse } from "next/server";

// Illustration styles per book type
const STYLE_PROMPTS: Record<string, string> = {
  // ── Coloriage ────────────────────────────────────────────────────
  "traits-epais":     "children's coloring book page, thick black outlines only, no shading, no color fills, white background, simple clean line art suitable for coloring, bold strokes",
  "manga-simple":     "simple manga/comic style coloring page, thick ink outlines, no fill colors, white background, expressive characters, clean lines for children to color",
  "album-jeunesse":   "classic children's picture book coloring page, playful thick outlines, cartoon style, no color fills, white background, fun characters",

  // ── Livre enfant ─────────────────────────────────────────────────
  "aquarelle":        "soft watercolor children's book illustration, warm pastel colors, gentle brushstrokes, friendly characters, dreamy atmosphere, high quality",
  "cartoon-colore":   "bright colorful cartoon children's book illustration, bold flat colors, cute expressive characters, cheerful and playful, Pixar inspired",
  "style-pixar":      "3D-style Pixar/Disney inspired children's illustration, vibrant colors, cute rounded characters, magical warm lighting",
  "classique":        "classic hand-drawn children's picture book illustration, detailed colored pencil style, cozy and warm, gentle colors",

  // ── Énigmes ──────────────────────────────────────────────────────
  "enigme-simple":    "simple fun cartoon illustration for a children's riddle book, clean lines, soft colors, slightly mysterious and playful",
  "enigme-mystere":   "playful mystery illustration for children's puzzle book, cartoon style, intriguing details, warm colors, slightly whimsical",
};

const FALLBACK_BY_TYPE: Record<string, string> = {
  coloriage: "traits-epais",
  enfant:    "aquarelle",
  enigme:    "enigme-simple",
};

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const type    = searchParams.get("type")    || "enfant";   // coloriage | enfant | enigme
  const subject = searchParams.get("subject") || "scene";    // chapter title / topic
  const style   = searchParams.get("style")   || FALLBACK_BY_TYPE[type] || "aquarelle";
  const seed    = searchParams.get("seed")    || String(Math.floor(Math.random() * 99999));

  const styleInstruction = STYLE_PROMPTS[style] || STYLE_PROMPTS["aquarelle"];

  // Build the prompt
  const subjectClean = subject.replace(/[^\w\s\-àâéèêëîïôùûüçæœ]/gi, "").slice(0, 120);
  let prompt: string;

  if (type === "coloriage") {
    prompt = `${styleInstruction}. Scene: ${subjectClean}. No text, no words, no letters. Only outlines.`;
  } else if (type === "enigme") {
    prompt = `${styleInstruction}. Topic: ${subjectClean}. No text, no words, just illustration.`;
  } else {
    // enfant
    prompt = `${styleInstruction}. Illustrated scene: ${subjectClean}. Child-friendly, no text, no words, no letters.`;
  }

  // Dimensions
  const width  = type === "coloriage" ? "768" : "512";
  const height = type === "coloriage" ? "768" : "512";

  const encoded = encodeURIComponent(prompt);
  const url = `https://image.pollinations.ai/prompt/${encoded}?width=${width}&height=${height}&seed=${seed}&model=flux&nologo=true&enhance=false`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(90_000) });
    if (!res.ok) {
      return NextResponse.json({ error: `Pollinations ${res.status}` }, { status: 502 });
    }
    const contentType = res.headers.get("content-type") || "image/jpeg";
    const buffer = await res.arrayBuffer();
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "timeout";
    return NextResponse.json({ error: msg }, { status: 504 });
  }
}
