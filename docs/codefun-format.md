# Format Codefun - assets et cartes

Statut : **spike**. Ce document fige le format cible pour les assets, cartes et jeux.
Les formats Pipoya et RPG Maker sont uniquement des formats d’entrée pour les importateurs.

## Principe

Un asset est **un PNG et son JSON**. Les métadonnées vivent dans un fichier `.json` de même
nom, à côté du PNG ; le PNG ne contient plus de chunk `iTXt`.

Tout appartient au jeu. Une librairie est elle-même un jeu, déclaré via
`libraries` dans le `game.json` des jeux qui l’utilisent :

```text
deltastore/store/games/g1/            # jeu-librairie
  game.json                # libraries: []
  maps/m1.json             # mini carte de présentation
  tiles/<tile>.png|json    # assets communs
  chars/                   # couches de personnages générées
  ui/codefun/icons/        # icônes UI

deltastore/store/games/g2/            # jeu jouable
  game.json                # libraries: [{ "name": "g1", "as": "g1" }]
  maps/<map>.json          # cases nommées, clé "x,y,floor" (voir « Carte »)
  tiles/<tile>.png|json    # overrides et créations de g2
  chars/                   # overrides de couches de personnages
```

Les librairies sont déclarées par des entrées `{ "name", "as" }`. La résolution
des assets cherche dans le jeu puis dans ses librairies, récursivement, dans
l’ordre des manifestes, sans doublon ni cycle. Un asset de `g2` remplace donc
celui de `g1` de même identifiant. Éditer un asset de librairie depuis l’IDE
écrit un override dans le jeu courant.

Le modèle complet des librairies (scripts, variables, hooks, sauvegarde) est
décrit dans [libraries.md](libraries.md).

L’API :

```text
GET  /api/games/<id>/assets                      # liste des assets
GET  /api/games/<id>/assets/<chemin>             # fichier
PUT  /api/games/<id>/assets/tiles/<id>            # créer/modifier un asset (JSON + PNG)
```

`map.json` ne contient que des identifiants d’assets, une entrée par case et par hauteur
(voir « Carte ») :

```json
{
  "format": "codefun-map@5",
  "game": "demo",
  "id": "surface",
  "cells": {
    "1,0,0": { "ground": "grass_01", "decor": "bush_01" },
    "1,1,0": { "ground": "grass_01", "surface": "path_01@14", "wallS": "wall_01@2" }
  }
}
```

`ground` : sol de base ; `surface` : revêtement superposé (chemin, eau, herbe, terre…) ;
`wallS` : mur extérieur (arête sud, ou porte), masqué à l’intérieur ; `wallN` : mur
intérieur (arête nord), toujours affiché ; `roof` : toits ; `decor` : décors.
La variante est portée par l’identifiant sous la forme `asset@variante` ; `@0` est omis.
Le serveur valide le PNG et le JSON, et écrit les deux fichiers de façon atomique.

Le fichier `.json` contient un JSON UTF-8 :

```json
{
  "format": "codefun-tile@1",
  "id": "door-01",
  "name": "Porte 01",
  "source": {
    "file": "pipoya/tiles/doors.png",
    "position": "case 0,0"
  },
  "kind": "decor",
  "collision": false,
  "tileCenter": { "x": 16, "y": 16 },
  "footprint": [1, 1],
  "w": 32,
  "h": 96,
  "anim": 1,
  "variants": 3
}
```

## Effets plein écran

Les effets animés plein écran vivent dans `deltastore/store/games/<id>/effects/` :
un PNG et un JSON `codefun-effect@1`.

```json
{
  "format": "codefun-effect@1",
  "id": "explosion-pipoya",
  "name": "Explosion Pipoya",
  "kind": "image",
  "duration": 1,
  "frames": 5,
  "fps": 5,
  "loop": false,
  "frameWidth": 192,
  "frameHeight": 192,
  "sound": "explosion-sound",
  "cameraShake": {
    "duration": 0.55,
    "amplitude": 0.045,
    "frequency": 22
  }
}
```

Le PNG contient les frames côte à côte sur une seule ligne. `duration` est la
durée de lecture par défaut ; `play("id", { duration })` peut la surcharger.
`sound` est optionnel et référence un asset audio du jeu. `cameraShake` est
optionnel : il secoue le yaw de la caméra (le même axe que F7/F8) pendant la durée
indiquée.
Les effets JS intégrés au moteur (`flash`, `explosion`, `poussiere`) n'ont pas de PNG.
`poussiere` est un petit effet jeu conçu pour suivre une entité avec
`player.play("poussiere")` ou `pnj.play("poussiere")`.

