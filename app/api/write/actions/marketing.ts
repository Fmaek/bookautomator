/** Marketing : textes de vente, réseaux sociaux, e-mails, pages. */
import { NextResponse } from "next/server";
import { MODEL } from "@/lib/llm";
import { type ActionHandler, cleanText } from "../shared";

// Un faux avis ou un faux chiffre publié trompe le lecteur (pratique commerciale trompeuse).
const HONEST = "N'invente aucun avis, témoignage, nom de lecteur, chiffre de ventes, nombre de lecteurs ni résultat obtenu : là où il en faudrait un, écris « [à compléter : vrai avis ou vrai chiffre] ».";

export const marketingActions: Record<string, ActionHandler> = {
    // ── DESCRIPTION ───────────────────────────────────────────────────────────
  description: async ({ body, groq }) => {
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
  },

    // ── QUOTES EXTRACTOR ──────────────────────────────────────────────────────
  quotes: async ({ body, groq }) => {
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
  },

    // ── SOCIAL MEDIA POSTS ────────────────────────────────────────────────────
  social: async ({ body, groq }) => {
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
Description: ${description}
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
          { role: "user", content: `${prompts[platform] || prompts.instagram}\n${HONEST}` },
        ],
        temperature: 0.85, max_tokens: 3000,
      });
      return NextResponse.json({ posts: completion.choices[0].message.content || "" });
  },

    // ── POST D'UN CHAPITRE (TikTok, Instagram, Facebook, X) ────────────────────
  chapter_post: async ({ body, groq }) => {
      const { bookTitle, category, chapterIndex, chapterTitle, content } = body;
      if (typeof content !== "string" || !content.trim())
        return NextResponse.json({ error: "Chapitre vide" }, { status: 400 });
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu écris des posts de réseaux sociaux qui donnent envie de lire un livre. En français. Pas de markdown." },
          { role: "user", content: `Écris UN post pour présenter le chapitre ${Number(chapterIndex) + 1} « ${chapterTitle} » du livre « ${bookTitle} » (${category || "livre"}).

Structure, 120 à 180 mots au total :
1. Première ligne : une accroche de moins de 200 caractères (elle doit se suffire seule : sur X, seuls les 280 premiers caractères sont publiés).
2. Un court extrait recopié MOT POUR MOT du chapitre, entre « », 1 à 3 phrases. N'invente aucune phrase.
3. Une ligne qui donne envie de lire la suite (sans dévoiler la fin).
4. 5 à 8 hashtags pertinents sur la dernière ligne.

Chapitre :
${content.slice(0, 4000)}` },
        ],
        temperature: 0.8, max_tokens: 900,
      });
      const text = cleanText(completion.choices[0].message.content || "").slice(0, 2200);
      if (!text) return NextResponse.json({ error: "Réponse vide de l'IA" }, { status: 502 });
      return NextResponse.json({ text });
  },

    // ── EMAIL MARKETING ────────────────────────────────────────────────────────
  email: async ({ body, groq }) => {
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
        review: `Écris un email pour demander un avis/témoignage sur le livre "${title}" à un lecteur, signé par ${authorName || "l'auteur"}.
Ton: chaleureux, non intrusif, reconnaissant. 150-200 mots.
Format: OBJET: [objet] | [corps]`,
        podcast: `Écris un email de pitch pour devenir invité dans un podcast en parlant du livre "${title}", signé par ${authorName || "l'auteur"}.
Description: ${description}
Ton: professionnel, confiant, valeur pour l'audience. 200-250 mots.
Format: OBJET: [objet] | [corps]`,
      };
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es un expert en email marketing et copywriting. Tu crées des emails qui convertissent en français." },
          { role: "user", content: `${types[type] || types.launch}\n${HONEST}` },
        ],
        temperature: 0.8, max_tokens: 3000,
      });
      return NextResponse.json({ email: completion.choices[0].message.content || "" });
  },

    // ── SEO KEYWORDS ──────────────────────────────────────────────────────────
  seo: async ({ body, groq }) => {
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
  },

    // ── AUTHOR BIO ────────────────────────────────────────────────────────────
  bio: async ({ body, groq }) => {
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
  },

    // ── FAQ GENERATOR ─────────────────────────────────────────────────────────
  faq: async ({ body, groq }) => {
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
  },

    // ── LANDING PAGE COPY ─────────────────────────────────────────────────────
  landing: async ({ body, groq }) => {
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
TÉMOIGNAGES: [3 emplacements « [Avis lecteur à coller ici] » — n'invente AUCUN avis ni nom de lecteur]
PRIX + CTA: [argument de valeur + bouton d'achat]
FAQ: [5 questions/réponses courtes]
GARANTIE: [texte de garantie 30 jours]` },
        ],
        temperature: 0.82, max_tokens: 3000,
      });
      return NextResponse.json({ landing: completion.choices[0].message.content || "" });
  },

    // ── BUNDLE DESCRIPTION ────────────────────────────────────────────────────
  bundle_desc: async ({ body, groq }) => {
      const { books, bundleTitle } = body;
      const bookList = (books as string[]).join("\n- ");
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu crées des descriptions percutantes pour des bundles de livres numériques." },
          { role: "user", content: `Crée une description de vente pour ce bundle: "${bundleTitle}"
Livres inclus:
- ${bookList}

Fournis:
TITRE DU BUNDLE: [titre vendeur]
SOUS-TITRE: [promesse + valeur]
DESCRIPTION COURTE (100 mots): pour les places de marché
DESCRIPTION LONGUE (300 mots): page de vente complète
CE QUI EST INCLUS: [liste des livres avec 1 phrase chacun]
VALEUR TOTALE: [argument de prix]
POUR QUI: [profil lecteur idéal]
Appuie-toi seulement sur les résumés fournis : n'invente pas le contenu des livres.
${HONEST}` },
        ],
        temperature: 0.8, max_tokens: 1500,
      });
      return NextResponse.json({ description: completion.choices[0].message.content || "" });
  },

    // ── BOOKTOK SCRIPT ────────────────────────────────────────────────────────
  booktok: async ({ body, groq }) => {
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
  },

    // ── NEWSLETTER CHAPTER DRAFT ──────────────────────────────────────────────
  newsletter: async ({ body, groq }) => {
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
  },


    // ── PROMO CALENDAR (30 days) ──────────────────────────────────────────────
  promo_calendar: async ({ body, groq }) => {
      const { bookTitle, launchDate, authorName, platforms, contentTypes } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es expert en stratégie de lancement de livres numériques et en marketing de contenu." },
          { role: "user", content: `Crée un calendrier de promotion 30 jours détaillé pour "${bookTitle}" de ${authorName || "l'auteur"}.
Date de lancement: ${launchDate || "J+14"}
Plateformes: ${platforms || "Instagram, Facebook, TikTok"}
Types de contenu à varier (colonne TYPE): ${contentTypes || "Post image, Reel/Vidéo, Extrait livre, Newsletter, Offre spéciale"}

Phases:
- J-14 à J-1: Pré-lancement (teasing, extraits, behind-the-scenes)
- J0: Lancement officiel
- J+1 à J+7: Momentum post-lancement
- J+8 à J+14: Maintien + témoignages
- J+15 à J+30: Stratégie long terme

Pour chaque jour fournis:
JOUR | DATE | PLATEFORME | TYPE | IDÉE DE CONTENU | HOOK/ACCROCHE
Format tableau, 30 lignes.
${HONEST}` },
        ],
        temperature: 0.75, max_tokens: 3000,
      });
      return NextResponse.json({ calendar: cleanText(completion.choices[0].message.content || "") });
  },

  viral_hooks: async ({ body, groq }) => {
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

Format: [accroche] | [format idéal: Titre/Post/Reel/Thread/Email]
${HONEST}` },
        ],
        temperature: 0.9, max_tokens: 2000,
      });
      return NextResponse.json({ hooks: cleanText(completion.choices[0].message.content || "") });
  },

    // ── EVERGREEN FUNNEL BUILDER ──────────────────────────────────────────────
  funnel_builder: async ({ body, groq }) => {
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
5. EMAIL RÉACTIVATION 6 semaines après
${HONEST}` },
        ],
        temperature: 0.8, max_tokens: 4000,
      });
      return NextResponse.json({ funnel: cleanText(completion.choices[0].message.content || "") });
  },
};
