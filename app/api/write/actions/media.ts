/** Médias : podcast, résumé, traduction. */
import { NextResponse } from "next/server";
import { MODEL } from "@/lib/llm";
import { type ActionHandler, cleanText } from "../shared";

export const mediaActions: Record<string, ActionHandler> = {
    // ── PODCAST EPISODE (plan + script lisible) ──────────────────────────────
  podcast: async ({ body, groq }) => {
      const { chapterTitle, content, bookTitle, chapterIndex, chapters: allChapters, mode: podMode } = body as {
        chapterTitle?: string; content?: string; bookTitle?: string; chapterIndex?: number;
        chapters?: { title: string; content: string }[]; mode?: "chapter" | "full";
      };

      const isFullBook = podMode === "full" && allChapters && allChapters.length > 0;
      const bookContent = isFullBook
        ? allChapters!.map((c: {title:string;content:string}, i: number) => `Chapitre ${i + 1} — ${c.title}:\n${(c.content || "").substring(0, 800)}`).join("\n\n")
        : (content || "").substring(0, 3000);
      const episodeTitle = isFullBook ? `Livre complet — ${bookTitle}` : `Chapitre ${chapterIndex} — ${chapterTitle}`;
      const durationWords = isFullBook ? "12-18 minutes (~1800-2700 mots)" : "6-10 minutes (~900-1500 mots)";

      const [planRes, scriptRes] = await Promise.all([
        groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: "Tu es un expert en podcasting francophone. Tu crées des plans d'épisodes engageants pour livres francophones et africains." },
            { role: "user", content: `Crée le PLAN DÉTAILLÉ d'un épisode podcast: "${episodeTitle}" du livre "${bookTitle}".

Contenu:
${bookContent}

Structure requise:
## 🎙️ TITRE ÉPISODE
## ⏱️ DURÉE ESTIMÉE
## 🪝 ACCROCHE (0-30s)
## 📋 INTRO (30s-2min)
## 🔑 POINTS CLÉS (3-5)
## 💡 HISTOIRE/EXEMPLE
## 🎯 OUTRO + CTA
## 📝 NOTES PRÉPARATION` },
          ],
          temperature: 0.8, max_tokens: 1500,
        }),
        groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: "Tu es un auteur de scripts podcasts professionnels en français. Tu écris exactement ce que l'animateur dit mot pour mot, de façon naturelle et orale. Pas de markdown — texte naturel à lire à voix haute." },
            { role: "user", content: `Écris le SCRIPT COMPLET mot-pour-mot d'un épisode podcast sur: "${episodeTitle}" du livre "${bookTitle}".

Contenu source:
${bookContent}

Règle: écris EXACTEMENT ce que l'animateur dit, naturellement. Commence par une accroche directe. Utilise [PAUSE] et [EMPHASE] pour le rythme. Durée cible: ${durationWords}. Termine par un CTA pour le livre. Commence maintenant:` },
          ],
          temperature: 0.85, max_tokens: 2500,
        }),
      ]);

      return NextResponse.json({
        podcast: planRes.choices[0].message.content || "",
        script: scriptRes.choices[0].message.content || "",
        episodeTitle,
      });
  },


    // ── AUTO-TRANSLATOR ───────────────────────────────────────────────────────
  translate_book: async ({ body, groq }) => {
      const { content, targetLanguage, bookTitle, chapterTitle } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: `Tu es traducteur littéraire professionnel. Tu traduis en ${targetLanguage} de façon naturelle et idiomatique.` },
          { role: "user", content: `Traduis "${chapterTitle || ""}" du livre "${bookTitle || ""}" en ${targetLanguage}.
Traduction naturelle, adapte les références culturelles.
ORIGINAL:
${(content as string).substring(0, 4000)}
Retourne UNIQUEMENT la traduction.` },
        ],
        temperature: 0.6, max_tokens: 3000,
      });
      return NextResponse.json({ translation: cleanText(completion.choices[0].message.content || "") });
  },
};
