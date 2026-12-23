# Codefun
# Codefun

> Un petit jeu multijoueur en 2D que l'on construit et que l'on programme soi-même.

**Codefun** est un jeu multijoueur dans le navigateur où chaque joueur peut façonner
son propre coin de jeu : peindre le terrain, bâtir des maisons, personnaliser son
personnage, puis donner vie à l'ensemble avec des **scripts** attachés aux cellules
de la carte. Les autres joueurs se promènent dans ces créations, les voient évoluer
en direct et en discutent via le chat.

L'idée est proche de [Second Life](https://secondlife.com/) : un jeu persistant
bâti par ses habitants, où le contenu et la logique sont créés par les joueurs eux-mêmes,
mais en **pure 2D** (rendu 2.5D en tuiles), léger, et accessible sans installation.

**En résumé :**

- 🗺️ un jeu infini en tuiles, découpé en fragments chargés à la demande
- 🧱 un éditeur de maps intégré, utilisable en jouant
- 🧍 un constructeur de personnages (plus de 1 000 éléments d'apparence)
- 💬 un chat et un multijoueur en temps réel
- 📜 des scripts JavaScript par cellule pour créer des interactions : portes, panneaux, pièges, mini-jeux...


## État du projet - 20/11/2026

| | |
|---|---|
| Dernier commit amont | `145bac1` - 14/12/2021 (projet dormant depuis) |
| Remise en état locale | 20/11/2026 : mode dev réparé, assets locaux reconnectés, images manquantes corrigées |
| Outillage | 20/11/2026 : migration vers pnpm (workspace), Vite 8, puis TypeScript 7 et BabylonJS 9 |
| Stack client | TypeScript 7.0, BabylonJS 9.37, Vite 8.3 (Rolldown), Socket.io-client 4.8, Howler 2.2 |
| Stack serveur | Node.js 24, Express 5.3, Socket.io 4.8, stockage fichier JSON (pas de base de données) |
| Dépendances | 20/11/2026 : toutes les majeures à jour, `pnpm audit` : 0 vulnérabilité connue |
| Volume | ~13 600 lignes de TS (102 fichiers), ~281 Mo d'assets versionnés |

### Ce qui fonctionne

- Rendu 2.5D BabylonJS : sol multicouche, murs, toits, élévations, sprite du joueur.
- Recherche de chemin (A*) et déplacement à la souris/clavier.
- **Éditeur de maps** : palette de tuiles, outils (peindre, sélectionner, remplir…), sauvegarde
  automatique des fragments via l'API.
- **Constructeur de personnage** : 4 profils (Adult, Child, Elder, Nekonin), ~1 000 fichiers
  d'apparence (peau, costume, yeux, cheveux, chapeaux, oreilles, queues…).
- **Chat** et **multijoueur local** : positions, apparences et modifications de cellules sont
  diffusées aux autres joueurs via Socket.io.
- **Scripts par cellule** : petit interpréteur basé sur `acorn` (JavaScript restreint) avec
  globals exposés (`IntepreterGlobals`).
- Aide HTML embarquée (`client/public/help`), fenêtre de code, réglages persistés en
  `localStorage`.

### Limites et problèmes connus

- **Aucune map livrée** : le jeu démarre vide (les données de jeu n'étaient que sur l'ancien
  serveur de production, aujourd'hui hors ligne). L'API renvoie `{"version":3}` pour un
  fragment inconnu.
- Pas de tests, pas de lint, pas de CI. La validation est manuelle (dev server + navigateur).
- Le serveur n'a **ni authentification ni validation** : les maps/utilisateurs sont des
  fichiers JSON écrits sans contrôle d'accès (les champs `owner`/`read`/`write` existent dans
  le format mais ne sont pas appliqués).
- Code mort / inachevé : `client/src/sandbox/*`, `MapCache.1.ts`, route `/api/room` vide,
  `highlightedTileTileSet` qui pointe vers `dev-assets/tools-36.png` (asset supprimé du repo,
  chargé paresseusement, donc sans effet visible).
- `getFragmentUrl()` ([Utils.ts](client/src/Utils.ts#L287)) nomme ses paramètres à l'ancienne :
  `m` part dans `z` et `z` dans `y`, parce que le nom de fichier stocké est
  `x<x>y<z>z<m>.json`. L'aller-retour est cohérent (vérifié : un fragment `m` ≠ 0 est bien
  écrit dans un fichier distinct), mais le nommage reste trompeur pour la maintenance.
- Données d'alpha des murs (`TileSetAlphas.ts`) écrites pour l'ancienne planche
  `[P]Walls.png`; la référence pointe désormais vers `[P]Walls-2.png` (même grille), à vérifier
  visuellement sur les bords de murs.
- Pas de licence explicite : `client/LICENSE` est un texte de gabarit, pas une licence. Les
  assets tiers (Pipoya, Bensound, Sonniss) ont leurs propres conditions.
- Assets fortement redondants (~281 Mo) : un sous-ensemble suffirait pour le runtime.

## Démarrage

Prérequis : Node.js 20.19+ ou 22.12+ (requis par Vite 8 ; testé avec Node 24) et **pnpm 12**.

```bash
pnpm install     # installe tout le workspace (client, server, blue-marble)
pnpm dev
```

`pnpm dev` démarre l'API (port **3005**) et le jeu (Vite, port **3000**) puis ouvre
http://localhost:3000.

Autres commandes :

```bash
pnpm dev:client              # jeu seul
pnpm dev:server              # API seule (node --watch)
pnpm build                   # build de production dans client/dist
pnpm typecheck              # vérification TypeScript
```

### Mode développement

- [dev.js](dev.js) lance les deux processus avec pnpm et les arrête ensemble (Ctrl+C).
- Vite 8 (config ESM [vite.config.mjs](client/vite.config.mjs)) : le port 3000 est fixé
  explicitement, sinon Vite écoute sur 5173.
- Vite sert les assets du dossier `assets/` à la racine sur `/assets` (middleware de la
  config), sans dépendre d'un hôte externe.
- `/api/*` (HTTP et Socket.io) est proxifié vers `http://localhost:3005`.
- `VITE_CODEFUN_SERVER` permet de pointer vers un autre backend ; par défaut le client utilise
  l'origine courante (`/`).
- Les données locales sont écrites par l'API dans `server/maps/` et `server/players/` (créés au
  premier enregistrement). Supprimer ces dossiers repart d'un jeu vide.

### Production

`pnpm build` génère `client/dist`. Le fichier [client/server.js](client/server.js) sert ce
dossier avec le module `http` de Node (aucune dépendance), sur le port 3000 par défaut
(`PORT` pour changer), mais **ne sert pas l'API** : pour un déploiement complet, servir `dist`
et l'API (port 3005) derrière le même reverse proxy sur `/` et `/api`, en plaçant `assets/` à
la racine.

### Gestion des paquets

Le dépôt est un **workspace pnpm** : un seul `pnpm-lock.yaml` à la racine couvre `client`,
`server` et `blue-marble` (`pnpm-workspace.yaml`). Ne pas réintroduire de `package-lock.json` /
`yarn.lock`. `pnpm install` à la racine suffit ; `pnpm --dir <client|server> ...` cible un
projet. `blue-marble` est l'outil hors ligne qui découpe l'imagerie NASA en maps.

`pnpm-workspace.yaml` contient aussi `allowBuilds: { babylonjs: false }` : le paquet
`babylonjs@9` a un `postinstall` qui se contente d'afficher une recommandation, on refuse donc
l'exécution de ce script (pnpm bloque par défaut les scripts d'installation).

