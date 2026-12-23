# Pipoya → assets tuilés

Statut : **implémenté**. Le manifeste vit dans `scripts/PreProcessPipoya.js` ; ce document
garde les décisions (il remplace le plan « tuiles statiques »).

## Décision

1. **On passe du format Pipoya / RPG Maker au format Codefun.** Le runtime ne consomme plus
   de planches RPG Maker ni de coordonnées de cellules dans une planche. Le pack source reste
   disponible pour la licence et pour régénérer les tuiles, mais il sort de `public/`.
2. **La palette de l’éditeur n’est pas appliquée aux tuiles.** Le préprocesseur garde les
   couleurs Pipoya d’origine. Seules les **couches de personnages** passent par la palette :
   elles se dessinent par-dessus le reste et doivent rester dans les 245 couleurs de la palette.
3. **La taille est portée par l’asset.** Une tuile de base fait 32×32, un arbre peut faire
   64×64, une porte 32×96. On ne découpe pas un arbre en quatre morceaux.
4. **Une entrée = un objet, un variant = le même objet dans un autre état.** Buisson vert /
   vert foncé / orange / mort, coffre ouvert / fermé, panier vide / pommes / poires /
   champignons, table nue / nappée, pot fermé / ouvert. Jamais deux objets différents dans le
   même asset.
5. **Autotiles en variantes.** Une planche `[A]…` est une grille 8×6 de cases 32 px : les 47
   premières deviennent les variantes (la 48ᵉ, en bas à droite, est 100 % transparente), soit
   un PNG 32×1504 (`variants: 47`). Le rendu choisit la variante ; rien n'est déduit
   automatiquement pour l'instant. Les autotiles bordés (chemin, terres, herbes, fleurs, murs
   hauts, eau) sont des sols **superposés** de type `surface` (rendu dans le champ `surface`),
   jamais des sols de base : un sol de base est opaque et n'a qu'une variante.
6. **Toits (`map1218_09`).** La planche est en trame 16 px : on la **double en nearest
   neighbour** (`scale: 2`) pour qu'une case 32×32 tombe sur une sous-tuile nette, puis on
   **copie des cases 32×32** et on les réordonne. Les 7 toits (`roof-01` bois … `roof-07` paille)
   ont tous **13 variantes** dans le même ordre : 10 pièces de pignon puis 4 pièces de côté
   (l'ancienne 14ᵉ, doublon de la 2ᵉ, est écartée). Pignon : 1-3 flanc gauche (1 haut, 2
   remplissage répétable, 3 bas), 4-6 axe (4 sommet, 5 remplissage répétable, 6 bas), 7-9 flanc
   droit (7 haut, 8 remplissage répétable, 9 bas). Côté : 10 arrière répétable, 11 haut,
   12 avant répétable, 13 bas - l'ordre d'empilement exact reste à figer avec l'outil de
   peinture. Chaque style puise dans son bloc (c0-c2 ou c3-c5) et son mur (c0, c1, c2, c3, c4,
   c5, c6). Les murs ne sont jamais pris dans `c07`, qui est la colonne de pierre/cheminée.
   `chimney-01` = les 7 cases distinctes de `c07` (doublons r4/r5/r9 écartés).
7. **Découpes automatiques.** `variantSheet()` et `splitSheet()` lisent une planche régulière
   de cases 32×32 : soit **un asset à variantes** (clôtures 16 orientations, pancartes 15,
   lucarne jour/nuit, sols par matière), soit **un asset par case** (`wall-deco-01…28`).
   Regroupements en cours : `floor-tile` (12), `floor-parquet` (6), `floor-stone` (3),
   `floor-brick` (2), `floor-carpet` (2), `floor-plain` (3).
8. **Animation optionnelle par frames.** Un asset peut être statique ou décrit par une planche
   de frames + un JSON. Pas d’APNG ni de calques PNG pour le runtime.
9. **Jeux multi-cartes.** Un jeu liste ses cartes ; on ne charge qu’une carte à la fois,
   avec ses tuiles utilisées et ses assets.

## Format Codefun

Le **format Codefun** est le contrat stable. Les formats Pipoya et RPG Maker ne sont que des
formats d’entrée. Le schéma exact est dans [codefun-format.md](codefun-format.md).

Un asset = **un PNG + un JSON**, le JSON dans un fichier `.json` de même nom à côté du PNG.
Les assets Pipoya vont dans `deltastore/store/games/g1/tiles/` ; les overrides et assets custom
restent dans `deltastore/store/games/<id>/tiles/`.

