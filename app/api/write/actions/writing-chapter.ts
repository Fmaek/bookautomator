/** Rédaction de chapitres : génération et régénération. */
import { NextResponse } from "next/server";
import { MODEL } from "@/lib/llm";
import { findStructure, phaseAt } from "@/lib/structures";
import { isFictionCategory, formatFor, genreGuide, POEM_FORMS, EXTRA_NONFICTION_GUIDES } from "@/lib/genres";
import { type ActionHandler, cleanText, completeText, CHAPTER_MAX_TOKENS, SYSTEM_AUTHOR } from "../shared";

export const writingChapterActions: Record<string, ActionHandler> = {
    // ── CHAPTER ───────────────────────────────────────────────────────────────
  chapter: async ({ body, groq }) => {
      const { title, chapterTitle, chapterIndex, totalChapters, category, style } = body;
      const { description: chDesc, themes: chThemes, savedStyleDescription: chSavedStyle, categoryFocus, categorySubStyles: rawSubStyles, styleBrief } = body;
      const categorySubStyleArr: string[] = Array.isArray(rawSubStyles) ? rawSubStyles : (rawSubStyles ? [rawSubStyles] : []);
      const isNovel = isFictionCategory(category);

      // Mémoire du livre : ce qui s'est passé avant, pour la cohérence entre chapitres.
      const { storySoFar, previousEnding, styleExcerpts, beat, scenario, part, previousOpenings, avoidOpenings } = body;
      const asWords = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 30).map(x => `« ${x.slice(0, 40)}… »`).join(", ") : "");
      const chStructure = findStructure(body.structure, !!isNovel);
      // Conte ou nouvelle : chaque section est une histoire autonome, sans structure de roman ni enchaînement avec la précédente.
      const standalone = ["Contes", "Nouvelles"].includes(formatFor(category)?.unit || "");
      const continuityBlock = [
        // Fiction : la bible passe déjà dans le prompt du roman (novelBible) ; ici pour tous les autres livres.
        !isNovel && typeof body.novelBible === "string" && body.novelBible.trim()
          ? `BIBLE DU LIVRE (référence de cohérence — termes, personnes, cas, ton, adresse au lecteur : ne jamais la contredire):\n${body.novelBible.slice(0, 6000)}` : "",
        !standalone && body.structure && body.structure !== "auto"
          ? `STRUCTURE DU LIVRE: ${chStructure.label} — ${chStructure.guide}\nPHASE ACTUELLE: ${phaseAt(chStructure, Number(chapterIndex) || 1, Number(totalChapters) || 1)}` : "",
        typeof part === "string" && part.trim() ? `PARTIE / SAISON EN COURS: ${part.slice(0, 120)}` : "",
        asWords(previousOpenings) ? `OUVERTURES DES CHAPITRES PRÉCÉDENTS (n'ouvre PAS ce chapitre de la même façon, ni avec les mêmes mots): ${asWords(previousOpenings)}` : "",
        asWords(avoidOpenings) ? `ATTENTION — DÉBUTS DE PARAGRAPHE TROP RÉPÉTÉS DANS TA VERSION PRÉCÉDENTE, À NE PLUS UTILISER EN TÊTE DE PARAGRAPHE: ${asWords(avoidOpenings)}` : "",
        typeof beat === "string" && beat.trim()
          ? `FEUILLE DE ROUTE DE CE CHAPITRE (ce qui doit s'y passer ou y être traité — à suivre fidèlement):\n${beat.slice(0, 800)}` : "",
        typeof scenario === "string" && scenario.trim()
          ? `SCÉNARIO GLOBAL DU LIVRE (repère pour la cohérence ; ne raconte ici que la partie de ce chapitre):\n${scenario.slice(0, 2500)}` : "",
        typeof storySoFar === "string" && storySoFar.trim()
          ? (standalone
            ? `HISTOIRES DÉJÀ ÉCRITES DANS CE RECUEIL (n'en reprends ni les héros, ni l'intrigue, ni la morale — invente une histoire nouvelle):\n${storySoFar.slice(-3000)}`
            : `CE QUI S'EST PASSÉ DANS LES CHAPITRES PRÉCÉDENTS (rester strictement cohérent — noms, faits, chronologie ; ne pas répéter ce qui a déjà été dit):\n${storySoFar.slice(-3000)}`) : "",
        !standalone && typeof previousEnding === "string" && previousEnding.trim()
          ? `FIN EXACTE DU CHAPITRE PRÉCÉDENT (enchaîner naturellement à partir d'ici):\n« ${previousEnding.slice(-1200)} »` : "",
      ].filter(Boolean).join("\n\n");
      const excerpts = Array.isArray(styleExcerpts)
        ? (styleExcerpts as unknown[]).filter((e): e is string => typeof e === "string" && e.trim().length > 0).slice(0, 4).map(e => e.slice(0, 900))
        : [];
      const styleBlock = excerpts.length
        ? `EXTRAITS DE RÉFÉRENCE DU STYLE À IMITER (reproduis le rythme des phrases, la syntaxe, le registre, la ponctuation et la façon de traiter dialogues et descriptions — ne recopie JAMAIS ces phrases, ces noms ni ces scènes):\n${excerpts.map((e, i) => `[Extrait ${i + 1}]\n${e}`).join("\n\n")}`
        : "";


      if (isNovel) {
        const { novelBible, novelGenre, description } = body;
        const act = phaseAt(chStructure, Number(chapterIndex) || 1, Number(totalChapters) || 1);
        const novelContext = [continuityBlock, chSavedStyle ? `STYLE PERSONNEL DE L'AUTEUR (reproduire fidèlement):\n${chSavedStyle}` : "", styleBlock].filter(Boolean).join("\n\n");

        const novelStylePrompts: Record<string, string> = {
          "Immersif & sensoriel": "Écris avec une richesse sensorielle totale — ce que les personnages voient, sentent, entendent, touchent, goûtent. Chaque scène doit ancrer le lecteur physiquement dans l'espace. Les émotions passent par le corps et les sens, jamais par de l'explication directe.",
          "Psychologique": "Plonge dans la psychologie profonde des personnages. Monologue intérieur, pensées contradictoires, failles, refoulé. Le drame se passe autant dans les têtes qu'à l'extérieur. Peu d'action visible, beaucoup de profondeur intérieure.",
          "Cinématographique": "Écris comme un scénario de film : coupes nettes, plans séquences, dialogues secs et percutants. Commence in medias res, dynamique visuelle forte, rythme haletant.",
          "Poétique": "Prose poétique, images métaphoriques, langage travaillé et musical. La beauté de la langue compte autant que l'histoire. Analogies profondes, phrases-images qui restent en mémoire.",
          "Haletant & tendu": "Rythme effréné, phrases courtes, action constante, révélations successives. Le lecteur ne peut pas poser le livre. Chaque fin de paragraphe crée une nouvelle tension ou question.",
        };
        const narrativeStyle = novelStylePrompts[style || ""] || novelStylePrompts["Cinématographique"];

        // Contes, nouvelles, théâtre, scénario, BD : le canevas des œuvres du genre remplace les règles du roman.
        const fmt = formatFor(category);
        if (fmt?.canevas) {
          const completion = await groq.chat.completions.create({
            model: MODEL,
            messages: [
              { role: "system", content: `${fmt.persona || SYSTEM_AUTHOR} Tu écris en français. Jamais d'astérisques, de dièses, de listes à puces ni de markdown.` },
              { role: "user", content: `Écris la section ${chapterIndex} sur ${totalChapters} de l'œuvre « ${title} » (${category}${novelGenre ? `, genre : ${novelGenre}` : ""}).
TITRE DE CETTE SECTION : « ${chapterTitle} »
THÈME DE L'ŒUVRE : ${description || ""}

${fmt.canevas}

${novelBible ? `REPÈRES DE L'ŒUVRE (personnages, plan) :\n${novelBible}\n\n` : ""}${novelContext}

RÈGLES :
- Suis le canevas ci-dessus pas à pas : c'est la forme des œuvres reconnues de ce genre, elle prime sur tout le reste.
- Reste strictement sur le titre de la section et sa feuille de route ; ne raconte pas les autres sections.
- Varie l'attaque de chaque paragraphe (jamais deux paragraphes qui commencent par le même mot).
- Termine par une phrase complète.` },
            ],
            temperature: 0.85, max_tokens: CHAPTER_MAX_TOKENS,
          });
          return NextResponse.json({ content: completeText(completion) });
        }

        const completion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: `Tu es un romancier de niveau international — prix Goncourt, best-seller New York Times. Tu maîtrises parfaitement la construction narrative, les arcs de personnages, le dialogue naturel, la tension dramatique. Tu écris en français avec une maîtrise littéraire totale. Tu n'utilises JAMAIS d'astérisques, de titres en gras, de tirets de liste. Que de la prose littéraire pure.` },
            { role: "user", content: `Écris la section ${chapterIndex} sur ${totalChapters} de l'œuvre "${title}" (${category}, genre: ${novelGenre || "Drame"}).
${formatFor(category)?.guide ? `FORMAT DE L'ŒUVRE (prime sur toute autre consigne de forme): ${formatFor(category)?.guide}\n` : ""}${genreGuide(novelGenre) ? `CONVENTIONS DU GENRE: ${genreGuide(novelGenre)}` : ""}

TITRE DU CHAPITRE: "${chapterTitle}"
POSITION DANS L'HISTOIRE: ${act} (chapitre ${chapterIndex}/${totalChapters})
THÈME DU ROMAN: ${description || ""}

BIBLE DES PERSONNAGES ET STRUCTURE NARRATIVE:
${novelBible || "Personnages à définir selon le contexte du roman"}${novelContext ? `\n\n${novelContext}` : ""}

STYLE NARRATIF À APPLIQUER:
${narrativeStyle}

RÈGLES ABSOLUES:
- Écris au rythme naturel du chapitre — sans quota de mots, seulement ce que la scène et les personnages exigent
- Commence par une scène concrète et immersive, pas par une description générale
- Dialogues seulement quand la scène en a besoin ; la forme imposée par la structure prime (lettres, journal, voix multiples…)
- Fais sentir l'intériorité d'au moins un personnage, par le moyen le plus juste pour cette scène (pensée, geste, silence, objet)
- Respecte scrupuleusement la bible des personnages (noms, traits, secrets, relations)
- Chaque chapitre doit faire avancer l'intrigue ET développer au moins un personnage
- Varie la fin de chapitre (cliffhanger, image silencieuse, révélation, ellipse, chute ironique, question ouverte) : jamais la même mécanique que le chapitre précédent
- Varie l'attaque de chaque paragraphe : jamais deux paragraphes qui commencent par le même mot ou la même tournure (alterne dialogue, action, détail sensoriel, pensée, ellipse de temps, nom d'un autre personnage)
- Zéro astérisque, zéro dièse, zéro liste, zéro markdown ; prose continue sauf si le FORMAT DE L'ŒUVRE impose une mise en page (théâtre, scénario, BD)` },
          ],
          temperature: 0.9, max_tokens: CHAPTER_MAX_TOKENS,
        });
        return NextResponse.json({ content: completeText(completion) });
      }


      const isPoem = category?.includes("Poési");
      // « Développement enfants » est un livre pour parents (non-fiction), pas une histoire pour enfants.
      const isKids = category?.includes("enfant") && !category.includes("veloppement");
      const isColoring = category?.includes("coloriage");
      const isRiddle = category?.includes("nigme");

      if (isColoring) {
        const completion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: "Tu crées des livres de coloriage pour enfants. Décris des scènes simples et amusantes à colorier." },
            { role: "user", content: `Scène de coloriage ${chapterIndex}/${totalChapters} du livre "${title}": "${chapterTitle}".
Décris une scène simple et colorée pour enfant 3-8 ans.
Format:
- SCÈNE: (description visuelle de ce qu'il faut dessiner/colorier)
- CONSIGNE: (instruction simple pour l'enfant)
- COULEURS SUGGÉRÉES: (liste de 4-5 couleurs)
- NIVEAU: (Facile / Moyen)
Utilise un langage ultra simple et joyeux.` },
          ],
          temperature: 0.8, max_tokens: 600,
        });
        return NextResponse.json({ content: completeText(completion) });
      }

      if (isRiddle) {
        const completion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: "Tu crées des livres d'énigmes, devinettes et charades en français pour enfants et adultes." },
            { role: "user", content: `Crée 8-10 énigmes/devinettes sur le thème "${chapterTitle}" pour le livre "${title}".
Section ${chapterIndex}/${totalChapters}.
Mix: devinettes classiques, charades, rébus décrits, énigmes logiques.
Format: **ÉNIGME:** [énoncé] | **RÉPONSE:** [réponse] (en dessous, en petits caractères ou inversé)
Niveau de difficulté varié: facile à difficile.` },
          ],
          temperature: 0.8, max_tokens: 1500,
        });
        return NextResponse.json({ content: completeText(completion) });
      }

      if (isKids) {
        const completion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: "Tu écris des histoires pour enfants de 3-8 ans. Phrases très courtes, vocabulaire simple, beaucoup d'action et d'émotions. Toujours positif et éducatif." },
            { role: "user", content: `Écris le chapitre ${chapterIndex}/${totalChapters} du livre enfant "${title}".
Titre: "${chapterTitle}"
- Phrases très courtes et simples
- Maximum 2 idées principales par chapitre, un seul fil narratif
- Un seul concept par page
- Beaucoup de dialogue et d'action
- Termine sur une note positive ou une question pour l'enfant${continuityBlock ? `\n\n${continuityBlock}` : ""}` },
          ],
          temperature: 0.85, max_tokens: 800,
        });
        return NextResponse.json({ content: completeText(completion) });
      }

      if (isPoem) {
        // Build sub-style specific poem prompt
        const subStyle = categorySubStyleArr[0] || style || "";

        const poemStyleGuides: Record<string, string> = {
          "Romantique": `Poème romantique sur "${chapterTitle}" pour le recueil "${title}" (${chapterIndex}/${totalChapters}).
Style : vers libres chargés de sensualité douce, métaphores de la nature (mer, vent, lumière, saisons) comme miroir du sentiment amoureux. Musicalité naturelle, images sensuelles, émotion d'amour intense et délicat. Temps lents, respirations entre les vers.
Aucun titre, aucun astérisque. Seulement des vers.`,

          "Élégie / Triste": `Élégie sur "${chapterTitle}" pour le recueil "${title}" (${chapterIndex}/${totalChapters}).
Style : poème de deuil et de perte — rythme lent, images sombres (nuit, cendres, silence, absences), répétitions douloureuses qui imitent le souvenir qui revient. Ton sobre et retenu, jamais mélodramatique. La douleur est dans les détails concrets, pas dans les mots qui la nomment.
Aucun titre, aucun astérisque. Seulement des vers.`,

          "Mélancolique": `Poème mélancolique sur "${chapterTitle}" pour le recueil "${title}" (${chapterIndex}/${totalChapters}).
Style : entre tristesse et beauté — la mélancolie est contemplative, pas désespérée. Images de transition (crépuscule, automne, brume, reflets). Rythme lent et méditatif. Questionnement existentiel doux. La beauté du monde rend la douleur encore plus présente.
Aucun titre, aucun astérisque. Seulement des vers.`,

          "Mystique": `Poème mystique sur "${chapterTitle}" pour le recueil "${title}" (${chapterIndex}/${totalChapters}).
Style : vers suggestifs et ésotériques — symboles de transcendance (lumière intérieure, souffle, vide fertile, silence habité). Langage approximatif du mystère, images qui pointent vers l'indicible sans le nommer. Inspiration : Rumi, Khalil Gibran, Saint-Jean de la Croix.
Aucun titre, aucun astérisque. Seulement des vers.`,

          "Satirique": `Poème satirique sur "${chapterTitle}" pour le recueil "${title}" (${chapterIndex}/${totalChapters}).
Style : ironie mordante et précise — critique sociale déguisée en éloge, retournements de sens inattendus. Ton décalé, humour noir ou absurde. Rythme vif, jeux de mots ciblés. Inspiration : Prévert, Vian, poésie engagée. La satire doit piquer sans devenir pamphlet.
Aucun titre, aucun astérisque. Seulement des vers.`,

          "Haïku": `Compose 3 haïkus sur le thème "${chapterTitle}" pour le recueil "${title}" (${chapterIndex}/${totalChapters}).
STRUCTURE STRICTE : chaque haïku = exactement 3 vers. Vers 1 : 5 syllabes. Vers 2 : 7 syllabes. Vers 3 : 5 syllabes.
ESSENCE : un moment précis saisi dans sa fugacité — image sensorielle de la nature, juxtaposition surprenante, kigo (mot de saison). Pas d'explication, pas de sentiment nommé. Juste l'image qui fait résonner l'émotion seule. Inspiration : Bashô, Issa, Buson.
Sépare les 3 haïkus par une ligne vide. Aucun titre numéroté, aucun commentaire.`,

          "Sonnet": `Écris un sonnet sur "${chapterTitle}" pour le recueil "${title}" (${chapterIndex}/${totalChapters}).
STRUCTURE : 14 vers en deux formes possibles — Pétrarquien (2 quatrains ABBA ABBA + 2 tercets CCD EED) ou Shakespearien (3 quatrains ABAB CDCD EFEF + 1 distique GG).
RÈGLES : alexandrins (12 syllabes) ou décasyllabes. Rimes soignées et naturelles. Le thème se développe, se retourne et se résout dans le distique ou le tercet final. Inspiration : Du Bellay, Ronsard, Baudelaire, Shakespeare.
Aucun titre, aucun commentaire. Juste les 14 vers.`,

          "Vers libre": `Poème en vers libres sur "${chapterTitle}" pour le recueil "${title}" (${chapterIndex}/${totalChapters}).
Style : liberté formelle totale — pas de rime imposée, pas de métrique fixe. Mais attention au RYTHME : les coupes de vers sont des respirations signifiantes, chaque retour à la ligne est un geste poétique. Images fortes, précises, inattendues. La rupture des vers crée le sens. Inspiration : Apollinaire, Supervielle, Saint-John Perse.
Aucun titre, aucun astérisque, aucun commentaire.`,
        };

        for (const form of POEM_FORMS) {
          if (!poemStyleGuides[form.name] && form.guide)
            poemStyleGuides[form.name] = `Poème de forme « ${form.name} » sur "${chapterTitle}" pour le recueil "${title}" (${chapterIndex}/${totalChapters}).\nForme : ${form.guide}\nRespecte strictement la forme. Aucun titre, aucun astérisque, aucun commentaire.`;
        }
        const matchingPoemGuides = categorySubStyleArr.filter(s => poemStyleGuides[s]);
        const poemInstruction = matchingPoemGuides.length > 1
          ? `Écris un poème hybride sur "${chapterTitle}" du recueil "${title}" (${chapterIndex}/${totalChapters}) qui fusionne ces formes poétiques : ${categorySubStyleArr.join(" + ")}.\nMélange leurs conventions de façon créative et cohérente — une oeuvre unique née de cette tension.\nAucun astérisque, aucun tiret, aucun titre, aucun commentaire. Seulement des vers.`
          : (poemStyleGuides[subStyle] || `Poème sur "${chapterTitle}" du recueil "${title}" (${chapterIndex}/${totalChapters}).\nCourt et dense, adapté à l'émotion du titre — images fortes, rythme soutenu, métaphores originales. Termine sur une image inoubliable.\nAucun astérisque, aucun tiret, aucun titre.`);

        const poemCompletion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: "Tu es un poète de premier rang — maîtrise parfaite des formes classiques et modernes. Chaque vers compte. Tu ne te répètes jamais, tu surprends toujours. Aucun markdown, aucun commentaire, seulement des vers." },
            { role: "user", content: poemInstruction },
          ],
          temperature: 0.92, max_tokens: 600,
        });
        return NextResponse.json({ content: cleanText(poemCompletion.choices[0].message.content || "") });
      }

      // ── Sub-style literary system — full writing conventions per category ──
      const categorySubStyleGuides: Record<string, string> = {
        // ─── BUSINESS ─────────────────────────────────────────────────────
        "Guide pratique": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en mode GUIDE PRATIQUE.
Structure de manuel actionnable : problème → solution → étapes numérotées → exemple réel → résultat attendu. Tutoie le lecteur. Chaque paragraphe = une action concrète. Donne des chiffres, des délais, des outils nommés. Termine par un résumé des 3 points clés et une action à faire dans les 24h. Style direct et efficace comme un consultant qui facture à l'heure.`,

        "Storytelling entrepreneur": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en mode STORYTELLING ENTREPRENEUR.
Commence par une anecdote personnelle vraie ou réaliste — échec cuisinant, moment de doute, pivot inattendu. Développe avec honnêteté : les erreurs, les leçons apprises dans la douleur, ce qui a vraiment fonctionné. Ton authentique, jamais poli ou corporate. Le lecteur doit se voir dans l'histoire. Insights pratiques émergent naturellement du récit. Style Brené Brown x Gary Vaynerchuk.`,

        "Leadership & vision": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en mode LEADERSHIP & VISION.
Ouvre avec une idée provocante ou contre-intuitive — une thèse que le lecteur n'attendait pas. Développe par des analogies inattendues, des principes universels illustrés par l'histoire ou l'actualité. Questionne les croyances reçues. Ton philosophique mais ancré dans le business réel. Style Seth Godin, Simon Sinek. Phrases courtes, rhythm répétitif qui ancre les idées.`,

        "Étude de cas": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en mode ÉTUDE DE CAS.
Analyse une entreprise ou un entrepreneur réel (ou réaliste). Structure : contexte → défi → décision critique → résultat → leçons transférables. Chiffres précis, dates, faits vérifiables. Analyse les erreurs aussi bien que les succès. Identifie les principes reproductibles. Style journaliste d'affaires + professeur HEC.`,

        // ─── FINANCE ──────────────────────────────────────────────────────
        "Épargne & budget": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" sur l'ÉPARGNE & BUDGET.
Style Dave Ramsey x budget africain : conseils simples, concrets, immédiats. Exemples avec des montants accessibles. Méthodes nommées (enveloppes, 50-30-20, fond d'urgence). Calculs simples montrés étape par étape. Ton bienveillant mais direct, sans condescendance. Adapté à quelqu'un qui commence à zéro.`,

        "Bourse & dividendes": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" sur la BOURSE & DIVIDENDES.
Style Warren Buffett vulgarisé : investissement long terme, valeur intrinsèque, patience. Explique les ratios (P/E, rendement dividendes) avec des analogies simples. Exemples d'actions réelles. Montre les calculs d'intérêts composés sur 10-20 ans. Démystifie la bourse sans sur-promettre. Ton rigoureux mais accessible.`,

        "Immobilier": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" sur l'IMMOBILIER.
Du concret : calcul du cash-flow, levier bancaire, gestion locative, fiscalité. Exemples chiffrés réalistes (prix, loyers, charges). Les pièges à éviter (vacance locative, travaux imprévus). Étapes d'un premier achat. Ton de quelqu'un qui a fait les erreurs et les partage.`,

        "Crypto & DeFi": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" sur les CRYPTO & DeFi.
Vulgarise sans simplifier : explique la technologie avec des analogies. Gestion du risque au centre. Exemples de stratégies réelles (DCA, staking, diversification). Met en garde contre les arnaques et le FOMO. Ton équilibré — ni FUD ni maximalism aveugle.`,

        // ─── SANTÉ ────────────────────────────────────────────────────────
        "Nutrition & alimentation": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" sur la NUTRITION.
Science vulgarisée : explique les mécanismes biologiques simplement (insuline, inflammation, microbiome). Plan alimentaire concret ou liste d'aliments. Dénonce les mythes populaires avec des faits. Recette ou menu applicable immédiatement. Ton médical mais chaleureux, comme un nutritionniste ami.`,

        "Fitness & performance": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" sur le FITNESS.
Programme d'entraînement détaillé ou concept clé de la performance physique. Explique la physiologie derrière l'exercice (hypertrophie, VO2 max, récupération). Exercices décrits clairement, séries, répétitions, progression. Erreurs communes à éviter. Motivation réaliste — pas de promesses miraculeuses.`,

        "Santé mentale": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" sur la SANTÉ MENTALE.
Style TCC + pleine conscience : mécanismes psychologiques expliqués simplement (distorsions cognitives, schémas). Exercices concrets (journaling, exposition graduée, restructuration cognitive). Témoignage ou cas (anonymisé). Validation émotionnelle avant les conseils. Ton du thérapeute bienveillant.`,

        "Médecine naturelle": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" sur la MÉDECINE NATURELLE.
Plantes, huiles essentielles, ayurveda ou médecine traditionnelle africaine selon le contexte. Propriétés actives expliquées (phytochimie simplifiée). Protocoles d'utilisation précis (dosages, durées, contre-indications). Références aux traditions + science moderne. Ton rigoureux — pas de charlatanisme.`,

        // ─── SPIRITUALITÉ ─────────────────────────────────────────────────
        "Sagesse orientale": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style SAGESSE ORIENTALE.
Voix contemplative et profonde — bouddhisme, taoïsme, vedanta selon le contexte. Commence par une parabole ou un koan. Développe le concept (impermanence, non-attachement, présence) avec des images de la nature. Application concrète dans la vie quotidienne moderne. Cite des maîtres (Bouddha, Lao Tseu, Ramana Maharshi). Rythme lent, phrases qui invitent à la méditation.`,

        "Foi chrétienne": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style FOI CHRÉTIENNE.
Ancré dans la Parole : verset biblique d'ouverture médité en profondeur. Développe avec la théologie pratique, témoignage de transformation, invitation à la prière. Ton d'un pasteur qui connaît ses brebis — chaleureux, exigeant avec amour. Prière ou acte de foi en clôture. Accessible aux croyants et aux chercheurs.`,

        "Islam & soufisme": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style ISLAM & SOUFISME.
Commence par une invocation (Bismillah ou dou'a). Verset coranique ou hadith médité. Développe avec la dimension spirituelle intérieure (tazkiya, ihsan, dhikr). Sagesse soufie si approprié (Rumi, Ibn Arabi, Al-Ghazali). Application dans la vie du croyant contemporain. Langue respectueuse et élevée.`,

        "Éveil intérieur": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style ÉVEIL INTÉRIEUR.
New Age / conscience — énergie, chakras, loi d'attraction, conscience quantique. Mais avec rigueur : évite le flou new age, ancre les concepts dans des pratiques concrètes (méditation, visualisation, journaling). Ton de guide spirituel moderne — Eckhart Tolle, Wayne Dyer. Question de réflexion profonde en clôture.`,

        // ─── DÉVELOPPEMENT PERSONNEL ──────────────────────────────────────
        "Coach-action": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en mode COACH-ACTION.
Style Tony Robbins x David Goggins : énergie brute, tutoiement permanent, défis directs. Commence par une vérité inconfortable que le lecteur évite. Challenge ses croyances limitantes avec des questions percutantes. Donne des exercices concrets (liste à faire, challenge 30 jours, confrontation de peur). Pas de pitié, beaucoup de bienveillance. Appel à l'action immédiat et musclé.`,

        "Memoir & récit": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en mode MEMOIR & RÉCIT.
Style Brené Brown x Nelson Mandela : vulnérabilité courageuse. Commence par un moment de vie précis (honte, doute, effondrement) raconté avec détail sensoriel. Développe la transformation intérieure lentement — pas de raccourcis. Insights profonds émergent de l'expérience vécue, pas expliqués. Le lecteur se voit dans chaque ligne.`,

        "Science comportementale": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en mode SCIENCE COMPORTEMENTALE.
Style James Clear x Robert Cialdini : neurosciences et psychologie sociale appliquées. Commence par une étude ou expérience réelle (avec noms, contexte). Explique le mécanisme neurologique ou psychologique. Application pratique directe (système d'habitude, déclencheur, récompense). Données chiffrées et références crédibles. Ton de chercheur accessible.`,

        "Philosophie pratique": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en mode PHILOSOPHIE PRATIQUE.
Style stoïcien x existentialiste : Marcus Aurèle, Ryan Holiday, Seneca. Commence par une citation de philosophe. Développe la sagesse ancienne dans le contexte moderne. Questions existentielles profondes répondues par une pratique quotidienne concrète. Ton sobre, dense, méditatif. Chaque phrase pèse son poids.`,

        // ─── CUISINE ──────────────────────────────────────────────────────
        "Cuisine traditionnelle": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style CUISINE TRADITIONNELLE.
Recette complète avec histoire et âme : origine du plat, anecdote familiale ou culturelle. Ingrédients listés proprement avec quantités précises. Étapes détaillées mais lisibles. Astuces de grand-mère, variantes régionales. Ton chaleureux, transmission culturelle. La recette est un acte d'amour.`,

        "Cuisine fusion": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style CUISINE FUSION.
Mariage inattendu de deux traditions culinaires. Explique le choix des associations (pourquoi ce mariage fonctionne aromatiquement et texturalement). Recette originale et précise. Présentation soignée décrite. Alternatives pour adapter à différentes cultures. Ton créatif et audacieux.`,

        "Cuisine santé": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style CUISINE SANTÉ.
Recette nutritive avec profil macro (protéines, glucides, lipides, calories) indiqué. Substitutions saines expliquées (farine blanche → farine complète, sucre → alternatives). Bénéfices des ingrédients clés nommés brièvement. Préparation simple. Ton du nutritionniste gourmand — la santé ne sacrifie pas le plaisir.`,

        "Pâtisserie & boulangerie": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style PÂTISSERIE & BOULANGERIE.
Précision absolue : grammes, températures, temps au four exact, taux d'hydratation pour le pain. Explique la chimie derrière (gluten, fermentation, émulsion, caramélisation). Erreurs classiques et comment les éviter. Étapes visuellement décrites. Ton du chef pâtissier exigeant mais pédagogue.`,

        // ─── TECHNOLOGIE ──────────────────────────────────────────────────
        "Tutoriel pratique": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style TUTORIEL PRATIQUE.
Projet ou fonctionnalité concret à réaliser. Étapes numérotées et précises. Snippets de code expliqués ligne par ligne si pertinent. Erreurs communes et solutions. Checkpoint à la fin de chaque section ("à ce stade, tu dois avoir..."). Ton du développeur senior qui mentor. Testable et reproductible.`,

        "Architecture & systèmes": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style ARCHITECTURE & SYSTÈMES.
Design patterns, principes SOLID, scalabilité, performance. Diagrammes décrits textuellement. Trade-offs expliqués honnêtement — pas de solution parfaite. Exemples de systèmes réels (Netflix, Airbnb, WhatsApp). Ton du senior engineer qui a survécu à des millions d'utilisateurs.`,

        "IA & futur": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" sur l'IA & LE FUTUR.
Tendances technologiques actuelles expliquées simplement. Impacts concrets sur les métiers, la société, l'économie. Opportunités à saisir et risques à anticiper. Démocratise les concepts complexes (LLMs, agents, automatisation). Ton prospectiviste lucide — ni catastrophisme ni utopie naïve.`,

        "Vulgarisation": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style VULGARISATION TECHNOLOGIQUE.
Style Malcolm Gladwell x Yuval Noah Harari appliqué à la tech. Explique des concepts complexes avec des analogies du quotidien. Pas de jargon non expliqué. Histoires humaines au centre de la technologie. Curiosité et émerveillement. Le lecteur comprend ET a envie d'en savoir plus.`,

        // ─── DÉVELOPPEMENT ENFANTS ────────────────────────────────────────
        "Montessori": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style MONTESSORI.
Principes Montessori appliqués : environnement préparé, liberté dans un cadre, apprentissage par l'expérience, périodes sensibles. Activités concrètes décrites étape par étape. Matériel simple et accessible. Posture de l'adulte (observer, ne pas intervenir). Ton du guide formé Montessori — respectueux de l'enfant comme être complet.`,

        "Parentalité positive": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en style PARENTALITÉ POSITIVE.
Communication Non Violente (CNV) appliquée à la relation parent-enfant. Besoins de l'enfant expliqués. Scénarios concrets : que dire, que faire dans telle situation. Exemples de phrases à utiliser et à éviter. Ton bienveillant et non-culpabilisant — il n'y a pas de parents parfaits. Exercice pratique en clôture.`,

        "Éveil & motricité": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" sur l'ÉVEIL & MOTRICITÉ.
Stade de développement précis concerné (0-3 mois, 6-12 mois, etc.). Activités sensorielles et motrices détaillées, matériel simple. Explication du développement neurologique derrière chaque activité. Signes de progression à observer. Ton du pédiatre ou éducateur spécialisé accessible.`,

        "Valeurs & émotions": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" sur les VALEURS & ÉMOTIONS.
Intelligence émotionnelle chez l'enfant : reconnaître, nommer, gérer ses émotions. Histoire courte illustrant la valeur du chapitre (empathie, courage, honnêteté...). Activité parent-enfant pour ancrer la valeur. Dialogue modèle à reproduire. Ton doux et coloré, adapté à être lu avec l'enfant.`,
      };

      // Shared context (needed by fusion dispatch and base prompts)
      const themeContext = [
        chDesc ? `DESCRIPTION DU LIVRE: ${chDesc}` : "",
        chThemes ? `THÈMES PRINCIPAUX À RESPECTER: ${chThemes}` : "",
        chSavedStyle ? `STYLE PERSONNEL DE L'AUTEUR (reproduire fidèlement):\n${chSavedStyle}` : "",
        styleBrief ? `BRIEF D'ÉCRITURE DE L'AUTEUR (respecter absolument):\n${styleBrief}` : "",
        styleBlock,
        continuityBlock,
      ].filter(Boolean).join("\n\n");

      const noMarkdownReminder = `

RÈGLES ABSOLUES — NE JAMAIS ENFREINDRE:
Varie l'attaque de chaque paragraphe : jamais deux paragraphes qui commencent par le même mot ou la même tournure (alterne dialogue, action, détail sensoriel, pensée, ellipse de temps, nom d'un autre personnage).
Aucun astérisque (*gras* ou **titre**). Aucun dièse (# ou ##). Aucun tiret de liste (- item). Aucun sous-titre visible dans le texte. Prose continue uniquement, paragraphes naturels, exactement comme un livre publié chez un grand éditeur.`;
      // Bible placée en fin de prompt pour primer : sinon une consigne de style (« Tutoie… ») l'emporte sur elle.
      const bibleRule = !isNovel && typeof body.novelBible === "string" && body.novelBible.trim()
        ? "\nLA BIBLE DU LIVRE PRIME SUR TOUTE CONSIGNE DE STYLE : garde dans tout le chapitre l'adresse au lecteur qu'elle fixe (tu OU vous, jamais les deux), ses noms exacts, ses termes et sa méthode."
        : "";

      // Multi-style fusion system
      const matchingGuides = categorySubStyleArr.filter(s => categorySubStyleGuides[s]).map(s => categorySubStyleGuides[s]);
      if (matchingGuides.length > 0) {
        const fusedInstruction = matchingGuides.length === 1
          ? matchingGuides[0]
          : `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" en FUSIONNANT créativement ces styles — une voix unique qui les synthétise naturellement, pas une alternance mécanique :\n\n${categorySubStyleArr.filter(s => categorySubStyleGuides[s]).map((s,i) => `STYLE ${i+1} — ${s}:\n${categorySubStyleGuides[s].split("\n").slice(1).join("\n")}`).join("\n\n")}`;
        const subStyleCompletion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: `${SYSTEM_AUTHOR} Tu maîtrises les conventions de ces genres : ${categorySubStyleArr.join(", ")}. Tu les fusionne en une voix cohérente et originale.` },
            { role: "user", content: fusedInstruction + (themeContext ? `\n\n${themeContext}` : "") + (categoryFocus ? `\n\nFOCUS: ${categoryFocus}` : "") + noMarkdownReminder + bibleRule },
          ],
          temperature: 0.88, max_tokens: CHAPTER_MAX_TOKENS,
        });
        return NextResponse.json({ content: completeText(subStyleCompletion) });
      }

      const stylePrompts: Record<string, string> = {
        "Motivant": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}".

