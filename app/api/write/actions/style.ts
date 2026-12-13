/** Style : clonage et fusion de styles d'auteur. */
import { NextResponse } from "next/server";
import { MODEL } from "@/lib/llm";
import { type ActionHandler, cleanText } from "../shared";

export const styleActions: Record<string, ActionHandler> = {
    // ── TONE CLONE ────────────────────────────────────────────────────────────
  tone_clone: async ({ body, groq }) => {
      const { sampleText, bookTitle, chapterTitle, instruction } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en analyse stylistique et mimétisme littéraire. Tu extrais l'ADN d'un style et l'appliques à de nouveaux textes." },
          { role: "user", content: `Analyse ce texte et extrais son style unique:

TEXTE D'EXEMPLE:
${(sampleText as string).substring(0, 2000)}

Puis écris un nouveau contenu sur "${chapterTitle || instruction || "ce sujet"}" pour le livre "${bookTitle || "ce livre"}" en imitant EXACTEMENT ce style.

FORMAT DE RÉPONSE:
STYLE DÉTECTÉ:
[5 caractéristiques du style]

TEXTE GÉNÉRÉ:
[300-400 mots dans ce style]` },
        ],
        temperature: 0.8, max_tokens: 1500,
      });
      return NextResponse.json({ result: cleanText(completion.choices[0].message.content || "") });
  },

    // ── FUSION DE STYLES (style maison à partir de plusieurs auteurs) ──────────
  style_blend: async ({ body, groq }) => {
      const { styles } = body;
      const list = Array.isArray(styles)
        ? (styles as { name?: unknown; styleDescription?: unknown }[])
            .filter(st => typeof st?.styleDescription === "string")
            .slice(0, 5)
        : [];
      if (list.length < 2) return NextResponse.json({ error: "Choisis au moins 2 styles" }, { status: 400 });
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es éditeur et styliste littéraire. Tu crées une voix d'auteur originale et cohérente à partir de plusieurs influences." },
          { role: "user", content: `Fusionne ces profils de style en UNE voix d'auteur unique et cohérente (pas une alternance : une synthèse).

${list.map((st, i) => `INFLUENCE ${i + 1} — ${String(st.name || "").slice(0, 80)}:\n${String(st.styleDescription).slice(0, 2500)}`).join("\n\n")}

Rédige le profil du style fusionné sous forme d'instructions directement applicables par un écrivain : longueur et rythme des phrases, registre et vocabulaire, narration (personne, temps), traitement des dialogues, des descriptions et du rythme, figures de style, ce qui vient de chaque influence, et 5 règles à ne jamais enfreindre. 250 mots maximum, texte simple sans markdown.` },
        ],
        temperature: 0.6, max_tokens: 700,
      });
      return NextResponse.json({ styleDescription: cleanText(completion.choices[0].message.content || "") });
  },
};
