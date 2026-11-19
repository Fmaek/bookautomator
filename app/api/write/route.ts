import { NextRequest, NextResponse } from "next/server";
import { createLlm, MODEL } from "@/lib/llm";
import { findStructure, phaseAt, pickBetween } from "@/lib/structures";
import { isFictionCategory, formatFor, genreGuide, POEM_FORMS, EXTRA_NONFICTION_GUIDES } from "@/lib/genres";

const SYSTEM_AUTHOR = `Tu es un auteur professionnel francophone publié chez de grands éditeurs.
RÈGLES ABSOLUES — ne jamais enfreindre:
- Texte fluide et naturel, JAMAIS de markdown
- INTERDIT: astérisques (**gras**), dièses (## titre), tirets de liste (- item)
- Pas de titres ni sous-titres dans le corps du texte
- Pas de listes à puces ni numérotées
- Prose continue, paragraphes naturels, comme un vrai livre publié
- Vocabulaire riche, chaque phrase est intentionnelle
Toujours en français impeccable.`;

const NO_MARKDOWN = `RÈGLE ABSOLUE DE FORMATAGE: N'utilise JAMAIS de markdown dans ta réponse.
INTERDIT: **gras**, *italique*, ## titres, ### sous-titres, # h1, - listes à puces, * listes.
Utilise uniquement du texte brut. Pour les titres: écris-les en MAJUSCULES suivis de deux-points.
Pour les listes: numérotation simple (1. 2. 3.) ou tirets simples sans espacement excessif.`;