## Architecture

```
pnpm-workspace.yaml     workspace pnpm (client, server, blue-marble) + allowBuilds
dev.js                  lance l'API et Vite ensemble
client/                 application BabylonJS (Vite)
  vite.config.mjs       config Vite : assets locaux + proxy API
  server.js             serveur statique du build (sans dépendance)
  src/main.ts           point d'entrée : engine + Game.CreateScene()
  src/Game.ts           cœur du jeu : scène, map, HUD, joueur, réseau, scripts
  src/Map.ts            jeu infini, cache de fragments, placement des tuiles
  src/MapData.ts        données d'un fragment (16×16 cellules), sauvegarde auto
  src/Cell.ts           modèle d'une cellule (couches f1-f3, s, w, r…, élévations)
  src/Hud.ts            interface : palette, chat, fenêtres
  src/Palette.ts        onglets Chat / Personnage / Réglages / Tuiles / Code / Aide
  src/CharPalette.ts    constructeur de personnages
  src/TilePalette.ts    palette de tuiles et outils d'édition
  src/Interpreter.ts    interpréteur de scripts (acorn)
  src/OtherPlayers.ts   client Socket.io (positions, apparences, cellules)
  src/sandbox/          prototypes de rendu non branchés sur main.ts
  public/help/          aide HTML statique
server/
  api.js                API HTTP + Socket.io (port 3005)
  tools/split-earth.js  découpe d'images (pngjs)
blue-marble/            outil hors ligne : imagerie NASA → fragments de map
assets/                 assets du jeu, servis sur /assets
docs/                   ressources diverses (fichier .pdn)
```

### Flux client

`main.ts` crée `BABYLON.Engine` puis `Game.CreateScene()`. `Game` instancie la `Map`
(fragments chargés à la demande autour de la caméra), le `Hud` (palette + fenêtres), le joueur
principal, le clavier, la caméra (modes `FollowPlayer`, `FreeTarget`, `Fixed`) et la connexion
Socket.io. Chaque cellule peut porter un script (`c` = code au toucher, `i` = code
d'initialisation) exécuté par l'interpréteur.

### Format d'un fragment de map

Un fragment fait **16×16 cellules** et est identifié par `l`/`m` (plan) et `x`/`z`
(coordonnées de fragment). L'API le stocke dans `server/maps/l<l>/x<x>y<z>z<m>.json` (le
serveur réutilise `y` pour la coordonnée de fragment `z`). Contenu :

```json
{
  "cells": [ { "f1": { "s": "tileset", "n": 12 }, "w": { "s": "walls", "n": 3 }, "e1": 0 } ],
  "script": "...",
  "owner": "...", "read": "...", "write": "...",
  "version": 3
}
```

