/** Idées : niches, séries, personnages, déclinaisons. */
import { NextResponse } from "next/server";
import { MODEL } from "@/lib/llm";
import { CATEGORIES } from "@/lib/categories";
import { isFictionCategory, NOVEL_GENRES } from "@/lib/genres";
import { FICTION_STRUCTURES, NONFICTION_STRUCTURES } from "@/lib/structures";
import { parseStudioPrefill, subStylesFor } from "@/lib/studioOptions";
import { memo } from "@/lib/memo";
import { type ActionHandler, cleanText, extractJson, NO_FAKE, NO_MARKDOWN } from "../shared";

const WORK_CHECK_TTL = 7 * 24 * 3600_000; // une œuvre trouvée (ou non) dans Open Library ne change pas d'un jour à l'autre

function closestCategory(label: string): string {
  const words = label.toLowerCase().split(/[^\p{L}]+/u).filter(w => w.length > 3);
  const score = (c: string) => words.filter(w => c.toLowerCase().includes(w.slice(0, 5))).length;
  const best = [...CATEGORIES].sort((a, b) => score(b) - score(a))[0];
  return score(best) > 0 ? best : "Roman / Fiction";
}

const IDEA_COUNT = 10; // idées proposées par la page Inspiration
// Pas de limite pratique au nombre de livres sources (garde-fou contre un envoi aberrant) ; le texte total reste borné.
const MAX_SOURCES = 200;
const STYLE_BUDGET = 12000; // caractères de profils de style, répartis entre tous les livres choisis

/** Choix possibles du Studio pour une catégorie, écrits dans la consigne de l'IA (elle doit choisir parmi eux). */
function studioChoices(category: string): string {
  const fiction = isFictionCategory(category);
  return [
    `"subStyles" : 1 à 3 parmi ${subStylesFor(category).join(" | ")}`,
    `"structureId" : un id parmi ${(fiction ? FICTION_STRUCTURES : NONFICTION_STRUCTURES).map(s => `${s.id} (${s.label})`).join(" | ")}`,
    fiction ? `"genre" : un parmi ${NOVEL_GENRES.map(g => g.name).join(" | ")}` : "",
  ].filter(Boolean).join("\n");
}

type Writer = { name: string; works: string[]; why: string };

/** Vrai / faux selon Open Library ; null si le catalogue ne répond pas (on ne peut alors rien conclure). */
async function workExists(author: string, title: string): Promise<boolean | null> {
  const url = `https://openlibrary.org/search.json?title=${encodeURIComponent(title)}&author=${encodeURIComponent(author)}&limit=1&fields=key`;
  const ask = async (): Promise<boolean | null> => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      const data = await res.json();
      return Number(data.numFound) > 0;
    } catch { return null; }
  };
  // Réponse gardée une semaine ; catalogue muet : une seconde tentative, et rien n'est gardé.
  return memo(`work:${url}`, WORK_CHECK_TTL, async () => (await ask()) ?? ask(), v => v !== null);
}

/**
 * L'IA invente parfois des titres ou les attribue au mauvais écrivain : chaque œuvre est cherchée dans Open Library.
 * Les œuvres introuvables sont retirées, puis les écrivains sans aucune œuvre confirmée.
 * Si le catalogue est injoignable, la liste est gardée telle quelle et signalée comme non vérifiée.
 */
async function verifyWriters(writers: Writer[]): Promise<{ writers: Writer[]; verified: boolean }> {
  const checks = await Promise.all(writers.map(w => Promise.all(w.works.map(t => workExists(w.name, t)))));
  if (checks.flat().every(c => c === null)) return { writers, verified: false };
  const kept = writers
    .map((w, i) => ({ ...w, works: w.works.filter((_, j) => checks[i][j] !== false) }))
    .filter(w => w.works.length > 0);
  return { writers: kept, verified: true };
}

