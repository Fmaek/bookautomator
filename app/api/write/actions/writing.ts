/** Écriture : plan, amélioration, suite, dialogues, mémoire, cohérence. */
import { NextResponse } from "next/server";
import { LIGHT_MODEL, MODEL } from "@/lib/llm";
import { findStructure, pickBetween } from "@/lib/structures";
import { isFictionCategory, formatFor, genreGuide } from "@/lib/genres";
import { type ActionHandler, cleanText, extractJson, SYSTEM_AUTHOR } from "../shared";
import { applyParagraphEdits, splitChapter, type ParagraphEdit } from "@/lib/paragraphEdits";

export const writingActions: Record<string, ActionHandler> = {
    // ── PLAN ──────────────────────────────────────────────────────────────────
  plan: async ({ body, groq }) => {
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

        // Conte, nouvelle, théâtre, scénario, BD : découpage propre au genre au lieu de la structure de roman et des plot twists.
        const planRule = formatFor(category)?.planRule;
        const twistsBlock = planRule
          ? `DÉCOUPAGE PROPRE À CE TYPE D'ŒUVRE (prime sur tout le reste) : ${planRule}`
          : `PLOT TWISTS À PLACER:\n${twistsLine || (twistTarget === 0 ? "Aucun plot twist : la force du récit vient des personnages et de l'atmosphère" : `Invente ${twistTarget} plot twist(s) puissant(s) et de natures différentes, adaptés au genre`)}`;
        const novelCompletion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: "Tu es un romancier expert (prix littéraire, best-seller international). Tu réponds UNIQUEMENT en JSON valide, sans markdown." },
            { role: "user", content: `Crée le plan complet de cette œuvre de fiction:\n\nTYPE D'ŒUVRE: ${category}${formatFor(category)?.guide ? ` — ${formatFor(category)?.guide}` : ""}\nTITRE: "${title}"\nGENRE: ${novelGenre || "Drame"}${genreGuide(novelGenre) ? ` — conventions: ${genreGuide(novelGenre)}` : ""}\nUNIVERS / LIEU / ÉPOQUE: ${novelUniverse || "contemporain"}\nTHÈME CENTRAL: ${description || "à définir"}${scenarioBlock ? `\n\n${scenarioBlock}` : ""}\n\nPERSONNAGES:\n${charLines || "À développer selon le genre"}\n\n${twistsBlock}\n\nINSTRUCTIONS:\n- EXACTEMENT ${chapterTarget} chapitres\n- STRUCTURE NARRATIVE: ${planRule || structure.guide}\n${planRule ? "- Ignore toute consigne de plot twist ci-dessous : ce type d'œuvre suit son propre découpage\n" : ""}${partsRule}\n${varietyRule}\n- Place les plot twists aux moments narrativement les plus forts — ÉVITE le milieu exact et l'avant-dernier chapitre (trop prévisibles). Choisis des positions inattendues qui maximisent l'impact
- Si les noms, prénoms ou genres des personnages ne sont pas fournis ou incomplets, invente-les intégralement (physique précis, psychologie profonde, secret caché, arc narratif complet) en parfaite cohérence avec le genre et l'univers du roman
- Si aucun plot twist n'est spécifié, crée un retournement narratif INATTENDU et PROFONDÉMENT ancré dans les thèmes et personnages — quelque chose que le lecteur n'aurait jamais anticipé mais qui paraît évident a posteriori. Le twist doit changer la lecture de tout ce qui précède.
- Indique dans la bible à quels chapitres tu as placé chaque plot twist et pourquoi ce choix\n- Titres de chapitres évocateurs, cinématographiques, jamais "Chapitre 1"\n- La bible doit inclure pour chaque personnage: nom complet, âge, physique, psychologie, secret, arc narratif\n- Réponds UNIQUEMENT avec ce JSON valide:\n{\n  "chapters": ["Titre ch.1", "Titre ch.2", ...],\n  "beats": ["Ch.1 — ce qui s'y passe concrètement en 2-3 phrases (scène, enjeu, révélation, fin du chapitre)", ...],\n  ${partsJson}\n  "bible": "BIBLE DES PERSONNAGES:\n\n[contenu complet]\n\nSTRUCTURE NARRATIVE:\n[résumé acte par acte]"\n}` },
          ],
          temperature: 0.85, max_tokens: Math.max(6000, 3000 + chapterTarget * 160), response_format: { type: "json_object" },
        });
        const novelText = novelCompletion.choices[0].message.content?.trim() || "{}";
        const novelJsonStr = extractJson(novelText);
        try {
          return NextResponse.json(JSON.parse(novelJsonStr));
        } catch {
          // Avant : un plan générique de 12 chapitres sans rapport avec le livre était renvoyé comme s'il avait réussi.
          return NextResponse.json({ error: "Plan illisible renvoyé par l'IA, réessaie." }, { status: 502 });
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
Réponds UNIQUEMENT avec ce JSON (autant de beats que de chapitres): {"chapters": ["Titre 1", "Titre 2", ...], ${partsJson} "beats": ["Ce que le chapitre 1 doit couvrir en 2-3 phrases : idée clé, exemple ou histoire, exercice ou action", ...], "bible": "BIBLE DU LIVRE (référence de cohérence pour tous les chapitres, 150 à 300 mots) : promesse faite au lecteur ; lecteur visé ; ton et adresse (tu ou vous, une seule fois pour tout le livre) ; termes clés et leur définition ; personnes, cas ou exemples récurrents (noms exacts) ; méthode ou fil conducteur ; ce qu'on ne dit jamais"}` },
        ],
        temperature: 0.8, max_tokens: Math.max(3000, chapterTarget * 220) + (isPoem ? 0 : 800), response_format: { type: "json_object" },
      });
      const text = completion.choices[0].message.content?.trim() || "{}";
      try {
        return NextResponse.json(JSON.parse(extractJson(text)));
      } catch {
        return NextResponse.json({ error: "Plan illisible renvoyé par l'IA, réessaie.", ...(process.env.NODE_ENV !== "production" && { raw: text.slice(0, 1500) }) }, { status: 502 });
      }
  },

    // ── IMPROVE ───────────────────────────────────────────────────────────────
  improve: async ({ body, groq }) => {
      const { text } = body;
      if (typeof text !== "string" || !text.trim()) return NextResponse.json({ error: "Aucun texte à améliorer." }, { status: 400 });
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un éditeur littéraire professionnel. Améliore le texte: fluidité, impact, vocabulaire, rythme. Garde le sens et la longueur approximative. Supprime tous les astérisques, tirets de liste et marqueurs markdown. Retourne UNIQUEMENT le texte amélioré en prose continue." },
          { role: "user", content: text },
        ],
        // Longueur de sortie ≈ longueur d'entrée (~1 jeton pour 3 caractères en français) : un long texte n'est plus coupé.
        temperature: 0.6, max_tokens: Math.min(6000, Math.max(4096, Math.ceil(text.length / 2.5))),
      });
      // Sortie coupée par la limite : la renvoyer remplacerait le texte de l'auteur par une version amputée.
      if (completion.choices[0].finish_reason === "length")
        return NextResponse.json({ error: "Texte trop long pour être amélioré en une fois : améliore-le par morceaux." }, { status: 422 });
      return NextResponse.json({ improved: completion.choices[0].message.content || text });
  },

    // ── CONTINUE WRITING ─────────────────────────────────────────────────────
  continue: async ({ body, groq }) => {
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

${typeof body.bible === "string" && body.bible.trim() ? `BIBLE DU LIVRE (personnages, lieux, règles, termes — ne jamais la contredire):\n${body.bible.slice(0, 6000)}\n\n` : ""}Texte existant (continue directement après):
${String(existingContent || "").slice(-6000)}

Écris 200 à 400 mots supplémentaires qui s'enchaînent parfaitement. Aucun astérisque, aucun tiret, prose continue.` },
        ],
        temperature: 0.85, max_tokens: 1024,
      });
      return NextResponse.json({ continuation: completion.choices[0].message.content || "" });
  },

    // ── AI DIALOGUE / PARAGRAPH REFINEMENT ───────────────────────────────────
  dialogue: async ({ body, groq }) => {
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
  },

    // ── RÉSUMÉ DE CHAPITRE (mémoire pour la continuité) ─────────────────────────
  chapter_summary: async ({ body, groq }) => {
      const { content, chapterTitle } = body;
      if (typeof content !== "string" || !content.trim())
        return NextResponse.json({ error: "content manquant" }, { status: 400 });
      // Bible du livre fournie : on relève aussi ce que ce chapitre invente et qu'elle ne contient pas encore.
      const bible = typeof body.bible === "string" ? body.bible.slice(0, 8000) : "";
      const completion = await groq.chat.completions.create({
        model: LIGHT_MODEL, // tâche légère : petit modèle, quota séparé
        messages: [
          { role: "system", content: "Tu résumes des chapitres pour la mémoire d'un auteur. Factuel, dense, sans style. Tu réponds UNIQUEMENT en JSON valide." },
          { role: "user", content: `Chapitre "${chapterTitle || ""}" :\n\n${content.slice(0, 12000)}\n\n${bible ? `BIBLE ACTUELLE DU LIVRE :\n${bible}\n\n` : ""}Réponds avec ce JSON :
{"summary": "3 à 5 phrases : personnages présents (noms exacts), événements, révélations, idées ou conseils clés déjà donnés, état final de la situation",
 "bibleAdditions": ["Fait nouveau à retenir pour la suite, une ligne chacun : personnage apparu (nom, rôle, trait), lieu, objet, règle du monde, terme défini, promesse faite au lecteur, changement durable (mort, alliance, secret révélé). Seulement ce qui n'est PAS déjà dans la bible ; 0 à 6 éléments ; [] si rien"]}` },
        ],
        temperature: 0.2, max_tokens: 600, response_format: { type: "json_object" },
      });
      const raw = completion.choices[0].message.content || "";
      try {
        const data = JSON.parse(extractJson(raw)) as { summary?: unknown; bibleAdditions?: unknown };
        const additions = Array.isArray(data.bibleAdditions) ? data.bibleAdditions.filter((a): a is string => typeof a === "string").slice(0, 6) : [];
        return NextResponse.json({ summary: typeof data.summary === "string" ? cleanText(data.summary) : "", bibleAdditions: additions });
      } catch {
        return NextResponse.json({ summary: cleanText(raw), bibleAdditions: [] }); // JSON raté : le texte sert quand même de résumé
      }
  },

    // ── BOOK INSPIRATION ──────────────────────────────────────────────────────
    // ── PAGES LIMINAIRES (préface, avant-propos, introduction, personnages) ───────
  front_matter: async ({ body, groq }) => {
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
        temperature: 0.6, max_tokens: 1000 + wanted.length * 1400, response_format: { type: "json_object" }, // ~500 mots en JSON par page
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
  },

    // ── CONSISTENCY CHECK ─────────────────────────────────────────────────────
  consistency: async ({ body, groq }) => {
      const { bookTitle, chapters } = body;
      const list = (Array.isArray(chapters) ? chapters : []) as { title: string; content: string }[];
      // Problèmes déjà corrigés par l'auteur : ne pas les signaler de nouveau.
      const resolved = (Array.isArray(body.resolved) ? body.resolved : [])
        .filter((r: unknown): r is string => typeof r === "string").slice(-40).map((r: string) => `- ${r.slice(0, 300)}`).join("\n");
      // focus = un chapitre qui vient d'être écrit : on le vérifie en entier contre la mémoire des précédents (appel léger).
      const focus = Number(body.focus);
      const focused = Number.isInteger(focus) && focus >= 1 && focus <= list.length;
      // Assez de texte par chapitre pour voir les contradictions (noms, faits, chronologie), budget total borné.
      const perChapter = Math.max(400, Math.floor(14000 / Math.max(list.length, 1)));
      const chapterTexts = focused
        ? `CE QUI PRÉCÈDE (mémoire de l'histoire) :\n${String(body.memory || "(début du livre)").slice(0, 6000)}\n\nCHAPITRE ${focus} À VÉRIFIER, "${list[focus - 1].title}" :\n${String(list[focus - 1].content || "").slice(0, 12000)}`
        : list.map((c, i) => `Ch.${i + 1} "${c.title}":\n${String(c.content || "").substring(0, perChapter)}`).join("\n\n");
      const completion = await groq.chat.completions.create({
        model: focused ? LIGHT_MODEL : MODEL, // vérification d'un chapitre neuf : petit modèle
        messages: [
          { role: "system", content: "Tu es un éditeur professionnel spécialisé dans la cohérence et la continuité des manuscrits. Réponds uniquement en JSON valide." },
          { role: "user", content: `Vérifie la cohérence du livre "${bookTitle}".

TEXTE :
${chapterTexts}

Repère les problèmes concrets : contradictions (noms, âges, lieux, faits, chronologie), personnages qui changent sans raison, répétitions d'idées ou de scènes, changements de ton injustifiés, chapitres hors sujet ou sous-développés, enchaînements illogiques.
Pour chaque problème, donne un correctif précis et applicable en réécrivant le chapitre concerné.
${resolved ? `\nDÉJÀ CORRIGÉS PAR L'AUTEUR — NE LES SIGNALE PLUS, même reformulés :\n${resolved}\n` : ""}
JSON :
{"score": 7, "summary": "bilan en 2 phrases", "issues": [{"chapter": 3, "type": "contradiction|personnage|répétition|ton|structure", "problem": "ce qui ne va pas, avec la citation courte", "fix": "la correction précise à appliquer"}]}
${focused
  ? `Signale SEULEMENT les problèmes du chapitre ${focus} (contradictions avec ce qui précède, répétitions, incohérences internes) ; "chapter" = ${focus}. 5 problèmes maximum, rien d'inventé : si tout est cohérent, "issues" est vide.`
  : `"chapter" = numéro du chapitre à corriger (null si le problème concerne tout le livre). 10 problèmes maximum, les plus importants d'abord.`}` },
        ],
        temperature: 0.3, max_tokens: 2500, response_format: { type: "json_object" },
      });
      try {
        const parsed = JSON.parse(extractJson(completion.choices[0].message.content || "{}"));
        const issues = (Array.isArray(parsed.issues) ? parsed.issues : [])
          .filter((x: { problem?: unknown; fix?: unknown }) => typeof x?.problem === "string" && typeof x?.fix === "string")
          .slice(0, 10)
          .map((x: { chapter?: unknown; type?: unknown; problem: string; fix: string }, i: number) => {
            const ch = Number(x.chapter);
            return { id: i, chapter: Number.isInteger(ch) && ch >= 1 && ch <= list.length ? ch : null, type: String(x.type || ""), problem: cleanText(x.problem), fix: cleanText(x.fix) };
          });
        const score = Number(parsed.score);
        return NextResponse.json({ score: Number.isFinite(score) ? score : null, summary: cleanText(String(parsed.summary || "")), issues });
      } catch {
        return NextResponse.json({ error: "Analyse illisible renvoyée par l'IA, réessaie." }, { status: 502 });
      }
  },

    // ── APPLIQUER DES CORRECTIFS À UN CHAPITRE (issus de l'analyse de cohérence) ──
  apply_fixes: async ({ body, groq }) => {
      const { bookTitle, chapterTitle, content, fixes } = body;
      // « style » (dynamisme, accroche, conclusion) : réécriture et enrichissement permis ; sinon correction minimale (cohérence).
      const style = body.mode === "style";
      const list = (Array.isArray(fixes) ? fixes : []).filter((f: unknown): f is string => typeof f === "string" && f.trim().length > 0).slice(0, 10);
      if (typeof content !== "string" || !content.trim() || !list.length)
        return NextResponse.json({ error: "Rien à corriger : chapitre vide ou aucun correctif choisi." }, { status: 400 });
      // Paragraphes numérotés → l'IA ne renvoie que ceux qu'elle change : le reste du chapitre ne peut pas être abîmé
      // (avant, en réécrivant tout, elle coupait des mots et ignorait souvent le correctif sur un long chapitre).
      const paras = splitChapter(content);
      // Budget d'envoi borné, mais les modifications s'appliquent au chapitre entier (rien n'est tronqué).
      let budget = 24000;
      const shown = paras.filter(p => (budget -= p.length) >= 0);
      const ask = async (insist: boolean): Promise<ParagraphEdit[]> => {
        const completion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: `${SYSTEM_AUTHOR} Tu es aussi correcteur : tu modifies uniquement ce qui est demandé. Réponds uniquement en JSON valide.` },
            { role: "user", content: `Chapitre « ${String(chapterTitle || "").slice(0, 200)} » du livre « ${String(bookTitle || "").slice(0, 200)} ».

CORRECTIFS À APPLIQUER :
${list.map((f: string, i: number) => `${i + 1}. ${f.slice(0, 1000)}`).join("\n")}

PARAGRAPHES DU CHAPITRE :
${shown.map((p, i) => `[${i + 1}] ${p}`).join("\n\n")}

Applique CHAQUE correctif en modifiant les paragraphes concernés (même style, même voix). Ne touche à aucun autre paragraphe.
${style
  ? "Ce sont des améliorations d'écriture : réécris et enrichis franchement les paragraphes concernés (rythme, tension, images, phrases ajoutées si besoin) pour que l'amélioration se sente à la lecture. Garde l'histoire, les faits, les personnages et la voix."
  : "Dans un paragraphe modifié, change le MINIMUM : garde chaque phrase intacte sauf ce que le correctif exige, et n'ajoute aucune phrase, image ou description qui ne sert pas la correction."}${insist ? "\nATTENTION : ta réponse précédente ne modifiait rien. Chaque correctif DOIT changer au moins un paragraphe." : ""}
JSON : {"edits":[{"p": 3, "text": "nouveau texte complet du paragraphe 3"}]}  — "text": "" pour supprimer un paragraphe.` },
          ],
          temperature: insist ? 0.6 : 0.3, max_tokens: 4000, response_format: { type: "json_object" },
        });
        const parsed = JSON.parse(extractJson(completion.choices[0].message.content || "{}"));
        return (Array.isArray(parsed.edits) ? parsed.edits : [])
          .filter((e: { p?: unknown; text?: unknown }) => Number.isFinite(Number(e?.p)) && typeof e?.text === "string")
          .map((e: { p: unknown; text: string }) => ({ p: Number(e.p), text: cleanText(e.text) }));
      };
      const original = paras.join("\n\n");
      try {
        let result = applyParagraphEdits(original, await ask(false));
        // Le modèle renvoie parfois une liste vide : un second essai plus insistant suffit en général.
        if (!result.changed) result = applyParagraphEdits(original, await ask(true));
        return NextResponse.json({ content: result.content, changed: result.changed });
      } catch (err) {
        if (!(err instanceof SyntaxError)) throw err; // quota atteint, réseau… : message réel via errorReply
        return NextResponse.json({ error: "Réponse illisible renvoyée par l'IA, réessaie." }, { status: 502 });
      }
  },

    // ── DUPLICATE DETECTOR ────────────────────────────────────────────────────
  duplicates: async ({ body, groq }) => {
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
  },
};
