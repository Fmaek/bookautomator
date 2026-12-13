// Choix de la transition d'après le sens de la scène qui arrive : la coupe a une cause à l'écran.
// Le premier indice trouvé dans le texte l'emporte (c'est ce que le spectateur entend d'abord).

export type Cut = "plongee" | "choc" | "page" | "souvenir" | "fouet" | "nuit";

/** Durée de chaque transition (images à 25 i/s) : le choc est sec, le souvenir et la nuit prennent leur temps. */
export const CUT_FRAMES: Record<Cut, number> = {
  plongee: 18,
  choc: 10,
  page: 22,
  souvenir: 30,
  fouet: 12,
  nuit: 30,
};

// Débuts de mots (pas de \b : il ignore les lettres accentuées). Ordre = priorité à position égale.
const CUES: [Cut, string][] = [
  ["choc", "mort|morte|corps|cadavre|sang|cri|cris|crie|hurl|coup|frapp|tir|explos|soudain|bris|tomb|tué|tuée|meurtre|arme|gifle"],
  ["page", "carnet|lettre|livre|page|journal|écri|lit|lisait|lire|relit|registre|cahier|feuillet"],
  ["souvenir", "parfum|odeur|rêve|souvenir|mémoire|jadis|autrefois|enfance|musique|chant|jasmin"],
  ["fouet", "train|court|couru|fui|fuit|part|départ|route|voyag|file|galop|course|vite|franchi|élanc|bondi"],
  ["nuit", "nuit|sommeil|dort|endorm|plus tard|heure|aube|silence|obscurité|ténèbres"],
];
const REGEXES = CUES.map(([cut, words]) => [cut, new RegExp(`(?<!\\p{L})(?:${words})`, "iu")] as const);

export function pickCut(narration: string): Cut {
  let best: { cut: Cut; at: number } = { cut: "plongee", at: Infinity };
  for (const [cut, re] of REGEXES) {
    const at = narration.search(re);
    if (at >= 0 && at < best.at) best = { cut, at };
  }
  return best.cut;
}

/** Une transition par coupe : titre → scène 1 (plongée), puis chaque scène selon son texte, dernière → fin (nuit). */
export function cutsFor(narrations: readonly string[]): Cut[] {
  return ["plongee", ...narrations.slice(1).map(pickCut), "nuit"];
}
