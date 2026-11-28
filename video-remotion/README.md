# Livre animé — prototype Remotion

Prototype « conception et montage vidéo par code » : un chapitre devient une
vidéo React rendue en MP4 par [Remotion](https://www.remotion.dev). Il sert à
comparer avec la version ffmpeg (zoom lent + fondus) de la session principale,
**sur le même matériel** (3 images Pollinations, 3 narrations de la voix de
l'auteur). Dossier isolé : son propre `package.json`, aucune dépendance ajoutée
à l'app Next.

## Lancer

```bash
cd video-remotion
npm i
npm run dev            # Remotion Studio : aperçu interactif, timeline, rendu
npm run render:16x9    # -> out/livre-anime-16x9.mp4 (1280×720)
npm run render:9x16    # -> out/livre-anime-9x16.mp4 (720×1280)
npm run words          # recalcule src/demo/words.json (faster-whisper, CPU)
npx tsx --test src/scene/chunk.test.ts src/cuts.test.ts
```

Entrée : `src/demo/scenes.json` = liste de `{narration, imageSrc, audioSrc}`
(chemins relatifs à `public/`). `scripts/word_timings.py` ajoute l'horodatage
mot à mot : Whisper donne les temps, le texte affiché reste celui du livre
(alignement lettre à lettre, robuste aux fautes de transcription).

## Ce que fait la composition

| Élément | Où |
|---|---|
| Durée de chaque scène = durée réelle de l'audio + 0,6 s (`getAudioDurationInSeconds` dans `calculateMetadata`) | `src/LivreAnime.tsx` |
| Titre de chapitre animé (étiquette espacée, filet doré, titre lettre par lettre) | `src/cards/TitleCard.tsx` |
| Parallaxe 2,5D : fond flou qui glisse dans un sens, plan net masqué qui zoome dans l'autre, mouvement de caméra différent par scène, étalonnage teinté, balayage lumineux | `src/scene/ParallaxImage.tsx` |
| Poussières sur 3 profondeurs (proches = grosses, floues, rapides) | `src/scene/Particles.tsx` |
| Sous-titres mot à mot : mot dit en blanc, mot en cours doré avec « pop », mots à venir estompés ; une phrase par page, coupée en parts égales | `src/scene/Captions.tsx`, `chunk.ts` |
| Transitions qui ont un sens, choisies d'après le texte de la scène qui arrive (`cuts.ts`) : **plongée** (par défaut), **choc** (mort, cri, coup : éclair + secousse), **page** (carnet, lettre : page tournée en 3D), **souvenir** (parfum, rêve : fuite de lumière + flou), **fouet** (train, course : panoramique éclair au flou directionnel), **nuit** (nuit, silence : fondu au noir avec un temps). Chacune a son son (générés avec earshot, `public/sfx/`), calé sur la coupe ; la voix démarre après la transition. | `src/cuts.ts`, `src/transitions/CutPresentation.tsx` |
| Grain argentique animé + vignettage | `src/fx/FilmGrain.tsx` |
| Carton de fin (« Fin du chapitre 1 », « À suivre… » tapé) | `src/cards/EndCard.tsx` |
| 16:9 et 9:16 : même composant, mise en page selon le ratio (sous-titres plus gros et remontés hors de la zone d'interface des réseaux en vertical) | `src/Root.tsx` |

Le recadrage (zoom ≥ 1,16) masque au passage le filigrane Pollinations.

## Résultats mesurés (Windows, rendu CLI par défaut)

| | 16:9 | 9:16 |
|---|---|---|
| Durée | 38,3 s | 38,3 s |
| Pistes | H.264 + AAC | H.264 + AAC |
| Poids | 10,1 Mo | 8,8 Mo |
| Temps de rendu | ≈ 2 min (115–124 s) | ≈ 2 min (104–132 s) |

Durée = 3,5 s de titre + 31,5 s de narrations (11,9 + 9,8 + 9,8) + 3 × 0,6 s
de respiration + 3,5 s de fin − 4 × 0,5 s de chevauchement des transitions.
La version ffmpeg fait 33,3 s parce qu'elle n'a ni titre ni carton de fin.

Dépendances : ~710 Mo de `node_modules`, dont ~300 Mo de Chrome Headless Shell
téléchargé au premier rendu, plus Python + faster-whisper pour les timings
(déjà présents sur la machine).

## Remotion face à ffmpeg

**Avantages Remotion**
- Qualité visuelle nettement au-dessus : typographie, sous-titres karaoké,
  parallaxe, particules, transitions variées, cartons. Tout ce que sait faire
  le CSS/React est disponible ; avec ffmpeg, chaque effet est un filtre
  `drawtext`/`zoompan` difficile à composer.
- Itération confortable : Studio avec aperçu image par image et timeline ;
  une modification de style se voit tout de suite.
- Paramétrable par props JSON (scènes, titre, ratio) : le même code produit
  16:9 et 9:16, et produira n'importe quel chapitre.
- La même composition peut s'afficher en direct dans l'app avec `<Player>`
  (`@remotion/player`) sans rendu MP4 préalable.

**Limites**
- Rendu plus lent : un navigateur headless capture chaque image (≈ 3 fois
  la durée de la vidéo ici, soit ~6 min pour un chapitre de 2 min), là où ffmpeg encode en quelques secondes.
- Dépendances lourdes (Chrome headless + bundler) comparées au binaire ffmpeg
  déjà installé.
- Licence : gratuite pour un particulier ou une équipe ≤ 3 personnes ; licence
  entreprise payante au-delà (à revoir si BookAutomator devient un produit
  commercial avec une équipe).
- Les transitions « shader » (book-flip, film-burn) exigent HTML-in-canvas /
  WebGL activés dans Chrome : non utilisées ici pour rester fiable.

**Branché dans BookAutomator**
- `app/api/animate/queue.ts` garde l'image et la voix de chaque scène (reprise après coupure), puis
  `app/api/animate/remotion.ts` rend le chapitre avec cette composition (`bundle` une fois par processus,
  `selectComposition` + `renderMedia`), et ffmpeg mixe le son (voix éclaircie, nappe, -16 LUFS).
- Les sous-titres mot à mot de l'app sont estimés (`wordTimings` dans `lib/animation.ts`, au prorata des mots
  dans chaque morceau de voix), pas alignés par Whisper comme dans la démo.
- Prérequis : `npm --prefix video-remotion install` (sinon le rendu s'arrête avec ce message).
- Composition à 25 i/s, comme les films de l'app : le film du livre entier les assemble sans réencodage.
