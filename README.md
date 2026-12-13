# BookAutomator

Studio d'écriture assistée par IA : génération de livres complets (roman, essai, poésie, théâtre, scénario, BD, jeunesse, livres pratiques…), mise en page « vrai livre » imprimable, voix off, absorption de style depuis des œuvres du domaine public et outils de marketing.

## Démarrer

**Le plus simple (Windows)** : double-clic sur le raccourci **BookAutomator** du Bureau. Il démarre l'app, le serveur social s'il est installé, vérifie VoiceStudio et ouvre `http://localhost:3001`. Le raccourci **Arrêter BookAutomator** arrête tout.

Pour (re)créer les raccourcis :

```powershell
powershell -ExecutionPolicy Bypass -File launcher\install-shortcuts.ps1
```

**À la main** :

```bash
npm install
npm run dev        # http://localhost:3001
```

Prérequis : Node.js 24+. Optionnels : Python 3 avec `requirements_social.txt` (publication sociale), [VoiceStudio](https://github.com/debpalash/VoiceStudio) lancé sur `localhost:3900` (voix off réalistes et voix perso).

## Configuration (`.env.local`)

| Variable | Rôle |
|---|---|
| `GROQ_API_KEY` | **Obligatoire.** Clé Groq pour toute la génération de texte. |
| `GROQ_MODEL` | Modèle principal (défaut `openai/gpt-oss-120b`). |
| `GROQ_FALLBACK_MODELS` | Modèles de secours, séparés par des virgules (défaut `openai/gpt-oss-20b`). Utilisés quand le principal atteint sa limite. |
| `HF_TOKEN` | Hugging Face : musique et vidéo (Studio social). |
| `VOICESTUDIO_URL` | Adresse de VoiceStudio (défaut `http://localhost:3900`). |
| `APP_PASSWORD` | Optionnel. Mot de passe d'accès : s'il est défini, toutes les pages et `/api/*` exigent une connexion (`/login`, cookie de session 30 jours). Laisser vide en usage local. **À définir dès que l'app est exposée** (Vercel, tunnel, réseau). |
| `APP_SECRET` | Obligatoire si `APP_PASSWORD` est défini : clé de signature du cookie (longue chaîne aléatoire, ex. `openssl rand -base64 32`). Sans elle, l'app renvoie une erreur 500 explicite au lieu de signer avec une clé vide. La changer déconnecte tout le monde. |

Ne jamais committer `.env.local` (déjà ignoré par git). Modèle sans secret : `.env.example`.

Les routes coûteuses (`/api/write`, images, vidéo, voix, recherche, tendances) sont limitées par IP, avec ou sans mot de passe : 60 req/min pour l'écriture, 20 req/min pour les générations d'images, de vidéo et de voix, 30 req/min pour la recherche, les tendances et les scripts vidéo. Au-delà, l'API répond 429 avec un en-tête `Retry-After`. Les compteurs sont en mémoire, propres à chaque instance du serveur.

## Fonctionnalités principales

- **Studio d'écriture** (`/studio`) : formulaire court par type d'œuvre, plan avec feuille de route par chapitre, 27 structures narratives, scénario et thèmes, continuité entre chapitres, variété des débuts de paragraphe, sauvegarde chapitre par chapitre.
- **Version livre** (`/book/<id>`) : vraie pagination (Paged.js), folios, en-têtes courants, table paginée, pages liminaires (préface, introduction, personnages) et conventions propres à chaque type d'œuvre. Impression / PDF aux formats A5, 6×9 et poche.
- **Bibliothèque mondiale** (`/discover`) : PDF libres de droits (Internet Archive, Wikisource, Gutenberg, Open Library) et absorption de style depuis les œuvres du domaine public.
- **Tone Cloner** (`/tone`) : cloner un style, fusionner plusieurs styles en un style maison.
- **Livre audio** (`/audiobook`) : voix off VoiceStudio par morceaux, export MP3, ajout de sa propre voix (avec consentement).

## Tests

```bash
node --test lib/*.test.ts
npx tsc --noEmit
```

## Limites connues

- Les livres sont stockés dans le navigateur (`localStorage`, environ 5 Mo) : pense à exporter tes livres.
- Compte Groq gratuit : 8 000 jetons/minute et 200 000 jetons/jour par modèle (environ un à deux romans par jour).
- Voix off sur CPU : environ une minute de calcul par 100 caractères.
- L'app n'a pas d'authentification : ne pas l'exposer sur Internet en l'état.
