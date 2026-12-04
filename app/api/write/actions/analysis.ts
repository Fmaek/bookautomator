/** Analyse : qualité, émotions, marché, prix, publicité. */
import { NextResponse } from "next/server";
import { MODEL } from "@/lib/llm";
import { type ActionHandler, cleanText, extractJson, safeJson, SYSTEM_AUTHOR } from "../shared";
import { chunkParagraphs } from "@/lib/paragraphEdits";

const READING_AGE_CHUNK = 3000; // caractères par appel : le texte adapté tient dans max_tokens
const ARC_PROMPT_CHARS = 10000; // extraits de tout le livre : reste sous le quota Groq par minute

export const analysisActions: Record<string, ActionHandler> = {

    // ── GENRE COMPLIANCE CHECK ────────────────────────────────────────────────
  genre_check: async ({ body, groq }) => {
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
  },

    // ── AUTO CHECKLIST VERIFICATION ──────────────────────────────────────────
  // ── CONTRÔLE QUALITÉ : compléter les métadonnées de vente manquantes ─────────
  quality_fill: async ({ body, groq }) => {
      const { title, category, chaptersPreview } = body;
      if (typeof title !== "string" || !title.trim()) return NextResponse.json({ error: "Livre sans titre." }, { status: 400 });
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es éditeur et expert Amazon KDP. Réponds uniquement en JSON valide." },
          { role: "user", content: `Livre « ${title.slice(0, 200)} » (${String(category || "").slice(0, 80)}).
Début des chapitres :
${String(chaptersPreview || "").slice(0, 6000)}

Rédige ce qu'il faut pour le publier sur KDP, en français, fidèle au contenu (n'invente ni personnage ni événement absent) :
- "description" : la description de vente (4e de couverture), 200 à 300 mots, accroche, promesse, sans dévoiler la fin, sans markdown ;
- "keywords" : 7 mots-clés ou expressions de recherche KDP (50 caractères max chacun) ;
- "categories" : 2 catégories KDP de niche, chemin complet (ex. "Livres > Romans et littérature > Polars").
JSON : {"description":"...","keywords":["..."],"categories":["...","..."]}` },
        ],
        temperature: 0.6, max_tokens: 4000, response_format: { type: "json_object" },
      });
      try {
        const p = JSON.parse(extractJson(completion.choices[0].message.content || "{}"));
        const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string" && !!x.trim()).map(x => x.trim().slice(0, max)).slice(0, n);
        const description = typeof p.description === "string" ? cleanText(p.description) : "";
        if (!description) throw new Error("vide");
        return NextResponse.json({ description, keywords: list(p.keywords, 7, 50), categories: list(p.categories, 2, 200) });
      } catch {
        return NextResponse.json({ error: "Réponse de l'IA illisible, réessaie." }, { status: 502 });
      }
  },

  checklist_auto: async ({ body, groq }) => {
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
  },

    // ── EMOTIONAL ARC ANALYZER ────────────────────────────────────────────────
  emotional_arc: async ({ body, groq }) => {
      const { bookTitle, chapters } = body;
      // Avant : seuls les 250 premiers caractères de chaque chapitre étaient lus (la fin, souvent le climax, ignorée).
      const list = chapters as { title: string; content: string }[];
      const per = Math.max(250, Math.min(1200, Math.floor(ARC_PROMPT_CHARS / Math.max(list.length, 1))));
      const excerpt = (t: string) => t.length <= per ? t : `${t.slice(0, per / 2)} […] ${t.slice(-per / 2)}`;
      const chapterList = list.map((c, i) => `CH${i + 1}: "${c.title}" — ${excerpt(c.content || "")}`).join('\n');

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
        // ~120 jetons par chapitre dans "arcs" + le reste : à 3500 fixes, le JSON d'un long livre était coupé (422).
        max_tokens: Math.max(3500, 1500 + (chapters as unknown[]).length * 120), response_format: { type: "json_object" },
      });
      const raw = completion.choices[0].message.content?.trim() || "{}";
      try {
        const jsonStr = extractJson(raw);
        return NextResponse.json(JSON.parse(jsonStr));
      } catch {
        return NextResponse.json({ _error: "parse_failed" }, { status: 422 });
      }
  },

    // ── READER SENTIMENT MAP ──────────────────────────────────────────────────
  sentiment_map: async ({ body, groq }) => {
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
      // La page Études lit `result` (texte) : on met en forme le JSON au lieu de le renvoyer brut (avant : « rien renvoyé »).
      try {
        const p = JSON.parse(extractJson(completion.choices[0].message.content || "{}"));
        const list = (v: unknown) => (Array.isArray(v) ? v : []).map(x => `- ${String(x)}`).join("\n");
        const result = [
          ["CE QUE LES LECTEURS AIMENT", list(p.positifs)], ["CE QU'ILS REPROCHENT", list(p.negatifs)],
          ["CE QU'ILS ATTENDENT", list(p.attentes)], ["MOTS-CLÉS", list(p.mots_cles)],
          ["PROFIL DU LECTEUR", p.profil ? String(p.profil) : ""], ["SCORE", p.score != null ? `${p.score}/10` : ""],
          ["RECOMMANDATION", p.recommandation ? String(p.recommandation) : ""],
        ].filter(([, v]) => v).map(([k, v]) => `${k}:\n${v}`).join("\n\n");
        return NextResponse.json({ ...p, result: cleanText(result) });
      } catch {
        return NextResponse.json({ error: "Réponse de l'IA illisible, réessaie." }, { status: 502 });
      }
  },

    // ── READING AGE CALIBRATOR ────────────────────────────────────────────────
  reading_age: async ({ body, groq }) => {
      const { content, targetLevel, bookTitle } = body;
      const levelMap: Record<string, string> = {
        "enfant": "niveau CE2-CM2 (8-11 ans), phrases courtes, vocabulaire simple",
        "ado": "niveau collège-lycée (12-17 ans), accessible et engageant",
        "adulte_general": "grand public adulte, fluide et accessible",
        "expert": "professionnel/expert, vocabulaire technique assumé",
      };
      // Avant : seuls les 3 000 premiers caractères étaient adaptés, le reste du chapitre disparaissait.
      const adapted: string[] = [];
      for (const part of chunkParagraphs(String(content || ""), READING_AGE_CHUNK)) {
        const completion = await groq.chat.completions.create({
          model: MODEL,
          messages: [
            { role: "system", content: SYSTEM_AUTHOR },
            { role: "user", content: `Réécris ce passage de "${bookTitle}" pour un ${levelMap[targetLevel as string] || "adulte général"}.
Garde les idées, adapte le style et le vocabulaire.
CONTENU:
${part}
Retourne UNIQUEMENT le texte adapté.` },
          ],
          temperature: 0.7, max_tokens: 2000,
        });
        adapted.push(cleanText(completion.choices[0].message.content || ""));
      }
      return NextResponse.json({ result: adapted.filter(Boolean).join("\n\n") });
  },

    // ── PLAGIARISM CHECK ──────────────────────────────────────────────────────
  plagiarism_check: async ({ body, groq }) => {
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
  },

    // ── COMPETITOR X-RAY ──────────────────────────────────────────────────────
  competitor_xray: async ({ body, groq }) => {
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
  },


    // ── PRICE OPTIMIZER ───────────────────────────────────────────────────────
  price_optimizer: async ({ body, groq }) => {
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
  },

    // ── AMS ADS COPY ──────────────────────────────────────────────────────────
  ams_ads: async ({ body, groq }) => {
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
  },

    // ── ROYALTY FORECAST ──────────────────────────────────────────────────────
  royalty_forecast: async ({ body, groq }) => {
      const { bookTitle, price, currentSales, category, platforms } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en prévisions financières pour auteurs indépendants. Réponds en JSON valide." },
          { role: "user", content: `Prévisions royalties pour "${bookTitle}" | Prix: ${price}€ | Ventes actuelles/mois: ${currentSales || 0} | Catégorie: ${category} | Plateformes: ${platforms || "KDP"}

Génère des scénarios sur 12 mois. "mensuel" (12 valeurs) et "annuel_total" sont des NOMBRES DE VENTES (exemplaires), jamais des euros : l'interface calcule les revenus.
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
  },
};
