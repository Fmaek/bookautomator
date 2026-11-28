// « Livre animé » : découpage d'un chapitre en scènes, mouvements de caméra (Ken Burns) et sous-titres
// calés sur la narration. Pur (sans réseau ni ffmpeg) : testable avec `node --test`.

export type Camera = "zoom-in" | "zoom-out" | "pan-left" | "pan-right";
export const CAMERAS: Camera[] = ["zoom-in", "pan-right", "zoom-out", "pan-left"];
export type VideoFormat = "16:9" | "9:16";

export interface Scene { narration: string; image: string; camera: Camera }

export const FPS = 25;
export const SCENE_PAD_S = 0.6; // silence après chaque narration, pour respirer entre deux scènes
const MAX_SUB_CHARS = 84;      // deux lignes de sous-titre au plus

// ── Musique d'ambiance : une nappe d'accords lents synthétisée par ffmpeg (aucun service, aucun droit d'auteur) ──
export type Music = "none" | "calm" | "warm" | "tense";
export const MUSICS: Music[] = ["none", "calm", "warm", "tense"];
const CHORDS: Record<Exclude<Music, "none">, number[]> = {
  calm: [110, 164.81, 220, 261.63, 329.63],   // la mineur, aéré
  warm: [130.81, 196, 246.94, 329.63, 392],   // do majeur 7
  tense: [73.42, 146.83, 155.56, 220, 233.08], // ré grave, secondes mineures
};
/**
 * Expression `aevalsrc` d'une nappe : chaque note respire lentement (période différente par note, donc pas de boucle audible).
 * Le niveau final se règle au mixage, sous la voix.
 */
export function ambientPad(music: Exclude<Music, "none">): string {
  const notes = CHORDS[music];
  const voices = notes.map((f, i) => `sin(2*PI*${f}*t)*(0.55+0.45*sin(2*PI*${(0.031 + i * 0.017).toFixed(3)}*t+${i}))`);
  return `(${voices.join("+")})/${notes.length}`;
}

// Image de secours quand le générateur d'images en ligne ne répond pas : un dégradé aux couleurs de la scène.
const MOODS: [RegExp, [string, string]][] = [
  [/\b(night|midnight|dark|moon|shadow|nuit|ténèbres)\b/i, ["0x0b1026", "0x2c3e75"]],
  [/\b(dawn|sunrise|sunset|dusk|twilight|golden|aube|crépuscule)\b/i, ["0x3a1c3f", "0xe08a3c"]],
  [/\b(forest|jungle|garden|tree|leaves|forêt|jardin)\b/i, ["0x0e2a1c", "0x5f8f4a"]],
  [/\b(sea|ocean|river|water|rain|beach|mer|fleuve|pluie)\b/i, ["0x0a2a36", "0x3d8a9c"]],
  [/\b(fire|blood|war|anger|flames|feu|guerre)\b/i, ["0x2a0808", "0xb2402a"]],
  [/\b(snow|winter|ice|neige|hiver)\b/i, ["0x2b3440", "0xc9d6e3"]],
];
/** Deux couleurs (format ffmpeg 0xRRGGBB) qui rappellent l'ambiance décrite ; ambre et prune par défaut. */
export function moodColors(prompt: string): [string, string] {
  return MOODS.find(([re]) => re.test(prompt))?.[1] ?? ["0x2a1a2e", "0xc98a4b"];
}

export function frameSize(format: VideoFormat): { w: number; h: number } {
  return format === "9:16" ? { w: 720, h: 1280 } : { w: 1280, h: 720 };
}

/**
 * Découpe un chapitre en segments de narration consécutifs (paragraphes regroupés jusqu'à `maxChars`,
 * longs paragraphes coupés entre deux phrases). Rien n'est perdu ni réécrit : la vidéo lit le vrai texte.
 */
