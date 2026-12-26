# Licences et notices tierces

## CodeMirror 6 - éditeur de scripts

- Paquets : `codemirror`, `@codemirror/lang-javascript`, `@codemirror/view`,
  `@codemirror/language`, `@codemirror/theme-one-dark` (et leurs dépendances `@lezer/*`).
- Source : https://codemirror.net/ - https://github.com/codemirror
- Licence : **MIT**. Aucun fork, aucune copie dans `vendor/` : les paquets viennent de npm et
  sont déclarés dans `package.json`.
- L'atelier utilise le nom « CodeMirror 6 » comme mention technique, sans suggérer une
  affiliation avec ses auteurs.

## Pipoya - graphismes

- Auteur : Pipoya - https://pipoya.itch.io/
- Copie locale : [`public/assets/pipoya/`](public/assets/pipoya/)
- Conditions (fichier `pipoya info.txt`) : usage personnel ou commercial et modification libres ;
  **redistribution et revente des assets interdites**. Le dépôt qui contient ces fichiers doit
  rester privé.

## Police Press Start 2P

- Fichier : [`public/fonts/PressStart2P-Regular.ttf`](public/fonts/PressStart2P-Regular.ttf)
- Licence : SIL Open Font License - texte dans
  [`public/fonts/OFL.txt`](public/fonts/OFL.txt)

## Police Pixel Operator

- Fichier : [`public/fonts/PixelOperator8.ttf`](public/fonts/PixelOperator8.ttf)
- Auteur : Jayvee Enaguas (HarvettFox96)
- Licence : **CC0 1.0 Universal** - texte dans
  [`public/fonts/PixelOperator-CC0.txt`](public/fonts/PixelOperator-CC0.txt)
- Utilisation : police pixel de l'interface du jeu (HUD, dialogues, menus).

## pngjs - décodage/encodage PNG

- Paquet : `pngjs` (devDependency, utilisé uniquement par `PreProcessPipoya.js`).
- Licence : **MIT**.
- Sert à découper les planches Pipoya et à écrire les PNG du format Codefun.

## Quaternius - Ultimate Animated Character Pack

- Auteur : Quaternius - https://quaternius.com
- Fichier local : [`public/models/casual-male.glb`](public/models/casual-male.glb)
- Source du GLB converti : https://github.com/Yametech12/ghostname-3d-assets
- Licence : **CC0 1.0 Universal** (domaine public) - https://creativecommons.org/publicdomain/zero/1.0/
- Utilisation : assets 3D conservés dans `public/models/`.

## Quaternius - Universal Animation Library 1 & 2

- Auteur : Quaternius - https://quaternius.com
- Fichiers locaux : `public/models/animations/ual1.glb` et `ual2.glb`
- Source des GLB standard : https://github.com/NafisRayan/Animate-Rigged-Humanoid-No-Blender
- Licence : **CC0 1.0 Universal** (domaine public)
- Utilisation : animations de locomotion, nage, agriculture et interactions dans le POC personnage.

## Quaternius - Universal Base Characters

- Auteur : Quaternius - https://quaternius.com
- Fichiers locaux : `public/models/characters/base-male/` et `base-female/`
- Source : https://github.com/NafisRayan/Animate-Rigged-Humanoid-No-Blender
- Licence : **CC0 1.0 Universal** (domaine public)
- Utilisation : modèle de base compatible directement avec les animations UAL, avec couleurs peau/cheveux/yeux.

## Quaternius - Ultimate Modular Characters / Women

- Auteur : Quaternius - https://quaternius.com
- Fichiers locaux : `public/models/characters/*.glb` (10 tenues de démonstration)
- Source des GLB assemblés : https://github.com/LuanDucate/Ducz.CharacterCreator
- Licence : **CC0 1.0 Universal** (domaine public)
- Utilisation : base d’atelier 3D, rétargettage des animations UAL vers le squelette Ultimate Modular.

## Bensound - musiques

- Auteur : Bensound - https://www.bensound.com/royalty-free-music
- Fichiers locaux : `data/games/g1/musics/*.mp3` (81 morceaux conservés depuis v1)
- Utilisation : musiques d'ambiance de la démo ; aucun lecteur n'est branché pour l'instant.
  Vérifier les conditions de licence Bensound avant toute diffusion publique.

## ZzFX - sons générés

- Auteur : Frank Force - https://github.com/KilledByAPixel/ZzFX
- Licence : **MIT**
- Paquet : `zzfx` (npm)
- Utilisation : synthèse des sons `door-open`, `door-close` et `teleport` de la démo.

## Jute - sons de pas

- Auteur : Jute, soumis par qubodup
- Source : https://opengameart.org/content/foot-walking-step-sounds-on-stone-water-snow-wood-and-dirt
- Fichiers locaux : `data/games/g1/sounds/step*.wav` (22 pas récupérés de l'historique v1)
- Utilisation : sons de pas de la démo, par matière (terre, pierre, neige, eau, bois).
- Licence indiquée sur OpenGameArt : **GPL 3.0 et GPL 2.0**. Les sons sont basés sur des
  sons de pdsounds.org. La démo est open source : cette licence est acceptée pour ses assets.
  Conserver l'attribution et la source.

## Signal - ordonnancement MIDI

- Auteur : ryohey - https://github.com/ryohey/signal
- Licence : **MIT**.
- Le player MIDI local (`src/game/midiPlayer.ts`) s'inspire de la logique
  d'ordonnancement de signal (look-ahead, boucle, seek). Aucun code de signal n'est
  vendu ni copié dans le dépôt.