Tu es un coach qui parle directement au lecteur avec énergie et conviction totale.
Tutoie le lecteur tout au long. Commence par une histoire vraie ou une situation que le lecteur a déjà vécue — il doit se reconnaître dès la première ligne.
Développe une ou deux idées fortes en profondeur : montre le problème, puis offre une clé de transformation concrète avec un exemple de vie réelle.
Utilise des images puissantes, des comparaisons frappantes. Interpelle, challenge, secoue le lecteur avec bienveillance.
Conclus par un appel à l'action court et percutant qui donne envie d'agir maintenant.
Paragraphes courts de 2 à 4 lignes, rythme vif et enlevé. Écris exactement autant que le sujet le demande — ni trop court ni gonflé.`,

        "Storytelling": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}".

Tu es un narrateur expert qui captive comme un romancier. Plonge le lecteur dans une scène concrète et visuelle dès la première phrase — on voit, on entend, on ressent.
Développe l'histoire avec personnages, situation, tension progressive et révélation.
Alterne moments d'immersion narrative et insights subtils sans jamais rompre le flux.
Le lecteur vit la situation plutôt que de la lire. La leçon émerge naturellement de l'histoire, sans être expliquée comme dans un manuel.
Style romanesque mais instructif, rythme cinématographique. Développe autant que le récit l'exige.`,

        "Académique": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}".

