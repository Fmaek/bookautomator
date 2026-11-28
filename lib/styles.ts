export interface SavedStyle {
  id: string;
  name: string;
  styleDescription: string; // résumé de l'ADN stylistique extrait
  sampleText: string;       // texte d'exemple d'origine (tronqué)
  excerpts?: string[];      // courts passages modèles injectés en few-shot dans l'écriture
  sources?: string[];       // œuvres d'origine (domaine public) ou styles fusionnés
  stats?: StyleStats;       // mesures objectives du texte source
  createdAt: string;
}

export interface StyleStats {
  avgSentenceWords: number;  // longueur moyenne des phrases (mots)
  dialogueRatio: number;     // part des paragraphes de dialogue (0-1)
  avgParagraphWords: number;
  lexicalRichness: number;   // mots distincts / mots (sur un échantillon)
  exclamationPer1000: number;
  questionPer1000: number;
}

const KEY = "bookautomator_styles";

export function getSavedStyles(): SavedStyle[] {
  if (typeof window === "undefined") return [];
  try { return JSON.parse(localStorage.getItem(KEY) || "[]"); }
  catch { return []; }
}

export function saveStyle(style: SavedStyle): void {
  const all = getSavedStyles();
  const idx = all.findIndex(s => s.id === style.id);
  if (idx >= 0) all[idx] = style; else all.unshift(style);
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function saveAllStyles(styles: SavedStyle[]): void {
  localStorage.setItem(KEY, JSON.stringify(styles));
}

export function deleteStyle(id: string): void {
  localStorage.setItem(KEY, JSON.stringify(getSavedStyles().filter(s => s.id !== id)));
}

/**
 * Extrait le style d'un livre du domaine public (Gutenberg, Internet Archive, Wikisource) via /api/style-corpus
 * et l'enregistre dans « Mes styles ». Un même livre garde le même identifiant (pas de doublon). Lève une Error lisible.
 */
export async function absorbStyle(sourceId: string): Promise<SavedStyle> {
  const res = await fetch("/api/style-corpus", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sourceId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.styleDescription) throw new Error(data.error || `HTTP ${res.status}`);
  const style: SavedStyle = {
    id: `style-${sourceId}`,
    name: data.name,
    styleDescription: data.styleDescription,
    sampleText: (data.excerpts || []).join("\n\n").slice(0, 2000),
    excerpts: data.excerpts,
    sources: [data.source],
    stats: data.stats,
    createdAt: new Date().toISOString(),
  };
  saveStyle(style);
  return style;
}
