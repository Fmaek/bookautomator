// Types d'œuvre, genres et formes poétiques — partagé entre le studio (choix) et l'API (consignes).
// Données pures : pas d'import serveur ni navigateur.

export interface Entry {
  name: string;
  guide: string; // conventions du genre / de la forme, données au modèle
}

export interface GenreFamily {
  family: string;
  genres: Entry[];
}

const e = (name: string, guide: string): Entry => ({ name, guide });

// ── Genres de fiction ─────────────────────────────────────────────────────────
export const NOVEL_GENRE_FAMILIES: GenreFamily[] = [
  { family: "Policier & suspense", genres: [
    e("Polar / enquête policière", "Un crime, un enquêteur (policier, détective, amateur), des suspects, des indices loyaux semés tôt, des fausses pistes, une résolution logique qui éclaire tout rétrospectivement."),
    e("Roman noir", "Monde urbain ou social sombre, personnages moralement ambigus, violence et désillusion ; l'enquête compte moins que la critique sociale et la fatalité."),
    e("Thriller", "Course contre la montre, menace concrète et croissante, chapitres courts, rebondissements réguliers, héros sous pression jusqu'au climax."),
    e("Thriller psychologique", "Tension mentale, narrateur ou perception peu fiables, manipulation, secret intime ; l'ennemi peut être proche ou intérieur."),
    e("Espionnage", "Agents, doubles jeux, informations cachées, géopolitique crédible, loyautés trahies, opérations et filatures précises."),
    e("Cosy mystery", "Enquête sans violence graphique, petite communauté chaleureuse, détective amateur attachant, humour léger, résolution rassurante."),
    e("Policier historique", "Enquête ancrée dans une époque passée documentée : mœurs, techniques et langage d'époque, sans anachronisme."),
    e("Procédural / judiciaire", "Méthodes réalistes de la police scientifique ou du tribunal, procédure, expertise et stratégie d'audience au cœur du récit."),
  ]},
  { family: "Imaginaire", genres: [
    e("Fantasy", "Monde secondaire cohérent (géographie, histoire, système de magie avec règles et coût), quête, peuples et enjeux à grande échelle."),
    e("Dark fantasy", "Fantasy sombre et brutale, magie dangereuse, morale grise, horreur possible, peu de héros purs."),
    e("Science-fiction", "Une idée scientifique ou technologique extrapolée avec rigueur, et ses conséquences humaines et sociales."),
    e("Space opera", "Aventure épique à l'échelle galactique : empires, flottes, civilisations, voyages interstellaires."),
    e("Dystopie", "Société oppressive présentée comme normale, système de contrôle précis, héros qui prend conscience et résiste."),
    e("Post-apocalyptique", "Monde après l'effondrement : survie, ressources rares, nouvelles règles sociales, traces de l'ancien monde."),
    e("Cyberpunk", "Haute technologie et bas-fonds : mégacorporations, implants, réseaux, marginaux qui piratent le système."),
    e("Steampunk", "Technologie à vapeur anachronique, esthétique XIXe siècle, inventions mécaniques, aventure."),
    e("Uchronie", "L'histoire bascule à un point de divergence précis ; le monde qui en découle est logique et détaillé."),
    e("Fantastique", "Le surnaturel surgit dans le réel quotidien ; hésitation entre explication rationnelle et inexplicable."),
    e("Horreur", "Peur qui monte, menace (surnaturelle ou humaine) révélée progressivement, vulnérabilité des personnages, atmosphère oppressante."),
    e("Réalisme magique", "Le merveilleux est traité comme banal dans un monde réaliste, sans explication ; ton naturel, portée symbolique."),
    e("Afrofuturisme", "Futurs, technologies et mythes imaginés depuis les cultures africaines et afrodescendantes, avec leurs langues, spiritualités et histoires."),
  ]},
  { family: "Sentiments", genres: [
    e("Romance", "La relation amoureuse est l'intrigue principale : rencontre, attirance, obstacles crédibles, crise, fin heureuse ou porteuse d'espoir."),
    e("Romance historique", "Histoire d'amour dans une époque documentée dont les règles sociales créent les obstacles."),
    e("Comédie romantique", "Romance au ton léger : quiproquos, dialogues vifs, situations comiques, fin heureuse."),
    e("Feel-good", "Récit lumineux et réconfortant : personnage en difficulté qui se reconstruit grâce aux autres, humour tendre."),
  ]},
  { family: "Littérature générale", genres: [
    e("Drame", "Conflits humains graves (deuil, trahison, injustice), personnages profonds, émotion retenue, conséquences irréversibles."),
    e("Roman psychologique", "L'action principale est intérieure : motivations, contradictions, évolution d'une conscience."),
    e("Roman social", "Un milieu, une classe ou une injustice décrits avec précision à travers des destins individuels."),
    e("Roman d'apprentissage", "Un jeune personnage se forme au contact du monde : épreuves, rencontres, désillusions, maturité."),
    e("Saga familiale", "Plusieurs générations d'une même famille, secrets transmis, époques successives, maisons et héritages."),
    e("Autofiction", "Récit à la première personne mêlant vécu de l'auteur et invention, ton intime et réflexif."),
    e("Historique", "Époque reconstituée avec précision (faits, objets, langage), personnages fictifs ou réels pris dans la grande histoire."),
    e("Aventure", "Voyage, dangers, découvertes, action physique, héros débrouillard, décors dépaysants."),
    e("Guerre", "Conflit armé vu à hauteur d'humain : peur, fraternité, horreur, choix moraux, vérité historique."),
    e("Western", "Frontière, grands espaces, loi et violence, duels moraux autant que physiques."),
    e("Satire", "Exagération et ironie pour dénoncer travers sociaux, puissants ou institutions."),
    e("Comédie / humour", "Situations et personnages comiques, rythme, chutes, absurde ou humour de caractère."),
    e("Gothique", "Lieux anciens et inquiétants, secrets de famille, passions excessives, atmosphère de mystère."),
  ]},
];