Tu es un essayiste rigoureux et accessible. Pose la thèse centrale du chapitre en ouverture avec une formulation nette et mémorable.
Développe avec une argumentation solide : faits vérifiables, données chiffrées, perspectives d'experts ou études pertinentes.
Construis un raisonnement progressif — chaque paragraphe ajoute une brique logique au précédent.
Conclure sur une synthèse qui élargit la réflexion.
Prose continue et dense mais aérée, comme un essai philosophique ou scientifique grand public.`,

        "Humoristique": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}".

Tu es un auteur brillant qui mélange humour fin et vraie substance. Commence par une anecdote absurde du quotidien ou une observation décalée que tout le monde reconnaît.
Mélange ironie subtile, auto-dérision et conseils pratiques réels. Le lecteur rit et apprend sans s'en rendre compte.
Ton conversationnel et décontracté, comme un ami intelligent et drôle qui partage ses découvertes autour d'un verre.
Évite le burlesque gratuit : chaque blague porte un vrai message.
Style fluide et vivant avec une vraie chute à la fin.`,

        "Dramatique": `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}".

Tu écris avec une intensité cinématographique. Commence par une révélation-choc ou une situation de crise viscérale — le lecteur doit sentir l'urgence dès les premiers mots.
Maintiens une tension narrative permanente : chaque paragraphe dévoile quelque chose qui amplifie l'enjeu.
Utilise des images fortes, un vocabulaire puissant et émotionnel. Fais ressentir les enjeux dans le corps du lecteur.
Construis vers un moment de vérité, une prise de conscience intense.
Langue tendue, rythme haletant, prose dramatique continue.`,
      };

      const basePrompt = stylePrompts[style] || `Écris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}".

Commence par une accroche forte, concrète et immédiate — une histoire vraie, une question percutante ou une situation que le lecteur reconnaît.
Développe l'idée principale avec profondeur : exemples réels, données, analogies frappantes. Montre, ne raconte pas.
Alterne entre explication, illustration et application pratique.
Termine par une synthèse mémorable et un pont vers la suite qui donne envie de continuer.
Prose fluide, paragraphes de 3-5 lignes, rythme naturel. Longueur adaptée au contenu — sans quota, ni trop court ni artificiellement gonflé.`;

      // Category guide injected per chapter
      // Correspondance exacte (l'ancien includes("ant") donnait le guide Santé à « Développement enfants »).
      const CATEGORY_GUIDES: Record<string, string> = {
        "Business & Entrepreneuriat": "GUIDE BUSINESS: Stratégie actionnable par chapitre, exemples réels d'entrepreneurs, récapitulatif de l'action clé à mettre en place.",
        "Développement personnel": "GUIDE DÉVELOPPEMENT PERSONNEL: Transformation émotionnelle (avant/après). Histoire vraie d'identification. Prise de conscience + étape concrète à réaliser aujourd'hui.",
        "Santé & Bien-être": "GUIDE SANTÉ: Conseils pratiques fondés sur des faits. Vulgarise la science. Protocole ou habitude applicable immédiatement.",
        "Spiritualité": "GUIDE SPIRITUALITÉ: Profondeur existentielle, symboles et métaphores puissants. Question ou pratique méditative en clôture.",
        "Finance & Investissement": "GUIDE FINANCE: Concret et chiffré. Calculs réels, exemples pratiques, erreurs courantes à éviter. Stratégie reproductible étape par étape.",
        "Cuisine": "GUIDE CUISINE: Recette ou technique avec étapes précises et temps. Ingrédients accessibles localement. Astuces de chef, variantes possibles. Niveau de difficulté clairement indiqué.",
        "Technologie": "GUIDE TECHNOLOGIE: Concept expliqué avec analogie simple. Exemple concret ou cas d'usage réel. Code snippet si pertinent. Vulgarise sans simplifier à l'excès.",
        ...EXTRA_NONFICTION_GUIDES,
        "Développement enfants": "GUIDE DÉVELOPPEMENT ENFANTS: Stade de développement concerné clairement identifié. Conseils pratiques et bienveillants pour les parents. Activité ou exercice parent-enfant applicable immédiatement.",
      };
      let categoryGuide = category && CATEGORY_GUIDES[category] ? `\n\n${CATEGORY_GUIDES[category]}` : "";
      if (categoryFocus) categoryGuide += `\n\nFOCUS SPECIFIQUE: ${categoryFocus}`;
      const chapterPrompt = basePrompt + (themeContext ? `\n\n${themeContext}` : "") + categoryGuide + noMarkdownReminder + bibleRule;

      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: SYSTEM_AUTHOR },
          { role: "user", content: chapterPrompt },
        ],
        temperature: 0.88, max_tokens: CHAPTER_MAX_TOKENS,
      });
      return NextResponse.json({ content: completeText(completion) });
  },

    // ── REGENERATE SINGLE CHAPTER ─────────────────────────────────────────────
  regenerate: async ({ body, groq }) => {
      const { title, chapterTitle, chapterIndex, totalChapters, category, style, instruction,
              description, themes, savedStyleDescription, allChapterTitles,
              prevChapterContent, nextChapterContent, novelBible, novelGenre,
              categorySubStyles: regenSubStylesRaw, styleBrief: regenStyleBrief } = body;
      const regenSubStyleArr: string[] = Array.isArray(regenSubStylesRaw) ? regenSubStylesRaw : (regenSubStylesRaw ? [regenSubStylesRaw] : []);
      const regenSubStyle = regenSubStyleArr.join(" + ");

      const isPoem = category?.includes("Poési");
      const isNovel = isFictionCategory(category);

      // Build continuity context
      const contextBlock = [
        // Roman avec bible : elle a sa place dans le prompt dédié plus bas.
        !(isNovel && novelBible) && typeof novelBible === "string" && novelBible.trim()
          ? `BIBLE DU LIVRE (ne jamais la contredire):\n${novelBible.slice(0, 6000)}` : "",
        allChapterTitles?.length
          ? `PLAN COMPLET:\n${(allChapterTitles as string[]).map((t: string, i: number) => `${i + 1}. ${t}${i + 1 === chapterIndex ? " ← (chapitre à réécrire)" : ""}`).join("\n")}`
          : "",
        prevChapterContent
          ? `FIN DU CHAPITRE PRÉCÉDENT (assurer la continuité):\n"...${prevChapterContent}"`
          : "",
        nextChapterContent
          ? `DÉBUT DU CHAPITRE SUIVANT (préparer la transition):\n"${nextChapterContent}..."`
          : "",
        description || themes ? `THÈME ET CONTEXTE DU LIVRE: ${description || themes}` : "",
        typeof body.beat === "string" && body.beat.trim() ? `FEUILLE DE ROUTE DE CE CHAPITRE (à respecter):\n${body.beat.slice(0, 800)}` : "",
        savedStyleDescription ? `STYLE PERSONNEL DE L'AUTEUR (reproduire fidèlement):\n${savedStyleDescription}` : "",
        regenStyleBrief ? `BRIEF D'ÉCRITURE DE L'AUTEUR:\n${regenStyleBrief}` : "",
        regenSubStyle ? `GENRE(S)/STYLE(S) DE L'OEUVRE: ${regenSubStyle} — respecte ces conventions littéraires.` : "",
      ].filter(Boolean).join("\n\n");

      // Category-specific guide synchronized with chapter action
      const { categoryFocus: regenCatFocus } = body;
      let regenCategoryGuide = "";
      if (category) {
        if (category.includes("Business") || category.includes("Entrepren"))
          regenCategoryGuide = "\n\nGUIDE BUSINESS: Strategie actionnable, exemples reels d'entrepreneurs, recapitulatif de l'action cle.";
        else if (category.includes("veloppement") && !category.includes("nfant"))
          regenCategoryGuide = "\n\nGUIDE DEVELOPPEMENT PERSONNEL: Transformation (avant/apres). Histoire vraie d'identification. Prise de conscience + etape concrete.";
        else if ((category.includes("ant") || category.includes("Bien")) && !category.includes("nfant"))
          regenCategoryGuide = "\n\nGUIDE SANTE: Conseils pratiques fondes sur des faits. Protocole ou habitude applicable immediatement.";
        else if (category.includes("piritual"))
          regenCategoryGuide = "\n\nGUIDE SPIRITUALITE: Profondeur existentielle, symboles puissants. Question ou pratique meditative en cloture.";
        else if (category.includes("inance") || category.includes("nvestiss"))
          regenCategoryGuide = "\n\nGUIDE FINANCE: Concret et chiffre. Calculs simples, strategie reproductible etape par etape.";
        else if (category.includes("uisine"))
          regenCategoryGuide = "\n\nGUIDE CUISINE: Recette ou technique avec etapes precises. Astuces de chef, ingredients accessibles.";
        else if (category.includes("echnolog"))
          regenCategoryGuide = "\n\nGUIDE TECHNOLOGIE: Concept clair avec analogie. Exemple concret ou cas d'usage reel.";
        else if (category.includes("veloppement") && category.includes("nfant"))
          regenCategoryGuide = "\n\nGUIDE DEVELOPPEMENT ENFANTS: Stade de developpement. Activite parent-enfant pratique.";
      }
      if (regenCatFocus) regenCategoryGuide += `\n\nFOCUS SPECIFIQUE: ${regenCatFocus}`;

      if (isNovel && novelBible) {
        const novelStyleMap: Record<string, string> = {
          "Immersif & sensoriel": "richesse sensorielle totale — ce que les persos voient, sentent, entendent",
          "Psychologique": "profondeur psychologique, monologue intérieur, pensées contradictoires",
          "Cinématographique": "coupes nettes, dialogues percutants, dynamique visuelle",
          "Poétique": "prose poétique, images métaphoriques, langue musicale",
          "Haletant & tendu": "rythme effréné, phrases courtes, révélations successives",
        };
        const styleDesc = novelStyleMap[style || ""] || "style littéraire immersif et naturel";
        const completion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: "Tu es un romancier de niveau international. Tu réécris des chapitres en préservant la cohérence narrative totale. Prose littéraire pure, jamais de markdown." },
            { role: "user", content: `Réécris le chapitre ${chapterIndex}/${totalChapters} "${chapterTitle}" du roman "${title}" (genre: ${novelGenre || "Drame"}).
${instruction ? `INSTRUCTION SPÉCIFIQUE: ${instruction}` : "Réécris avec un angle narratif différent — nouvelle entrée en scène, nouvelle tension, perspective différente."}

BIBLE DES PERSONNAGES ET STRUCTURE:
${novelBible}

${contextBlock}

STYLE: ${styleDesc}

RÈGLES ABSOLUES:
- Prose littéraire pure, rythme adapté à la scène
- CRUCIAL: Angle narratif RADICALEMENT DIFFÉRENT de toute version précédente — nouvelle scène d'ouverture inédite, point de vue décalé, tension ou révélation différente. Le lecteur doit avoir l'impression de lire un chapitre entièrement nouveau.
- Mêmes personnages, même cohérence, continuité respectée
- Dialogue naturel révélateur de caractère + monologue intérieur
- Zéro markdown, zéro titre, zéro liste, zéro astérisque` },
          ],
          temperature: 0.9, max_tokens: CHAPTER_MAX_TOKENS,
        });
        return NextResponse.json({ content: completeText(completion) });
      }

      if (isPoem) {
        const pRegenStyle = regenSubStyle || style || "";
        const poemRegenInstruction = pRegenStyle
          ? `Réécris le poème "${chapterTitle}" du recueil "${title}" avec une approche entièrement nouvelle. ${instruction ? `Instruction: ${instruction}.` : ""} Genre/style: ${pRegenStyle} — respecte les conventions de ce genre poétique. Angle radicalement différent de la version précédente. Aucun astérisque ni tiret.`
          : `Réécris le poème "${chapterTitle}" du recueil "${title}" avec une approche totalement différente. ${instruction || "Version plus émotionnelle et imagée."} Nouveau registre, nouvelles images, même émotion abordée différemment. Aucun astérisque ni tiret.`;
        const poemRegenCompletion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: "Tu es un poète expert. Tu réécris des poèmes en changeant radicalement l'angle — nouvelles images, nouveau rythme, nouvelle entrée dans le thème. Jamais la même chose deux fois." },
            { role: "user", content: poemRegenInstruction },
          ],
          temperature: 0.94, max_tokens: 800,
        });
        return NextResponse.json({ content: cleanText(poemRegenCompletion.choices[0].message.content || "") });
      }

      const styleNote = style ? `Style imposé: ${style}. ` : "";
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: SYSTEM_AUTHOR },
          { role: "user", content: `Réécris le chapitre "${chapterTitle}" (${chapterIndex}/${totalChapters}) du livre "${title}" avec un angle entièrement nouveau.
${instruction ? `Instruction spécifique: ${instruction}` : "Nouveaux exemples, nouvelle entrée en matière, perspective différente."}
${styleNote}
${contextBlock ? `\n${contextBlock}` : ""}

Prose fluide et naturelle. Respecte la continuité avec les chapitres adjacents.
CRUCIAL: Cette version doit être RADICALEMENT DIFFÉRENTE — nouvelle accroche, nouveaux exemples concrets, angle d'attaque inédit, histoire d'ouverture différente. Le lecteur ne doit jamais avoir l'impression de relire la même chose.

Aucun astérisque, aucun sous-titre, aucune liste.${regenCategoryGuide ? `\n\n${regenCategoryGuide}` : ""}` },
        ],
        temperature: 0.88, max_tokens: CHAPTER_MAX_TOKENS,
      });
      return NextResponse.json({ content: completeText(completion) });
  },
};