/** Supprime tous les marqueurs markdown d'une chaîne de texte */
function cleanText(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, "$1")   // **gras** → texte
    .replace(/\*([^*]+)\*/g, "$1")        // *italique* → texte
    .replace(/^#{1,6}\s+/gm, "")          // ## titres → supprimé
    .replace(/^>\s+/gm, "")               // > citations → supprimé
    .replace(/`{1,3}[^`]*`{1,3}/g, "")   // `code` → supprimé
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") // [lien](url) → texte
    .trim();
}

/** Extrait le premier objet JSON valide d'une chaîne */
function extractJson(raw: string): string {
  const clean = raw.replace(/```json\n?/g, "").replace(/```\n?/g, "").trim();
  // Try object first (most API responses return an object), then array
  const objMatch = clean.match(/\{[\s\S]*\}/);
  if (objMatch) return objMatch[0];
  const arrMatch = clean.match(/\[[\s\S]*\]/);
  return arrMatch ? arrMatch[0] : "{}";
}

/** Réponse JSON de l'IA → objet ; sortie mal formée → 502 lisible au lieu d'une erreur 500. */
function safeJson(raw: string) {
  try {
    return NextResponse.json(JSON.parse(extractJson(raw)));
  } catch {
    return NextResponse.json({ error: "Réponse de l'IA illisible, réessaie." }, { status: 502 });
  }
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return NextResponse.json({ error: "GROQ_API_KEY manquant" }, { status: 503 });
  const groq = createLlm(apiKey);

  const body = await req.json();
  const { action } = body;

  try {
    // ── PLAN ──────────────────────────────────────────────────────────────────
    if (action === "plan") {
      const { title, category, description, style, novelCharacters, novelTwists, novelUniverse, novelGenre } = body;
      const isPoem = category?.includes("Poési");
      const isNovel = isFictionCategory(category);
      const styleNote = style ? `Style d'écriture: ${style}.` : "";
      // Nombres choisis par l'auteur, ou tirés au hasard en « Auto » pour que deux livres ne se ressemblent pas.
      const asCount = (v: unknown, min: number, max: number) => {
        const n = Number(v);
        return Number.isInteger(n) && n >= min ? Math.min(n, max) : null;
      };
      const fictionPlan = !!isNovel;
      const structure = findStructure(body.structure, fictionPlan);
      const chapterTarget = asCount(body.chapterCount, 3, 40)
        ?? (isPoem ? pickBetween(8, 20) : fictionPlan ? pickBetween(7, 22) : pickBetween(6, 15));
      const partTarget = asCount(body.partCount, 1, 8)
        ?? (chapterTarget >= 9 && !isPoem ? pickBetween(1, 3) : 1);
      const twistTarget = asCount(body.twistCount, 0, 6) ?? pickBetween(1, 3);
      const partsRule = partTarget > 1
        ? `- Regroupe les chapitres en EXACTEMENT ${partTarget} parties (ou saisons) de tailles INÉGALES, chacune avec un titre et son propre mini-arc ; partOf indique la partie (1 à ${partTarget}) de chaque chapitre`
        : "- Pas de découpage en parties";
      const partsJson = partTarget > 1 ? `"parts": ["Titre partie 1", ...], "partOf": [1, 1, 2, ...],` : "";
      const varietyRule = "- Varie la longueur, le rythme et la nature des chapitres (scène forte, chapitre intime, chapitre court percutant, ellipse, changement de point de vue…) : aucun schéma répétitif d'un chapitre à l'autre";

      // Scénario / trame et thèmes fournis par l'auteur : le plan doit les suivre.
      const planScenario = typeof body.scenario === "string" ? body.scenario.trim().slice(0, 4000) : "";
      const planThemes = typeof body.themes === "string" ? body.themes.trim().slice(0, 600) : "";
      const scenarioBlock = [
        planScenario ? `SCÉNARIO / TRAME IMPOSÉE PAR L'AUTEUR (le plan doit la suivre fidèlement et dans l'ordre, sans la contredire ; découpe-la en chapitres et enrichis-la):\n${planScenario}` : "",
        planThemes ? `THÈMES À TRAITER (chacun doit être porté concrètement par au moins un chapitre): ${planThemes}` : "",
      ].filter(Boolean).join("\n\n");

      if (isNovel) {
        const charLines = ((novelCharacters || []) as {name:string;role:string;desc:string}[])
          .filter((c: {name:string;role:string;desc:string}) => c.name || c.desc)
          .map((c: {name:string;role:string;desc:string}) => `- ${c.role}${c.name ? ` (${c.name})` : ""}: ${c.desc || "à définir"}`)
          .join("\n");
        const twistsList = ((novelTwists || []) as string[]).filter((t: string) => t.trim());
        const twistsLine = twistsList.length > 0
          ? twistsList.map((t: string, i: number) => `Plot Twist ${i + 1}: ${t}`).join("\n")
          : "";

        const novelCompletion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: "Tu es un romancier expert (prix littéraire, best-seller international). Tu réponds UNIQUEMENT en JSON valide, sans markdown." },
            { role: "user", content: `Crée le plan complet de cette œuvre de fiction:\n\nTYPE D'ŒUVRE: ${category}${formatFor(category)?.guide ? ` — ${formatFor(category)?.guide}` : ""}\nTITRE: "${title}"\nGENRE: ${novelGenre || "Drame"}${genreGuide(novelGenre) ? ` — conventions: ${genreGuide(novelGenre)}` : ""}\nUNIVERS / LIEU / ÉPOQUE: ${novelUniverse || "contemporain"}\nTHÈME CENTRAL: ${description || "à définir"}${scenarioBlock ? `\n\n${scenarioBlock}` : ""}\n\nPERSONNAGES:\n${charLines || "À développer selon le genre"}\n\nPLOT TWISTS À PLACER:\n${twistsLine || (twistTarget === 0 ? "Aucun plot twist : la force du récit vient des personnages et de l'atmosphère" : `Invente ${twistTarget} plot twist(s) puissant(s) et de natures différentes, adaptés au genre`)}\n\nINSTRUCTIONS:\n- EXACTEMENT ${chapterTarget} chapitres\n- STRUCTURE NARRATIVE: ${structure.guide}\n${partsRule}\n${varietyRule}\n- Place les plot twists aux moments narrativement les plus forts — ÉVITE le milieu exact et l'avant-dernier chapitre (trop prévisibles). Choisis des positions inattendues qui maximisent l'impact
- Si les noms, prénoms ou genres des personnages ne sont pas fournis ou incomplets, invente-les intégralement (physique précis, psychologie profonde, secret caché, arc narratif complet) en parfaite cohérence avec le genre et l'univers du roman
- Si aucun plot twist n'est spécifié, crée un retournement narratif INATTENDU et PROFONDÉMENT ancré dans les thèmes et personnages — quelque chose que le lecteur n'aurait jamais anticipé mais qui paraît évident a posteriori. Le twist doit changer la lecture de tout ce qui précède.
- Indique dans la bible à quels chapitres tu as placé chaque plot twist et pourquoi ce choix\n- Titres de chapitres évocateurs, cinématographiques, jamais "Chapitre 1"\n- La bible doit inclure pour chaque personnage: nom complet, âge, physique, psychologie, secret, arc narratif\n- Réponds UNIQUEMENT avec ce JSON valide:\n{\n  "chapters": ["Titre ch.1", "Titre ch.2", ...],\n  "beats": ["Ch.1 — ce qui s'y passe concrètement en 2-3 phrases (scène, enjeu, révélation, fin du chapitre)", ...],\n  ${partsJson}\n  "bible": "BIBLE DES PERSONNAGES:\n\n[contenu complet]\n\nSTRUCTURE NARRATIVE:\n[résumé acte par acte]"\n}` },
          ],
          temperature: 0.85, max_tokens: 6000, response_format: { type: "json_object" },
        });
        const novelText = novelCompletion.choices[0].message.content?.trim() || "{}";
        const novelJsonStr = extractJson(novelText);
        try {
          return NextResponse.json(JSON.parse(novelJsonStr));
        } catch {
          return NextResponse.json({ chapters: ["Prologue", "L'éveil", "Les ombres", "Premier sang", "Le retournement", "Nuit profonde", "Alliances brisées", "La vérité surgit", "Effondrement", "Rédemption", "L'ultime choix", "Épilogue"], bible: "" });
        }
      }

      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un expert en création de livres à succès. Réponds uniquement en JSON valide, sans markdown." },
          { role: "user", content: isPoem
            ? `Crée un recueil de EXACTEMENT ${chapterTarget} poèmes de formes et de longueurs variées pour ce livre en français.\nTitre: "${title}" ${styleNote}\nRéponds UNIQUEMENT avec ce JSON: {"chapters": ["Titre poème 1", ...]}`
            : `Crée un plan de EXACTEMENT ${chapterTarget} chapitres percutants pour ce livre en français.
STRUCTURE DU LIVRE: ${structure.guide}
${partsRule}
${varietyRule}
Titre: "${title}" | Catégorie: ${category || "Non-fiction"} | Brief: ${description || ""}
${styleNote}
RÈGLES:
- Titres spécifiques et évocateurs (jamais "Introduction", "Conclusion" génériques, jamais "Chapitre 1")
- Chaque titre reflète exactement le contenu du chapitre
- Structure progressive et logique adaptée à la catégorie
- Business/Entrepreneuriat: chaque titre = une stratégie actionnable, résultats mesurables, cas concrets, ROI
- Développement personnel: transformation progressive, avant/après viscéral, prises de conscience, exercice pratique par chapitre
- Santé/Bien-être: protocoles accessibles, bénéfices prouvés, science vulgarisée, habitudes quotidiennes
- Spiritualité: profondeur existentielle, quête intérieure, symboles puissants, révélations progressives, méditations
- Finance/Investissement: chiffres concrets, étapes reproductibles, erreurs à éviter, stratégies claires
- Poésie: titres poétiques évocateurs, variété émotionnelle et thématique forte
- Enfant: aventures simples, leçons de vie implicites, personnages attachants
- Cuisine: chapitres = recettes ou techniques, progression du simple au complexe, variété des plats
- Technologie: titres concrets et actionnables, progression logique, cas d'usage pratiques
- Développement enfants: chapitres par compétence ou étape de développement, conseils parents concrets
- Si le brief décrit un roman ou personnages, adapte en conséquence
${scenarioBlock ? `${scenarioBlock}\n` : ""}${(body.categorySubStyles as string[] | undefined)?.length ? `- GENRE(S)/STYLE(S) CHOISI(S): "${(body.categorySubStyles as string[]).join(" + ")}" — adapte la structure et les titres de chapitres à ces conventions littéraires` : ""}\n${body.styleBrief ? `- BRIEF D'ÉCRITURE DE L'AUTEUR: ${body.styleBrief}` : ""}
${body.categoryFocus ? `- FOCUS DEMANDÉ: ${body.categoryFocus}` : ""}
Réponds UNIQUEMENT avec ce JSON (autant de beats que de chapitres): {"chapters": ["Titre 1", "Titre 2", ...], ${partsJson} "beats": ["Ce que le chapitre 1 doit couvrir en 2-3 phrases : idée clé, exemple ou histoire, exercice ou action", ...]}` },
        ],
        temperature: 0.8, max_tokens: Math.max(3000, chapterTarget * 220), response_format: { type: "json_object" },
      });
      const text = completion.choices[0].message.content?.trim() || "{}";
      try {
        return NextResponse.json(JSON.parse(extractJson(text)));
      } catch {
        return NextResponse.json({ error: "Plan illisible renvoyé par l'IA, réessaie.", ...(process.env.NODE_ENV !== "production" && { raw: text.slice(0, 1500) }) }, { status: 502 });
      }
    }


    // ── CHAPTER ───────────────────────────────────────────────────────────────
    if (action === "chapter") {
      const { title, chapterTitle, chapterIndex, totalChapters, category, style } = body;
      const { description: chDesc, themes: chThemes, savedStyleDescription: chSavedStyle, categoryFocus, categorySubStyles: rawSubStyles, styleBrief } = body;
      const categorySubStyleArr: string[] = Array.isArray(rawSubStyles) ? rawSubStyles : (rawSubStyles ? [rawSubStyles] : []);
      const categorySubStyle = categorySubStyleArr.join(" + ");
      const isNovel = isFictionCategory(category);

      // Mémoire du livre : ce qui s'est passé avant, pour la cohérence entre chapitres.
      const { storySoFar, previousEnding, styleExcerpts, beat, scenario, part, previousOpenings, avoidOpenings } = body;
      const asWords = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 30).map(x => `« ${x.slice(0, 40)}… »`).join(", ") : "");
      const chStructure = findStructure(body.structure, !!isNovel);
      const continuityBlock = [
        body.structure && body.structure !== "auto"
          ? `STRUCTURE DU LIVRE: ${chStructure.label} — ${chStructure.guide}\nPHASE ACTUELLE: ${phaseAt(chStructure, Number(chapterIndex) || 1, Number(totalChapters) || 1)}` : "",
        typeof part === "string" && part.trim() ? `PARTIE / SAISON EN COURS: ${part.slice(0, 120)}` : "",
        asWords(previousOpenings) ? `OUVERTURES DES CHAPITRES PRÉCÉDENTS (n'ouvre PAS ce chapitre de la même façon, ni avec les mêmes mots): ${asWords(previousOpenings)}` : "",
        asWords(avoidOpenings) ? `ATTENTION — DÉBUTS DE PARAGRAPHE TROP RÉPÉTÉS DANS TA VERSION PRÉCÉDENTE, À NE PLUS UTILISER EN TÊTE DE PARAGRAPHE: ${asWords(avoidOpenings)}` : "",
        typeof beat === "string" && beat.trim()
          ? `FEUILLE DE ROUTE DE CE CHAPITRE (ce qui doit s'y passer ou y être traité — à suivre fidèlement):\n${beat.slice(0, 800)}` : "",
        typeof scenario === "string" && scenario.trim()
          ? `SCÉNARIO GLOBAL DU LIVRE (repère pour la cohérence ; ne raconte ici que la partie de ce chapitre):\n${scenario.slice(0, 2500)}` : "",
        typeof storySoFar === "string" && storySoFar.trim()
          ? `CE QUI S'EST PASSÉ DANS LES CHAPITRES PRÉCÉDENTS (rester strictement cohérent — noms, faits, chronologie ; ne pas répéter ce qui a déjà été dit):\n${storySoFar.slice(-3000)}` : "",
        typeof previousEnding === "string" && previousEnding.trim()
          ? `FIN EXACTE DU CHAPITRE PRÉCÉDENT (enchaîner naturellement à partir d'ici):\n« ${previousEnding.slice(-1200)} »` : "",
      ].filter(Boolean).join("\n\n");
      const excerpts = Array.isArray(styleExcerpts)
        ? (styleExcerpts as unknown[]).filter((e): e is string => typeof e === "string" && e.trim().length > 0).slice(0, 4).map(e => e.slice(0, 900))
        : [];
      const styleBlock = excerpts.length
        ? `EXTRAITS DE RÉFÉRENCE DU STYLE À IMITER (reproduis le rythme des phrases, la syntaxe, le registre, la ponctuation et la façon de traiter dialogues et descriptions — ne recopie JAMAIS ces phrases, ces noms ni ces scènes):\n${excerpts.map((e, i) => `[Extrait ${i + 1}]\n${e}`).join("\n\n")}`
        : "";


      if (isNovel) {
        const { novelBible, novelGenre, novelTwists: chNovelTwists, description } = body;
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
          temperature: 0.9, max_tokens: 3500,
        });
        return NextResponse.json({ content: cleanText(completion.choices[0].message.content || "") });
      }


      const isPoem = category?.includes("Poési");
      const isKids = category?.includes("enfant");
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
        return NextResponse.json({ content: cleanText(completion.choices[0].message.content || "") });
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
        return NextResponse.json({ content: cleanText(completion.choices[0].message.content || "") });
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
        return NextResponse.json({ content: cleanText(completion.choices[0].message.content || "") });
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
      const subStyle = categorySubStyle || "";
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
            { role: "user", content: fusedInstruction + (themeContext ? `\n\n${themeContext}` : "") + (categoryFocus ? `\n\nFOCUS: ${categoryFocus}` : "") + noMarkdownReminder },
          ],
          temperature: 0.88, max_tokens: 2800,
        });
        return NextResponse.json({ content: cleanText(subStyleCompletion.choices[0].message.content || "") });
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
      const chapterPrompt = basePrompt + (themeContext ? `\n\n${themeContext}` : "") + categoryGuide + noMarkdownReminder;

      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: SYSTEM_AUTHOR },
          { role: "user", content: chapterPrompt },
        ],
        temperature: 0.88, max_tokens: 2048,
      });
      return NextResponse.json({ content: cleanText(completion.choices[0].message.content || "") });
    }

    // ── REGENERATE SINGLE CHAPTER ─────────────────────────────────────────────
    if (action === "regenerate") {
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
          temperature: 0.9, max_tokens: 3500,
        });
        return NextResponse.json({ content: cleanText(completion.choices[0].message.content || "") });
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
        temperature: 0.88, max_tokens: 2800,
      });
      return NextResponse.json({ content: cleanText(completion.choices[0].message.content || "") });
    }


    // ── IMPROVE ───────────────────────────────────────────────────────────────
    if (action === "improve") {
      const { text } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un éditeur littéraire professionnel. Améliore le texte: fluidité, impact, vocabulaire, rythme. Garde le sens et la longueur approximative. Supprime tous les astérisques, tirets de liste et marqueurs markdown. Retourne UNIQUEMENT le texte amélioré en prose continue." },
          { role: "user", content: text },
        ],
        temperature: 0.6, max_tokens: 4096,
      });
      return NextResponse.json({ improved: completion.choices[0].message.content || text });
    }

    // ── DESCRIPTION ───────────────────────────────────────────────────────────
    if (action === "description") {
      const { title, category, chaptersPreview } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un expert en marketing éditorial. Tu écris des descriptions qui font exploser les ventes." },
          { role: "user", content: `3 descriptions pour: "${title}" (${category || "Non-fiction"})
Chapitres: ${chaptersPreview || ""}

--- COURTE ---
[50 mots max — résultats de recherche]

--- MEDIUM ---
[120 mots — page produit principale]

--- LONGUE ---
[250 mots — accroche émotionnelle + promesse + contenu + appel à l'action]` },
        ],
        temperature: 0.8, max_tokens: 2048,
      });
      return NextResponse.json({ description: completion.choices[0].message.content || "" });
    }

    // ── QUOTES EXTRACTOR ──────────────────────────────────────────────────────
    if (action === "quotes") {
      const { title, content } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en extraction de citations percutantes pour les réseaux sociaux." },
          { role: "user", content: `Extrait les 10 meilleures citations/phrases du livre "${title}".
Critères: courtes (max 2 lignes), percutantes, partageables sur Instagram/Facebook.
Format: une citation par ligne, précédée d'un numéro. Pas de guillemets superflus.

Contenu du livre:
${content.substring(0, 6000)}` },
        ],
        temperature: 0.5, max_tokens: 1024,
      });
      return NextResponse.json({ quotes: completion.choices[0].message.content || "" });
    }

    // ── SOCIAL MEDIA POSTS ────────────────────────────────────────────────────
    if (action === "social") {
      const { title, description, category, platform, tone } = body;
      const prompts: Record<string, string> = {
        instagram: `Crée 3 posts Instagram pour le livre "${title}" (${category}).
Description: ${description}
Chaque post: accroche forte + contenu engageant + appel à l'action + 15-20 hashtags pertinents.
Ton: ${tone || "inspirant"}. Emojis inclus. Sépare chaque post par ---`,
        facebook: `Crée 3 posts Facebook longs (300-500 mots) pour promouvoir le livre "${title}".
Description: ${description}
Style: storytelling + valeur ajoutée + curiosité + appel à acheter. Ton: ${tone || "authentique"}.
Sépare chaque post par ---`,
        twitter: `Crée un thread Twitter de 10 tweets sur le thème du livre "${title}".
Description: ${description}
Tweet 1: accroche virale. Tweets 2-9: conseils/idées de valeur. Tweet 10: CTA.
Numéroter 1/ 2/ etc. Ton: ${tone || "direct et percutant"}.`,
        tiktok: `Crée 5 scripts courts TikTok/Reels (30-45 secondes) pour le livre "${title}".
Chaque script: accroche choc (3 sec) + développement rapide + CTA final.
Format: ACCROCHE: ... | CONTENU: ... | CTA: ...
Ton: ${tone || "dynamique et authentique"}.`,
        linkedin: `Crée 2 posts LinkedIn professionnels pour le livre "${title}" (${category}).
Description: ${description}
Style: expertise + insights + valeur business + networking. 400-600 mots. Ton: ${tone || "professionnel"}.
Sépare par ---`,
      };
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un expert en marketing digital et copywriting pour les réseaux sociaux. Tu crées du contenu viral en français." },
          { role: "user", content: prompts[platform] || prompts.instagram },
        ],
        temperature: 0.85, max_tokens: 3000,
      });
      return NextResponse.json({ posts: completion.choices[0].message.content || "" });
    }

    // ── EMAIL MARKETING ────────────────────────────────────────────────────────
    if (action === "email") {
      const { title, description, type, authorName } = body;
      const types: Record<string, string> = {
        launch: `Écris un email de lancement pour le livre "${title}" signé par ${authorName || "l'auteur"}.
Description: ${description}
Structure: objet accrocheur + histoire personnelle + valeur du livre + offre spéciale lancement + CTA urgent.
Longueur: 400-600 mots. Format: OBJET: [objet] | [corps de l'email]`,
        followup: `Écris une séquence de 5 emails de suivi pour vendre "${title}".
Email 1 (J+0): bienvenue + cadeau (chapitre gratuit)
Email 2 (J+2): valeur + conseil du livre
Email 3 (J+4): témoignage/résultat + offre
Email 4 (J+6): lever une objection + garantie
Email 5 (J+8): dernière chance + urgence
Chaque email: OBJET: + CORPS: (200-300 mots). Sépare par ---`,
        review: `Écris un email pour demander un avis/témoignage sur le livre "${title}" à un lecteur.
Ton: chaleureux, non intrusif, reconnaissant. 150-200 mots.
Format: OBJET: [objet] | [corps]`,
        podcast: `Écris un email de pitch pour devenir invité dans un podcast en parlant du livre "${title}".
Description: ${description}
Ton: professionnel, confiant, valeur pour l'audience. 200-250 mots.
Format: OBJET: [objet] | [corps]`,
      };
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un expert en email marketing et copywriting. Tu crées des emails qui convertissent en français." },
          { role: "user", content: types[type] || types.launch },
        ],
        temperature: 0.8, max_tokens: 3000,
      });
      return NextResponse.json({ email: completion.choices[0].message.content || "" });
    }

    // ── SEO KEYWORDS ──────────────────────────────────────────────────────────
    if (action === "seo") {
      const { title, category, description } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un expert en SEO pour Amazon KDP et Kobo. Tu connais les algorithmes de recherche des librairies en ligne." },
          { role: "user", content: `Optimisation SEO pour le livre: "${title}" (${category}).
Description: ${description || ""}

Fournis:
1. 7 MOTS-CLÉS AMAZON (un par ligne, du plus au moins important — max 50 caractères chacun)
2. 2 CATÉGORIES AMAZON recommandées (chemin complet)
3. TITRE OPTIMISÉ (avec sous-titre SEO si pertinent)
4. 5 MOTS-CLÉS KOBO
5. SCORE DE COMPÉTITION estimé (1-10) avec explication` },
        ],
        temperature: 0.5, max_tokens: 1024,
      });
      return NextResponse.json({ seo: completion.choices[0].message.content || "" });
    }

    // ── AUTHOR BIO ────────────────────────────────────────────────────────────
    if (action === "bio") {
      const { authorName, expertise, books } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu écris des biographies d'auteurs professionnelles et engageantes en français." },
          { role: "user", content: `Écris 3 biographies pour l'auteur: ${authorName}
Expertise/domaine: ${expertise || "auteur indépendant"}
Livres: ${books || "auteur"}

--- COURTE (50 mots) --- pour Amazon KDP
--- MEDIUM (120 mots) --- pour les plateformes
--- LONGUE (250 mots) --- pour le site web et presse` },
        ],
        temperature: 0.75, max_tokens: 1500,
      });
      return NextResponse.json({ bio: completion.choices[0].message.content || "" });
    }

    // ── FAQ GENERATOR ─────────────────────────────────────────────────────────
    if (action === "faq") {
      const { title, category, description } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en création de contenu FAQ pour les livres et la vente en ligne." },
          { role: "user", content: `Génère une FAQ de 10 questions-réponses pour le livre "${title}" (${category}).
Description: ${description || ""}
Questions que se posent les acheteurs potentiels. Réponses: 2-4 phrases, rassurantes et vendeuses.
Format: **Q: [question]** | R: [réponse]` },
        ],
        temperature: 0.7, max_tokens: 2000,
      });
      return NextResponse.json({ faq: completion.choices[0].message.content || "" });
    }

    // ── READING ANALYSIS ──────────────────────────────────────────────────────
    if (action === "analyze") {
      const { content, title } = body;
      const wordCount = content.split(/\s+/).length;
      const readingMinutes = Math.round(wordCount / 200);
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en analyse littéraire et éditoriale." },
          { role: "user", content: `Analyse ce livre "${title}" sur les critères suivants:
1. NIVEAU DE LECTURE (Débutant/Intermédiaire/Expert)
2. TON DOMINANT (liste 3 adjectifs)
3. POINTS FORTS (3 points)
4. AXES D'AMÉLIORATION (3 suggestions)
5. SCORE COMMERCIAL /10 avec justification
6. PUBLIC CIBLE idéal (2-3 phrases)

Extrait du livre (premiers 2000 mots):
${content.substring(0, 2000)}` },
        ],
        temperature: 0.5, max_tokens: 1000,
      });
      return NextResponse.json({
        analysis: completion.choices[0].message.content || "",
        wordCount,
        readingMinutes,
        pages: Math.round(wordCount / 250),
      });
    }

    // ── CONTENT CALENDAR ──────────────────────────────────────────────────────
    if (action === "calendar") {
      const { title, launchDate, platforms } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en stratégie de lancement de livres et marketing de contenu." },
          { role: "user", content: `Crée un calendrier de contenu 30 jours pour le lancement du livre "${title}".
Date de lancement: ${launchDate || "dans 2 semaines"}
Plateformes: ${platforms || "Instagram, Facebook, TikTok"}

J-14 au J0: pré-lancement (teasing, extraits, coulisses)
J0: lancement (annonces, posts de lancement)
J+1 à J+14: post-lancement (témoignages, FAQ, contenus de valeur)

Format tableau: JOUR | PLATEFORME | TYPE DE CONTENU | IDÉE PRINCIPALE` },
        ],
        temperature: 0.7, max_tokens: 2000,
      });
      return NextResponse.json({ calendar: cleanText(completion.choices[0].message.content || "") });
    }

    // ── NICHE RESEARCH ────────────────────────────────────────────────────────
    if (action === "niche") {
      const { niche, category } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en analyse de marché éditorial numérique et en publishing indépendant." },
          { role: "user", content: `Analyse le potentiel commercial de cette niche pour l'édition numérique:
Niche: "${niche}" | Catégorie: ${category || "Non-fiction"}

Analyse:
1. TAILLE DU MARCHÉ (estimation)
2. NIVEAU DE COMPÉTITION (Faible/Moyen/Fort + explication)
3. ACHETEURS TYPES (2-3 profils détaillés)
4. PRIX OPTIMAL recommandé
5. 5 ANGLES D'ATTAQUE originaux pour se démarquer
6. 3 TITRES ACCROCHEURS suggérés
7. POTENTIEL REVENU estimé (1ère année)
8. SCORE OPPORTUNITÉ /10` },
        ],
        temperature: 0.7, max_tokens: 1500,
      });
      return NextResponse.json({ niche: completion.choices[0].message.content || "" });
    }

    // ── SERIES PLANNER ────────────────────────────────────────────────────────
    if (action === "series") {
      const { title, category, nbBooks } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en création de séries de livres et en stratégie éditoriale." },
          { role: "user", content: `Crée un plan de série de ${nbBooks || 3} livres autour du thème: "${title}" (${category || "Non-fiction"}).

Pour chaque tome:
- TITRE accrocheur
- SOUS-TITRE
- THÈME CENTRAL
- 5 CHAPITRES CLÉS
- LIEN avec les autres tomes
- ORDRE DE LECTURE recommandé

La série doit créer une progression logique et donner envie de lire le suivant.` },
        ],
        temperature: 0.8, max_tokens: 2000,
      });
      return NextResponse.json({ series: completion.choices[0].message.content || "" });
    }

    // ── CHAPTER SUMMARY ───────────────────────────────────────────────────────
    if (action === "summary") {
      const { chapterTitle, content } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu résumes des chapitres de livres en 3-4 phrases claires et percutantes." },
          { role: "user", content: `Résume ce chapitre "${chapterTitle}" en 3-4 phrases clés. Points essentiels à retenir:\n\n${content.substring(0, 3000)}` },
        ],
        temperature: 0.4, max_tokens: 300,
      });
      return NextResponse.json({ summary: completion.choices[0].message.content || "" });
    }

    // ── PODCAST EPISODE (plan + script lisible) ──────────────────────────────
    if (action === "podcast") {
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
    }


    // ── CONTINUE WRITING ─────────────────────────────────────────────────────
    if (action === "continue") {
      const { bookTitle, chapterTitle, existingContent, instruction, style, language } = body;
      const langNote = language && language !== "Français" ? `Écris en ${language}.` : "";
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: SYSTEM_AUTHOR },
          { role: "user", content: `Continue ce chapitre "${chapterTitle}" du livre "${bookTitle}".
${langNote}
Instruction: ${instruction || "Continue naturellement dans le même style et ton."}
Style: ${style || "Motivant"}

Texte existant (continue directement après):
${existingContent}

Écris 200 à 400 mots supplémentaires qui s'enchaînent parfaitement. Aucun astérisque, aucun tiret, prose continue.` },
        ],
        temperature: 0.85, max_tokens: 1024,
      });
      return NextResponse.json({ continuation: completion.choices[0].message.content || "" });
    }

    // ── AI DIALOGUE / PARAGRAPH REFINEMENT ───────────────────────────────────
    if (action === "dialogue") {
      const { bookTitle, paragraph, instruction } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un éditeur littéraire expert. Tu reformules, améliores ou réécris des paragraphes précis selon les instructions de l'auteur. Tu retournes UNIQUEMENT le nouveau texte, sans explication." },
          { role: "user", content: `Livre: "${bookTitle}"
Instruction: ${instruction}

Paragraphe à modifier:
${paragraph}

Retourne uniquement le paragraphe réécrit, sans commentaire ni explication.` },
        ],
        temperature: 0.8, max_tokens: 1024,
      });
      return NextResponse.json({ result: cleanText(completion.choices[0].message.content || "") });
    }

    // ── BOOKTOK SCRIPT ────────────────────────────────────────────────────────
    if (action === "booktok") {
      const { bookTitle, category, description, angle } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en création de contenu viral TikTok/Reels pour les livres (BookTok). Tu crées des scripts courts, dynamiques et qui donnent envie de lire." },
          { role: "user", content: `Crée 3 scripts BookTok de 30-45 secondes pour le livre "${bookTitle}" (${category || ""}).
Description: ${description || ""}
Angle privilégié: ${angle || "curiosité + valeur + shock value"}

Pour chaque script:
TITRE DU SCRIPT: [titre]
DURÉE: [X secondes]
ACCROCHE (0-3s): [phrase choc, question, stat ou révélation]
DÉVELOPPEMENT (3-25s): [contenu parlé, dynamique, avec sous-titres suggérés]
RÉVÉLATION/CLIMAX (25-35s): [la punchline ou la valeur clé]
CTA (35-45s): [appel à l'action naturel]
TEXTE À L'ÉCRAN: [bullets à afficher]
HASHTAGS: [10 hashtags]
---` },
        ],
        temperature: 0.9, max_tokens: 2000,
      });
      return NextResponse.json({ booktok: cleanText(completion.choices[0].message.content || "") });
    }

    // ── NEWSLETTER CHAPTER DRAFT ──────────────────────────────────────────────
    if (action === "newsletter") {
      const { bookTitle, chapterTitle, chapterContent, authorName, subscriberCount } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu écris des newsletters d'auteurs qui créent de l'anticipation et fidélisent les lecteurs." },
          { role: "user", content: `Écris une newsletter d'auteur pour annoncer le chapitre "${chapterTitle}" du livre "${bookTitle}".
Auteur: ${authorName || "l'auteur"}
Abonnés: ${subscriberCount || "tes lecteurs"}

Extrait du chapitre:
${(chapterContent || "").substring(0, 1000)}

Structure:
OBJET DE L'EMAIL: [objet qui donne envie d'ouvrir]
PRÉ-HEADER: [texte de prévisualisation]

[Corps — 300-400 mots]
- Accroche personnelle et sincère (coulisses de l'écriture)
- Extrait exclusif du chapitre (150 mots max)
- Ce que le lecteur va découvrir dans ce chapitre
- Tease du prochain chapitre
- Signature personnelle de l'auteur` },
        ],
        temperature: 0.82, max_tokens: 1500,
      });
      return NextResponse.json({ newsletter: cleanText(completion.choices[0].message.content || "") });
    }

    // ── CONSISTENCY CHECK ─────────────────────────────────────────────────────
    if (action === "consistency") {
      const { bookTitle, chapters } = body;
      const chapterSummaries = (chapters as { title: string; content: string }[])
        .map((c, i) => `Ch.${i + 1} "${c.title}": ${c.content.substring(0, 300)}`)
        .join("\n\n");
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un éditeur professionnel spécialisé dans la cohérence et la continuité des manuscrits." },
          { role: "user", content: `Vérifie la cohérence globale du livre "${bookTitle}".

Résumés de chapitres:
${chapterSummaries}

Analyse et identifie:
1. INCOHÉRENCES DÉTECTÉES (contradictions, répétitions de concepts, changements de ton)
2. PROGRESSION NARRATIVE (est-ce que les chapitres s'enchaînent logiquement ?)
3. TON ET STYLE (est-il cohérent tout au long du livre ?)
4. CONCEPTS RÉPÉTÉS (idées qui reviennent trop souvent)
5. CHAPITRES FAIBLES (ceux qui semblent hors-sujet ou sous-développés)
6. SUGGESTIONS D'AMÉLIORATION (3-5 recommandations concrètes)
7. SCORE DE COHÉRENCE /10` },
        ],
        temperature: 0.5, max_tokens: 1500,
      });
      return NextResponse.json({ consistency: cleanText(completion.choices[0].message.content || "") });
    }

    // ── DUPLICATE DETECTOR ────────────────────────────────────────────────────
    if (action === "duplicates") {
      const { bookTitle, content } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un éditeur qui détecte les répétitions et redondances dans les manuscrits." },
          { role: "user", content: `Analyse ce texte du livre "${bookTitle}" pour identifier:
1. MOTS/EXPRESSIONS SURUTILISÉS (avec fréquence estimée et alternatives suggérées)
2. IDÉES RÉPÉTÉES (concepts exprimés plusieurs fois identiquement)
3. STRUCTURES DE PHRASES REDONDANTES (patterns qui reviennent)
4. SCORE DE VARIÉTÉ LEXICALE /10
5. TOP 5 SUGGESTIONS pour enrichir le vocabulaire

Texte (premiers 4000 mots):
${(content || "").substring(0, 4000)}` },
        ],
        temperature: 0.4, max_tokens: 1200,
      });
      return NextResponse.json({ duplicates: cleanText(completion.choices[0].message.content || "") });
    }

    // ── REVIEW REQUEST DM ─────────────────────────────────────────────────────
    if (action === "review_request") {
      const { bookTitle, authorName, platform } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu écris des messages de demande d'avis chaleureux et non intrusifs pour les auteurs indépendants." },
          { role: "user", content: `Crée 3 variantes de messages de demande d'avis pour le livre "${bookTitle}" de ${authorName || "l'auteur"}.
Plateforme cible: ${platform || "Amazon / Kobo / tous"}

Variante 1: Message court (DM Instagram/Facebook — 50 mots)
Variante 2: Email personnel (150 mots)
Variante 3: Message post-achat automatique (100 mots)

Chaque message doit être:
- Chaleureux et sincère, pas spam
- Reconnaissant envers le lecteur
- Précis sur COMMENT et OÙ laisser un avis
- Avec une touche personnelle
Sépare par ---` },
        ],
        temperature: 0.75, max_tokens: 1200,
      });
      return NextResponse.json({ messages: completion.choices[0].message.content || "" });
    }

    // ── PROMO CALENDAR (30 days) ──────────────────────────────────────────────
    if (action === "promo_calendar") {
      const { bookTitle, launchDate, authorName, platforms } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en stratégie de lancement de livres numériques et en marketing de contenu." },
          { role: "user", content: `Crée un calendrier de promotion 30 jours détaillé pour "${bookTitle}" de ${authorName || "l'auteur"}.
Date de lancement: ${launchDate || "J+14"}
Plateformes: ${platforms || "Instagram, Facebook, TikTok"}

Phases:
- J-14 à J-1: Pré-lancement (teasing, extraits, behind-the-scenes)
- J0: Lancement officiel
- J+1 à J+7: Momentum post-lancement
- J+8 à J+14: Maintien + témoignages
- J+15 à J+30: Stratégie long terme

Pour chaque jour fournis:
JOUR | DATE | PLATEFORME | TYPE | IDÉE DE CONTENU | HOOK/ACCROCHE
Format tableau, 30 lignes.` },
        ],
        temperature: 0.75, max_tokens: 3000,
      });
      return NextResponse.json({ calendar: cleanText(completion.choices[0].message.content || "") });
    }

    // ── AUTO CHECKLIST VERIFICATION ──────────────────────────────────────────
    if (action === "checklist_auto") {
      const { bookTitle, category, chaptersContent, items } = body;
      const text = (chaptersContent as string).substring(0, 8000);
      const itemList = (items as { id: string; label: string; desc: string }[])
        .map(i => `${i.id}: ${i.label} — ${i.desc}`).join("\n");
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un éditeur professionnel qui vérifie la qualité des livres numériques. Tu analyses le contenu et renvoies UNIQUEMENT un JSON valide, sans markdown." },
          { role: "user", content: `Analyse ce livre et vérifie chaque point de la checklist.

LIVRE: "${bookTitle}" (${category})
CONTENU (extrait):
${text}

POINTS À VÉRIFIER:
${itemList}

Pour chaque point, dis si c'est PASS ou FAIL avec une note courte (max 80 chars) expliquant POURQUOI.
Si FAIL, dis comment corriger en 1 phrase courte.

Réponds UNIQUEMENT avec ce JSON:
{
  "results": [
    { "id": "c1", "pass": true, "note": "raison courte" },
    { "id": "c2", "pass": false, "note": "problème détecté", "fix": "comment corriger" }
  ]
}` },
        ],
        temperature: 0.3, max_tokens: 2000, response_format: { type: "json_object" },
      });
      const raw = completion.choices[0].message.content?.trim() || "{}";
      const clean = raw.replace(/```json\n?|\n?```/g, "").trim();
      return safeJson(clean);
    }

    // ── GENRE COMPLIANCE CHECK ────────────────────────────────────────────────
    if (action === "genre_check") {
      const { bookTitle, category, chaptersContent } = body;
      const text = (chaptersContent as string).substring(0, 8000);
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un éditeur expert en conformité de livres par genre. Tu analyses si un livre contient tous les éléments attendus de son genre. Tu réponds UNIQUEMENT en JSON valide sans markdown." },
          { role: "user", content: `Analyse si ce livre correspond bien à son genre et contient tous les éléments attendus.

LIVRE: "${bookTitle}"
GENRE/CATÉGORIE: ${category}
CONTENU (extrait):
${text}

Identifie les éléments OBLIGATOIRES et RECOMMANDÉS pour ce genre.
Pour chaque élément, dis s'il est PRÉSENT ou ABSENT dans le livre.
Si absent, dis COMMENT l'ajouter concrètement.

Réponds UNIQUEMENT avec ce JSON:
{
  "genre": "${category}",
  "score": 75,
  "verdict": "Bon livre mais manque d'exercices pratiques",
  "elements": [
    {
      "name": "Nom de l'élément",
      "importance": "obligatoire",
      "present": true,
      "note": "Bien présent dans les chapitres 2 et 4",
      "fix": null
    },
    {
      "name": "Exercices pratiques",
      "importance": "obligatoire",
      "present": false,
      "note": "Aucun exercice ou activité pour le lecteur",
      "fix": "Ajoute 1-2 exercices à la fin de chaque chapitre: questions de réflexion, mise en action concrète, journal de bord"
    }
  ]
}` },
        ],
        temperature: 0.3, max_tokens: 3000, response_format: { type: "json_object" },
      });
      const raw = completion.choices[0].message.content?.trim() || "{}";
      const clean = raw.replace(/```json\n?|\n?```/g, "").trim();
      return safeJson(clean);
    }

    // ── LANDING PAGE COPY ─────────────────────────────────────────────────────
    if (action === "landing") {
      const { bookTitle, authorName, description, category, price } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en copywriting de pages de vente pour livres numériques." },
          { role: "user", content: `Écris le contenu complet d'une page de vente pour le livre "${bookTitle}" par ${authorName || "l'auteur"}.
Catégorie: ${category || "Non-fiction"}
Description: ${description || ""}
Prix: ${price || "9,99€"}

Structure:
TITRE PRINCIPAL (H1): [accroche puissante]
SOUS-TITRE: [promesse de résultat]
HERO TEXT: [2-3 phrases d'impact]
PROBLÈME: [douleur du lecteur, 100 mots]
PROMESSE: [ce que le livre va changer, 100 mots]
CE QUE TU VAS APPRENDRE: [6-8 bullet points]
POUR QUI: [profil idéal du lecteur, 80 mots]
À PROPOS DE L'AUTEUR: [bio courte, 80 mots]
TÉMOIGNAGES: [3 avis fictifs réalistes à remplacer]
PRIX + CTA: [argument de valeur + bouton d'achat]
FAQ: [5 questions/réponses courtes]
GARANTIE: [texte de garantie 30 jours]` },
        ],
        temperature: 0.82, max_tokens: 3000,
      });
      return NextResponse.json({ landing: completion.choices[0].message.content || "" });
    }

    // ── BUNDLE DESCRIPTION ────────────────────────────────────────────────────
    if (action === "bundle_desc") {
      const { books, bundleTitle } = body;
      const bookList = (books as string[]).join(", ");
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu crées des descriptions percutantes pour des bundles de livres numériques." },
          { role: "user", content: `Crée une description de vente pour ce bundle: "${bundleTitle}"
Livres inclus: ${bookList}

Fournis:
TITRE DU BUNDLE: [titre vendeur]
SOUS-TITRE: [promesse + valeur]
DESCRIPTION COURTE (100 mots): pour les places de marché
DESCRIPTION LONGUE (300 mots): page de vente complète
CE QUI EST INCLUS: [liste des livres avec 1 phrase chacun]
VALEUR TOTALE: [argument de prix]
POUR QUI: [profil lecteur idéal]` },
        ],
        temperature: 0.8, max_tokens: 1500,
      });
      return NextResponse.json({ description: completion.choices[0].message.content || "" });
    }

    // ── GHOST BOOK (single chapter, called per chapter) ───────────────────────
    if (action === "ghost_book") {
      const { title, category, description, style, chapterTitle, chapterIndex, totalChapters } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: SYSTEM_AUTHOR },
          { role: "user", content: `Écris le chapitre ${chapterIndex + 1}/${totalChapters} intitulé "${chapterTitle}" du livre "${title}" (${category || "Non-fiction"}).
Description du livre: ${description || ""}
Style: ${style || "Motivant et direct"}
Objectif: 400-600 mots. Prose continue, pas d'astérisques ni de tirets.` },
        ],
        temperature: 0.85, max_tokens: 1200,
      });
      return NextResponse.json({ content: cleanText(completion.choices[0].message.content || "") });
    }

    // ── TONE CLONE ────────────────────────────────────────────────────────────
    if (action === "tone_clone") {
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
    }

    // ── EMOTIONAL ARC ANALYZER ────────────────────────────────────────────────
    if (action === "emotional_arc") {
      const { bookTitle, chapters } = body;
      const chapterList = (chapters as { title: string; content: string }[])
        .map((c, i) => `CH${i + 1}: "${c.title}" — ${(c.content || "").substring(0, 250)}`).join('\n');

      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          {
            role: "system",
            content: "Tu es analyste litteraire expert en psychologie du lecteur, en dramaturgie et en structure narrative. Tu reponds UNIQUEMENT en JSON valide, sans texte autour.",
          },
          {
            role: "user",
            content: `Analyse complete de l'arc emotionnel du livre "${bookTitle}".

Chapitres:
${chapterList}

Reponds UNIQUEMENT avec ce JSON (complet, valide):
{
  "arcs": [
    {
      "chapter": 1,
      "title": "titre du chapitre",
      "intensity": 65,
      "emotion": "espoir",
      "subEmotion": "melancolie",
      "note": "une phrase sur ce qui se passe emotionnellement",
      "isKeyMoment": false,
      "keyMomentType": null
    }
  ],
  "globalNote": "analyse globale du livre en 2-3 phrases",
  "pattern": {
    "name": "ex: Voyage du Heros / Tragedie / Crescendo / Montagne Russe / En U / Chute Libre / Renaissance",
    "description": "2-3 phrases expliquant pourquoi ce pattern s'applique a ce livre",
    "coherenceScore": 78,
    "comparison": "ex: Proche de L'Alchimiste / Rappelle La Metamorphose / Structure similaire a Toni Morrison"
  },
  "dynamism": {
    "score": 72,
    "label": "ex: Tres dynamique / Dynamique / Moyen / Monotone",
    "weakChapters": [2, 5],
    "overloadedChapters": [8],
    "recommendations": [
      { "chapter": 2, "issue": "ex: Trop plat, pas de variation d'intensite", "suggestion": "suggestion concrete en 1-2 phrases" }
    ]
  },
  "turningPoints": [
    {
      "chapter": 3,
      "fromEmotion": "colere",
      "toEmotion": "espoir",
      "type": "climax",
      "description": "description de la bascule et son impact narratif"
    }
  ]
}

Regles:
- intensity entre 0 et 100
- emotion parmi: espoir, joie, surprise, peur, colere, tristesse, serenite, tension, mystere, revelation, amour, honte, deuil, extase, angoisse
- subEmotion: une 2eme emotion differente de emotion principale
- isKeyMoment: true si c'est un climax, nadir, revelation ou retournement majeur
- keyMomentType: "climax" | "nadir" | "revelation" | "twist" | null
- turningPoints: les 2-4 moments de bascule emotionnelle les plus importants
- coherenceScore et dynamism.score entre 0 et 100`,
          },
        ],
        temperature: 0.45,
        max_tokens: 3500, response_format: { type: "json_object" },
      });
      const raw = completion.choices[0].message.content?.trim() || "{}";
      try {
        const jsonStr = extractJson(raw);
        return NextResponse.json(JSON.parse(jsonStr));
      } catch {
        return NextResponse.json({ _error: "parse_failed" }, { status: 422 });
      }
    }


    // ── PRICE OPTIMIZER ───────────────────────────────────────────────────────
    if (action === "price_optimizer") {
      const { bookTitle, category, pages, targetMarket } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en stratégie de pricing pour l'édition numérique indépendante." },
          { role: "user", content: `Prix optimal pour: "${bookTitle}" | Catégorie: ${category} | Pages: ${pages || "?"} | Marché: ${targetMarket || "francophone"}

1. PRIX RECOMMANDÉ + PRIX PSYCHOLOGIQUE optimal
2. ANALYSE CONCURRENCE dans cette catégorie
3. STRATÉGIE DE LANCEMENT (prix intro vs définitif)
4. PRIX PAR PLATEFORME (KDP, Kobo, D2D)
5. IMPACT ROYALTIES à chaque palier de prix
6. SCORE CONFIANCE /10` },
        ],
        temperature: 0.5, max_tokens: 1200,
      });
      return NextResponse.json({ result: cleanText(completion.choices[0].message.content || "") });
    }

    // ── AMS ADS COPY ──────────────────────────────────────────────────────────
    if (action === "ams_ads") {
      const { bookTitle, category, targetKeywords, authorName } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en publicité Amazon Marketing Services (AMS) pour livres numériques." },
          { role: "user", content: `Copies AMS pour "${bookTitle}" (${category}) de ${authorName || "l'auteur"}.
Mots-clés cibles: ${targetKeywords || ""}

1. TITRE PUB (max 50 chars): 3 variantes
2. DESCRIPTION (max 150 chars): 3 variantes
3. HEADLINE SPONSORISÉ (max 50 chars): 3 variantes
4. 20 MOTS-CLÉS EXACTS à cibler
5. 10 MOTS-CLÉS NÉGATIFS à exclure
6. BUDGET & CPC recommandé
7. A/B TEST: quelle variante tester en premier` },
        ],
        temperature: 0.7, max_tokens: 1500,
      });
      return NextResponse.json({ result: cleanText(completion.choices[0].message.content || "") });
    }

    // ── COMPETITOR X-RAY ──────────────────────────────────────────────────────
    if (action === "competitor_xray") {
      const { niche, category, titles } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en analyse concurrentielle pour l'édition numérique indépendante." },
          { role: "user", content: `Analyse concurrentielle: niche "${niche}" (${category || "Non-fiction"}).
Concurrents mentionnés: ${titles || "non spécifiés"}

1. NIVEAU DE SATURATION (Faible/Moyen/Fort)
2. GAPS DU MARCHÉ: ce que les concurrents ne couvrent pas
3. 5 ANGLES DIFFÉRENCIANTS
4. PATTERNS DE TITRES qui fonctionnent
5. FAIBLESSES COMMUNES (d'après les avis types)
6. STRATÉGIE DE POSITIONNEMENT recommandée
7. 3 SOUS-NICHES moins compétitives
8. SCORE D'OPPORTUNITÉ /10` },
        ],
        temperature: 0.65, max_tokens: 1500,
      });
      return NextResponse.json({ result: cleanText(completion.choices[0].message.content || "") });
    }

    // ── READER SENTIMENT MAP ──────────────────────────────────────────────────
    if (action === "sentiment_map") {
      const { reviews, bookTitle } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en analyse de sentiment lecteur. Réponds en JSON valide." },
          { role: "user", content: `Analyse ces avis pour "${bookTitle || "ce livre"}":
${(reviews as string).substring(0, 5000)}

JSON:
{"positifs":["..."],"negatifs":["..."],"attentes":["..."],"mots_cles":["..."],"profil":"...","score":7.5,"recommandation":"..."}` },
        ],
        temperature: 0.4, max_tokens: 1200, response_format: { type: "json_object" },
      });
      const raw = completion.choices[0].message.content?.trim() || "{}";
      return safeJson(raw);
    }

    // ── NICHE TREND RADAR ─────────────────────────────────────────────────────
    if (action === "trend_radar") {
      const { category, language } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en tendances éditoriales numériques 2024-2025." },
          { role: "user", content: `Tendances niches éditoriales pour ${category || "tous genres"} en ${language || "français"}.

1. TOP 5 NICHES EN EXPLOSION (score croissance, pourquoi, durée)
2. NICHES ÉMERGENTES (surveiller dans 6-12 mois)
3. NICHES SATURÉES (à éviter)
4. ANGLE VIRAL DU MOMENT
5. 10 MOTS-CLÉS TENDANCE
6. PLATEFORMES OÙ CES NICHES PERCENT
7. FENÊTRE D'OPPORTUNITÉ estimée` },
        ],
        temperature: 0.7, max_tokens: 1500,
      });
      return NextResponse.json({ result: cleanText(completion.choices[0].message.content || "") });
    }

    // ── PLAGIARISM CHECK ──────────────────────────────────────────────────────
    if (action === "plagiarism_check") {
      const { bookTitle, content } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en originalité du contenu et détection de similarités." },
          { role: "user", content: `Originalité du livre "${bookTitle}":
${(content as string).substring(0, 5000)}

1. SCORE D'ORIGINALITÉ /100
2. PHRASES GÉNÉRIQUES (trop communes)
3. CONCEPTS TROP SIMILAIRES à des œuvres connues
4. ZONES À RISQUE
5. RECOMMANDATIONS pour renforcer l'originalité
6. POINTS FORTS UNIQUES
7. VERDICT: Safe / Attention / Risque élevé` },
        ],
        temperature: 0.3, max_tokens: 1200,
      });
      return NextResponse.json({ result: cleanText(completion.choices[0].message.content || "") });
    }

    // ── READING AGE CALIBRATOR ────────────────────────────────────────────────
    if (action === "reading_age") {
      const { content, targetLevel, bookTitle } = body;
      const levelMap: Record<string, string> = {
        "enfant": "niveau CE2-CM2 (8-11 ans), phrases courtes, vocabulaire simple",
        "ado": "niveau collège-lycée (12-17 ans), accessible et engageant",
        "adulte_general": "grand public adulte, fluide et accessible",
        "expert": "professionnel/expert, vocabulaire technique assumé",
      };
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: SYSTEM_AUTHOR },
          { role: "user", content: `Réécris ce contenu de "${bookTitle}" pour un ${levelMap[targetLevel as string] || "adulte général"}.
Garde les idées, adapte le style et le vocabulaire.
CONTENU:
${(content as string).substring(0, 3000)}
Retourne UNIQUEMENT le texte adapté.` },
        ],
        temperature: 0.7, max_tokens: 2000,
      });
      return NextResponse.json({ result: cleanText(completion.choices[0].message.content || "") });
    }

    // ── AUTO-TRANSLATOR ───────────────────────────────────────────────────────
    if (action === "translate_book") {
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
    }

    // ── BOOK-TO-COURSE ────────────────────────────────────────────────────────
    if (action === "book_to_course") {
      const { bookTitle, category, chapters } = body;
      const chapterList = (chapters as { title: string; content: string }[])
        .map((c, i) => `Module ${i + 1}: "${c.title}" — ${c.content.substring(0, 200)}`).join("\n");
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en ingénierie pédagogique et création de formations en ligne." },
          { role: "user", content: `Transforme "${bookTitle}" (${category}) en formation en ligne structurée.
Chapitres: ${chapterList}

1. TITRE DE LA FORMATION + PROMESSE DE TRANSFORMATION
2. PRÉREQUIS
3. MODULES (basés sur les chapitres): titre, objectif, 3-4 leçons, exercice pratique, quiz 3 questions
4. BONUS suggérés (workbook, templates, communauté)
5. PRIX RECOMMANDÉ
6. PLATEFORME RECOMMANDÉE (Teachable, Kajabi, Gumroad...)` },
        ],
        temperature: 0.75, max_tokens: 3000,
      });
      return NextResponse.json({ course: cleanText(completion.choices[0].message.content || "") });
    }

    // ── READER AVATAR BUILDER ────────────────────────────────────────────────
    if (action === "reader_avatar") {
      const { bookTitle, category, targetDescription, chapters: bookChapters } = body as {
        bookTitle: string; category: string; targetDescription?: string;
        chapters?: { title: string; content: string }[];
      };

      const bookDigest = bookChapters && bookChapters.length > 0
        ? bookChapters.slice(0, 6).map((c, i) => `Ch.${i + 1} "${c.title}": ${(c.content || "").substring(0, 300)}`).join('\n')
        : "";

      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          {
            role: "system",
            content: "Tu es expert en marketing, psychologie du consommateur et segmentation d'audience. Tu reponds UNIQUEMENT avec un tableau JSON valide de 3 objets. Zero texte autour, zero markdown.",
          },
          {
            role: "user",
            content: `Analyse profonde d'audience pour le livre "${bookTitle}" (${category}).
Cible precisee: ${targetDescription || "marche francophone general"}
${bookDigest ? `
CONTENU DU LIVRE (extrait pour analyse grondee dans le texte reel):
${bookDigest}` : ""}

Genere 3 PERSONAS RADICALEMENT DIFFERENTS — ages, profils socio-economiques, motivations et rapports au livre vraiment distincts.
IMPORTANT: chaque champ doit etre specifique a CE livre et CE profil — zero reponse generique.

Reponds UNIQUEMENT avec ce JSON (3 objets complets):
[
  {
    "segment": "Segment 1 — [nom court du profil ex: L'Ambitieux Presse]",
    "prenom": "prenom realiste africain ou francophone",
    "age": 27,
    "genre": "H",
    "profession": "profession precise avec contexte",
    "revenu_mensuel": "ex: 350 000 FCFA",
    "situation": "description de sa vie actuelle en 2-3 phrases concretes et specifiques",
    "frustration_quotidienne": "ce qui l'enerve ou le bloque tous les jours — tres specifique",
    "probleme_principal": "le probleme exact que ce livre resout pour LUI",
    "transformation_esperee": "la transformation precise qu'il espere apres ce livre",
    "ce_quils_vont_adorer": ["aspect specifique du livre qu'il va adorer", "aspect 2", "aspect 3"],
    "ce_qui_peut_les_decevoir": ["risque de deception specifique a ce profil et ce livre", "deception potentielle 2"],
    "desirs_profonds": ["desir profond 1", "desir profond 2", "desir profond 3"],
    "peurs": ["peur 1 specifique a son profil", "peur 2", "peur 3"],
    "resistance_profonde": "le vrai frein psychologique qui l'empeche d'acheter — non generique",
    "objections_achat": ["objection 1 reelle", "objection 2", "objection 3"],
    "declencheurs_dachat": ["ce qui declenche vraiment l'achat", "declencheur 2"],
    "moment_dachat_ideal": "le contexte exact ou il achete (ex: apres temoignage, en mode resolution...)",
    "mots_qui_convertissent": ["mot ou phrase 1", "mot 2", "mot 3", "mot 4"],
    "mots_a_eviter": ["mot qui le fait fuir", "mot 2"],
    "angle_marketing_principal": "l'angle #1 le plus puissant — specifique et actionnable",
    "message_marketing": "la phrase exacte de 1-2 lignes qui fait acheter CE profil",
    "ton_communication": "ex: direct sans fioriture / emotionnel inspirant / analytique factuel",
    "canaux_prioritaires": ["canal 1 specifique", "canal 2"],
    "type_contenu_prefere": ["format contenu 1", "format 2"],
    "erreurs_marketing_a_eviter": "ce qui le fait fuir ou perdre confiance — specifique",
    "parcours_client": "comment il decouvre => s'interesse => hesite => achete => recommande"
  },
  {
    "segment": "Segment 2 — [profil tres different ex: La Mere Resiliente]",
    "prenom": "prenom F", "age": 38, "genre": "F", "profession": "...", "revenu_mensuel": "...",
    "situation": "...", "frustration_quotidienne": "...", "probleme_principal": "...",
    "transformation_esperee": "...", "ce_quils_vont_adorer": ["...","...","..."],
    "ce_qui_peut_les_decevoir": ["...","..."], "desirs_profonds": ["...","...","..."],
    "peurs": ["...","...","..."], "resistance_profonde": "...",
    "objections_achat": ["...","...","..."], "declencheurs_dachat": ["...","..."],
    "moment_dachat_ideal": "...", "mots_qui_convertissent": ["...","...","...","..."],
    "mots_a_eviter": ["...","..."], "angle_marketing_principal": "...",
    "message_marketing": "...", "ton_communication": "...",
    "canaux_prioritaires": ["...","..."], "type_contenu_prefere": ["...","..."],
    "erreurs_marketing_a_eviter": "...", "parcours_client": "..."
  },
  {
    "segment": "Segment 3 — [profil encore different ex: Le Sceptique Cultive]",
    "prenom": "prenom", "age": 52, "genre": "H", "profession": "...", "revenu_mensuel": "...",
    "situation": "...", "frustration_quotidienne": "...", "probleme_principal": "...",
    "transformation_esperee": "...", "ce_quils_vont_adorer": ["...","...","..."],
    "ce_qui_peut_les_decevoir": ["...","..."], "desirs_profonds": ["...","...","..."],
    "peurs": ["...","...","..."], "resistance_profonde": "...",
    "objections_achat": ["...","...","..."], "declencheurs_dachat": ["...","..."],
    "moment_dachat_ideal": "...", "mots_qui_convertissent": ["...","...","...","..."],
    "mots_a_eviter": ["...","..."], "angle_marketing_principal": "...",
    "message_marketing": "...", "ton_communication": "...",
    "canaux_prioritaires": ["...","..."], "type_contenu_prefere": ["...","..."],
    "erreurs_marketing_a_eviter": "...", "parcours_client": "..."
  }
]`,
          },
        ],
        temperature: 0.92,
        max_tokens: 4000,
      });
      const raw = completion.choices[0].message.content?.trim() || "[]";
      try {
        const jsonStr = extractJson(raw);
        const parsed = JSON.parse(jsonStr);
        const avatars = Array.isArray(parsed) ? parsed : [parsed];
        if (avatars.length === 0 || !avatars[0].prenom) throw new Error("invalid");
        return NextResponse.json({ avatars });
      } catch {
        return NextResponse.json({ _error: "parse_failed", raw: raw.substring(0, 300) }, { status: 422 });
      }
    }

    if (action === "viral_hooks") {
      const { bookTitle, category, promise } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en copywriting viral et psychologie de l'attention." },
          { role: "user", content: `20 accroches virales pour "${bookTitle}" (${category}).
Promesse: ${promise || ""}

5 accroches de chaque type:
TYPE 1 — CURIOSITÉ (gap d'information)
TYPE 2 — CHOC / CONTRE-INTUITIF
TYPE 3 — BÉNÉFICE DIRECT
TYPE 4 — SOCIAL PROOF
TYPE 5 — PEUR / URGENCE

Format: [accroche] | [format idéal: Titre/Post/Reel/Thread/Email]` },
        ],
        temperature: 0.9, max_tokens: 2000,
      });
      return NextResponse.json({ hooks: cleanText(completion.choices[0].message.content || "") });
    }

    // ── EVERGREEN FUNNEL BUILDER ──────────────────────────────────────────────
    if (action === "funnel_builder") {
      const { bookTitle, authorName, price, leadMagnetIdea } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en funnels de vente evergreen pour auteurs indépendants." },
          { role: "user", content: `Funnel evergreen pour "${bookTitle}" de ${authorName || "l'auteur"} (${price || "9,99€"}).
Lead magnet idée: ${leadMagnetIdea || "à définir"}

1. LEAD MAGNET: titre + description + format
2. PAGE DE CAPTURE: H1 + sous-titre + 3 bullets + CTA
3. SÉQUENCE 7 EMAILS (J0 à J6): OBJET + PRÉHEADER + RÉSUMÉ 80 mots chacun
   J0: livraison lead magnet | J1: histoire | J2: valeur | J3: preuve | J4: valeur 2 | J5: présentation livre | J6: offre + CTA
4. 3 EMAILS POST-ACHAT (nurturing)
5. EMAIL RÉACTIVATION 6 semaines après` },
        ],
        temperature: 0.8, max_tokens: 4000,
      });
      return NextResponse.json({ funnel: cleanText(completion.choices[0].message.content || "") });
    }

    // ── IP EXPANSION PLANNER ──────────────────────────────────────────────────
    if (action === "ip_expansion") {
      const { bookTitle, category, authorName } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en développement de propriété intellectuelle et stratégie multi-format pour auteurs." },
          { role: "user", content: `Plan d'expansion IP pour "${bookTitle}" (${category}) de ${authorName || "l'auteur"}.

PHASE 1 (0-3 mois): Workbook, threads, lead magnet, quiz
PHASE 2 (3-6 mois): Formation en ligne, challenge 30 jours, communauté payante, webinaire
PHASE 3 (6-12 mois): Livre papier, planner physique, deck de cartes, coaching premium
PHASE 4 (12+ mois): Podcast, licences, conférences, partenariats auteurs

Pour chaque produit: revenus estimés, effort (1-5), priorité (Haute/Moyenne/Basse)` },
        ],
        temperature: 0.75, max_tokens: 3000,
      });
      return NextResponse.json({ expansion: cleanText(completion.choices[0].message.content || "") });
    }

    // ── PLOT TWIST ENGINE ─────────────────────────────────────────────────────
    if (action === "plot_twist") {
      const { bookTitle, category, chapterTitle, content, twistType } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: SYSTEM_AUTHOR },
          { role: "user", content: `Dans "${bookTitle}" (${category}), chapitre "${chapterTitle}":
Type de tournant: ${twistType || "révélation contre-intuitive"}
Contexte: ${(content || "").substring(0, 800)}

Propose 3 tournants:
1. [MODÉRÉ]: description + 3 phrases de transition + impact
2. [FORT]: description + 3 phrases de transition + impact
3. [RADICAL]: description + 3 phrases de transition + impact` },
        ],
        temperature: 0.92, max_tokens: 1500,
      });
      return NextResponse.json({ twists: cleanText(completion.choices[0].message.content || "") });
    }

    // ── AUTHOR PERSONA CREATOR ────────────────────────────────────────────────
    if (action === "persona_create") {
      const { realName, niche, style, values } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu crées des personas d'auteur fictifs authentiques pour l'édition indépendante." },
          { role: "user", content: `Persona d'auteur pour niche: "${niche}" | Style: ${style || "expert accessible"} | Valeurs: ${values || "authenticité, impact"} | Inspiration: ${realName || "non fourni"}

1. NOM DE PLUME mémorable
2. BIO COURTE (50 mots, Amazon/Kobo)
3. BIO LONGUE (150 mots, page de vente)
4. HISTOIRE D'ORIGINE (100 mots)
5. 3 ÉLÉMENTS SIGNATURE DU STYLE
6. DESCRIPTION PHOTO (pour génération IA)
7. PROFILS SOCIAUX: Instagram (150 chars) + LinkedIn + TikTok
8. 5 ACTIONS pour rendre ce persona crédible
9. LIGNE ÉDITORIALE: 3 thèmes principaux` },
        ],
        temperature: 0.85, max_tokens: 2000,
      });
      return NextResponse.json({ persona: cleanText(completion.choices[0].message.content || "") });
    }

    // ── ROYALTY FORECAST ──────────────────────────────────────────────────────
    if (action === "royalty_forecast") {
      const { bookTitle, price, currentSales, category, platforms } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en prévisions financières pour auteurs indépendants. Réponds en JSON valide." },
          { role: "user", content: `Prévisions royalties pour "${bookTitle}" | Prix: ${price}€ | Ventes actuelles/mois: ${currentSales || 0} | Catégorie: ${category} | Plateformes: ${platforms || "KDP"}

Génère des scénarios sur 12 mois:
JSON:
{
  "scenarios": {
    "pessimiste": {"mensuel": [10,12,...], "annuel_total": 1200, "description": "..."},
    "realiste": {"mensuel": [20,25,...], "annuel_total": 3000, "description": "..."},
    "optimiste": {"mensuel": [50,70,...], "annuel_total": 8000, "description": "..."}
  },
  "breakEven": "combien de ventes pour couvrir les coûts",
  "conseils": ["conseil 1", "conseil 2", "conseil 3"]
}` },
        ],
        temperature: 0.4, max_tokens: 2000, response_format: { type: "json_object" },
      });
      const raw = completion.choices[0].message.content?.trim() || "{}";
      return safeJson(raw);
    }

    // ── BOOK INSPIRATION ──────────────────────────────────────────────────────
    // ── PAGES LIMINAIRES (préface, avant-propos, introduction, personnages) ───────
    if (action === "front_matter") {
      const { title, category, genre, pieces, chapters: chs } = body;
      const GUIDES: Record<string, { title: string; guide: string }> = {
        preface: { title: "Préface", guide: "Préface de 300 à 450 mots : présente l'esprit de l'œuvre, ce qui la rend singulière et comment l'aborder, sans dévoiler la fin ni inventer de faits biographiques. Non signée." },
        "avant-propos": { title: "Avant-propos", guide: "Avant-propos de 250 à 400 mots, à la première personne, par l'auteur : pourquoi ce livre existe, ce qu'il a voulu transmettre, et à qui il s'adresse." },
        introduction: { title: "Introduction", guide: "Introduction de 300 à 500 mots : la promesse du livre, le lecteur visé, comment l'utiliser, et un aperçu du parcours chapitre par chapitre." },
        personnages: { title: "Personnages", guide: "Liste des personnages dans l'ordre d'apparition, une ligne par personnage au format « NOM, courte description (âge, rôle, lien) ». Uniquement des personnages présents dans le texte." },
      };
      const wanted = (Array.isArray(pieces) ? pieces : []).filter((p: unknown): p is string => typeof p === "string" && p in GUIDES).slice(0, 3);
      if (!wanted.length) return NextResponse.json({ error: "Aucune page liminaire demandée" }, { status: 400 });
      const outline = (Array.isArray(chs) ? chs : []).slice(0, 40)
        .map((c: { title?: unknown; excerpt?: unknown }, i: number) => `${i + 1}. ${String(c.title || "").slice(0, 120)} — ${String(c.excerpt || "").slice(0, 400)}`).join("\n");
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es éditeur littéraire francophone. Tu rédiges les pages liminaires d'un livre selon les usages de l'édition française. Réponds uniquement en JSON valide." },
          { role: "user", content: `Œuvre : « ${String(title || "").slice(0, 200)} » (${String(category || "")}${genre ? `, ${String(genre)}` : ""}).

CONTENU (titre et début de chaque section) :
${outline}

Rédige ces pages liminaires :
${wanted.map((k: string) => `- ${k} : ${GUIDES[k].guide}`).join("\n")}

Texte simple, sans markdown, paragraphes séparés par une ligne vide.
JSON : {"pieces": [{"kind": "${wanted[0]}", "content": "…"}]}` },
        ],
        temperature: 0.6, max_tokens: 1800, response_format: { type: "json_object" },
      });
      try {
        const parsed = JSON.parse(extractJson(completion.choices[0].message.content || "{}"));
        const out = (Array.isArray(parsed.pieces) ? parsed.pieces : [])
          .filter((p: { kind?: string; content?: string }) => p && typeof p.kind === "string" && GUIDES[p.kind] && typeof p.content === "string" && p.content.trim())
          .map((p: { kind: string; content: string }) => ({ title: GUIDES[p.kind].title, content: cleanText(p.content) }));
        return NextResponse.json({ pieces: out });
      } catch {
        return NextResponse.json({ error: "Pages liminaires illisibles, réessaie." }, { status: 502 });
      }
    }

    // ── RÉSUMÉ DE CHAPITRE (mémoire pour la continuité) ─────────────────────────
    if (action === "chapter_summary") {
      const { content, chapterTitle } = body;
      if (typeof content !== "string" || !content.trim())
        return NextResponse.json({ error: "content manquant" }, { status: 400 });
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu résumes des chapitres pour la mémoire d'un auteur. Factuel, dense, sans style." },
          { role: "user", content: `Résume le chapitre "${chapterTitle || ""}" en 3 à 5 phrases : personnages présents (noms exacts), événements, révélations, idées ou conseils clés déjà donnés, état final de la situation. Rien d'autre.\n\n${content.slice(0, 12000)}` },
        ],
        temperature: 0.2, max_tokens: 260,
      });
      return NextResponse.json({ summary: cleanText(completion.choices[0].message.content || "") });
    }

    // ── FUSION DE STYLES (style maison à partir de plusieurs auteurs) ──────────
    if (action === "style_blend") {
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
    }

    if (action === "book_inspiration") {
      const { books, newCategory, newAudience } = body;
      // books = array of { title, category, summary (first 300 chars of content) }
      const bookList = (books as { title: string; category: string; summary: string }[])
        .map((b, i) => `${i + 1}. "${b.title}" (${b.category}): ${b.summary}`)
        .join("\n");
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un éditeur visionnaire spécialisé dans les livres à succès. Tu analyses des œuvres existantes pour en distiller l'essence et créer de nouvelles idées uniques." },
          { role: "user", content: `Analyse ces livres existants et génère 3 idées de nouveaux livres originaux qui s'en inspirent:

LIVRES D'INSPIRATION:
${bookList}

${newCategory ? `Catégorie souhaitée: ${newCategory}` : ""}
${newAudience ? `Audience cible: ${newAudience}` : ""}

Pour chaque idée, fournis:
- TITRE: (accrocheur et mémorable)
- CONCEPT: (2-3 phrases — l'idée centrale unique)
- CE QUI L'INSPIRE: (quels éléments sont pris des livres d'origine)
- TWIST UNIQUE: (ce qui rend ce livre différent)
- PLAN: (5-7 titres de chapitres)
- CIBLE: (profil du lecteur idéal)
- POTENTIEL: (estimation du marché)

Numérote chaque idée clairement. Sois créatif, ambitieux et commercial.` },
        ],
        temperature: 0.85, max_tokens: 2500,
      });
      return NextResponse.json({ ideas: cleanText(completion.choices[0].message.content || "") });
    }

    return NextResponse.json({ error: "Action inconnue" }, { status: 400 });

  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 429 || status === 413) {
      const wait = /try again in ([\d.]+m?[\d.]*s)/.exec(err instanceof Error ? err.message : "")?.[1];
      return NextResponse.json({ error: `Quota de l'IA atteint pour le moment${wait ? ` : réessaie dans ${wait}` : ", réessaie dans une minute"}.` }, { status: 429 });
    }
    // Champ attendu absent (ex. `undefined.substring`) : message utile plutôt qu'une erreur technique.
    if (err instanceof TypeError)
      return NextResponse.json({ error: "Il manque des informations pour cette action : vérifie les champs du formulaire (livre choisi, texte saisi…)." }, { status: 400 });
    const message = err instanceof Error ? err.message : "Erreur interne";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}


