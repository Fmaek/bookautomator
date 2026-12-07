import { NextRequest, NextResponse } from "next/server";
import { request as httpsReq } from "https";
import { createLlm, MODEL } from "@/lib/llm";

// Un faux chiffre, un faux témoignage ou une fausse citation publiés trompent le lecteur (pratique commerciale trompeuse).
const HONEST = "\nN'invente aucun chiffre, statistique, pourcentage, nombre de lecteurs ou de livres lus, avis, témoignage ni résultat obtenu. Ne prétends pas que des lecteurs ont été transformés. Appuie-toi seulement sur les informations du livre fournies.";

// ── Augmenter le timeout Vercel (60s max sur Hobby, 300s sur Pro) ─────────────
export const maxDuration = 60;

// ── HuggingFace Router ────────────────────────────────────────────────────────
const HF_HOST    = "router.huggingface.co";
const HF_PATH    = "/v1/chat/completions";

// Cascade : 7B d'abord (rapide ~10-20s), 72B en fallback (lent ~40-60s)
const MODELS = [
  "Qwen/Qwen2.5-7B-Instruct",
  "Qwen/Qwen2.5-72B-Instruct",
];

// Requête HTTPS via module natif Node.js (contourne fetch/polyfill Vercel)
function httpsPost(host: string, path: string, headers: Record<string, string>, body: string, timeoutMs: number): Promise<{ status: number; body: string; headers: Record<string, string> }> {
  return new Promise((resolve, reject) => {
    const bodyBuf = Buffer.from(body, "utf-8");
    const req = httpsReq(
      { hostname: host, path, method: "POST", headers: { ...headers, "Content-Length": bodyBuf.length } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({
          status: res.statusCode ?? 0,
          body: Buffer.concat(chunks).toString("utf-8"),
          headers: res.headers as Record<string, string>,
        }));
      }
    );
    req.setTimeout(timeoutMs, () => { req.destroy(); reject(new Error(`Timeout ${timeoutMs}ms`)); });
    req.on("error", reject);
    req.write(bodyBuf);
    req.end();
  });
}

async function callQwen(
  hfToken: string,
  messages: { role: "system" | "user" | "assistant"; content: string }[],
  maxTokens = 1800,
  temperature = 0.90
): Promise<string> {
  let lastError = "";
  const sys = messages[0]?.role === "system" ? [{ ...messages[0], content: messages[0].content + HONEST }, ...messages.slice(1)] : messages;
  messages = sys;
  const groqKey = process.env.GROQ_API_KEY;
  if (groqKey) {
    try {
      const c = await createLlm(groqKey).chat.completions.create({ model: MODEL, messages, max_tokens: maxTokens, temperature });
      const content = c.choices?.[0]?.message?.content ?? "";
      if (content.trim()) return content;
      lastError = "réponse vide du moteur principal";
    } catch (e) { lastError = String(e); }
  }
  if (!hfToken) throw new Error(`Indisponible — ${lastError || "aucune clé d'IA configurée"}`);
  for (const model of MODELS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const body = JSON.stringify({ model, messages, max_tokens: maxTokens, temperature, stream: false });
        const res = await httpsPost(HF_HOST, HF_PATH, {
          Authorization: `Bearer ${hfToken}`,
          "Content-Type": "application/json",
        }, body, 25_000); // 25s par modèle, 2 modèles = 50s < maxDuration 60s

        if (res.status === 503 || res.status === 429) {
          const wait = Math.min(parseInt(res.headers["retry-after"] || "10", 10) * 1000, 12_000);
          await new Promise(r => setTimeout(r, wait));
          continue;
        }
        if (res.status >= 400) {
          lastError = `HF ${res.status}: ${res.body.substring(0, 200)}`;
          break; // modèle suivant
        }
        const data = JSON.parse(res.body) as {
          choices?: { message: { content: string } }[];
          error?: string;
        };
        // HF Router peut retourner 200 avec un body d'erreur (ex: quota, modèle indispo)
        if (data.error) {
          lastError = `HF error: ${data.error.substring(0, 200)}`;
          console.warn(`[callQwen] ${model}: ${lastError}`);
          break; // modèle suivant
        }
        const content = data.choices?.[0]?.message?.content ?? "";
        if (!content.trim()) {
          lastError = `Réponse vide du modèle ${model}`;
          console.warn(`[callQwen] ${model}: réponse vide`);
          break; // modèle suivant
        }
        return content;
      } catch (e) {
        lastError = String(e);
        console.error(`[callQwen] ${model} attempt ${attempt}:`, lastError);
        if (attempt === 0) await new Promise(r => setTimeout(r, 1_500));
      }
    }
  }
  throw new Error(`Indisponible — ${lastError}`);
}

