# Pipoya : ce qui reste à découper

Ordre de travail arrêté avec Pascal. On avance **une planche à la fois**, en finissant
chaque planche (noms, variantes, place, rôle) avant de passer à la suivante. Le manifeste
est `scripts/PreProcessPipoya.js` ; la règle est toujours la même :

- une entrée = **un objet** ;
- même objet dans un autre état = **une variante** (assiette pleine/vide, étendoir vide/avec
  linge, seau d'eau plein/vide, barrière en deux morceaux) ;
- deux objets différents, même s'ils se ressemblent, restent deux entrées ;
- tout ce qui n'est pas un décor de lieu part en `place: 'other'` (onglet Autre) ou dans un
  `role` (`wall`, `door`, `window`, `wall-deco`, `fence-deco`, `roof`) ;
- un fragment d'autotile (case à trous) ne se peint pas : bibliothèque.

## Fait

- [x] `[P]1x1Decorations` → assiettes, couverts, livres, nourriture, bibelots (39 objets).
- [x] `[P]1x2-High-Obstacle` → meubles 32×64 (17 objets).
- [x] `[P]2x2-High-Obstacle` → meubles 64×64 (6 objets, étendoir à 3 variantes).
- [x] `[P]1x1Obstacles` (cases libres) → 30 objets (`seau-eau` et `barriere` à variantes).
- [x] `[P]doors` → 3 portes + grille, rôle `door` (outil Mur).
- [x] `[P]Ladder`, `[P]Stairs`, `[P]3Patch-Stairs*` → échelle, escaliers, tapis.
- [x] `[P]Heaps`, `[Q]LongGrass` → onglet Autre.
- [x] Transitions `pipoya-2` (10) → `assets/library/transition-*`.
- [x] `[P]1x1Floor-Walkable-Decorations` (cases libres) → 26 décors de sol (`flaque`,
  `touffe-herbe`, `souche`, `coussin`… à variantes).
- [x] `[P]1x1Wall-Decorations` → 9 décors muraux ; `[P]2x1Wall-Decorations` (épées) et
  `[P]2x2Wall-Decorations` (carte) découpés.
- [x] `[P]1x2Wall-Decorations` (4 objets) et `[P]1x2Wall-Decorations-2` (14) → bannières,
  avis, tableaux, portraits, six fenêtres, étagère, niche, cloche. La grille est bien
  32×64 : chaque colonne est un objet.
- [x] `[P]Random-Fireplace` → `Cheminée de pierre` (96×96), `Cheminée de brique` (96×64),
  `Conduit de cheminée`, `Horloge`, `Horloge murale`.
- [x] Les 14 portes de `doors.png` nommées par style.

## À faire, dans cet ordre

1. [ ] `[P]1x2Decorations` (2 cases) et les objets multi-cases restants - `[P]Cage`,
   `[P]Fountain`, `[P]Tomb`, `[P]Pier`, `[P]Pillars`, `[P]Tonnelle`, `[P]Bench`,
   `[P]Bridge`, `[P]Wheat`, `[P]stained-glass`, `[P]9Patch-Tables`,
   `[P]Horizontal/Vertical-Log` : vérifier découpe, variantes, place.
2. [ ] `Unorganized Parts/addwork.png` (384×2048) - découpe complète : arbres, maisons,
   murs, objets. Le plus gros morceau, à faire en dernier.

## Corrections passées (relecture de Pascal)

- Champignons bruns + roses → `Champignons` (2 variantes) ; fleurs blanches + bleues + la
  fleur rouge → `Fleurs` (3 variantes) ; `Nénuphar` (2 variantes) pour les deux feuilles.
- `Chapeau de paille` était une meule de foin → renommé `Meule de foin` ; l'ancienne
  `Meule de foin` était un trou → `Trou dans le sol` ; la `Fenêtre` était un trou dans le
  plancher → `Trou dans le plancher` ; la `Roue dorée` était un feu de camp éteint.
- `Fenêtre de pierre` + `Four de pierre` → `Lavabo de pierre` (2 variantes) : c'est le même
  objet que le lavabo déjà présent.
- `Escalier` = une tuile 32×32 à 12 variantes (et non un objet 64×64).
- Piliers nommés : grand pilier bois, grand pilier pierre, pilier romain, pilier carré.
- Tonnelles et cages → onglet Autre.
- `Paravent` = le **trône du roi** ; `Piano` = le **lit du roi**.
- `Banc 1/2/3` étaient découpés en objets 128×96 : ce sont trois bancs (clair, brun, orange)
  en pièces de 32×32, chacun avec ses 11 variantes.
- L'ancienne « Barrière » mélangeait deux cases sans rapport : c'était un **Panneau**
  (`[5,1]`) et un **Regard de pierre** (`[1,2]`, trou carré dans le sol). La vraie barrière
  est `[0,2]`.

## Décisions en attente

- **Transitions** (`transition-*`) : les exposer dans l'outil Chemin demande de savoir quel
  terrain est dessous. Soit on choisit l'asset à la main, soit on ajoute une table
  terrain → transition.
- **`[A]Dirt1`** : deux versions (pack d'origine et `pipoya-2/[A]_type3`), même taille.
  À comparer et garder une seule.
- **`Door1/2/3_pipo`** (bibliothèque) : ce sont des portes animées, pas des découpes
  statiques. À traiter avec le système d'animation, ou ignorer.
- **`toit-16/17`** (bibliothèque) : planches de toits en trame 16 px, à regrouper comme
  `map1218_09` (13 variantes par style) si on veut de nouveaux toits.
- **Les deux rondins** (`[P]Horizontal-Log` 64×32 et `[P]Vertical-Log` 32×64) : ce sont deux
  dessins différents (pas une rotation exacte), et les variantes d'un asset doivent partager
  la même taille et la même planche source. Les fusionner demande de composer une planche de
  variantes à partir de deux fichiers (et de pivoter l'un des deux) - à faire si utile.
- **Kits en bibliothèque** : `lit-piece-*` (10) et `mur-pierre-piece-*` (15) sont des pièces
  à assembler (lit, mur de pierre avec arche). À recomposer ou à ignorer.