```text
deltastore/store/games/g1/tiles/
  grass-01.png      # 32×32
  grass-01.json     # métadonnées Codefun
  tree-01.png       # 64×256 : 1 anim × 4 variantes de 64×64
  tree-01.json
  door-01.png       # 32×288 : 1 anim × 3 variantes de 32×96 (fermée, ouverte, profil)
  door-01.json
  door-14.png       # idem, une porte par ligne de doors.png (14 fichiers)
```

### JSON statique

```json
{
  "format": "codefun-tile@1",
  "id": "tree-01",
  "name": "Arbre",
  "kind": "decor",
  "solid": true,
  "anchor": "bottom-center",
  "footprint": [1, 1],
  "w": 64,
  "h": 64,
  "anim": 1,
  "variants": 4
}
```

### JSON avec variantes

```json
{
  "format": "codefun-tile@1",
  "id": "door-01",
  "name": "Porte 01",
  "kind": "decor",
  "solid": true,
  "anchor": "bottom-center",
  "footprint": [1, 1],
  "w": 32,
  "h": 96,
  "anim": 1,
  "variants": 3
}
```

Champs :

- `id` stable, référencé par les cartes ;
- `kind` : `ground`, `decor`, `object`, `door`… ;
- `w` / `h` : taille visuelle d’une frame ;
- `solid` : collision ;
- `anchor` : point d’ancrage du sprite ;
- `footprint` : occupation au sol en cases, indépendante de la taille visuelle ;
- `anim` / `variants` : frames d’animation en horizontal, variantes en vertical ;
- `fps` / `loop` : animation optionnelle.

`source` est optionnel : `{ "file": "pipoya/tiles/<planche>.png", "position": "case c,l" }`
pour la provenance Pipoya. Un asset créé dans l’éditeur n’en a pas.

### Grille de frames

- `anim = 4`, `variants = 3` : PNG de `(w×4) × (h×3)`, soit **12 cellules**.
- L’animation se lit en colonnes, les variantes en lignes.
- Une porte 32×96 avec `anim:1`, `variants:3` donne un PNG de 32×288 (fermée, ouverte, profil).
- Un arbre 64×64 avec `anim:1`, `variants:4` donne un PNG de 64×256.

Ce sont des frames, pas des calques PNG. L’éditeur peut les présenter comme des layers, mais
le fichier reste une grille de cellules.

## Pourquoi pas APNG ou 3 calques ?

- **PNG simple** ne gère pas les calques. Un PNG avec 3 « layers » n’existe pas : ce sont soit
  trois fichiers PNG, soit une grille de frames.
- **APNG** fonctionne dans un navigateur, mais le rendu canvas/WebGL actuel ne donne pas un contrôle fiable de
  la frame courante, du seek, du loop et du déclenchement.
- Les variantes verticales permettent de garder plusieurs apparences dans le même asset.
- Une porte 32×96 peut avoir 3 variantes verticales : fermée, ouverte et profil.

## Format d’une carte

Un jeu contient un manifeste et des cartes séparées :

```json
{
  "format": "codefun-game@1",
  "id": "demo",
  "name": "L’île",
  "defaultMap": "surface",
  "maps": [
    { "id": "surface", "name": "Surface", "file": "maps/surface.json" },
    { "id": "cave", "name": "Grotte", "file": "maps/cave.json" }
  ]
}
```

Une carte :

```json
{
  "format": "codefun-map@5",
  "game": "demo",
  "id": "surface",
  "name": "Surface",
  "size": { "x": 48, "y": 32 },
  "spawn": { "x": 26, "y": 27, "floor": 0 },
  "cells": {
    "4,2,0": { "ground": "grass-01", "decor": "tree-01" }
  }
}
```

## Chargement des cartes

- Le manifeste du jeu ne charge aucun asset.
- Quand on entre dans une carte, on lit ses identifiants de tuiles et on charge uniquement celles utilisées.
- On peut générer un atlas par carte (ou par lot) pour éviter des centaines de requêtes.
- En changeant de carte, on détruit l’atlas de la carte précédente, sauf cache partagé explicite.
- Les tuiles Pipoya converties sont globales ; les assets custom sont cherchés dans le jeu,
  puis dans la carte si un jour une carte a son propre pack.
- À terme, les portes/portails déclenchent le chargement d’une autre carte.

## Importateurs

`PreProcessPipoya.js` est le **premier adaptateur d’import**, pas le format cible. Il est écrit
en dur volontairement :