/** Méthodes d'auteurs et idées renvoyées par l'IA, nettoyées et bornées (pages Inspiration). */
function parseMethodsIdeas(parsed: Record<string, unknown>) {
    const str = (v: unknown, max = 600) => cleanText(String(v ?? "")).slice(0, max);
    const list = (v: unknown, n: number) => (Array.isArray(v) ? v : []).slice(0, n).map(x => str(x, 200)).filter(Boolean);
    const methods = (Array.isArray(parsed.methods) ? parsed.methods : []).slice(0, MAX_SOURCES).map((m: Record<string, unknown>) => ({
      source: str(m.source, 200), author: str(m.author, 120), structure: str(m.structure), narration: str(m.narration),
      voice: str(m.voice), signature: list(m.signature, 6), confidence: str(m.confidence, 20),
    }));
    const ideas = (Array.isArray(parsed.ideas) ? parsed.ideas : []).slice(0, IDEA_COUNT).map((x: Record<string, unknown>) => ({
      title: str(x.title, 160),
      // Catégorie connue du Studio, sinon la plus proche par mots communs, sinon « Roman / Fiction ».
      category: CATEGORIES.includes(str(x.category, 80)) ? str(x.category, 80) : closestCategory(str(x.category, 80)), concept: str(x.concept), methodApplied: str(x.methodApplied),
      inspiredBy: list(x.inspiredBy, 5), twist: str(x.twist, 400), chapters: list(x.chapters, 10),
      audience: str(x.audience, 200), potential: str(x.potential, 300),
    })).filter((x: { title: string }) => x.title);
  return { methods, ideas };
}

type Idea = ReturnType<typeof parseMethodsIdeas>["ideas"][number];

/** Catégorie choisie sur la page Inspiration : toutes les idées y sont rangées (le modèle s'en écarte parfois). */
const forceCategory = (ideas: Idea[], wanted: unknown): Idea[] =>
  CATEGORIES.includes(String(wanted)) ? ideas.map(i => ({ ...i, category: String(wanted) })) : ideas;
type Groq = Parameters<ActionHandler>[0]["groq"];

/** Livres choisis comme sources, avec le profil de style mesuré quand il existe. */
function bookListText(raw: unknown): string {
  const books = (Array.isArray(raw) ? raw : []).slice(0, MAX_SOURCES) as { title?: string; author?: string; category?: string; summary?: string; style?: string }[];
  // Autant de livres que voulu : un budget de texte fixe est réparti entre eux, pour que la demande reste lisible par l'IA.
  const styleBudget = Math.max(250, Math.min(1500, Math.floor(STYLE_BUDGET / Math.max(books.length, 1))));
  const summaryBudget = books.length > 10 ? 150 : 400;
  return books.map((b, i) => [
    `${i + 1}. « ${String(b.title || "").slice(0, 200)} »${b.author ? ` — ${String(b.author).slice(0, 120)}` : ""} (${String(b.category || "").slice(0, 120)})`,
    b.summary ? `   Repères : ${String(b.summary).slice(0, summaryBudget)}` : "",
    b.style ? `   PROFIL STYLISTIQUE MESURÉ SUR LE TEXTE (fais-lui confiance) :\n   ${String(b.style).slice(0, styleBudget)}` : "",
  ].filter(Boolean).join("\n")).join("\n\n");
}

/**
 * Le modèle rend parfois moins d'idées que demandé (7 au lieu de 10) : un second appel court complète,
 * avec d'autres titres. En cas d'échec, on garde celles qu'on a.
 */
async function topUpIdeas(groq: Groq, ideas: Idea[], brief: string): Promise<Idea[]> {
  const missing = IDEA_COUNT - ideas.length;
  if (missing <= 0) return ideas;
  try {
    const completion = await groq.chat.completions.create({
      model: MODEL,
      messages: [
        { role: "system", content: "Tu es éditeur et professeur d'écriture. Réponds uniquement en JSON valide, en français." },
        { role: "user", content: `${brief.slice(0, 6000)}

IDÉES DÉJÀ PROPOSÉES (ne pas les reprendre, ni leurs titres) :
${ideas.map(i => `- ${i.title} (${i.category})`).join("\n")}

Propose EXACTEMENT ${missing} autres idées de livres, différentes des précédentes (angle, forme, public), qui appliquent les mêmes méthodes.
"category" doit être EXACTEMENT l'une de ces catégories : ${CATEGORIES.join(" | ")}.
JSON : {"ideas":[{"title":"…","category":"…","concept":"2-3 phrases","methodApplied":"2-3 phrases","inspiredBy":["…"],"twist":"…","chapters":["5 à 8 titres courts"],"audience":"…","potential":"1 phrase"}]}` },
      ],
      temperature: 0.9, max_tokens: 5000, response_format: { type: "json_object" },
    });
    const extra = parseMethodsIdeas(JSON.parse(extractJson(completion.choices[0].message.content || "{}"))).ideas;
    const seen = new Set(ideas.map(i => i.title.toLowerCase()));
    return [...ideas, ...extra.filter(i => !seen.has(i.title.toLowerCase()))].slice(0, IDEA_COUNT);
  } catch {
    return ideas;
  }
}

