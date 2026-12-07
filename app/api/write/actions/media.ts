/** Médias : podcast, résumé, traduction. */
import { NextResponse } from "next/server";
import { LIGHT_MODEL, MODEL } from "@/lib/llm";
import { type ActionHandler, cleanText, extractJson, NO_FAKE } from "../shared";
import { chunkParagraphs } from "@/lib/paragraphEdits";
import { CAMERAS, groupPassages, MAX_ANIMATE_SCENES, MAX_CHAPTER_CHARS, segmentChapter, type Camera } from "@/lib/animation";

const TRANSLATE_CHUNK = 4000; // caractères par appel : la traduction tient dans max_tokens

export const mediaActions: Record<string, ActionHandler> = {
    // ── LIVRE ANIMÉ : storyboard d'un chapitre (tout le texte lu, une image d'ambiance par scène) ──
  video_scenes: async ({ body, groq }) => {
      const content = typeof body.content === "string" ? body.content.slice(0, MAX_CHAPTER_CHARS) : "";
      if (!content.trim()) return NextResponse.json({ error: "Chapitre vide : rien à animer." }, { status: 400 });
      // Tout le chapitre est lu, mot pour mot : l'IA ne fait que placer les changements de scène et décrire les images.
      const segments = segmentChapter(content, 450);
      const completion = await groq.chat.completions.create({
        model: LIGHT_MODEL, // découpage en scènes : petit modèle, quota séparé
        messages: [
          { role: "system", content: "Tu es réalisateur de films d'animation et storyboarder. Tu traduis un texte en plans visuels cohérents. Réponds uniquement en JSON valide." },
          { role: "user", content: `Livre « ${String(body.bookTitle || "").slice(0, 200)} »${body.category ? ` (${String(body.category).slice(0, 80)})` : ""}, chapitre « ${String(body.chapterTitle || "").slice(0, 200)} ».

PASSAGES DU CHAPITRE (lus tels quels, mot pour mot) :
${segments.map((s, i) => `[${i + 1}] ${s}`).join("\n\n")}

Tous les passages seront lus à la suite. Découpe-les en SCÈNES D'AMBIANCE : une nouvelle scène commence quand le lieu, le moment, l'action ou l'atmosphère change (en général tous les 2 à 6 passages ; ${MAX_ANIMATE_SCENES} scènes au plus). "start" = numéro du passage où la scène commence ; la première commence au passage 1 ; ordre croissant.

Pour chaque scène : "image" = description EN ANGLAIS d'une illustration fixe qui pose le décor et l'ambiance de ce moment de l'histoire (lieu, heure, lumière, temps qu'il fait, émotion ; personnages présents par leur nom et ce qu'ils font) ; "camera" = un mouvement lent parmi ${CAMERAS.join(", ")}.
"style" = le style visuel commun à tout le film, en anglais (ex. « cinematic painterly illustration, warm night lighting »).
"characters" = chaque personnage qui apparaît, avec "look" = apparence physique précise et fixe en anglais (âge, peau, cheveux, vêtements), pour qu'il reste identique d'une image à l'autre.

JSON :
{"style":"…","characters":[{"name":"…","look":"…"}],"scenes":[{"start":1,"image":"…","camera":"zoom-in"}]}` },
        ],
        temperature: 0.7, max_tokens: 6000, response_format: { type: "json_object" },
      });
      try {
        const parsed = JSON.parse(extractJson(completion.choices[0].message.content || "{}"));
        const style = String(parsed.style || "cinematic painterly illustration").slice(0, 200);
        const characters = (Array.isArray(parsed.characters) ? parsed.characters : []).slice(0, 8)
          .map((c: { name?: unknown; look?: unknown }) => ({ name: String(c.name || "").slice(0, 60), look: String(c.look || "").slice(0, 300) }))
          .filter((c: { name: string; look: string }) => c.name && c.look);
        const sceneList = (Array.isArray(parsed.scenes) ? parsed.scenes : []) as { start?: unknown; image?: unknown; camera?: unknown }[];
        // Les plages couvrent tous les passages : rien n'est sauté, même si l'IA oublie ou répète un numéro.
        const ranges = groupPassages(segments.length, sceneList.map(r => r.start), MAX_ANIMATE_SCENES);
        const scenes = ranges.map(([from, to], i) => {
          // L'image de la scène est celle que l'IA a prévue pour ce passage, sinon la dernière prévue avant.
          const r = [...sceneList].reverse().find(s => Number(s.start) - 1 <= from) || sceneList[0] || {};
          const narration = segments.slice(from, to).join("\n\n");
          const image = String(r.image || "").slice(0, 500);
          // L'apparence de chaque personnage nommé est recopiée dans la description : mêmes visages d'une scène à l'autre.
          const looks = characters.filter((c: { name: string }) => image.toLowerCase().includes(c.name.toLowerCase().split(" ")[0]))
            .map((c: { name: string; look: string }) => `${c.name}: ${c.look}`).join("; ");
          const camera = CAMERAS.includes(r.camera as Camera) ? r.camera as Camera : CAMERAS[i % CAMERAS.length];
          return { narration, image: [image, looks, style].filter(Boolean).join(". "), camera };
        }).filter(s => s.narration && s.image);
        if (!scenes.length) throw new Error("vide");
        return NextResponse.json({ style, characters, scenes });
      } catch {
        return NextResponse.json({ error: "Storyboard illisible renvoyé par l'IA, réessaie." }, { status: 502 });
      }
  },

    // ── PODCAST EPISODE (plan + script lisible) ──────────────────────────────
  podcast: async ({ body, groq }) => {
      const { chapterTitle, content, bookTitle, chapterIndex, chapters: allChapters, mode: podMode } = body as {
        chapterTitle?: string; content?: string; bookTitle?: string; chapterIndex?: number;
        chapters?: { title: string; content: string }[]; mode?: "chapter" | "full";
      };

      const written = (allChapters || []).filter(c => c?.content?.trim());
      const isFullBook = podMode === "full" && written.length > 0;
      const bookContent = isFullBook
        ? written.map((c: {title:string;content:string}, i: number) => `Chapitre ${i + 1} — ${c.title}:\n${(c.content || "").substring(0, 800)}`).join("\n\n")
        : (content || "").substring(0, 3000);
      const episodeTitle = isFullBook ? `Livre complet — ${bookTitle}` : `Chapitre ${chapterIndex} — ${chapterTitle}`;
      const durationWords = isFullBook ? "12-18 minutes (~1800-2700 mots)" : "6-10 minutes (~900-1500 mots)";

      const [planRes, scriptRes] = await Promise.all([
        groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: `Tu es un expert en podcasting francophone. Tu crées des plans d'épisodes engageants pour livres francophones et africains. Ne donne de nom ni à l'animateur ni au podcast. ${NO_FAKE}` },
            { role: "user", content: `Crée le PLAN DÉTAILLÉ d'un épisode podcast: "${episodeTitle}" du livre "${bookTitle}".

Contenu:
${bookContent}

Structure requise:
## 🎙️ TITRE ÉPISODE
## ⏱️ DURÉE ESTIMÉE (cible : ${durationWords})
## 🪝 ACCROCHE (0-30s)
## 📋 INTRO (30s-2min)
## 🔑 POINTS CLÉS (3-5)
## 💡 PASSAGE À LIRE OU RACONTER (tiré du contenu fourni)
## 🎯 OUTRO + CTA
## 📝 NOTES PRÉPARATION` },
          ],
          temperature: 0.8, max_tokens: 1500,
        }),
        groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: `Tu es un auteur de scripts podcasts professionnels en français. Tu écris exactement ce que l'animateur dit mot pour mot, de façon naturelle et orale. Pas de markdown — texte naturel à lire à voix haute. L'animateur ne se nomme pas et ne nomme pas le podcast. Ne raconte que ce qui est dans le contenu fourni. ${NO_FAKE}` },
            { role: "user", content: `Écris le SCRIPT COMPLET mot-pour-mot d'un épisode podcast sur: "${episodeTitle}" du livre "${bookTitle}".

Contenu source:
${bookContent}

Règle: écris EXACTEMENT ce que l'animateur dit, naturellement. Commence par une accroche directe. Utilise [PAUSE] et [EMPHASE] pour le rythme. Durée cible: ${durationWords}. Termine par un CTA pour le livre. Commence maintenant:` },
          ],
          temperature: 0.85, max_tokens: isFullBook ? 4500 : 2500,
        }),
      ]);

      return NextResponse.json({
        podcast: planRes.choices[0].message.content || "",
        script: cleanText(scriptRes.choices[0].message.content || ""),
        episodeTitle,
      });
  },


    // ── AUTO-TRANSLATOR ───────────────────────────────────────────────────────
  translate_book: async ({ body, groq }) => {
      const { content, targetLanguage, bookTitle, chapterTitle } = body;
      // Avant : seuls les 4 000 premiers caractères étaient traduits, le reste du chapitre disparaissait.
      // Le chapitre est découpé en morceaux de paragraphes entiers, traduits l'un après l'autre.
      const translated: string[] = [];
      for (const part of chunkParagraphs(content as string, TRANSLATE_CHUNK)) {
        const completion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: `Tu es traducteur littéraire professionnel. Tu traduis en ${targetLanguage} de façon naturelle et idiomatique.` },
            { role: "user", content: `Traduis ce passage de "${chapterTitle || ""}" du livre "${bookTitle || ""}" en ${targetLanguage}.
Traduction naturelle, adapte les références culturelles.
ORIGINAL:
${part}
Retourne UNIQUEMENT la traduction.` },
          ],
          temperature: 0.6, max_tokens: 3000,
        });
        translated.push(cleanText(completion.choices[0].message.content || ""));
      }
      return NextResponse.json({ translation: translated.filter(Boolean).join("\n\n") });
  },
};