### API HTTP

| Route | Méthodes | Rôle |
|---|---|---|
| `/api/map?cmd=map&l=&x=&y=&z=` | GET / POST | lire / écrire un fragment de map |
| `/api/user?u=<puid>&l=<l>` | GET / POST | lire / écrire les données d'un joueur |
| `/api/musics` | GET | lister les musiques disponibles |
| `/api/room` | - | non implémenté |

### Multijoueur (Socket.io)

Même port que l'API, chemin `/api/socket.io`, salon global unique. Événements : `other-connected`,
`other-disconnected`, `other-player` (position, apparence, chemin, cellules modifiées). Chaque
client diffuse ses changements ; il n'y a pas de serveur autoritaire ni de persistance temps réel.

## Assets et casse des noms de fichiers

Les assets vivent dans `assets/` et sont référencés avec des chemins sensibles à la casse
(`pipoya/characters/...`). Le code attend des noms **en minuscules** ; des fichiers en
majuscules provoquent des 404 sur Linux alors qu'ils passent sur Windows/macOS. Convention :
minuscules, tirets, pas d'espaces.

## Dépendances et mises à jour

Toutes les dépendances sont **à jour** au 20/11/2026 : `pnpm outdated -r` ne remonte plus
rien et `pnpm audit` ne signale aucune vulnérabilité.

| Paquet | Installé |
|---|---|
| babylonjs | 9.37.1 |
| vite | 8.3.8 (Rolldown) |
| typescript | 7.0.2 |
| express | 5.3.0 |
| @types/express / @types/node | 5.0.6 / 26.6.6 |
| socket.io / socket.io-client | 4.8.4 / 4.8.4 |
| howler / acorn | 2.2.4 / 8.19.0 |
| cors / pngjs | 2.8.6 / 7.0.0 |
| ws (transitif) | 8.21.3 |

### Historique des montées

1. ~~Patchs de sécurité~~ - fait : socket.io(-client) 4.8.4, Express 4.22.3, ws 8.21.3.
2. ~~pnpm + Vite 2 → 8~~ - fait : config ESM, port 3000 épinglé, build Rolldown, TS porté en
   5.9 (6 erreurs de typage corrigées).
3. ~~Express 4 → 5, `@types/node` 26, pngjs 7~~ - fait : routes HTTP, Socket.io et écriture
   des fragments retestés.
4. ~~BabylonJS 4.2 → 9.37~~ - fait : le code n'utilise qu'une petite surface d'API. Trois
   imports profonds (`babylonjs/scene`, `babylonjs/Materials/...`) ont été remplacés par des
   imports du paquet racine (le paquet `babylonjs` 9 ne publie plus de sous-chemins), et les
   callbacks de pointeur typés `PointerEvent` sont passés en `IPointerEvent`. Scène, picking,
   déplacement et palettes revérifiés dans un Chrome headless.
5. ~~TypeScript 5.9 → 7~~ - fait : typecheck et build propres avec le compilateur natif.

### Ce qui reste à décider

- **Passer de `babylonjs` (UMD) à `@babylonjs/core` (ESM)** : c'est la recommandation de
  l'éditeur. Gain attendu : bundle beaucoup plus petit grâce au tree-shaking (aujourd'hui
  ~9 Mo, 2 Mo gzip, en un seul fichier). Coût : réécrire tous les imports et revérifier les
  effets de bord des matériaux. À faire séparément.
- `babylonjs@9` conserve des API dépréciées (`Texture.NEAREST_NEAREST`, `scene.onPointerDown`) :
  elles fonctionnent encore, mais la voie moderne est `Constants.TEXTURE_NEAREST_NEAREST` et
  `scene.onPointerObservable`.

## Dette technique / prochains chantiers

1. Versionner les tests de fumée (Chrome headless via CDP, ou Playwright) : chargement de la
   scène, picking, ouverture des palettes, sauvegarde d'un fragment. Les scripts utilisés pour
   la montée BabylonJS n'existent pas dans le dépôt.
2. Renommer les paramètres de `getFragmentUrl` (`m`/`z` inversés) sans changer le format de
   fichier, et couvrir la persistance par un test.
3. Sécuriser l'API (validation des entrées, taille maximale, contrôle d'accès par `owner`).
4. Découper `Game.ts` (530 lignes) et sortir la configuration des tuiles/icônes en données.
5. Nettoyer : supprimer `sandbox/`, `MapCache.1.ts`, la référence `dev-assets/tools-36.png`,
   la route `/api/room` ou l'implémenter.
6. Ajouter lint + CI pnpm (typecheck + build) et une vraie licence.
7. Réduire les assets versionnés au strict nécessaire (ou Git LFS).

## Crédits

- Graphismes : [Pipoya](https://pipoya.net/) (assets `assets/pipoya/`).
- Musiques : [Bensound](https://www.bensound.com/).
- Sons : [Sonniss](http://www.sonniss.com/).
- Police : Press Start 2P (SIL Open Font License, `assets/fonts/OFL.txt`).