export function segmentChapter(content: string, maxChars = 450): string[] {
  const sentences = content
    .split(/\n\s*\n/).map(p => p.replace(/\s+/g, " ").trim()).filter(Boolean)
    .flatMap(p => (p.length <= maxChars ? [p] : p.match(/[^.!?…]+[.!?…]+[»”"]?\s*|[^.!?…]+$/g) || [p]).map(s => s.trim()).filter(Boolean));
  const segments: string[] = [];
  let current = "";
  for (const s of sentences) {
    if (current && (current + " " + s).length > maxChars) { segments.push(current); current = s; }
    else current = current ? `${current} ${s}` : s;
  }
  if (current) segments.push(current);
  return segments;
}

/**
 * Regroupe les passages en scènes d'ambiance : `starts` = numéros (1-based) des passages où l'IA ouvre une scène.
 * Renvoie des plages [début, fin) qui couvrent TOUS les passages, dans l'ordre : rien n'est sauté.
 * Au-delà de `max` scènes, les plages voisines sont fusionnées.
 */
export function groupPassages(count: number, starts: unknown[], max: number): [number, number][] {
  if (count <= 0) return [];
  const valid = starts.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= count).map(n => n - 1);
  let cuts = [...new Set([0, ...valid])].sort((a, b) => a - b);
  // shortcut: trop de scènes → on garde une coupure sur deux, suffit tant que max ≥ 2.
  while (cuts.length > max) cuts = cuts.filter((_, i) => i % 2 === 0);
  return cuts.map((c, i) => [c, cuts[i + 1] ?? count]);
}

/** Filtre ffmpeg `zoompan` pour un mouvement de caméra lent qui dure exactement `frames` images. */
export function cameraFilter(camera: Camera, frames: number, w: number, h: number): string {
  const n = Math.max(1, frames);
  // Mouvement discret (6 %) : l'image installe une ambiance, elle ne s'agite pas pendant la lecture.
  const inc = (0.06 / n).toFixed(6);
  const center = "x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'";
  const moves: Record<Camera, string> = {
    "zoom-in": `z='min(zoom+${inc},1.06)':${center}`,
    "zoom-out": `z='if(eq(on,1),1.06,max(zoom-${inc},1))':${center}`,
    "pan-right": `z='1.06':x='(iw-iw/zoom)*on/${n}':y='ih/2-(ih/zoom/2)'`,
    "pan-left": `z='1.06':x='(iw-iw/zoom)*(1-on/${n})':y='ih/2-(ih/zoom/2)'`,
  };
  // Image agrandie avant le zoompan : évite le tremblement des petits déplacements.
  return `scale=${w * 2}:${h * 2}:force_original_aspect_ratio=increase,crop=${w * 2}:${h * 2},zoompan=${moves[camera]}:d=${n}:s=${w}x${h}:fps=${FPS}`;
}

// ── Tâches de rendu ──────────────────────────────────────────────────────────
export type AnimateStatus = "queued" | "running" | "done" | "error" | "cancelled";

export interface AnimateInput {
  bookId: string; bookTitle: string; chapterIndex: number; chapterTitle: string;
  format: VideoFormat; voice: string; language: string; subtitles: boolean; scenes: Scene[]; music: Music;
}
export interface AnimateJob extends AnimateInput {
  id: string; status: AnimateStatus; done: number; step: string; error?: string; seed: number;
  createdAt: number; updatedAt: number;
  fallbackImages?: number[]; // scènes (0 = première) rendues avec une carte d'ambiance faute d'image en ligne
  voiceEngine?: string; // moteur de voix retenu au premier morceau, imposé à tout le film (pas de mélange)
}

const SAFE_ID = /^[\w-]{1,64}$/;
export const MAX_ANIMATE_SCENES = 40;
export const MAX_CHAPTER_CHARS = 60000; // un chapitre entier, lu sans coupure
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, max) : "");

/** Valide une demande de livre animé ; message d'erreur en français si invalide. */
export function parseAnimateInput(body: unknown): { ok: true; value: AnimateInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Corps JSON invalide" };
  const b = body as Record<string, unknown>;
  if (typeof b.bookId !== "string" || !SAFE_ID.test(b.bookId)) return { ok: false, error: "Identifiant de livre invalide" };
  if (typeof b.voice !== "string" || !SAFE_ID.test(b.voice)) return { ok: false, error: "Voix invalide" };
  const chapterIndex = Number(b.chapterIndex);
  if (!Number.isInteger(chapterIndex) || chapterIndex < 0 || chapterIndex > 500) return { ok: false, error: "Numéro de chapitre invalide" };
  const rawScenes = Array.isArray(b.scenes) ? b.scenes : [];
  if (!rawScenes.length || rawScenes.length > MAX_ANIMATE_SCENES) return { ok: false, error: `Entre 1 et ${MAX_ANIMATE_SCENES} scènes` };
  const scenes: Scene[] = rawScenes.map((s: unknown, i: number) => {
    const r = (s || {}) as Record<string, unknown>;
    return {
      narration: clean(r.narration, MAX_CHAPTER_CHARS),
      image: clean(r.image, 900),
      camera: CAMERAS.includes(r.camera as Camera) ? r.camera as Camera : CAMERAS[i % CAMERAS.length],
    };
  });
  if (scenes.some(s => !s.narration || !s.image)) return { ok: false, error: "Chaque scène doit avoir une narration et une image" };
  return { ok: true, value: {
    bookId: b.bookId, bookTitle: clean(b.bookTitle, 200), chapterIndex, chapterTitle: clean(b.chapterTitle, 200),
    format: b.format === "9:16" ? "9:16" : "16:9", voice: b.voice,
    language: typeof b.language === "string" && /^[a-z]{2}$/.test(b.language) ? b.language : "fr",
    subtitles: b.subtitles !== false, scenes,
    music: MUSICS.includes(b.music as Music) ? b.music as Music : "none",
  } };
}

const srtTime = (s: number) => {
  const ms = Math.max(0, Math.round(s * 1000));
  const p = (v: number, l = 2) => String(v).padStart(l, "0");
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

function cuesOf(text: string): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const cues: string[] = [];
  let line = "";
  for (const w of words) {
    if (line && (line + " " + w).length > MAX_SUB_CHARS) { cues.push(line); line = w; }
    else line = line ? `${line} ${w}` : w;
    if (/[.!?…]$/.test(w) && line.length > MAX_SUB_CHARS / 2) { cues.push(line); line = ""; }
  }
  if (line) cues.push(line);
  return cues;
}

/**
 * Sous-titres SRT d'une narration lue en plusieurs morceaux de voix : chaque morceau a sa durée mesurée,
 * ses lignes s'y répartissent au prorata de leur longueur. Le décalage ne s'accumule donc pas sur une longue scène.
 */
export function subtitlesForParts(parts: { text: string; seconds: number }[]): string {
  const blocks: string[] = [];
  let start = 0;
  for (const { text, seconds } of parts) {
    const cues = cuesOf(text);
    const total = cues.reduce((n, c) => n + c.length, 0) || 1;
    let t = start;
    for (const c of cues) {
      const d = (c.length / total) * seconds;
      blocks.push(`${blocks.length + 1}\n${srtTime(t)} --> ${srtTime(t + d)}\n${c}\n`);
      t += d;
    }
    start += seconds;
  }
  return blocks.join("\n");
}

export interface WordTiming { text: string; startMs: number; endMs: number }

/**
 * Horodatage mot à mot (sous-titres karaoké du rendu Remotion) : dans chaque morceau de voix, les mots se
 * partagent sa durée mesurée au prorata de leur longueur.
 * shortcut: estimation, pas un alignement sur l'audio ; passer à Whisper (mots horodatés) si le décalage gêne.
 */
export function wordTimings(parts: { text: string; seconds: number }[]): WordTiming[] {
  const out: WordTiming[] = [];
  let start = 0;
  for (const { text, seconds } of parts) {
    const words = text.split(/\s+/).filter(Boolean);
    const weight = (w: string) => w.replace(/[^\p{L}\p{N}]/gu, "").length + 1;
    const total = words.reduce((n, w) => n + weight(w), 0) || 1;
    let t = start;
    for (const w of words) {
      const d = (weight(w) / total) * seconds;
      out.push({ text: w, startMs: Math.round(t * 1000), endMs: Math.round((t + d) * 1000) });
      t += d;
    }
    start += seconds;
  }
  return out;
}

/** Sous-titres SRT d'une narration lue d'un seul tenant. */
export function subtitlesFor(narration: string, voiceSeconds: number): string {
  return subtitlesForParts([{ text: narration, seconds: voiceSeconds }]);
}
