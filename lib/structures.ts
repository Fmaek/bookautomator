// Catalogue des structures d'écriture, partagé entre le studio (choix) et l'API (plan + chapitres).
// Données pures : pas d'import serveur ni navigateur.

export interface StoryPhase {
  name: string;
  until: number; // fin de la phase, en fraction du livre (0-1)
}

export interface Structure {
  id: string;
  label: string;
  hint: string;      // une ligne pour l'interface
  guide: string;     // consigne donnée au modèle pour le plan
  phases: StoryPhase[];
}

const p = (...pairs: [string, number][]): StoryPhase[] => pairs.map(([name, until]) => ({ name, until }));

export const FICTION_STRUCTURES: Structure[] = [
  { id: "auto", label: "Auto (l'IA choisit)", hint: "La structure la plus adaptée au genre et au scénario",
    guide: "Choisis toi-même la structure narrative la plus adaptée au genre et au scénario (évite les 3 actes par défaut si une autre forme sert mieux l'histoire) et nomme-la dans la bible.",
    phases: p(["Ouverture", 0.2], ["Développement", 0.75], ["Dénouement", 1]) },
  { id: "three-acts", label: "Trois actes", hint: "Mise en place, confrontation, résolution",
    guide: "Structure classique en trois actes : mise en place et élément déclencheur (~25 %), confrontation avec point médian et montée de tension (~50 %), climax et résolution (~25 %).",
    phases: p(["Acte I — Mise en place", 0.25], ["Acte II — Confrontation", 0.75], ["Acte III — Climax et résolution", 1]) },
  { id: "five-acts", label: "Cinq actes (Freytag)", hint: "Exposition, montée, climax, chute, dénouement",
    guide: "Pyramide de Freytag en cinq actes : exposition, action montante, climax au centre, action descendante (conséquences), dénouement ou catastrophe.",
    phases: p(["Exposition", 0.2], ["Action montante", 0.45], ["Climax", 0.6], ["Action descendante", 0.85], ["Dénouement", 1]) },
  { id: "hero-journey", label: "Voyage du héros", hint: "Appel, seuil, épreuves, transformation, retour",
    guide: "Voyage du héros (Campbell/Vogler) : monde ordinaire, appel et refus, mentor, passage du seuil, épreuves et alliés, caverne la plus profonde, épreuve suprême, récompense, chemin du retour, résurrection, retour avec l'élixir.",
    phases: p(["Monde ordinaire et appel", 0.2], ["Passage du seuil et épreuves", 0.5], ["Épreuve suprême", 0.7], ["Retour et résurrection", 0.9], ["Retour avec l'élixir", 1]) },
  { id: "save-the-cat", label: "Save the Cat (15 temps)", hint: "Rythme de scénario hollywoodien",
    guide: "Beat sheet Save the Cat : image d'ouverture, thème énoncé, mise en place, catalyseur, débat, entrée dans l'acte 2, intrigue B, fun and games, point médian, les méchants se rapprochent, tout est perdu, nuit noire de l'âme, entrée dans l'acte 3, final, image finale.",
    phases: p(["Mise en place et catalyseur", 0.2], ["Fun and games", 0.5], ["Les méchants se rapprochent", 0.75], ["Tout est perdu", 0.8], ["Final", 1]) },
  { id: "seven-points", label: "Structure en 7 points", hint: "Accroche, pivots, pincements, résolution",
    guide: "Structure en 7 points (Dan Wells) : accroche (état initial opposé à la fin), premier pivot, premier pincement, point médian, second pincement, second pivot, résolution. Construis-la en partant de la fin.",
    phases: p(["Accroche", 0.1], ["Premier pivot", 0.3], ["Premier pincement", 0.45], ["Point médian", 0.55], ["Second pincement", 0.7], ["Second pivot", 0.85], ["Résolution", 1]) },
  { id: "kishotenketsu", label: "Kishōtenketsu", hint: "4 temps sans conflit central, bascule par surprise",
    guide: "Kishōtenketsu (structure est-asiatique en 4 temps) : ki (introduction), shō (développement), ten (bascule inattendue, élément nouveau qui recontextualise tout), ketsu (réconciliation des éléments). Pas besoin d'antagoniste ni de conflit central.",
    phases: p(["Ki — Introduction", 0.25], ["Shō — Développement", 0.5], ["Ten — Bascule", 0.75], ["Ketsu — Réconciliation", 1]) },
  { id: "fichtean", label: "Courbe de Fichte", hint: "Crises successives dès la première page",
    guide: "Courbe de Fichte : on entre directement dans l'action, puis une série de crises de plus en plus fortes (chaque chapitre ou presque en contient une) jusqu'au climax, suivi d'une chute courte.",
    phases: p(["Crise d'ouverture", 0.15], ["Crises montantes", 0.85], ["Climax et chute", 1]) },
  { id: "in-medias-res", label: "In medias res", hint: "Commencer au cœur de l'action, puis remonter",
    guide: "In medias res : le premier chapitre plonge au cœur d'un moment critique ; le contexte et les causes sont révélés ensuite par retours en arrière intégrés, jusqu'à rattraper puis dépasser la scène d'ouverture.",
    phases: p(["Au cœur de l'action", 0.15], ["Remontée vers les causes", 0.55], ["Retour au présent", 0.8], ["Au-delà de l'ouverture", 1]) },
  { id: "non-linear", label: "Non linéaire / flashbacks", hint: "Plusieurs époques entremêlées",
    guide: "Récit non linéaire : alterne deux ou plusieurs lignes temporelles (passé et présent, ou chronologie éclatée). Chaque saut temporel doit révéler une information qui change la lecture de l'autre ligne ; les lignes convergent à la fin.",
    phases: p(["Lignes temporelles posées", 0.3], ["Révélations croisées", 0.75], ["Convergence", 1]) },
  { id: "choral", label: "Récit choral (multi-points de vue)", hint: "Plusieurs narrateurs qui se répondent",
    guide: "Récit choral : 3 à 5 personnages-narrateurs alternent selon un ordre non mécanique ; chaque chapitre est porté par une voix (indique laquelle dans la feuille de route) et apporte un angle qui contredit ou complète les autres.",
    phases: p(["Présentation des voix", 0.25], ["Voix qui se croisent", 0.75], ["Vérité reconstituée", 1]) },
  { id: "epistolary", label: "Épistolaire / journal", hint: "Lettres, journaux, messages, documents",
    guide: "Récit épistolaire ou documentaire : l'histoire passe entièrement par des lettres, journaux intimes, messages, rapports ou articles. Indique dans chaque feuille de route le type de document et son auteur ; ce qui n'est pas écrit dans les documents reste hors champ.",
    phases: p(["Premiers échanges", 0.3], ["Ce que les documents trahissent", 0.8], ["Derniers écrits", 1]) },
  { id: "circular", label: "Récit circulaire", hint: "La fin rejoint le début, transformée",
    guide: "Récit circulaire : la dernière scène fait écho à la première (même lieu, même phrase ou même geste) mais le sens a changé à cause de tout ce qui s'est passé.",
    phases: p(["Point de départ", 0.2], ["Éloignement", 0.7], ["Retour transformé", 1]) },
  { id: "frame", label: "Récit à tiroirs", hint: "Histoires enchâssées dans un récit cadre",
    guide: "Récit à tiroirs : un récit cadre (quelqu'un raconte ou découvre des histoires) contient plusieurs histoires enchâssées qui se répondent ; le récit cadre est lui-même transformé à la fin par ce qu'elles révèlent.",
    phases: p(["Récit cadre", 0.15], ["Histoires enchâssées", 0.85], ["Retour au cadre", 1]) },
  { id: "mystery", label: "Enquête / whodunit", hint: "Crime, indices, fausses pistes, révélation",
    guide: "Structure d'enquête : crime ou mystère d'ouverture, enquêteur, suspects, indices loyaux semés tôt, fausses pistes, retournement, confrontation et révélation qui explique rétrospectivement tous les indices.",
    phases: p(["Le mystère", 0.15], ["Enquête et indices", 0.6], ["Fausses pistes et retournement", 0.85], ["Révélation", 1]) },
];