// ── Extraction JSON robuste ────────────────────────────────────────────────────
function extractJson(raw: string): string {
  // Retire les blocs markdown
  const clean = raw.replace(/```json\s*/gi, "").replace(/```\s*/g, "").trim();
  // Objet d'abord : tous les scripts sont des objets. Essayer le tableau d'abord renvoyait
  // `variants` ou `scenes` seuls (Citation et Book Trailer échouaient toujours).
  const obj = clean.match(/\{[\s\S]*\}/);
  const arr = clean.match(/\[[\s\S]*\]/);
  if (!obj && arr) { try { JSON.parse(arr[0]); return arr[0]; } catch { /* continue */ } }
  if (obj) { try { JSON.parse(obj[0]); return obj[0]; } catch {
    // Tente réparations courantes : virgules traînantes, clés non quotées
    const fixed = obj[0]
      .replace(/,\s*([}\]])/g, "$1")       // virgule trailing
      .replace(/(['"])?(\w+)(['"])?\s*:/g, '"$2":'); // clés en string
    try { JSON.parse(fixed); return fixed; } catch { /* abandon */ }
  }}
  return "{}";
}

async function parseJson(raw: string): Promise<Record<string, unknown>> {
  try { return JSON.parse(extractJson(raw)); }
  catch { return {}; }
}

// ── Contexte livre ────────────────────────────────────────────────────────────
function buildBookContext(b: {
  bookTitle: string; category?: string; description?: string;
  targetAudience?: string; chapters?: { title: string; content?: string }[];
  themes?: string; price?: number;
}) {
  const excerpts = (b.chapters || [])
    .slice(0, 3)
    .map((c, i) => `Chapitre ${i + 1} "${c.title}": ${(c.content || "").substring(0, 250)}`)
    .filter(Boolean).join("\n");
  const chapterTitles = (b.chapters || []).slice(0, 6).map(c => `"${c.title}"`).join(", ");
  return `
LIVRE: "${b.bookTitle}"
CATÉGORIE: ${b.category || "Non-fiction"}
${b.description ? `RÉSUMÉ: ${b.description.substring(0, 400)}` : ""}
${b.targetAudience ? `AUDIENCE: ${b.targetAudience}` : ""}
${b.themes ? `THÈMES: ${b.themes}` : ""}
${chapterTitles ? `CHAPITRES: ${chapterTitles}` : ""}
${excerpts ? `EXTRAITS:\n${excerpts}` : ""}`.trim();
}

const EMOTIONAL_TRIGGERS: Record<string, string> = {
  "développement personnel": "désir de croissance, peur de stagner, aspiration au meilleur soi",
  "self-help":               "désir de croissance, peur de stagner, aspiration au meilleur soi",
  "business":                "peur de l'échec financier, désir de liberté, ambition de réussite",
  "finance":                 "peur de manquer d'argent, désir de richesse, sécurité future",
  "romance":                 "désir d'amour, peur de la solitude, nostalgie, évasion",
  "thriller":                "suspense, curiosité morbide, adrénaline, besoin de résolution",
  "fantasy":                 "évasion, émerveillement, héroïsme, monde alternatif",
  "sci-fi":                  "curiosité intellectuelle, futur, survie, identité humaine",
  "spiritualité":            "sens de la vie, paix intérieure, connexion, transformation",
  "santé":                   "peur de la maladie, désir de vitalité, longévité",
  "policier":                "suspense, justice, mystère, tension narrative",
  "cuisine":                 "plaisir sensoriel, créativité, partage, fierté culinaire",
  "jeunesse":                "aventure, identité, amitié, découverte de soi",
};
function getTriggers(category: string) {
  const cat = category?.toLowerCase() || "";
  return Object.entries(EMOTIONAL_TRIGGERS).find(([k]) => cat.includes(k))?.[1]
    || "curiosité, désir de changement, aspiration à mieux";
}

// ── TEASER (15s) ──────────────────────────────────────────────────────────────
async function generateTeaser(hf: string, ctx: string, triggers: string) {
  const raw = await callQwen(hf, [
    {
      role: "system",
      content: `Tu es un expert copywriter et créateur de contenus viraux (TikTok, Reels, Shorts).
Tu maîtrises : Pattern Interrupt, PAS (Problème-Agitation-Solution), AIDA, hooks viraux.
Objectif : teaser vidéo 15s qui stoppe le scroll en < 2 secondes.
Règles : hook = choc cognitif ou promesse impossible à ignorer. Style "big" = MAJUSCULES 3-6 mots max. CTA = urgence irrésistible.
RÉPONDS UNIQUEMENT EN JSON VALIDE, AUCUN AUTRE TEXTE.`
    },
    {
      role: "user",
      content: `${ctx}\nDÉCLENCHEURS: ${triggers}\n\nJSON EXACT:\n{\n  "hooks": ["HOOK 1 pattern interrupt", "HOOK 2 question douleur", "HOOK 3 promesse tirée du livre"],\n  "slides": [\n    {"text": "HOOK PRINCIPAL", "duration": 2, "style": "big"},\n    {"text": "problème ressenti par l'audience", "duration": 2.5, "style": "normal"},\n    {"text": "CE QUE CE LIVRE CHANGE", "duration": 2.5, "style": "big"},\n    {"text": "résultat concret promis", "duration": 2.5, "style": "normal"},\n    {"text": "LIEN EN BIO — DISPONIBLE MAINTENANT", "duration": 3, "style": "cta"}\n  ],\n  "captions": {\n    "instagram": "caption Instagram 200-300 mots + 15 hashtags",\n    "tiktok": "caption TikTok 50-80 mots + 6 hashtags viraux",\n    "youtube": "description YouTube Shorts 80-120 mots + mots-clés SEO"\n  }\n}`
    }
  ], 1600, 0.92);
  return parseJson(raw);
}

// ── CITATION (12s) ────────────────────────────────────────────────────────────
async function generateCitation(hf: string, ctx: string, triggers: string) {
  const raw = await callQwen(hf, [
    {
      role: "system",
      content: `Tu es expert en extraction et mise en valeur de citations pour les réseaux sociaux.
3 styles : Philosophique (fait réfléchir), Émotionnel (touche le cœur), Provocateur (dérange et intrigue).
Citation = autonome (compréhensible sans contexte), courte (max 2 phrases), mémorable.
"quote" = phrase recopiée MOT POUR MOT depuis les EXTRAITS fournis (elle sera affichée entre guillemets comme venant du livre). Sans extrait, "quote" = phrase d'accroche sur le thème, jamais présentée comme tirée du livre.
RÉPONDS UNIQUEMENT EN JSON VALIDE.`
    },
    {
      role: "user",
      content: `${ctx}\nDÉCLENCHEURS: ${triggers}\n\nJSON EXACT:\n{\n  "variants": [\n    {\n      "style_name": "Philosophique",\n      "intro": "courte phrase d'intro créant la curiosité",\n      "quote": "citation principale forte et autonome (1-2 phrases percutantes)",\n      "punchline": "phrase conclusive qui claque",\n      "caption_instagram": "caption Instagram + hashtags",\n      "caption_tiktok": "caption TikTok court + hashtags viraux"\n    },\n    {"style_name": "Émotionnel", "intro": "...", "quote": "...", "punchline": "...", "caption_instagram": "...", "caption_tiktok": "..."},\n    {"style_name": "Provocateur", "intro": "...", "quote": "...", "punchline": "...", "caption_instagram": "...", "caption_tiktok": "..."}\n  ]\n}`
    }
  ], 1600, 0.93);
  return parseJson(raw);
}

// ── PROMO REEL (30s) ──────────────────────────────────────────────────────────
async function generatePromo(hf: string, ctx: string, triggers: string) {
  const raw = await callQwen(hf, [
    {
      role: "system",
      content: `Tu es directeur créatif spécialisé en vidéos promotionnelles pour livres et infoproduits.
Tu utilises PAS (Problème → Agitation → Solution) + Before/After/Bridge.
Sois SPÉCIFIQUE (ce que le livre contient vraiment), ÉMOTIONNEL (touche la vraie douleur), CRÉDIBLE.
RÉPONDS UNIQUEMENT EN JSON VALIDE.`
    },
    {
      role: "user",
      content: `${ctx}\nDÉCLENCHEURS: ${triggers}\n\nJSON EXACT:\n{\n  "headline": "accroche ultra-percutante",\n  "angle_a": {\n    "name": "Angle Problème",\n    "slides": [\n      {"text": "LE PROBLÈME", "subtext": "douleur spécifique", "duration": 4, "style": "big"},\n      {"text": "Et si ce n'était pas ta faute?", "subtext": "réencadrage", "duration": 4, "style": "normal"},\n      {"text": "CE LIVRE EXPLIQUE POURQUOI", "subtext": "promesse", "duration": 4, "style": "big"},\n      {"text": "Bénéfice 1 concret", "subtext": "ce que le livre apporte", "duration": 4, "style": "normal"},\n      {"text": "Bénéfice 2 concret", "subtext": "ce que le livre apporte", "duration": 4, "style": "normal"},\n      {"text": "DÉCOUVRE-LE MAINTENANT", "subtext": "Lien en bio", "duration": 10, "style": "cta"}\n    ]\n  },\n  "angle_b": {\n    "name": "Angle Transformation",\n    "slides": [\n      {"text": "AVANT CE LIVRE", "subtext": "situation de départ douloureuse", "duration": 4, "style": "big"},\n      {"text": "APRÈS…", "subtext": "transformation désirable", "duration": 4, "style": "big"},\n      {"text": "Ce que tu vas apprendre", "subtext": "bénéfice principal", "duration": 4, "style": "normal"},\n      {"text": "Ce que tu vas ressentir", "subtext": "état cible", "duration": 4, "style": "normal"},\n      {"text": "Ce que ça va changer", "subtext": "impact concret", "duration": 4, "style": "normal"},\n      {"text": "COMMENCE AUJOURD'HUI", "subtext": "Lien en bio", "duration": 10, "style": "cta"}\n    ]\n  },\n  "captions": {"instagram": "...", "tiktok": "...", "youtube": "..."}\n}`
    }
  ], 1800, 0.88);
  return parseJson(raw);
}

// ── BOOK TRAILER (45s) ───────────────────────────────────────────────────────
async function generateBooktrailer(hf: string, ctx: string, triggers: string) {
  const raw = await callQwen(hf, [
    {
      role: "system",
      content: `Tu es scénariste de bandes-annonces cinéma et book trailers style Netflix.
Structure : Monde ordinaire → Déséquilibre → Quête → Tension → Climax → Appel à l'action.
Texte à l'écran : court et percutant. Narration off : riche et évocatrice.
Crée des métaphores visuelles fortes. Ellipses pour le suspense.
RÉPONDS UNIQUEMENT EN JSON VALIDE.`
    },
    {
      role: "user",
      content: `${ctx}\nDÉCLENCHEURS: ${triggers}\n\nJSON EXACT:\n{\n  "title": "titre accrocheur",\n  "logline": "description 1 phrase style synopsis film",\n  "scenes": [\n    {"id": 1, "text": "texte écran court", "narration": "voix off évocatrice", "duration": 5, "style": "intro", "visual_cue": "suggestion visuelle Wan2.1"},\n    {"id": 2, "text": "...", "narration": "...", "duration": 6, "style": "tension", "visual_cue": "..."},\n    {"id": 3, "text": "...", "narration": "...", "duration": 6, "style": "reveal", "visual_cue": "..."},\n    {"id": 4, "text": "...", "narration": "...", "duration": 6, "style": "tension", "visual_cue": "..."},\n    {"id": 5, "text": "...", "narration": "...", "duration": 7, "style": "climax", "visual_cue": "..."},\n    {"id": 6, "text": "titre exact du livre", "narration": "disponible maintenant", "duration": 8, "style": "title", "visual_cue": "fade to black"}\n  ],\n  "full_narration": "script voix off complet (60-80 mots, style cinéma)",\n  "music_vibe": "style musical idéal",\n  "captions": {"instagram": "...", "tiktok": "...", "youtube": "..."}\n}`
    }
  ], 2000, 0.90);
  return parseJson(raw);
}

// ── SHORTS / REEL (60s) ──────────────────────────────────────────────────────
async function generateShorts(hf: string, ctx: string, triggers: string) {
  const raw = await callQwen(hf, [
    {
      role: "system",
      content: `Tu es créateur viral avec 5M+ abonnés TikTok/YouTube Shorts.
Formules qui explosent les vues : "POV: tu viens de réaliser que...", "Personne ne te dit la vérité sur...", "Ce que personne n'ose dire sur...".
Script : naturel, comme quelqu'un qui parle à son téléphone. Texte écran : max 6 mots.
RÉPONDS UNIQUEMENT EN JSON VALIDE.`
    },
    {
      role: "user",
      content: `${ctx}\nDÉCLENCHEURS: ${triggers}\n\nJSON EXACT:\n{\n  "hooks": [\n    "HOOK VIRAL 1 — style POV ou personne ne te dit que...",\n    "HOOK VIRAL 2 — question qui touche la douleur",\n    "HOOK VIRAL 3 — révélation tirée du livre"\n  ],\n  "script": "script complet parlé à voix haute (150-170 mots, ton décontracté et direct)",\n  "segments": [\n    {"label": "Hook (0-3s)", "text": "phrase d'ouverture choc", "onscreen": "TEXTE COURT"},\n    {"label": "Problème (3-12s)", "text": "douleur de l'audience", "onscreen": "MOTS CLÉS"},\n    {"label": "Agitation (12-22s)", "text": "pourquoi c'est grave", "onscreen": "IMPACT"},\n    {"label": "Solution (22-40s)", "text": "ce que le livre apporte", "onscreen": "CE QUE TU APPRENDS"},\n    {"label": "Extrait (40-52s)", "text": "phrase tirée des extraits du livre", "onscreen": "EXTRAIT"},\n    {"label": "CTA (52-60s)", "text": "appel à l'action urgent", "onscreen": "LIEN EN BIO 👇"}\n  ],\n  "onscreenText": ["TEXTE 1 (6 mots max)", "TEXTE 2", "TEXTE 3", "TEXTE 4", "TEXTE 5"],\n  "captions": {"instagram": "...", "tiktok": "...", "youtube": "..."}\n}`
    }
  ], 2200, 0.93);
  return parseJson(raw);
}

// ── Main handler ──────────────────────────────────────────────────────────────
export async function POST(req: NextRequest) {
  const hfToken = process.env.HF_TOKEN || "";

  const body = await req.json().catch(() => null) as {
    type: string; bookTitle: string; category?: string; description?: string;
    targetAudience?: string; themes?: string; price?: number;
    chapters?: { title: string; content?: string }[];
  } | null;
  if (!body || typeof body !== "object" || (body.chapters !== undefined && !Array.isArray(body.chapters)))
    return NextResponse.json({ error: "Corps JSON invalide" }, { status: 400 });

  const ctx = buildBookContext(body);
  const triggers = getTriggers(body.category || "");

  try {
    let result: Record<string, unknown>;
    switch (body.type) {
      case "teaser":      result = await generateTeaser(hfToken, ctx, triggers); break;
      case "citation":    result = await generateCitation(hfToken, ctx, triggers); break;
      case "promo":       result = await generatePromo(hfToken, ctx, triggers); break;
      case "booktrailer": result = await generateBooktrailer(hfToken, ctx, triggers); break;
      case "shorts":      result = await generateShorts(hfToken, ctx, triggers); break;
      default:            return NextResponse.json({ error: "Type inconnu" }, { status: 400 });
    }
    // Si le JSON extrait est vide (aucun champ utile) → erreur explicite
    const hasContent = Object.keys(result).length > 0 && (
      result.slides || result.scenes || result.variants || result.segments || result.hooks
      || result.angle_a || result.angle_b // Promo Reel : slides rangés par angle
    );
    if (!hasContent) {
      console.error("[video-script] Résultat vide pour type:", body.type, "result:", JSON.stringify(result).slice(0, 100));
      return NextResponse.json({
        error: "Génération du script échouée",
        detail: "Le modèle a retourné une réponse vide ou non-parseable. Réessaie dans quelques secondes.",
      }, { status: 500 });
    }
    return NextResponse.json(result);
  } catch (e) {
    console.error("[video-script]", e);
    const msg = String(e);
    return NextResponse.json({
      error: "Génération du script échouée",
      detail: msg.includes("401") ? "Token HuggingFace invalide ou expiré" :
              msg.includes("429") ? "Limite de taux HuggingFace atteinte — réessaie dans 1 minute" :
              msg.includes("503") ? "Modèle en cours de chargement — réessaie dans 30 secondes" :
              msg,
    }, { status: 500 });
  }
}
