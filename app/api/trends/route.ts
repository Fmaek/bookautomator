import { NextResponse, type NextRequest } from "next/server";
import { createLlm, MODEL } from "@/lib/llm";

export async function GET(req: NextRequest) {
  // Catégorie ciblée optionnelle (bornée : elle part dans le prompt).
  const category = (req.nextUrl.searchParams.get("category") || "").slice(0, 80);
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return NextResponse.json({ trends: [] }, { status: 503 });
  const groq = createLlm(apiKey);
  try {
    const completion = await groq.chat.completions.create({
      model: MODEL,
      messages: [
        {
          role: "system",
          content: "Tu es un expert en tendances des réseaux sociaux francophones (Facebook, Instagram, Afrique/France). Réponds uniquement en JSON valide, sans markdown.",
        },
        {
          role: "user",
          content: `Propose 8 sujets porteurs sur Facebook et Instagram en ${new Date().toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}, avec fort potentiel de livres à vendre${category ? `, dans la catégorie « ${category} »` : ""}. Tu n'as pas accès à des statistiques en temps réel : n'invente AUCUN chiffre.

Réponds UNIQUEMENT avec ce JSON (sans markdown, sans \`\`\`):
{"trends": [
  {"topic": "Sujet viral", "engagement": "Pourquoi le sujet est porteur, en une phrase, sans chiffre", "category": "Catégorie", "bookIdea": "Titre de livre accrocheur", "potential": "Viral"}
]}

Potentiel = "Viral", "Élevé" ou "Moyen". ${category ? "Reste dans cette catégorie, avec des angles variés." : "Sujets variés: business, spiritualité, psychologie, Afrique, famille, santé, IA, argent."}`,
        },
      ],
      temperature: 0.9,
      max_tokens: 2048,
      response_format: { type: "json_object" },
    });

    const text = completion.choices[0].message.content?.trim() || "{}";
    const clean = text.replace(/```json\n?|\n?```/g, "").trim();
    const json = JSON.parse(clean);
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const trends = (Array.isArray(json.trends) ? json.trends : [])
      .map((t: Record<string, unknown>) => ({
        topic: str(t?.topic), engagement: str(t?.engagement), category: str(t?.category) || "Divers",
        bookIdea: str(t?.bookIdea), potential: ["Viral", "Élevé", "Moyen"].includes(str(t?.potential)) ? str(t?.potential) : "Moyen",
      }))
      .filter((t: { topic: string; bookIdea: string }) => t.topic && t.bookIdea);
    return NextResponse.json({ trends });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ trends: [] }, { status: 500 });
  }
}
