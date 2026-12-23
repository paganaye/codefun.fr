# Atelier d’assets 32×32

Statut : **première version intégrée**. L’éditeur bitmap est intégré directement dans l’IDE.
s’ouvre dans la moitié réservée à l’IDE, pas en plein écran, et sert aux **sols** comme aux
**décors**.

## Noyau bitmap

L’éditeur utilise un noyau TypeScript maison pour les pixels, la palette et les opérations de dessin.
Pour un décor 32×32, ce shell est inutile. Le code amont n’est plus conservé dans le dépôt.

Le noyau dans [`src/bitmap/frame.ts`](../src/bitmap/frame.ts) fournit :

- le modèle de pixels `Uint32Array` et l’encodage couleur ;
- le tracé de lignes (Bresenham) ;
- le pinceau centré ;
- le remplissage 4-connexe ;
- l’import/export PNG.

L’interface est réécrite en Vue dans
[`src/components/BitmapEditor.vue`](../src/components/BitmapEditor.vue) : pas d’iframe, pas
de `postMessage`, pas de jQuery.

![Atelier dans la moitié IDE](poc-asset-editor.png)

![Mode sol opaque](poc-ground-editor.png)

## Fonctions disponibles

- Crayon, gomme, remplissage, pipette.
- **Sélection rectangulaire** : glisser pour sélectionner, glisser dans la sélection pour la
  déplacer (flottante, `Entrée` valide, `Échap` annule). `Ctrl+C` / `Ctrl+X` / `Ctrl+V`
  copient, coupent et collent ; le presse-papiers interne est doublé d'une image PNG dans le
  presse-papiers système quand le navigateur l'autorise. `Suppr` efface la sélection. Le
  contour est un pointillé de 2 px dessiné à l'extérieur des pixels, qui alterne jaune/bleu
  pour rester visible sur tous les fonds ; il se replie à l'intérieur du stage quand la
  sélection couvre toute l'image. Recliquer sur l'outil Sélection valide la sélection en
  cours pour en recommencer une autre.
- Palette OKLCH de **245 couleurs** : 11 niveaux de clarté en disques hexagonaux, avec
  l'angle pour la teinte et le rayon pour le chroma. L'index `0` est réservé au transparent
  et les couleurs opaques sont numérotées de `1` à `245`.
- Taille de pinceau 1 à 4.
- Grille, undo/redo, nom de l’asset.
- **Métadonnées** (sous la zone de dessin) : `orientation` (horizontal ou vertical), `place`,
  `tileCenter` (`x` / `y`, avec guides horizontale et verticale), et `fps` / `loop` pour
  les assets animés.
- **Ouverture sur la bonne variante** : depuis la page Case, l'éditeur s'ouvre sur la
  variante réellement posée (sol, revêtement ou décor), pas sur la V1.
- **Variantes** : bouton `+` pour dupliquer la variante courante, bouton `−` pour la
  supprimer (jamais la dernière). Les deux sont désactivés sur les assets `autotile`, dont le
  nombre de variantes est contractuel.
- **Collision** (sous le canvas) : **Plein**, bandes `N/E/S/O` avec épaisseur, ou rectangle
  libre `x1/y1/x2/y2`. La zone rouge n'apparaît que quand un de ces contrôles est survolé ou
  a le focus ; elle est enregistrée dans `solid` pour la variante courante.
- **Décor** : fond transparent en damier, option **Bloquant**.
- **Sol** : fond opaque, gomme qui peint le fond, pas d’option bloquante. Le PNG est aplati
  sur le fond à l’enregistrement.
- **Trois colonnes** dans la page Case : **Sol**, **Chemin**, **Décor**. Chaque colonne contient
  son sélecteur, son bouton Éditer et sa variante (vignettes ou liste déroulante).
- **Fond opaque** : case à cocher. Décochée, l'éditeur travaille en alpha (damier) et la gomme
  écrit du transparent ; cochée, le PNG est aplati sur la couleur de fond choisie. Les chemins et
  décors démarrent transparents, un sol de base démarre opaque et la case est verrouillée.
- **Taille à la création** : `1×1`, `1×2`, `2×2`, `2×1`, `1×3`, `3×2` (en cases de 32 px).
  La cellule du canvas et le `footprint` suivent ce choix. Pour un asset existant, la taille
  est relue depuis son PNG.
- **Variantes** : jusqu'à 6, des vignettes cliquables ; au-delà, un **sélecteur à vignettes** :
  bouton avec aperçu + « Variante N », qui ouvre une grille de toutes les variantes en images.
- **Variantes et frames séparées** : l'axe Y de la planche, ce sont les **variantes** (`V1`,
  `V2`…) ; l'axe X, ce sont les **frames d'animation** (`1`, `2`, `3`…). Deux navigateurs
  distincts, on choisit une variante puis une frame. Le canvas prend la taille réelle de la
  cellule (32×32, 64×64, 32×96…).
- Enregistrer / fermer sans sauvegarder. L'enregistrement réécrit la planche complète.

Pas encore : calques, frames multiples, animation, zoom, import PNG, export spritepack.

## Intégration au jeu

- `P` ouvre l’éditeur sur un nouvel asset de décor.
- Le bouton `[+]` du choix **Sol** crée un sol, celui du choix **Décor** crée un décor.
- À l’enregistrement, le PNG est ajouté aux assets du jeu et posé sur la case.
- Depuis **Ressources → Assets du jeu**, le bouton **Modifier** rouvre l’asset.

Données dans l’île :

```json
{
  "assets": [
    {
      "id": "decor-1",
      "name": "Décor 1",
      "png": "data:image/png;base64,…",
      "solid": false,
      "kind": "decor"
    },
    {
      "id": "ground-1",
      "name": "Sol 1",
      "png": "data:image/png;base64,…",
      "solid": false,
      "kind": "ground"
    }
  ],
  "groundAssets": {
    "23,26": "ground-1"
  },
  "decorAssets": {
    "24,26": "decor-1"
  }
}
```

- `assets` : PNG 32×32 encodé en data URL, `kind` = `ground` ou `decor`.
- `groundAssets` : une case → un sol custom, posé au-dessus du sol Pipoya.
- `decorAssets` : une case → un décor custom, qui remplace le décor Pipoya de la case.
- Un décor `solid` bloque le passage ; sinon il est posé comme décor plat, sous le joueur.
- La carte enregistrée sur le serveur inclut ces champs.
- Le serveur limite à **64 assets**, **16 Ko** par PNG, et vérifie les identifiants, les
  coordonnées et le spawn.

## Limites

- Les assets sont propres au jeu, pas partagés entre îles.
- Pas de suppression d’asset pour l’instant.
- Pas de frames ni d’animation.
- Les sols custom sont opaques ; pas encore de tuile de sol transparente ou d’autotile.
- Le PNG en data URL convient à quelques dizaines d’assets ; au-delà, on passera à des
  fichiers séparés côté serveur.