- il connaît les planches Pipoya, leurs grilles et leurs pièges ;
- il encode les décisions de découpe et de curation ;
- il peut être jeté ou réécrit quand les assets changent ;
- il ne contient aucune logique de jeu.

Plus tard, un importateur RPG Maker générique pourra lire des charset/tilesets et produire le
même format Codefun. Le jeu n’aura pas à changer : seuls les adaptateurs d’entrée changeront.

Règle : **aucune notion RPG Maker dans le cœur du jeu** (A1-A5, charset 3×4, planches 8×6…).
Tout ce qui est spécifique au format source reste dans l’importateur.

## Le préprocesseur

`PreProcessPipoya.js` est lancé **une seule fois** pour produire la bibliothèque.

Le **manifeste de découpe est en dur dans le script**, pas dans un fichier de données séparé.
C’est volontaire : on peut y mettre des profils, des defaults et des boucles, et éviter de
répéter dix fois les mêmes champs dans des dizaines de JSON.

Le script contient donc :

- des **profils** : `ground`, `decor`, `tree`, `door`, etc. ;
- une liste de tuiles à produire, avec seulement les différences par rapport au profil ;
- éventuellement des boucles pour les planches régulières.

Il doit :

1. découper les rectangles utiles selon cette liste ;
2. fusionner le profil + les overrides ;
3. écrire `id.png` sans métadonnées et `id.json` à côté ;
4. être idempotent et produire le même résultat à partir de la même source ;
5. ne pas écraser un asset si la source a changé sans mise à jour du script.

Il ne doit pas découper toutes les cellules d’une planche automatiquement : les autotiles
contiennent des bords, des coins et des variantes qui ne sont pas des tuiles autonomes.

Les PNG générés sont des **artefacts**. On ne les édite pas à la main : on modifie le script
et on le relance. Le JSON embarqué est normalisé (valeurs effectives), même si les defaults
sont dans le code.

Le champ `source` garde la provenance Pipoya (fichier + position), sans effet au runtime. Le
reste du JSON n’a que les champs de runtime : `id`, `kind`, `w`, `h`, `solid`, `anchor`,
`footprint`, `anim`, `variants`, `fps`, `loop`. `solid` accepte aussi des bandes de bord (`{ s: 2 }`) et un
tableau par variante.

Après migration, le pack source Pipoya sort de `public/` (par exemple `assets-src/pipoya/`).
Seules les tuiles générées sont servies.

## Pour

- Le runtime ne connaît plus les planches Pipoya.
- Le format Codefun est stable ; les formats d’entrée sont jetables.
- Le splitter en dur permet de changer d’avis sans concevoir un importateur générique trop tôt.
- Un futur importateur RPG Maker réutilisera le même format de sortie.
- Une tuile peut être remplacée sans toucher au code de rendu.
- Les objets multi-tuiles sont natifs : arbre 64×64, porte 32×96.
- L’animation est explicite et contrôlable ; les portes utilisent des variantes.
- Les cartes sont autonomes et chargées à la demande.
- Même format pour Pipoya et les assets utilisateur.
- On peut générer un atlas par carte.

## Contre

- Le splitter en dur n’est pas réutilisable tel quel pour un autre pack.
- Des centaines de petits fichiers : il faut un atlas au runtime.
- Un PNG et son JSON peuvent se désynchroniser.
- Le manifeste de découpe est du travail manuel et doit être maintenu.
- Les cartes doivent être chargées/déchargées correctement pour ne pas fuir en mémoire.
- Les assets custom par jeu compliquent un peu la résolution des ids.
- La migration des anciennes cartes et des assets custom existants est à faire.
- Le découpage des autotiles Pipoya ne donnera pas des transitions automatiques : ce sont des
  tuiles fixes choisies une par une.

## Reste à trancher

1. **Sortie du préprocesseur** : versionnée dans Git, ou générée à l’installation ? Je propose
   versionnée, pour que le jeu n’ait pas besoin de relancer le script.
2. **Identifiants** : nommage stable (`grass-01`) ou hash de contenu ? Je propose nommage
   stable + hash dans un index pour le cache.
3. **Assets custom** : au niveau du jeu ou de la carte ? Je propose jeu par défaut, avec
   possibilité de pack par carte plus tard.

## Reste du pack

