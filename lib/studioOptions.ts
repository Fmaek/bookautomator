// Choix proposés par le formulaire du Studio, partagés avec le pré-remplissage venu de la page Inspiration.
// Pur (sans React ni réseau) : testable avec `node --test`.
import { FICTION_STRUCTURES, NONFICTION_STRUCTURES } from "./structures.ts";
import { isFictionCategory, NOVEL_GENRES, POEM_FORMS } from "./genres.ts";
import { CATEGORIES } from "./categories.ts";

/** Styles cliquables (« Style(s) d'écriture ») selon la catégorie. */
export function subStylesFor(category: string): string[] {
  if (category.includes("Poési")) return POEM_FORMS.map(f => f.name);
  if (isFictionCategory(category)) return ["Immersif & sensoriel","Psychologique","Cinématographique","Poétique","Haletant & tendu","1ère personne","3ème omniscient","Multi-POV","Non-linéaire","Flash-backs","Gothique","Dark Academia","Cozy","Épistolaire"];
  if (category.includes("Business") || category.includes("Entrepren")) return ["Guide pratique","Storytelling entrepreneur","Leadership & vision","Étude de cas","Manifeste","Pour débutants","Basé sur des données","Anti-manuel","Méthode & framework","Biographie d'entrepreneur"];
  if (category.includes("inance") || category.includes("nvestiss")) return ["Épargne & budget","Bourse & dividendes","Immobilier","Crypto & DeFi","Liberté financière","Trading actif","Revenus passifs","Pour jeunes","Anti-dettes","FIRE method"];
  if ((category.includes("ant") || category.includes("Bien")) && !category.includes("nfant")) return ["Nutrition & alimentation","Fitness & performance","Santé mentale","Médecine naturelle","Anti-âge","Santé holistique","Santé féminine","Santé intestinale","Sommeil & récupération","Gestion du stress"];
  if (category.includes("piritual")) return ["Sagesse orientale","Foi chrétienne","Islam & soufisme","Éveil intérieur","Stoïcisme","Yoga & Ayurveda","Animisme & traditions","Méditation profonde","Chamanisme","Kabbale & mystique"];
  if (category.includes("veloppement") && !category.includes("nfant")) return ["Coach-action","Memoir & récit","Science comportementale","Philosophie pratique","Pour introvertis","Relations & amour","Carrière & ambition","Confiance en soi","Productivité","Trauma & guérison"];
  if (category.includes("uisine")) return ["Cuisine traditionnelle","Cuisine fusion","Cuisine santé","Pâtisserie & boulangerie","Végane","Cuisines africaines","Cuisine asiatique","Méditerranéenne","Street food","Cuisine rapide"];
  if (category.includes("echnolog")) return ["Tutoriel pratique","Architecture & systèmes","IA & futur","Vulgarisation","Cybersécurité","No-code / Low-code","Mobile & Apps","Cloud & DevOps","Gaming & game design","Data & ML"];
  if (category.includes("veloppement") && category.includes("nfant")) return ["Montessori","Parentalité positive","Éveil & motricité","Valeurs & émotions","Adolescents","École & apprentissage","Dys & TSA","Discipline bienveillante","Langage des signes bébé","Jeux éducatifs"];
  return ["Motivant","Storytelling","Académique","Humoristique","Dramatique"];
}

/** Tout ce que la page Inspiration transmet au Studio (sessionStorage, clé PREFILL_KEY). */
export interface StudioPrefill {
  title: string; category: string; description: string; styleId?: string;
  subStyles: string[]; styleBrief: string; categoryFocus: string;
  genre: string; universe: string; characters: { name: string; role: string; desc: string }[]; twists: string[];
  structureId: string; chapterCount: string; partCount: string; twistCount: string;
  themes: string; scenario: string;
}
export const PREFILL_KEY = "bookautomator_studio_prefill";

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const count = (v: unknown, min: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? String(n) : "";
};

/**
 * Valide un pré-remplissage (écrit par l'IA, relu depuis le navigateur) : chaque valeur doit être un choix
 * que le formulaire du Studio sait afficher, sinon elle reste vide (« Auto »).
 */
export function parseStudioPrefill(raw: unknown): StudioPrefill | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const title = str(r.title, 200);
  const category = CATEGORIES.includes(str(r.category, 80)) ? str(r.category, 80) : "";
  if (!title || !category) return null;
  const fiction = isFictionCategory(category);
  const allowedStyles = subStylesFor(category);
  const structures = fiction ? FICTION_STRUCTURES : NONFICTION_STRUCTURES;
  const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v : []).map(x => str(x, max)).filter(Boolean).slice(0, n);
  const styleId = str(r.styleId, 64);
  return {
    title, category,
    description: str(r.description, 3000),
    styleId: /^[\w-]{1,64}$/.test(styleId) ? styleId : undefined,
    subStyles: list(r.subStyles, 6, 80).filter(s => allowedStyles.includes(s)).slice(0, 4),
    styleBrief: str(r.styleBrief, 1500),
    categoryFocus: fiction ? "" : str(r.categoryFocus, 400),
    genre: fiction && NOVEL_GENRES.some(g => g.name === str(r.genre, 80)) ? str(r.genre, 80) : "",
    universe: fiction ? str(r.universe, 400) : "",
    characters: fiction ? (Array.isArray(r.characters) ? r.characters : []).slice(0, 8).map(c => {
      const o = (c || {}) as Record<string, unknown>;
      return { name: str(o.name, 60), role: str(o.role, 60), desc: str(o.desc, 300) };
    }).filter(c => c.name || c.desc) : [],
    twists: fiction ? list(r.twists, 4, 400) : [],
    structureId: structures.some(s => s.id === str(r.structureId, 60)) ? str(r.structureId, 60) : "auto",
    chapterCount: count(r.chapterCount, 3, 40),
    partCount: category.includes("Poési") ? "" : count(r.partCount, 1, 8),
    twistCount: fiction ? count(r.twistCount, 0, 6) : "",
    themes: str(r.themes, 300),
    scenario: str(r.scenario, 4000),
  };
}