export const NONFICTION_STRUCTURES: Structure[] = [
  { id: "auto", label: "Auto (l'IA choisit)", hint: "La structure la plus adaptée au sujet",
    guide: "Choisis toi-même l'organisation la plus adaptée au sujet et au lecteur (pas forcément linéaire).",
    phases: p(["Ouverture", 0.2], ["Cœur du livre", 0.8], ["Clôture", 1]) },
  { id: "step-by-step", label: "Pas à pas", hint: "Progression linéaire du débutant à l'expert",
    guide: "Progression pas à pas : chaque chapitre s'appuie sur le précédent, du plus simple au plus avancé.",
    phases: p(["Bases", 0.3], ["Approfondissement", 0.75], ["Maîtrise", 1]) },
  { id: "problem-solution", label: "Problème → solution", hint: "Diagnostic d'abord, remèdes ensuite",
    guide: "Problème puis solution : les premiers chapitres décrivent et expliquent le problème et ses causes, les suivants apportent les solutions, le dernier les assemble en plan d'action.",
    phases: p(["Le problème", 0.35], ["Les causes", 0.5], ["Les solutions", 0.9], ["Plan d'action", 1]) },
  { id: "transformation", label: "Transformation (avant / après)", hint: "Le lecteur change d'état au fil du livre",
    guide: "Arc de transformation du lecteur : état de départ douloureux, prise de conscience, apprentissages, rechutes possibles, nouvel état. Chaque chapitre fait avancer ce changement.",
    phases: p(["Avant", 0.25], ["Prise de conscience", 0.45], ["Changement", 0.85], ["Après", 1]) },
  { id: "framework", label: "Méthode / framework", hint: "Une méthode nommée en étapes ou piliers",
    guide: "Méthode propriétaire : invente un nom de méthode (acronyme ou image) avec ses étapes ou piliers ; un chapitre d'introduction, un chapitre par étape ou pilier, un chapitre de mise en œuvre.",
    phases: p(["Présentation de la méthode", 0.15], ["Les étapes", 0.85], ["Mise en œuvre", 1]) },
  { id: "modules", label: "Modules indépendants", hint: "Chapitres lisibles dans n'importe quel ordre",
    guide: "Modules indépendants : chaque chapitre traite un thème complet et se lit seul ; varie la longueur et l'angle des modules.",
    phases: p(["Modules", 1]) },
  { id: "storytelling", label: "Récit + leçons", hint: "Une histoire vraie qui porte les enseignements",
    guide: "Récit et leçons : un fil narratif (histoire vécue, personnage ou entreprise) traverse le livre ; chaque chapitre raconte un épisode et en tire une leçon applicable.",
    phases: p(["Le début de l'histoire", 0.25], ["Les épreuves et leçons", 0.85], ["Ce qu'il faut en retenir", 1]) },
  { id: "case-studies", label: "Études de cas", hint: "Un cas réel ou réaliste par chapitre",
    guide: "Études de cas : chaque chapitre analyse un cas (contexte, décision, résultat, leçons) ; le dernier chapitre fait la synthèse des principes communs.",
    phases: p(["Cas", 0.9], ["Synthèse", 1]) },
  { id: "qa", label: "Questions / réponses", hint: "Chaque chapitre répond à une vraie question",
    guide: "Questions-réponses : chaque titre de chapitre est une question que se pose vraiment le lecteur, dans l'ordre où il se la pose.",
    phases: p(["Premières questions", 0.4], ["Questions avancées", 1]) },
  { id: "chronological", label: "Chronologique", hint: "Les étapes dans l'ordre du temps",
    guide: "Chronologique : les chapitres suivent l'ordre du temps (histoire d'un sujet, étapes d'une vie, d'un projet ou d'une année).",
    phases: p(["Les origines", 0.25], ["L'évolution", 0.8], ["Aujourd'hui et demain", 1]) },
  { id: "challenge", label: "Défi en N jours", hint: "Un programme jour par jour ou semaine par semaine",
    guide: "Programme-défi : le livre est un programme (jours ou semaines) ; chaque chapitre = une étape datée avec objectif, explication courte, exercice et bilan.",
    phases: p(["Démarrage", 0.2], ["Programme", 0.9], ["Bilan", 1]) },
  { id: "inverted", label: "Pyramide inversée", hint: "La conclusion d'abord, les détails ensuite",
    guide: "Pyramide inversée : le premier chapitre livre la thèse et les réponses essentielles ; les suivants approfondissent, nuancent et prouvent.",
    phases: p(["L'essentiel", 0.15], ["Approfondissements", 1]) },
];

export function findStructure(id: unknown, fiction: boolean): Structure {
  const list = fiction ? FICTION_STRUCTURES : NONFICTION_STRUCTURES;
  return list.find(s => s.id === id) || list[0];
}

/** Phase de la structure où se trouve le chapitre `index` (1-based) sur `total`. */
export function phaseAt(structure: Structure, index: number, total: number): string {
  const progress = index / Math.max(total, 1);
  return (structure.phases.find(ph => progress <= ph.until + 1e-9) || structure.phases[structure.phases.length - 1]).name;
}

/** Entier aléatoire dans [min, max] : quand l'utilisateur laisse « Auto », les livres ne se ressemblent pas. */
export function pickBetween(min: number, max: number, rand: () => number = Math.random): number {
  return min + Math.floor(rand() * (max - min + 1));
}