## Grille de frames

- `anim` = nombre de frames d’animation **en horizontal**.
- `variants` = nombre de variantes **en vertical**.
- `w` × `h` = taille d’une cellule.
- Taille du PNG = `(w × anim)` × `(h × variants)`.

Exemple `anim = 4`, `variants = 3` :

```text
        anim 0   anim 1   anim 2   anim 3
variant 0   [0,0]    [1,0]    [2,0]    [3,0]
variant 1   [0,1]    [1,1]    [2,1]    [3,1]
variant 2   [0,2]    [1,2]    [2,2]    [3,2]
```

Cela fait **12 cellules** (4 × 3), que l’éditeur peut présenter comme 12 layers. Ce ne sont
pas des calques PNG : c’est une grille de frames.

- Une porte 32×96 avec `anim: 1`, `variants: 3` donne un PNG de 32×288 (fermée, ouverte, profil).
- Une herbe 32×32 avec `anim: 1`, `variants: 3` donne un PNG de 32×96.

## Champs

- `format` : `codefun-tile@1`.
- `id` : identifiant stable.
- `name` : nom lisible.
- `kind` : `ground`, `decor`, `object`, `door`.
- `walkSound` : famille de son de pas pour un sol marchable (`dirt`, `stone`, `water`, `snow`, `wood`). Éditable dans le panneau Métadonnées de l’éditeur d’asset.
- `walkCost` : coût de passage, défaut `1`. Pilote à la fois le pathfinding et la vitesse de déplacement (`vitesse = 0.75 / walkCost`, minimum `0.1`). Plus il est élevé, plus la tuile est évitée et lente à traverser.
- `collision` : `false` = aucune collision, une boîte au sol
  `{ "x1": 0, "y1": 0, "x2": 64, "y2": 32 }`, ou un tableau de boîtes pour une forme
  composée (ex. un L). Les deux coins sont dans le repère **bas-gauche de la frame**, avec
  `y` vers le haut. L’éditeur borne chaque coin dans `[0, w] × [0, h]`, normalise l’ordre
  et stocke en interne une boîte `x, y, w, h`. Par défaut cette collision s’applique à
  toutes les variantes.
- `variantCollisions` : optionnel, tableau de collisions parallèle aux variantes. Une entrée
  remplace `collision` pour la variante d’un même index ; les index absents gardent la
  collision commune. Chaque entrée accepte les mêmes formes que `collision`. La présence du
  tableau active le mode **Advanced** dans l’éditeur d’asset ; sans tableau, `collision`
  correspond à **None** (`false`) ou **Simple** (une boîte commune).
- `orientation` : `horizontal` (rendu au sol) ou `vertical` (face caméra).
- `tileCenter` : `{ "x": 16, "y": 16 }`, point de l’image en pixels depuis le bas-gauche
  qui doit tomber au centre de la case. L’offset de placement `{ x, y, z }` est dérivé de
  ce point ; il est commun à toutes les variantes. Les anciens champs `anchor` et
  `tileMiddle` restent lus pour compatibilité mais ne sont plus écrits.
- `place` : lieu de pose d’un décor (`outdoor`, `indoor`, `both`, `other`).
- `footprint` : occupation au sol `[colonnes, lignes]`, à partir de la cellule d’ancrage.
- `w` / `h` : taille visuelle d’une frame.
- `anim` / `variants` : dimensions de la grille.
- `fps` / `loop` : animation optionnelle.
- `variant` dans la carte : ligne de variante choisie (0 par défaut).
- `shadow` : `{ "asset": "shadow-soft", "w": 48, "h": 12 }` ; l’asset d’ombre est un décor
  transparent séparé, chargé par le pipeline normal.
- `shoreFoam` : identifiant d’un asset animé dessiné au bord de cette surface.
- `impassable` : bloque le passage sans boîte de collision, utile pour l’eau ou un revêtement.
- `digInto` : identifiant du sol produit par l’outil pelle depuis cet asset.
- `role: "effect"` : asset d’effet (ombre, écume) masqué des palettes de peinture normales.

`source` est optionnel et purement informatif : fichier Pipoya d’origine et position de la
première cellule dans la planche. Un asset créé dans l’éditeur n’en a pas.

