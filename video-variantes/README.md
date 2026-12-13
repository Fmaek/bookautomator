# Livre animé — variantes par outil gratuit

Le même chapitre, avec les mêmes 3 illustrations, les 3 narrations et le même
horodatage mot à mot (`video-remotion/src/demo/`), monté avec chaque outil
gratuit disponible pour comparer. Chaque outil garde sa signature visuelle.

| Variante | Dossier | Style | Sortie |
|---|---|---|---|
| Remotion (React) | `../video-remotion/` | parallaxe 2,5D, poussières, transitions variées, sous-titres karaoké | 1280×720 + 720×1280 |
| HyperFrames (HTML + GSAP) | `hyperframes/` | titre écrit à la main (tracé à la plume), étalonnage + grain natifs, iris / whip / mise au point, fuite de lumière | 1920×1080 |
| Motion Canvas (TS, canvas) | `motion-canvas/` | « carnet de voyage » : carte-illustration qui vole, trajet du train tracé au rythme de la voix | 1920×1080 |
| Manim (Python) | `manim/` | page de livre illustré : parchemin, gravure sépia encadrée, mots qui apparaissent à l'encre | 1280×720 |
| IA image→vidéo (Hugging Face) | `hf-ia/` | vrais plans animés (Wan 2.2 / 2.1 sur ZeroGPU) | **non rendue** : quota ZeroGPU du compte épuisé ce jour-là |

Les MP4 sont dans `out/` (non versionnés).

## Relancer

```bash
# HyperFrames : génère index.html + scènes depuis scenes.json/words.json, puis rend
cd hyperframes && node build.mjs && npx hyperframes@0.9.79 render -o ../out/hyperframes-16x9.mp4

# Motion Canvas : prépare le minutage et la piste audio unique, puis rendu dans l'éditeur
cd motion-canvas && npm i && node prepare.mjs && npm start
#   → http://localhost:9000 : Video Settings, exporter « Video (FFmpeg) », 30 FPS, Render
#   → motion-canvas/output/project.mp4

# Manim
cd manim && python -m manim -qm livre_anime.py LivreAnime

# IA Hugging Face (quand le quota ZeroGPU est revenu)
python hf-ia/generate_clips.py
```

## Mesures

| | Durée | Résolution | Temps de rendu | Rendu sans écran ? |
|---|---|---|---|---|
| Remotion | 38,3 s | 1280×720 | ≈ 2 min | oui (CLI) |
| HyperFrames | 40,6 s | 1920×1080 | ≈ 6 min 25 (385 s) | oui (CLI) |
| Motion Canvas | 43,7 s | 1920×1080 | ≈ 3 à 5 min (180–299 s) | non : bouton Render de l'éditeur dans un navigateur |
| Manim | 46,6 s | 1280×720 | ≈ 4 à 7 min (266–399 s) | oui (CLI) |

Les temps ont été mesurés sur la même machine, mais parfois avec deux rendus
en parallèle : ce sont des ordres de grandeur.

## Ce qu'apporte chaque outil

- **Remotion** : le plus complet pour un produit. Rendu CLI et serveur (`@remotion/renderer`),
  lecteur intégrable dans l'app Next (`<Player>`), deux formats depuis un seul code.
  Licence gratuite jusqu'à 3 personnes.
- **HyperFrames** : le plus riche « clé en main ». Environ 450 blocs (titres manuscrits,
  transitions, sous-titres), étalonnage et grain natifs, `check` qui contrôle la
  lisibilité et le rythme. HTML simple à générer depuis l'app. Rendu le plus lent
  (1080p, navigateur headless).
- **Motion Canvas** : animation vectorielle fine (tracés, ressorts), mais une seule
  piste audio par projet, et le rendu passe par l'éditeur dans un navigateur.
  Difficile à automatiser côté serveur.
- **Manim** : style unique (page de livre, encre), 100 % Python. Pensé pour les
  maths : pas de transitions cinéma ni d'effets photo.
- **IA Hugging Face** : la seule qui anime vraiment les personnages (yeux,
  lumière, mouvement). Dépend d'un quota GPU gratuit très limité (quelques plans
  par jour) et donne des plans de 5 s à assembler ensuite (ffmpeg ou un des outils
  ci-dessus).
