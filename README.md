# codefun.fr

> Un moteur de jeux 2D au look SNES, pensé pour créer et jouer à plusieurs.
>
> **Fun à jouer. Facile à coder. La créativité d'abord.**

## Statut

codefun.fr est un POC jouable et éditable :

- plusieurs cartes par jeu, avec sol, revêtement, murs, toits, décors et étages ;
- personnages et PNJ placés directement sur les cases ;
- objets, variables de jeu et variables de joueur ;
- scripts de carte, de PNJ, de joueur et de jeu ;
- audio, effets plein écran et effets ancrés dans le jeu ;
- sauvegarde serveur par partie, avec une URL stable par partie ;
- IDE intégré au jeu, chargé à la demande.

L'objectif reste le même : des API simples pour les créateurs, des primitives
bas niveau disponibles quand il faut aller plus loin, et aucun moteur séparé à
apprendre.

## Démarrage

```bash
pnpm install
pnpm dev
```

`pnpm dev` lance Vite sur `5173` et proxifie `/api` vers `https://codefun.fr`.
Aucun serveur API local n'est lancé : les jeux, cartes et sauvegardes vivent
sur codefun.fr. Dans le navigateur localhost, l'identité est propre à
`localhost` ; ajoute ton compte codefun.fr par code de partage pour éditer.

```bash
pnpm dev              # Vite seul, /api proxifié vers codefun.fr
pnpm build            # type-check + build
pnpm start            # serveur + dist/
```

Le serveur écrit du JSON compact par défaut ; `node server/index.mjs
--pretty-json` produit du JSON lisible. Il n'y a pas de variable `NODE_ENV`.

## Jouer

Le menu liste les parties du joueur et permet d'en créer une ou d'en rejoindre
une par URL :

- `/g2/p1/s1` pour le jeu 2, joueur 1, sauvegarde 1, format canonique ;
- `/2/1/1` pour la même partie, format court redirigé vers le canonique.

Le jeu `g1` est une librairie jouable avec une mini carte de présentation ;
`g2` déclare `libraries: ["g1"]` et hérite de ses assets.

| Interaction | Action |
|---|---|
| Clic / tap sur une case | Marcher, parler, ramasser ou interagir |
| Flèches / ZQSD | Marcher |
| Entrée / Espace / E | Interagir avec la case devant le joueur |
| I | Inventaire |
| F9 | Ouvrir ou fermer l'IDE |
| Échap | Fermer une fenêtre |

## IDE

L'IDE s'ouvre avec `F9` et reste intégré au jeu. Les pages lourdes sont des
composants asynchrones : elles ne sont téléchargées qu'à leur première
ouverture.

Navigation principale :

- **Game** : résumé du jeu, réglages, publication, backup et liste des cartes ;
- **Editor** : Paint, Tile et Script ;
- **Characters** : fiches de personnages réutilisables ;
- **Variables** : variables de jeu et de joueur ;
- **Items** : catalogue d'objets et icônes ;
- **Library** : assets, images, audio et effets.
- **Administration** (admins seulement) : liste des utilisateurs, changement de rôle et suppression.

Le bouton **Play / Stop** est séparé des onglets : il rend les commandes au
joueur sans fermer l'IDE.

Chaque partie de l'IDE a une URL sous `/g<jeu>/p<joueur>/s<sauvegarde>/code` :
pages Game, éditeurs de map et de script, personnages, objets, bibliothèque,
éditeurs d'images et de sons, éditeur bitmap et éditeur de couche. La carte,
l'étage, la case et l'élément ouvert sont conservés dans l'URL quand ils sont
utiles au partage.

## Architecture

```text
src/
  App.vue                    menu et routes /g/p/s
  components/GameScreen.vue  hôte du jeu et de l'IDE
  components/IdeWorkspace.vue atelier IDE : onglets, carte, scripts, personnages, objets, bibliothèque
  components/MapView.vue     rendu et interactions de la carte
  components/NpcEditor.vue   fiches de personnages
  components/ItemEditorScreen.vue
  components/CharacterEditorScreen.vue
  components/BitmapEditor.vue
  components/ZzfxEditor.vue
  routing.ts                 routes canoniques, alias court et historique
  game/
    game.ts                  boucle, caméra, interactions, scripts
    gameData.ts              chargement d'un jeu et de la carte courante
    GameMap.ts              format codefun-map@5
    mapSource.ts             vue source de la carte
    scriptLanguage.ts        parseur et interpréteur du langage Codefun
    lang/                    tokenizer, AST, parseur et pretty-printer
    render/three/            rendu Three.js
    ui/                      dialogue, inventaire, HUD, effets
server/
  index.mjs                  point d'entrée
  app.mjs                    routes HTTP, validation, cache d'assets
  store.mjs                  stockage JSON atomique des jeux et assets
  deltastore.ts              stockage DeltaStore et snapshots
  saves.mjs                  une partie = un fichier JSON
  players.mjs                identité implicite et tokens
  realtime.mjs               présence temps réel
  config.mjs                 options CLI, dont --pretty-json
shared/
  deltastore.ts              opérations JSON Pointer communes
```

## Assets et démarrage

Une carte ne contient plus de cache d'assets. Au démarrage, le client :

1. charge le manifeste du jeu et la carte courante ;
2. déduit la liste des fichiers nécessaires (métadonnées et PNG des tuiles
   utilisées, etc.) ;
3. envoie cette liste avec les `mtimeMs` déjà connus à
   `POST /api/games/:id/assets/sync` ;