Tout le pack est converti et rangé par **place** : `outdoor`, `indoor`, `both`, `other`
(4ᵉ onglet de peinture « Autre », pour ce qui ne se peint ni dans un lieu ni sur un mur) et
les familles d'outils `role` : `wall`, `door`, `window`, `wall-deco`, `fence-deco`, `roof`.

Règle de découpe, appliquée à la main planche par planche dans `scripts/PreProcessPipoya.js`
(`piece()`) : une entrée = un objet ; les cases qui montrent le même objet dans un autre état
deviennent ses variantes (assiette vide/pleine, livre fermé/ouvert, lit défait/fait,
chandelier à 1-4 bougies). Deux objets vraiment différents restent deux entrées, même s'ils
se ressemblent.

Déjà découpées : `[P]1x1Decorations` (assiette, couverts, livres, nourriture…),
`[P]1x2-High-Obstacle` (armoire, commode, lit, étagère, mannequins, chandelier…),
`[P]2x2-High-Obstacle` (tableau d'affichage, étendoir, bibliothèque, lit à baldaquin, piano),
`[P]doors` (portes bois/pierre/dorée + grille), `[P]Ladder`, `[P]Stairs`,
`[P]3Patch-Stairs*`, `[P]Heaps`, `[Q]LongGrass`.

Restent en découpe automatique (noms génériques, à reprendre) : `[P]1x1Obstacles` (`prop-*`),
`[P]1x1Floor-Walkable-Decorations` (`deco-sol-*`), plus quelques objets isolés (cage, pilier,
tonnelle, rondin, ponton, fontaine, tombe…).

### Où va quoi

- `deltastore/store/games/g1/tiles/` : les assets jouables communs (281 tuiles).
- `deltastore/store/games/g1/library/` (1694) : les fragments d'autotile et les planches non
  découpées - dont `[P]Roofs` et `new-roofs` (ils doublonnent les 7 toits déjà en jeu) et les
  toits 16 px `map1218_16/17`.
- `deltastore/store/games/<id>/tiles/` : overrides et assets créés dans le jeu (ex. `decor-1`).
- `deltastore/store/games/g1/chars/` : les couches de personnages et `pipoya32x32_main/00Skin/` (19 personnages
  complets).

Un asset supprimé du manifeste est retiré au run suivant (PNG et JSON) grâce à
`deltastore/store/games/g1/tiles/.generated.json` ; un PNG présent dans la librairie que le script n'a
pas écrit est seulement signalé. Les créations et overrides des jeux ne sont jamais touchés.

## Pack `pipoya-2` (version réorganisée)

147 PNG, dont **135 sont des doublons ou des variantes de format** : sur ce pack, presque
tout le travail est de l'ignorance, pas de la conversion.

| famille | fichiers | traitement |
|---|---|---|
| `[A]_type3/` (22 planches de base) | 22 | **dédoublonner** : octet pour octet identiques à `pipoya/tiles/` déjà importé |
| `[A]_type3/[A]Dirt1` | 1 | **remplacer** ? même taille que l'ancien, contenu différent (deux versions de la terre 1) |
| `[A]_type3/` transitions (`Dirt1-Dirt*`, `Grass1-Dirt*`, `Grass1-Grass*`) | 10 | **copier + découper + méta** → fait, dans `assets/library/` (`transition-*`, 47 variantes) |
| `[A]_type2/` | 33 | **ignorer** : mêmes 33 matières au format RPG Maker 2×3 (64×96) |
| `[A]_type1/` | 33 | **ignorer** : même contenu au format 32×160 |
| `not_animation/` (dans les 3 types) | 33 | **ignorer** : eau sans animation, le pipeline dédoublonne déjà les frames |
| `SampleMap/` (planches fusionnées + `samplemap.png` + `.tmx`) | 9 | **ignorer** : planche de la carte d'exemple, même contenu |
| `SampleMap/[Base]BaseChip`, `LightShadow` (×2), `Door_Animation/Door1-3` | 7 | **ignorer** : identiques au pack d'origine |
| `Unorganized Parts/addwork.png` | 1 | **découper** : 384×2048 de pièces en vrac (arbres, maisons, murs, objets) - pas encore fait |
| `*.tsx` | 8 | **métadonnées** (types de tuiles Tiled de la carte d'exemple) |

Les transitions restent dans `assets/library/` : il faut décider comment le jeu choisit le
couple (terrain sous le revêtement, terrain autour) avant de les exposer dans l'outil Chemin.

Le champ `root` d'une entrée du manifeste choisit le pack source (`pipoya` par défaut,
`pipoya-2` pour les transitions).