export const ideasActions: Record<string, ActionHandler> = {
    // ── MON IDÉE : styles d'écriture, écrivains et œuvres dans cette veine, puis idées de livres ──
  idea_inspiration: async ({ body, groq }) => {
      const userIdea = String(body.idea || "").trim().slice(0, 4000);
      if (userIdea.length < 15) return NextResponse.json({ error: "Écris ton idée en quelques phrases." }, { status: 400 });
      const { newCategory, newAudience } = body;
      // Livres choisis en plus de l'idée : leurs auteurs font partie des écrivains de référence.
      const chosen = bookListText(body.books);
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es éditeur, critique littéraire et professeur d'écriture. Tu connais très bien les écrivains, leurs œuvres et leurs méthodes. Tu ne cites QUE des écrivains et des titres qui existent réellement et dont tu es sûr ; dans le doute, tu t'abstiens. Réponds uniquement en JSON valide, en français." },
          { role: "user", content: `IDÉE DE L'AUTEUR :
${userIdea}
${newCategory ? `\nCatégorie imposée pour TOUTES les idées : ${String(newCategory).slice(0, 80)}` : ""}${newAudience ? `\nAudience cible : ${String(newAudience).slice(0, 200)}` : ""}
${chosen ? `\nLIVRES CHOISIS PAR L'AUTEUR COMME MODÈLES (leurs auteurs DOIVENT figurer dans "authors" et "methods", avec ces titres) :\n${chosen}\n` : ""}
1. "styles" : 4 à 6 styles d'écriture qui serviraient le mieux cette idée ; pour chacun, "name", "how" (comment écrire concrètement : narration, phrases, rythme, procédés) et "why" (pourquoi il convient à cette idée).
2. "authors" : 5 à 8 écrivains réels dont l'œuvre suit cette veine (thème, forme ou ton) ; pour chacun, "name", "works" (2 à 4 titres réels écrits par CET auteur, dans leur langue de publication d'origine, les plus proches de l'idée ; chaque titre sera vérifié dans un catalogue de bibliothèque) et "why" (le lien précis avec l'idée).
3. "methods" : pour chacun de ces écrivains, sa MÉTHODE D'ÉCRITURE (structure, narration, voix, procédés signature), "confidence" = "connue" ou "déduite".
4. "ideas" : EXACTEMENT ${IDEA_COUNT} idées de livres variées (pas moins) qui développent l'idée de l'auteur sous des angles, formes et publics différents, en appliquant les méthodes ci-dessus ; "methodApplied" dit précisément quels procédés de quels auteurs et comment ; "inspiredBy" = les auteurs mobilisés.
"category" doit être EXACTEMENT l'une de ces catégories : ${CATEGORIES.join(" | ")}.

JSON :
{"styles":[{"name":"…","how":"…","why":"…"}],
 "authors":[{"name":"…","works":["…"],"why":"…"}],
 "methods":[{"source":"œuvre de référence","author":"…","structure":"…","narration":"…","voice":"…","signature":["…"],"confidence":"connue|déduite"}],
 "ideas":[{"title":"…","category":"…","concept":"2-3 phrases","methodApplied":"2-3 phrases","inspiredBy":["auteur"],"twist":"…","chapters":["5 à 8 titres courts"],"audience":"…","potential":"1 phrase"}]}` },
        ],
        temperature: 0.8, max_tokens: 14000, response_format: { type: "json_object" },
      });
      try {
        const parsed = JSON.parse(extractJson(completion.choices[0].message.content || "{}"));
        const str = (v: unknown, max = 600) => cleanText(String(v ?? "")).slice(0, max);
        const styles = (Array.isArray(parsed.styles) ? parsed.styles : []).slice(0, 6)
          .map((x: Record<string, unknown>) => ({ name: str(x.name, 80), how: str(x.how), why: str(x.why, 400) }))
          .filter((x: { name: string }) => x.name);
        const proposed: Writer[] = (Array.isArray(parsed.authors) ? parsed.authors : []).slice(0, 8)
          .map((x: Record<string, unknown>) => ({ name: str(x.name, 120), works: (Array.isArray(x.works) ? x.works : []).slice(0, 4).map(w => str(w, 160)).filter(Boolean), why: str(x.why, 400) }))
          .filter((x: { name: string }) => x.name);
        const parsedAll = parseMethodsIdeas(parsed);
        if (!parsedAll.ideas.length) throw new Error("vide");
        const { writers: authors, verified } = await verifyWriters(proposed);
        // Les méthodes d'écrivains écartés (œuvres introuvables) ne doivent pas inspirer la suite.
        const known = new Set(authors.map(a => a.name.toLowerCase()));
        const methods = verified ? parsedAll.methods.filter(m => known.has(m.author.toLowerCase())) : parsedAll.methods;
        const ideas = await topUpIdeas(groq, parsedAll.ideas, `IDÉE DE L'AUTEUR :\n${userIdea}\n\nMÉTHODES : ${methods.map(m => `${m.author} (${m.signature.join(", ")})`).join(" ; ")}`);
        return NextResponse.json({ styles, authors, authorsVerified: verified, methods, ideas: forceCategory(ideas, newCategory) });
      } catch {
        return NextResponse.json({ error: "Réponse illisible renvoyée par l'IA, réessaie." }, { status: 502 });
      }
  },

    // ── INSPIRATION → STUDIO : configuration complète du Studio pour une idée choisie ──
  inspire_studio: async ({ body, groq }) => {
      const idea = (body.idea || {}) as Record<string, unknown>;
      const methods = (Array.isArray(body.methods) ? body.methods : []).slice(0, MAX_SOURCES) as Record<string, unknown>[];
      const text = (v: unknown, max: number) => String(v ?? "").slice(0, max);
      const category = CATEGORIES.includes(text(idea.category, 80)) ? text(idea.category, 80) : closestCategory(text(idea.category, 80));
      const fiction = isFictionCategory(category);
      if (!text(idea.title, 200).trim()) return NextResponse.json({ error: "Idée sans titre." }, { status: 400 });
      const methodText = methods.slice(0, 40).map(m => `— ${text(m.author || m.source, 120)} : structure ${text(m.structure, 400)} ; narration ${text(m.narration, 400)} ; voix ${text(m.voice, 400)} ; procédés : ${(Array.isArray(m.signature) ? m.signature : []).map(s => text(s, 120)).join(" ; ")}`).join("\n");
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es éditeur et directeur littéraire. Tu prépares la fiche de travail complète d'un livre pour un atelier d'écriture assistée. Réponds uniquement en JSON valide, en français." },
          { role: "user", content: `IDÉE RETENUE
Titre : ${text(idea.title, 200)}
Catégorie : ${category}
Concept : ${text(idea.concept, 800)}
Méthode appliquée : ${text(idea.methodApplied, 800)}
Twist : ${text(idea.twist, 400)}
Plan envisagé : ${(Array.isArray(idea.chapters) ? idea.chapters : []).map(c => text(c, 150)).join(" ; ")}
Public : ${text(idea.audience, 200)}

MÉTHODES DES AUTEURS D'INSPIRATION
${methodText || "(aucune)"}
${body.userIdea ? `\nIDÉE DE DÉPART DE L'AUTEUR (à respecter) :\n${text(body.userIdea, 3000)}` : ""}${Array.isArray(body.styles) && body.styles.length ? `\nSTYLES D'ÉCRITURE CONSEILLÉS : ${(body.styles as Record<string, unknown>[]).slice(0, 6).map(s => `${text(s.name, 80)} (${text(s.how, 300)})`).join(" ; ")}` : ""}

Remplis TOUTE la fiche du Studio pour ce livre, cohérente avec l'idée et fidèle aux méthodes ci-dessus :
"description" : ${fiction ? "thème central et ambiance du roman (2-3 phrases)" : "brief : public, ton, message principal, promesse au lecteur (3-4 phrases)"}
"styleBrief" : consignes d'écriture concrètes qui transposent les méthodes des auteurs (narration, temps, phrases, rythme, dialogues, procédés signature à employer et où) ; 4 à 6 phrases à l'impératif
${fiction ? `"universe" : époque, lieu, société
"characters" : 3 à 6 personnages [{"name","role","desc"}] (desc = traits, motivation, secret)
"twists" : 1 à 3 retournements précis
"twistCount" : nombre de twists (0-6)` : `"categoryFocus" : public précis, niveau, contexte ou secteur`}
"themes" : 3 à 6 thèmes séparés par des virgules
"scenario" : ${fiction ? "la trame complète dans l'ordre : situation initiale, déclencheur, rebondissements, climax, fin" : "le parcours du lecteur : point de départ, étapes, transformation finale"} (8 à 15 phrases)
"chapterCount" : nombre de chapitres (3-40), "partCount" : nombre de parties (1-8)
${studioChoices(category)}

JSON :
{"description":"…","styleBrief":"…",${fiction ? `"genre":"…","universe":"…","characters":[{"name":"…","role":"…","desc":"…"}],"twists":["…"],"twistCount":1,` : `"categoryFocus":"…",`}"subStyles":["…"],"structureId":"…","chapterCount":12,"partCount":1,"themes":"…","scenario":"…"}` },
        ],
        temperature: 0.7, max_tokens: 5000, response_format: { type: "json_object" },
      });
      try {
        const parsed = JSON.parse(extractJson(completion.choices[0].message.content || "{}"));
        const prefill = parseStudioPrefill({ ...parsed, title: text(idea.title, 200), category, styleId: body.styleId });
        if (!prefill) throw new Error("vide");
        return NextResponse.json({ prefill });
      } catch {
        return NextResponse.json({ error: "Fiche illisible renvoyée par l'IA, réessaie." }, { status: 502 });
      }
  },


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




    // ── AUTHOR PERSONA CREATOR ────────────────────────────────────────────────
  persona_create: async ({ body, groq }) => {
      const { realName, niche, style, values } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu crées des personas d'auteur fictifs authentiques pour l'édition indépendante. N'invente jamais de diplôme, certification, titre professionnel, chiffre de ventes, classement, prix ou nombre de clients : ces fausses preuves tromperaient les lecteurs. La crédibilité vient du vécu, de la voix et de l'approche." },
          { role: "user", content: `Persona d'auteur pour niche: "${niche}" | Style: ${style || "expert accessible"} | Valeurs: ${values || "authenticité, impact"} | Inspiration: ${realName || "non fourni"}

1. NOM DE PLUME mémorable
2. BIO COURTE (50 mots, Amazon/Kobo)
3. BIO LONGUE (150 mots, page de vente)
4. HISTOIRE D'ORIGINE (100 mots)
5. 3 ÉLÉMENTS SIGNATURE DU STYLE
6. DESCRIPTION PHOTO (pour génération IA)
7. PROFILS SOCIAUX: Instagram (150 chars) + LinkedIn + TikTok
8. 5 ACTIONS pour rendre ce persona crédible
9. LIGNE ÉDITORIALE: 3 thèmes principaux

Règle absolue : aucun mot « certifié(e) », « diplômé(e) », « best-seller », aucun classement, prix, chiffre de ventes ou nombre de clients inventé.` },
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
"ce_quils_vont_adorer" et "ce_qui_peut_les_decevoir" : uniquement des elements presents dans le contenu fourni (sans contenu, parle du genre et du sujet, jamais d'une scene ou d'un personnage invente).
"message_marketing" et "angle_marketing_principal" : n'invente aucun avis, prix, chiffre de ventes, classement ni temoignage.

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
        max_tokens: 9000, // 3 personas détaillés + le raisonnement du modèle : à 4000, le JSON était coupé
      });
      const raw = completion.choices[0].message.content?.trim() || "[]";
      try {
        const jsonStr = extractJson(raw);
        const parsed = JSON.parse(jsonStr);
        // Le modèle enveloppe parfois le tableau ({"personas":[…]}) : on prend le premier tableau trouvé.
        const avatars = Array.isArray(parsed) ? parsed : (Object.values(parsed ?? {}).find(Array.isArray) as unknown[] | undefined) ?? [parsed];
        if (avatars.length === 0 || !(avatars[0] as { prenom?: unknown })?.prenom) throw new Error("invalid");
        return NextResponse.json({ avatars });
      } catch {
        return NextResponse.json({ _error: "parse_failed", raw: raw.substring(0, 300) }, { status: 422 });
      }
  },

    // ── IP EXPANSION PLANNER ──────────────────────────────────────────────────
  ip_expansion: async ({ body, groq }) => {
      const { bookTitle, category, authorName, genre, description } = body;
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: `Tu es expert en développement de propriété intellectuelle et stratégie multi-format pour auteurs. Tu n'as aucune donnée de ventes : ne chiffre aucun revenu.\n${NO_MARKDOWN}\n${NO_FAKE}` },
          { role: "user", content: `Plan d'expansion pour "${bookTitle}" (${category}${genre ? `, ${genre}` : ""})${authorName ? ` de ${authorName}` : ""}.${description ? `\nDescription: ${String(description).slice(0, 800)}` : ""}

Adapte les produits au type de livre : un roman appelle des dérivés de fiction (livre audio, édition illustrée, nouvelles dans le même univers, adaptation), un guide pratique des outils (workbook, formation, coaching). Écarte ce qui ne convient pas à ce livre.
PHASE 1 (0-3 mois), PHASE 2 (3-6 mois), PHASE 3 (6-12 mois), PHASE 4 (12 mois et plus).

Pour chaque produit : ce que c'est en une phrase, pourquoi il convient à CE livre, effort (1 à 5), priorité (Haute, Moyenne, Basse). Termine par les 3 premières actions à faire cette semaine.` },
        ],
        temperature: 0.75, max_tokens: 3000,
      });
      return NextResponse.json({ expansion: cleanText(completion.choices[0].message.content || "") });
  },

  // Entrée : books = [{ title, author?, category, summary, style? }] ; `style` = profil stylistique extrait du texte réel
  // (domaine public) ou d'un livre de l'utilisateur. Sortie : méthodes d'écriture par source + 3 idées structurées.
  book_inspiration: async ({ body, groq }) => {
      const { newCategory, newAudience } = body;
      const books = (Array.isArray(body.books) ? body.books : []).slice(0, MAX_SOURCES) as
        { title?: string; author?: string; category?: string; summary?: string; style?: string }[];
      if (!books.length) return NextResponse.json({ error: "Sélectionne au moins un livre." }, { status: 400 });
      const bookList = bookListText(books);
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: "Tu es éditeur et professeur d'écriture. Tu connais les méthodes de travail et les techniques des grands auteurs (structure, narration, voix, rythme, procédés récurrents) et tu les transmets de façon applicable. Réponds uniquement en JSON valide." },
          { role: "user", content: `Sources d'inspiration :

${bookList}

${newCategory ? `Catégorie imposée pour TOUTES les idées : ${String(newCategory).slice(0, 80)}` : ""}
${newAudience ? `Audience cible : ${newAudience}` : ""}

${books.length > 8 ? `(${books.length} sources : une méthode par AUTEUR, pas par livre ; chaque champ en une phrase, 3 procédés signature au plus.)
` : ""}1. Pour CHAQUE source, décris la MÉTHODE D'ÉCRITURE de son auteur (pas l'histoire) : comment il construit ses livres (structure, plan, découpage), sa narration (personne, temps, point de vue), sa voix et son rythme, ses procédés signature. Si un profil stylistique mesuré est fourni, appuie-toi dessus ; sinon, utilise ce que l'on sait de l'auteur. Si tu ne connais pas l'auteur, déduis prudemment du genre et dis-le dans "confidence".
2. Puis propose EXACTEMENT ${IDEA_COUNT} idées (pas moins) de livres originaux et variées entre elles (sujets, publics, formes différents) qui APPLIQUENT concrètement ces méthodes, sans copier les histoires. Chaque idée doit reprendre au moins deux procédés signature nommés ci-dessus, et "methodApplied" dit précisément lesquels et comment (structure, narration, voix, procédé : où et pourquoi dans ce livre). Une idée qui pourrait exister sans ces auteurs ne compte pas.
"category" doit être EXACTEMENT l'une de ces catégories : ${CATEGORIES.join(" | ")}.

JSON :
{"methods":[{"source":"titre","author":"auteur","structure":"…","narration":"…","voice":"…","signature":["procédé 1","procédé 2","procédé 3"],"confidence":"mesurée|connue|déduite"}],
 "ideas":[{"title":"…","category":"…","concept":"2-3 phrases","methodApplied":"comment le livre applique les méthodes ci-dessus (2-3 phrases)","inspiredBy":["titre source"],"twist":"…","chapters":["5 à 8 titres de chapitres courts"],"audience":"…","potential":"1 phrase"}]}` },
        ],
        temperature: 0.8, max_tokens: 16000, response_format: { type: "json_object" },
      });
      try {
        const parsed = JSON.parse(extractJson(completion.choices[0].message.content || "{}"));
        const { methods, ideas: first } = parseMethodsIdeas(parsed);
        if (!first.length) throw new Error("vide");
        const ideas = await topUpIdeas(groq, first, `SOURCES :\n${bookList}\n\nMÉTHODES : ${methods.map(m => `${m.author || m.source} (${m.signature.join(", ")})`).join(" ; ")}`);
        return NextResponse.json({ methods, ideas: forceCategory(ideas, newCategory) });
      } catch {
        return NextResponse.json({ error: "Réponse illisible renvoyée par l'IA, réessaie." }, { status: 502 });
      }
  },

    // ── BOOK-TO-COURSE ────────────────────────────────────────────────────────
  book_to_course: async ({ body, groq }) => {
      const { bookTitle, category } = body;
      // Chapitres vides ignorés : ils donnaient des modules sans contenu, inventés par l'IA.
      const chapters = (Array.isArray(body.chapters) ? body.chapters : []).filter((c: { content?: string }) => c?.content?.trim()) as { title: string; content: string }[];
      if (!chapters.length) return NextResponse.json({ error: "Le livre n'a aucun chapitre écrit." }, { status: 400 });
      const chapterList = chapters
        .map((c, i) => `Module ${i + 1}: "${c.title}" — ${c.content.substring(0, 600)}`).join("\n");
      const completion = await groq.chat.completions.create({
        model: MODEL,
        messages: [
          { role: "system", content: `Tu es expert en ingénierie pédagogique et création de formations en ligne. Les leçons, exercices et quiz viennent du contenu fourni, sans inventer de faits.\n${NO_MARKDOWN}\n${NO_FAKE}` },
          { role: "user", content: `Transforme "${bookTitle}" (${category}) en formation en ligne structurée.
Chapitres: ${chapterList}

1. TITRE DE LA FORMATION + PROMESSE DE TRANSFORMATION
2. PRÉREQUIS
3. MODULES (basés sur les chapitres): titre, objectif, 3-4 leçons, exercice pratique, quiz 3 questions
4. BONUS suggérés (workbook, templates, communauté)
5. PRIX : fourchette indicative et sur quoi elle repose
6. PLATEFORME RECOMMANDÉE (Teachable, Kajabi, Gumroad...)` },
        ],
        // ~450 jetons par module (leçons, exercice, quiz) : 3000 fixes coupaient la formation après 6-8 chapitres.
        temperature: 0.75, max_tokens: Math.min(7500, Math.max(3000, 1200 + chapters.length * 450)),
      });
      return NextResponse.json({ course: cleanText(completion.choices[0].message.content || "") });
  },
};