4. ne reçoit que les fichiers modifiés, les stocke dans IndexedDB et charge
   les PNG utiles depuis ce cache ;
5. charge la palette complète seulement à l'ouverture de l'IDE.

Le serveur compare les révisions aux fichiers courants (jeu puis librairies) et
répond `unchanged`, `changed` (contenu base64 + nouvelle révision) ou `missing`.
Il n'écrit jamais de cache dans les cartes.

Les fichiers d'assets restent séparés :

```text
deltastore/store/games/g1/tiles/*.png + *.png.json  # bibliothèque de tuiles
deltastore/store/games/g1/chars/                    # bibliothèque de personnages
deltastore/store/games/g1/ui/codefun/icons/         # icônes UI de la librairie
deltastore/store/games/g2/tiles/*.png + *.png.json  # overrides et créations de g2
deltastore/store/games/g2/effects/
deltastore/store/games/g2/musics/ + sounds/
```

Un jeu résout ses assets dans lui-même puis dans les jeux listés par
`libraries` dans son `game.json` (le premier fichier trouvé gagne).

Les icônes de contenu ne sont pas codées en dur dans le moteur. Le moteur ne
connaît que `heart`, `mana`, `diamond` et `coin`. Les autres viennent des objets
et des icônes du jeu.

## Persistance

Tout est en JSON, sans base de données. Ces fichiers vivent uniquement sur
codefun.fr ; le dossier `deltastore/` est ignoré par Git :

```text
deltastore/store/
  players/p1/player.json      # profil public
  players/p1/secret.json      # hashes de tokens
  games/g1/game.json         # jeu-librairie (mini carte de présentation)
  games/g2/game.json         # manifeste du jeu jouable, libraries: ["g1"]
  games/g2/maps/m1.json      # carte codefun-map@5
  saves/g2_p1_g1.json         # une partie, joueurs et état partagé
```

Le client crée un token dans `localStorage`. Les requêtes authentifiées
envoient `X-Codefun-User` et `Authorization: Bearer <token>`.

### API principale

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/me` | profil du joueur |
| GET | `/api/saves` | parties du joueur |
| POST | `/api/saves` | créer une partie |
| GET | `/api/saves/:id` | rejoindre et lire une partie |
| PUT | `/api/saves/:id` | sauvegarder l'état partagé et le joueur |
| GET | `/api/games` | liste des jeux |
| GET | `/api/games/:id` | jeu + carte par défaut |
| GET | `/api/games/:id/maps/:map` | une carte |
| PUT | `/api/games/:id/maps/:map` | sauvegarder une carte |
| PUT | `/api/games/:id/npcs` | fiches PNJ |
| PUT | `/api/games/:id/items` | catalogue d'objets |
| PUT | `/api/games/:id/script` | variables et script du jeu |
| PUT | `/api/games/:id/assets/tiles/:asset` | créer ou modifier un asset |
| GET | `/api/chars` | bibliothèque de personnages |

Le détail des routes et du stockage est dans [docs/server.md](docs/server.md).

## Scripts

Le langage Codefun est un petit langage interprété, pas du JavaScript exécuté
avec `new Function`. Il accepte une syntaxe proche de JavaScript pour rester
accessible :

```js
function ouvrir_porte(tile) {
  if (tile.variant != 0) {
    return
  }
  play("door-open")
  tile.variant = 1
  wait(0.35)
  tile.variant = 2
}
```

Les scripts peuvent utiliser `message`, `say`, `think`, `ask`, `give`, `take`, `has`, `teleport`,
`play`, `wait`, `walk`, `walkTo`, `tile`, `setDecor`, `complete` et les variables
`game`, `user` et `map`.

Le langage et ses limites sont décrits dans
[docs/script-language.md](docs/script-language.md).

## Décisions

| Sujet | Choix |
|---|---|
| Rendu | Three.js pour le jeu, calques canvas 2D pour l'UI |
| Résolution | base 512×416, un axe s'étend pour remplir le conteneur |
| Tuiles | 32×32, assets PNG + JSON sidecar |
| Cartes | un seul format, `codefun-map@5`, clés `x,y,floor` |
| Assets | un bundle par carte, chargé avec la carte |
| IDE | intégré, pages lourdes en imports asynchrones |
| Scripts | parseur et interpréteur maison, pas de `eval` |
| Sauvegarde | un fichier JSON par partie, identifiants `g2_p1_g1` |
| Auth | token local, pas encore de vrai compte |

## Limites connues

- l'authentification est encore un token local, pas un compte complet ;
- les scripts ne sont pas sandboxés ;
- le temps réel et la synchronisation de carte sont partiels ;
- pas encore de combat intégré ;
- certains écrans et messages mélangent encore français et anglais ;
- les assets Pipoya de démo ne sont pas redistribuables tels quels.

La suite est suivie dans [docs/roadmap.md](docs/roadmap.md).

## Documentation

- [docs/codefun-format.md](docs/codefun-format.md) : formats des assets, cartes et jeux
- [docs/libraries.md](docs/libraries.md) : librairies, scripts, variables et sauvegarde
- [docs/script-language.md](docs/script-language.md) : langage de script
- [docs/server.md](docs/server.md) : serveur, stockage et API
- [docs/game-instances.md](docs/game-instances.md) : cartes source et instances
- [docs/code-editor.md](docs/code-editor.md) : IDE et éditeur de scripts
- [docs/roadmap.md](docs/roadmap.md) : chantiers suivants
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) : licences des assets et bibliothèques
