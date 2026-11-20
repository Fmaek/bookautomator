/** Idées : niches, séries, personnages, déclinaisons. */
import { NextResponse } from "next/server";
import { MODEL } from "@/lib/llm";
import { CATEGORIES } from "@/lib/categories";
import { type ActionHandler, cleanText, extractJson, SYSTEM_AUTHOR } from "../shared";

function closestCategory(label: string): string {
  const words = label.toLowerCase().split(/[^\p{L}]+/u).filter(w => w.length > 3);
  const score = (c: string) => words.filter(w => c.toLowerCase().includes(w.slice(0, 5))).length;
  const best = [...CATEGORIES].sort((a, b) => score(b) - score(a))[0];
  return score(best) > 0 ? best : "Roman / Fiction";
}

export const ideasActions: Record<string, ActionHandler> = {
    // ── NICHE RESEARCH ────────────────────────────────────────────────────────
  niche: async ({ body, groq }) => {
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
  },



    // ── GHOST BOOK (single chapter, called per chapter) ───────────────────────
  ghost_book: async ({ body, groq }) => {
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
  },


    // ── AUTHOR PERSONA CREATOR ────────────────────────────────────────────────
  persona_create: async ({ body, groq }) => {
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
  },

    // ── READER AVATAR BUILDER ────────────────────────────────────────────────
  reader_avatar: async ({ body, groq }) => {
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
  },

    // ── IP EXPANSION PLANNER ──────────────────────────────────────────────────
  ip_expansion: async ({ body, groq }) => {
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
  },

  // Entrée : books = [{ title, author?, category, summary, style? }] ; `style` = profil stylistique extrait du texte réel
  // (domaine public) ou d'un livre de l'utilisateur. Sortie : méthodes d'écriture par source + 3 idées structurées.
  book_inspiration: async ({ body, groq }) => {
      const { newCategory, newAudience } = body;
      const books = (Array.isArray(body.books) ? body.books : []).slice(0, 5) as
        { title?: string; author?: string; category?: string; summary?: string; style?: string }[];
      if (!books.length) return NextResponse.json({ error: "Sélectionne au moins un livre." }, { status: 400 });
      const bookList = books.map((b, i) => [
        `${i + 1}. « ${String(b.title || "").slice(0, 200)} »${b.author ? ` — ${String(b.author).slice(0, 120)}` : ""} (${String(b.category || "").slice(0, 120)})`,
        b.summary ? `   Repères : ${String(b.summary).slice(0, 400)}` : "",
        b.style ? `   PROFIL STYLISTIQUE MESURÉ SUR LE TEXTE (fais-lui confiance) :\n   ${String(b.style).slice(0, 1500)}` : "",
      ].filter(Boolean).join("\n")).join("\n\n");
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es éditeur et professeur d'écriture. Tu connais les méthodes de travail et les techniques des grands auteurs (structure, narration, voix, rythme, procédés récurrents) et tu les transmets de façon applicable. Réponds uniquement en JSON valide." },
          { role: "user", content: `Sources d'inspiration :

${bookList}

${newCategory ? `Catégorie souhaitée : ${newCategory}` : ""}
${newAudience ? `Audience cible : ${newAudience}` : ""}

1. Pour CHAQUE source, décris la MÉTHODE D'ÉCRITURE de son auteur (pas l'histoire) : comment il construit ses livres (structure, plan, découpage), sa narration (personne, temps, point de vue), sa voix et son rythme, ses procédés signature. Si un profil stylistique mesuré est fourni, appuie-toi dessus ; sinon, utilise ce que l'on sait de l'auteur. Si tu ne connais pas l'auteur, déduis prudemment du genre et dis-le dans "confidence".
2. Puis propose 3 idées de livres originaux qui APPLIQUENT concrètement ces méthodes (sans copier les histoires).
"category" doit être EXACTEMENT l'une de ces catégories : ${CATEGORIES.join(" | ")}.

JSON :
{"methods":[{"source":"titre","author":"auteur","structure":"…","narration":"…","voice":"…","signature":["procédé 1","procédé 2","procédé 3"],"confidence":"mesurée|connue|déduite"}],
 "ideas":[{"title":"…","category":"…","concept":"2-3 phrases","methodApplied":"comment le livre applique les méthodes ci-dessus (2-3 phrases)","inspiredBy":["titre source"],"twist":"…","chapters":["5 à 8 titres de chapitres"],"audience":"…","potential":"1 phrase"}]}` },
        ],
        temperature: 0.8, max_tokens: 4000, response_format: { type: "json_object" },
      });
      try {
        const parsed = JSON.parse(extractJson(completion.choices[0].message.content || "{}"));
        const str = (v: unknown, max = 600) => cleanText(String(v ?? "")).slice(0, max);
        const list = (v: unknown, n: number) => (Array.isArray(v) ? v : []).slice(0, n).map(x => str(x, 200)).filter(Boolean);
        const methods = (Array.isArray(parsed.methods) ? parsed.methods : []).slice(0, 5).map((m: Record<string, unknown>) => ({
          source: str(m.source, 200), author: str(m.author, 120), structure: str(m.structure), narration: str(m.narration),
          voice: str(m.voice), signature: list(m.signature, 6), confidence: str(m.confidence, 20),
        }));
        const ideas = (Array.isArray(parsed.ideas) ? parsed.ideas : []).slice(0, 3).map((x: Record<string, unknown>) => ({
          title: str(x.title, 160),
          // Catégorie connue du Studio, sinon la plus proche par mots communs, sinon « Roman / Fiction ».
          category: CATEGORIES.includes(str(x.category, 80)) ? str(x.category, 80) : closestCategory(str(x.category, 80)), concept: str(x.concept), methodApplied: str(x.methodApplied),
          inspiredBy: list(x.inspiredBy, 5), twist: str(x.twist, 400), chapters: list(x.chapters, 10),
          audience: str(x.audience, 200), potential: str(x.potential, 300),
        })).filter((x: { title: string }) => x.title);
        if (!ideas.length) throw new Error("vide");
        return NextResponse.json({ methods, ideas });
      } catch {
        return NextResponse.json({ error: "Réponse illisible renvoyée par l'IA, réessaie." }, { status: 502 });
      }
  },

    // ── BOOK-TO-COURSE ────────────────────────────────────────────────────────
  book_to_course: async ({ body, groq }) => {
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
  },
};