export const NOVEL_GENRES: Entry[] = NOVEL_GENRE_FAMILIES.flatMap(f => f.genres);

// ── Formes et tons poétiques ──────────────────────────────────────────────────
// Les 8 premiers ont déjà des consignes détaillées dans l'API ; les autres prennent celles-ci.
export const POEM_FORMS: Entry[] = [
  e("Romantique", ""), e("Élégie / Triste", ""), e("Mélancolique", ""), e("Mystique", ""),
  e("Satirique", ""), e("Haïku", ""), e("Sonnet", ""), e("Vers libre", ""),
  e("Lyrique", "Expression directe et musicale d'un sentiment personnel, images sensibles, rythme chantant."),
  e("Épique", "Souffle héroïque : exploits, combats ou destins collectifs, images grandioses, rythme ample."),
  e("Engagée", "Poème qui défend une cause ou dénonce une injustice : images frappantes, adresse au lecteur, force du message."),
  e("Onirique", "Logique du rêve : images surréelles enchaînées par association, métamorphoses, frontière floue entre réel et songe."),
  e("Prose poétique", "Paragraphes en prose, sans vers, mais à la musicalité, aux images et au rythme pleinement poétiques."),
  e("Poème en prose", "Texte bref en prose (à la Baudelaire ou Rimbaud), autonome, dense, fondé sur une image ou un instant."),
  e("Spoken word", "Écrit pour être dit à voix haute : rythme oral, répétitions, adresse directe, montée en intensité."),
  e("Slam", "Texte scandé : rimes internes, jeux de sons et de mots, anaphores, rythme percussif, propos personnel ou social."),
  e("Ode", "Célébration solennelle d'une personne, d'un lieu ou d'une idée, en strophes régulières et ton élevé."),
  e("Ballade", "Trois strophes et un envoi plus court, même refrain en fin de chaque strophe."),
  e("Rondeau", "Treize vers sur deux rimes, avec les premiers mots du poème repris en refrain après la 8e et la 13e ligne."),
  e("Villanelle", "Dix-neuf vers : cinq tercets et un quatrain, deux refrains qui alternent puis se rejoignent à la fin (rimes ABA)."),
  e("Pantoum", "Quatrains enchaînés : les vers 2 et 4 d'une strophe deviennent les vers 1 et 3 de la suivante ; le dernier vers reprend le premier."),
  e("Ghazal", "Distiques autonomes partageant la même rime et le même refrain final ; le dernier distique peut contenir la signature du poète."),
  e("Tanka", "Cinq vers de 5-7-5-7-7 syllabes : une image de nature puis un basculement vers l'émotion."),
  e("Sestine", "Six strophes de six vers et un envoi de trois vers ; les six mots de fin de vers tournent selon un ordre fixe."),
  e("Triolet", "Huit vers sur deux rimes (ABaAabAB) ; le premier vers revient trois fois, le deuxième deux fois."),
  e("Limerick", "Cinq vers humoristiques rimés AABBA, chute absurde ou drôle au dernier vers."),
  e("Calligramme", "Le poème dessine par la disposition de ses mots la forme de son sujet ; décris la disposition et donne le texte ligne par ligne."),
  e("Acrostiche", "Les premières lettres de chaque vers, lues de haut en bas, forment un mot ou un nom lié au thème."),
  e("Fable en vers", "Petit récit en vers avec animaux ou personnages types, dialogue vif, morale explicite au début ou à la fin."),
  e("Chanson / paroles", "Couplets et refrain qui revient, vers chantables, rimes simples, structure couplet-refrain-pont."),
  e("Alexandrins classiques", "Vers de douze syllabes avec césure à l'hémistiche, rimes suivies ou croisées, alternance rimes masculines et féminines."),
  e("Quatrains", "Strophes de quatre vers rimés (ABAB ou ABBA), rythme régulier."),
  e("Cinquain", "Cinq vers de longueur croissante puis décroissante (2-4-6-8-2 syllabes) qui condensent une image."),
];