## Ancrage

La position de placement est une cellule `(x, y)` et `tileCenter` indique quel point de
l’image doit coïncider avec le centre de cette cellule :

```text
anchor.x = 32 / 2 - tileCenter.x
anchor.y = 32 / 2 - tileCenter.y
```

Par exemple, un arbre 64×64 avec `tileCenter: { "x": 32, "y": 16 }` déborde visuellement à
gauche et à droite de sa cellule. Sa collision reste une boîte au sol
`{ "x1": 0, "y1": 0, "x2": 32, "y2": 32 }` : c’est le tronc, pas la canopée. La boîte de
collision est exprimée dans le repère de la **frame**, origine en bas à gauche et `y` vers
le haut.

## Carte

```json
{
  "format": "codefun-map@5",
  "game": "demo",
  "id": "surface",
  "name": "Surface",
  "music": "bensound-adventure",
  "size": { "x": 48, "y": 32 },
  "spawn": { "x": 26, "y": 27, "floor": 0 },
  "cells": {
    "7,4,0": { "ground": "grass_01", "decor": "tree_01@1", "dz": 16 },
    "9,2,0": { "ground": "grass_01", "wallS": "wall_01@2", "wallN": "wall_01", "sides": { "w": true }, "indoor": true },
    "18,6,1": { "ground": "wood-01", "roof": "roof-02" },
    "11,9,0": {
      "alias": "small_boar_tile",
      "ground": "grass_01",
      "npc": {
        "id": "npc6",
        "type": "npc5",
        "gold": 1000,
        "movement": ["walk(0, 1)", "wait(10)", "walk(0, -1)"]
      }
    }
  },
  "mapvars": {
    "tuto": { "x": 8, "y": 4, "floor": 0 }
  },
  "script": [
    "function on_enter_map(firstTime) {",
    "  message(\"Bienvenue\")",
    "}"
  ],
  "tile_aliases": { "9,2": "Maison" }
}
```

`music` est optionnel : c'est l'identifiant d'un asset audio `music` du jeu.
La musique est mémorisée par carte et reprend à la même position quand on revient.
Sa position est aussi sauvegardée dans l'état joueur pour survivre à un refresh.
`mapvars` contient les variables de racine déclarées dans l'éditeur Carte.
`namedTiles` contient les tuiles nommées, exposées aux scripts comme des
constantes, par exemple `const tuto = tile(8, 4, 0)`.
`script` contient uniquement les fonctions de la carte.

- `cells` : une entrée par case **et par étage**, clé `"x,y,floor"`. `floor` est un entier
  (`0 = RDC`, `-1 = sous-sol`, `1 = premier étage`). Les champs absents sont vides ;
  une case sans entrée n’a que du vide.
- Champs : `ground`, `surface`, `wallS`, `wallN`, `roof`, `decor` (identifiants d’assets,
  variante intégrée via `asset@variant`) ; `…Flip` (`"x"`, `"y"` ou `"xy"`, miroir explicite de la case) ; `…Tint`
  (teinte multiplicative explicite, `#rrggbb`) ; `sides` (murs de côté non dessinés **E/O** seulement,
  2 px : `n`/`s` sont déduits des murs `wallN`/`wallS`) ; `indoor`
  (case intérieure : le rendu masque les étages au-dessus et les murs sud de la carte
  courante) ; `dz` (un nombre pour un sol plat, ou `[nw, ne, sw, se]` pour une pente,
  en unités jeu, pas de 8, de -160 à 160) ; `scripts` (`{ walk, interact }`) - le squelette
  durable de `TileInfo`, sans libellés ni aperçu ; `alias` - alias de case exposé comme
  constante de script ; `npc` - le PNJ de départ de la case (`{ id, type, ... }`).
- `npc.id` est l'identifiant global de l'instance runtime ; `npc.type` référence une fiche
  de `npcs/<id>.json`. Les autres champs du placement surchargent les valeurs par défaut du type.
  `pushable: true` permet au joueur de pousser le mob d'une case en marchant dedans.
  Les vars runtime sont persistées par instance, hors des cases.
- `tile_aliases` : libellés de tuiles, clé `"x,y"`.
- `namedTiles` : tuiles nommées supplémentaires, clé = identifiant de constante.
- Un seul format de carte : `codefun-map@5`. Les cartes d’hier ne sont pas relues.

## Assets d'une carte