// ── Types d'œuvre au-delà du roman (passent par le moteur de fiction) ─────────
export interface WorkFormat {
  category: string;
  unit: string;   // nom d'une « section » pour ce type d'œuvre
  guide: string;  // forme du texte, prime sur les consignes de prose
  // Canevas tiré des œuvres classiques du genre : quand il existe, il remplace les règles du roman.
  persona?: string;   // rôle de l'auteur pour ce type d'œuvre
  canevas?: string;   // déroulé à suivre dans chaque section
  planRule?: string;  // comment découper l'œuvre en sections (remplace structure narrative et plot twists)
}

export const FICTION_FORMATS: WorkFormat[] = [
  { category: "Roman / Fiction", unit: "Chapitres", guide: "" },
  { category: "Nouvelles / Recueil", unit: "Nouvelles",
    guide: "Recueil de nouvelles : chaque section est une nouvelle complète et autonome (début, tension, chute), avec ses propres personnages si besoin ; un fil commun (thème, lieu ou motif) relie le recueil. Varie les narrateurs, les tons et les chutes.",
    persona: "Tu es un nouvelliste dans la lignée de Maupassant, Tchekhov, Borges et Annie Saumont : textes brefs, denses, tendus vers la chute.",
    canevas: `CANEVAS DE LA NOUVELLE (chaque section est UNE nouvelle complète et autonome) :
1. Entrée directe dans une situation précise (un lieu, un moment, un ou deux personnages) — pas de longue présentation.
2. Un seul fil d'action resserré sur peu de temps et peu de personnages.
3. Montée de la tension par des détails choisis qui préparent la fin sans la révéler.
4. Une chute (retournement, révélation, ironie ou image finale) qui éclaire autrement tout ce qui précède.
STYLE : économie de moyens, chaque phrase compte ; 1 500 à 3 500 mots.`,
    planRule: "Chaque section est une nouvelle complète et autonome avec ses propres personnages ; un fil commun (thème, lieu ou motif) relie le recueil. Pas d'arc narratif global ni de plot twist imposé : chaque nouvelle a sa propre chute, toutes différentes. Varie narrateurs, époques, tons et longueurs." },
  { category: "Contes & fables", unit: "Contes",
    guide: "Recueil de contes et fables : formules d'ouverture et de clôture variées, personnages types (animaux, rois, enfants, esprits), épreuves en trois temps, merveilleux assumé, morale implicite ou explicite à la fin de chaque conte.",
    persona: "Tu es un conteur traditionnel, héritier de Perrault, des frères Grimm, d'Andersen, de La Fontaine, de Birago Diop et d'Amadou Hampâté Bâ. Tu écris des contes à dire à voix haute, à la veillée.",
    canevas: `CANEVAS DU CONTE (schéma des contes traditionnels — chaque section est UN conte complet et autonome) :
1. Formule d'ouverture traditionnelle, différente à chaque conte (« Il était une fois… », « Il y a bien longtemps, au temps où les bêtes parlaient… », « Écoutez, enfants, l'histoire de… », formule de veillée africaine…).
2. Situation initiale : un lieu (village, royaume, forêt, savane, fleuve), un héros type (cadet, orpheline, enfant, animal rusé) et un manque ou un interdit.
3. Élément déclencheur : l'interdit est transgressé, un malheur arrive, ou le héros part en quête.
4. Trois épreuves de difficulté croissante (règle de trois), avec une formule, un chant ou une phrase qui revient à chaque épreuve.
5. Un adjuvant merveilleux (animal reconnaissant, vieille femme, objet magique) et un opposant (ogre, sorcière, génie, roi injuste, hyène).
6. Dénouement : la ruse, la bonté ou le courage l'emportent ; les bons sont récompensés, les méchants punis.
7. Situation finale et formule de clôture (« Ils vécurent heureux… », « Et mon conte s'arrête là, au pied du baobab… »).
8. Pour une fable : une morale courte, en une phrase, à la fin.
STYLE : phrases simples et rythmées comme à l'oral ; passé simple et imparfait ; dialogues brefs ; peu de description ; pas de psychologie intérieure ; merveilleux présenté comme naturel ; 500 à 1 500 mots.`,
    planRule: "Chaque section est un conte (ou une fable) complet et autonome, avec ses propres personnages et son titre de conte (ex. « Le lièvre et la calebasse »). Pas d'arc narratif global ni de plot twist. Varie héros, animaux, lieux, épreuves et morales d'un conte à l'autre ; dans beats, résume pour chaque conte : héros, manque ou interdit, trois épreuves, dénouement, morale." },
  { category: "Théâtre", unit: "Scènes",
    guide: "Pièce de théâtre : le texte est uniquement dialogué. Nom du personnage en MAJUSCULES suivi de sa réplique ; didascalies entre parenthèses (lieu, gestes, ton). Indique ACTE et SCÈNE en tête de section. Pas de narration.",
    persona: "Tu es un dramaturge dans la tradition de Molière, Racine, Tchekhov, Ionesco et Koffi Kwahulé : tout passe par la parole et l'action sur scène.",
    canevas: `CANEVAS DE LA SCÈNE DE THÉÂTRE (chaque section est une scène) :
1. En tête : « ACTE … — SCÈNE … », puis la liste des personnages présents, puis une didascalie de décor courte.
2. Une scène = un enjeu : une entrée ou une sortie de personnage la déclenche ou la termine.
3. Répliques : NOM EN MAJUSCULES, puis la réplique ; didascalies entre parenthèses pour gestes et tons ; monologue ou aparté seulement s'ils servent l'enjeu.
4. La pièce suit exposition (premières scènes) → nœud (conflit qui monte) → péripétie → dénouement (dernières scènes).
STYLE : aucune narration, aucune pensée non dite ; la parole révèle les personnages ; rythme vif, alternance répliques courtes et tirades.`,
    planRule: "Chaque section est une scène, regroupée en actes (indique l'acte dans le titre, ex. « Acte I, scène 2 — L'arrivée du père »). La pièce suit exposition → nœud → péripétie → dénouement ; un retournement est permis mais sans formule de roman." },
  { category: "Scénario (film / série)", unit: "Séquences",
    guide: "Scénario : chaque section est une séquence (ou un épisode pour une série). Format : en-tête de scène « INT. » ou « EXT. », lieu et moment ; action décrite au présent, brève et visuelle ; nom du personnage en MAJUSCULES au-dessus de chaque réplique. Pas de pensées non filmables.",
    persona: "Tu es scénariste professionnel (cinéma et séries) : tu écris ce qui se voit et s'entend, au format standard.",
    canevas: `CANEVAS DE LA SÉQUENCE (format scénario standard) :
1. En-tête de scène : INT. ou EXT. — LIEU — JOUR/NUIT.
2. Action au présent, en paragraphes courts et visuels (ce que la caméra montre).
3. Dialogue : NOM DU PERSONNAGE en majuscules sur sa ligne, éventuellement (indication de jeu) entre parenthèses, puis la réplique.
4. Plusieurs scènes peuvent se suivre dans une séquence ; chaque séquence fait avancer l'histoire et se termine sur une image ou une tension.
STYLE : rien qui ne puisse être filmé ou entendu ; pas de pensées ni de commentaires d'auteur.`,
    planRule: "Chaque section est une séquence (ou un épisode pour une série) avec un titre court ; structure en trois actes (mise en place, confrontation, résolution)." },
  { category: "BD / Roman graphique", unit: "Planches",
    guide: "Script de bande dessinée : chaque section est une planche découpée en cases numérotées ; pour chaque case, description visuelle précise (cadrage, décor, action) puis bulles de dialogue et récitatifs, courts.",
    persona: "Tu es scénariste de bande dessinée (école franco-belge et roman graphique) : tu écris des scripts que le dessinateur peut suivre case par case.",
    canevas: `CANEVAS DE LA PLANCHE (script de BD) :
1. En tête : « PLANCHE n ».
2. De 5 à 9 cases numérotées (CASE 1, CASE 2…). Pour chaque case : cadrage (plan large, moyen, gros plan), décor, action ; puis les BULLES (NOM : texte) et les RÉCITATIFS.
3. Bulles courtes (moins de 25 mots) ; une idée par case.
4. La dernière case donne envie de tourner la page (suspense, chute ou gag).`,
    planRule: "Chaque section est une planche avec un titre court ; l'histoire avance de planche en planche, la dernière case de chaque planche relance la suivante." },
  { category: "Roman jeunesse (8-12 ans)", unit: "Chapitres",
    guide: "Roman jeunesse 8-12 ans : héros de l'âge du lecteur, chapitres courts, vocabulaire riche mais accessible, humour, aventure et amitié, émotions vraies sans violence graphique." },
  { category: "Young Adult (ados)", unit: "Chapitres",
    guide: "Young Adult : héros adolescent, voix intime souvent à la première personne, identité, premières fois, conflits avec le monde adulte, émotions intenses, rythme soutenu." },
];

export const FICTION_CATEGORIES = FICTION_FORMATS.map(f => f.category);

/** Catégorie traitée par le moteur de fiction (personnages, structure narrative, twists). */
export function isFictionCategory(category: unknown): boolean {
  return typeof category === "string" && FICTION_CATEGORIES.includes(category);
}

export function formatFor(category: unknown): WorkFormat | undefined {
  return FICTION_FORMATS.find(f => f.category === category);
}

export function genreGuide(name: unknown): string {
  return NOVEL_GENRES.find(g => g.name === name)?.guide || "";
}

// Non-fiction ajoutée : consignes passées par CATEGORY_GUIDES côté API.
export const EXTRA_NONFICTION_GUIDES: Record<string, string> = {
  "Biographie / Mémoires": "GUIDE BIOGRAPHIE / MÉMOIRES: Récit d'une vie vraie, scènes concrètes datées et situées, contexte historique, voix du sujet, moments décisifs et leurs conséquences ; distingue faits établis et souvenirs.",
  "Essai": "GUIDE ESSAI: Une thèse claire défendue par l'argumentation : objections examinées honnêtement, exemples et références, raisonnement progressif, conclusion qui ouvre.",
};