Une carte ne contient aucun cache d'assets. Le client lit la carte, déduit la
liste des fichiers dont il a besoin (tuiles utilisées, icônes, etc.) et demande
au serveur lesquels ont changé depuis sa dernière visite :

`POST /api/games/:id/assets/sync` avec `{ files: [{ path, mtimeMs }] }`.

Le serveur compare chaque `mtimeMs` au fichier courant (jeu puis librairies) et
répond `unchanged`, `changed` (contenu en base64 + nouveau `mtimeMs`) ou
`missing`. Le client garde les fichiers inchangés dans IndexedDB et ne
télécharge que les changements. Les PNG ne sont chargés que pour les tuiles
réellement utiles ; la palette complète de l'IDE reste chargée à la demande.

## Personnages et PNJ

Chaque fiche réutilisable vit dans son propre fichier `npcs/<id>.json` :

```json
{
  "format": "codefun-npc@1",
  "id": "mira-clairiere",
  "name": "Mira",
  "appearance": {
    "set": "pipoya32x32_characters",
    "layers": { "00Skin": "female001-01.png" }
  }
}
```

Les objets suivent le même principe : un fichier par objet dans `items/<id>.json`,
au format `codefun-item@1`. Les bundles de carte et les réponses de liste gardent
la forme assemblée (`codefun-npcs@3`, `codefun-items@1`).

Une fiche ne contient ni position, ni interaction, ni déplacement. Ces données
appartiennent à la carte, sur la case de départ :

```json
"11,9,0": {
  "ground": "grass-01",
  "npc": {
    "character": "mira-clairiere",
    "interact": ["message('Bonjour')"],
    "movement": ["walk(0, 1)", "walk(0, -1)"]
  }
}
```

- une case contient au maximum un PNJ ;
- le même personnage peut être placé sur plusieurs maps et plusieurs fois sur
  la même map ;
- chaque placement possède ses propres scripts ;
- l'éditeur affiche toujours le PNJ à sa case de départ, pas à sa position runtime ;
- au chargement, le runtime crée une instance indépendante par placement.

## Audio

Chaque asset audio a un JSON `codefun-audio@1`. La source décide si le son vient d'un
fichier ou du synthétiseur embarqué ZzFX.

```json
{
  "format": "codefun-audio@1",
  "id": "stepdirt-1",
  "name": "Pas sur terre 1",
  "kind": "sound",
  "volume": 0.45,
  "loop": false,
  "license": "GPL-2.0-or-later OR GPL-3.0-or-later",
  "source": { "type": "file", "file": "stepdirt-1.wav" }
}
```

```json
{
  "format": "codefun-audio@1",
  "id": "teleport",
  "name": "Téléportation",
  "kind": "sound",
  "volume": 0.65,
  "loop": false,
  "license": "MIT",
  "source": { "type": "zzfx", "params": [1.2, 0.05, 420, 0.02, 0.8, 1.5] }
}
```

Les scripts utilisent toujours le même appel : `play("teleport")`. L'`AudioManager` lit
`source.type` pour choisir entre fichier et synthèse. Le gain final est
`asset.volume * volume utilisateur`.

## Jeu

```json
{
  "format": "codefun-game@1",
  "id": "g1",
  "name": "Green Island",
  "author": "Pascal",
  "defaultMap": "m1",
  "gamevars": {},
  "playervars": {},
  "script": [],
  "maps": [
    { "id": "m1", "name": "Green Island", "file": "maps/m1.json" }
  ]
}
```

Le manifeste décrit les cartes et les variables mais ne contient plus de bundle
d'assets global. Un jeu ne charge pas toutes ses cartes au démarrage : il lit
le manifeste, charge la carte courante, puis demande les assets dont il a besoin.

`gamevars` contient l'état partagé du jeu. `playervars` est la valeur par
défaut des variables aplaties du joueur. Les deux sont édités depuis la page
Variables de l'IDE.

## Règles

- Aucun format source (Pipoya, RPG Maker) dans le runtime.
- Les importateurs produisent ce format ; ils sont jetables.
- Le JSON est un sidecar du PNG, pas un chunk dans l’image.
- Une carte ne charge que ses tuiles utilisées.
- Les objets multi-tuiles sont des assets uniques avec `w`/`h` et `footprint`.
- L’animation et les variantes sont une grille de frames, pas des calques PNG.
- Un futur atlas sera généré à partir de ces assets, pas à leur place.
