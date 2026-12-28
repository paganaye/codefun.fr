# Atelier de scripts - plan

Statut : **éditeur intégré et ouvert depuis le jeu**. Le parseur et l'interpréteur
Codefun sont branchés. Les points d'arrêt restent reportés.

| Étape | Contenu | État |
|---|---|---|
| 1 | Intégrer CodeMirror 6 (npm, sans fork) | ✅ |
| 2 | Ouvrir l'IDE (`F9`) et l'adapter à l'espace | ✅ |
| 2b | Éditer le sol et le décor depuis l'IDE, avec un popup par couche | ✅ |
| 2c | Éditeur par case : titre Case x,y, slots Walk/Interact, auto-save | ✅ |
| 3 | Parseur, AST et interpréteur Codefun sans `eval` | ✅ |
| 4 | Exécution pas-à-pas et points d'arrêt | à faire |

## Choix d'éditeur

**CodeMirror 6**, installé depuis npm :

- `codemirror`, `@codemirror/lang-javascript`, `@codemirror/view`, `@codemirror/language`,
  `@codemirror/theme-one-dark` (tous MIT). La coloration JavaScript est utilisée parce que
  la syntaxe Codefun est volontairement proche de JavaScript ; elle ne signifie pas que le
  code est exécuté par `new Function` ;
- aucun fork ni copie dans `vendor/` ;
- import paresseux : `IdeWorkspace.vue` est un `defineAsyncComponent`, le chunk n'est
  téléchargé qu'à la première pression sur `F9` ;
- mesure du build : **416 Ko minifiés / 142 Ko gzip** pour le chunk de l'atelier.

Pourquoi pas Monaco : plusieurs mégaoctets pour un besoin qui tient dans un éditeur de texte
avec coloration. Pourquoi pas Ace : intégration plus ancienne, pas de gain réel ici.

## Intégration

- **Touche `F9`** : affiche ou masque l'IDE sans le démonter ; son état (page, case, undo)
  est conservé. Le bouton `Play` à droite de la barre ou `Échap` rendent la main au jeu.
- **Clic dans le jeu** : l'action dépend de l'outil de la page Éditeur - Case lit la case,
  Jeu rend la main au joueur, les autres outils peignent. Plus de double-clic ni d'appui long.
- **Titre « Case x,y »** : cliquable, ouvre la liste des cases nommées ou qui ont déjà un script.
  Une entrée par case. Pas de barre latérale, pas de liste globale, pas de champs x/y.
- **Champ Alias** dans la barre : texte facultatif, auto-sauvegardé, utilisé comme
  libellé de la tuile. Un alias qui est un identifiant valide devient une tuile nommée
  exposée comme constante dans les scripts.
- **Deux éditeurs** : **Au passage** (le joueur entre sur la case, à chaque entrée) et
  **À l'interaction** (clic / Entrée, à chaque action). Chacun fait deux lignes minimum et s'agrandit avec le contenu
  (`ScriptField.vue`, CodeMirror, deux instances). La vue source de la carte expose aussi les
  scripts du PNJ de la case avec `on_pnj_x_y_spawn(pnj)` et `on_pnj_x_y_interact(pnj)`, ainsi
  que les scripts de case avec `on_tile_x_y_walk(tile)` et `on_tile_x_y_interact(tile)`.
- **Auto-save** : plus de bouton Enregistrer. Scripts et titre sont envoyés au serveur avec la
  carte après ~350 ms, et immédiatement avant de changer de case ou de fermer.
  `GameHandle.setTileScripts()` remplace les scripts de la case, reconstruit l'index et les
  fonctions ; `setTileTitle()` garde le titre.
- **Plus de `once`** : **Au passage** se déclenche à chaque entrée, **À l'interaction** à chaque action. Plus de
  case « une seule fois », plus de `fired`.
- En haut, le panneau de case montre l'aperçu réel et deux boutons **Sol** / **Décor** qui ouvrent
  un dialogue (`TilePicker`). Les vignettes sont rendues depuis les textures Pipoya
  (`TileThumb.vue`) : pas d'emoji ni de carré de couleur.
- Les couches sont indépendantes : rocher sur chemin, sol changé sans toucher au décor, décor
  retiré avec « Aucun ».
- `GameHandle.setGround()` / `setDecor()` mettent à jour l'île et le rendu. L'auto-save des
  scripts est séparée.
- **Focus / surlignage** : l'outil Case entoure en jaune la case lue
  (`GameHandle.setSelectedTile()`) et la caméra la centre dans la moitié visible. L'outil Jeu
  rend les flèches et le clic au joueur sans fermer l'IDE ; les autres outils coupent les
  entrées, **le jeu continue de tourner** (eau, animations, déplacements en cours).
- **Taille** : plein écran sous 700 px de large ; demi-largeur à droite dès 900 px ; demi-hauteur
  en bas sinon si la hauteur ≥ 700 px.
- `canEdit` est calculé par le serveur selon le propriétaire du jeu ou le rôle `admin`.

`GameMap.replaceScripts()` reconstruit l'index cellule → scripts.

Le format de carte est `codefun-map@5` : une entrée par case et par étage (`x,y,floor`)
avec sol, revêtement, décor, murs et toits. Voir [docs/codefun-format.md](codefun-format.md).

## État du langage

Le code est analysé et exécuté par `src/game/scriptLanguage.ts`, avec un
tokenizer, un AST et un interpréteur maison. Il n'y a plus de `new Function` :
la syntaxe est un sous-ensemble proche de JavaScript, avec des helpers comme
`message`, `say`, `think`, `notice`, `give`, `teleport`, `play`, `wait`, `walk` et des variables `game`,
`user` et `map`.

CodeMirror utilise `@codemirror/lang-javascript` pour la coloration et
l'indentation. C'est un choix de confort visuel : la grammaire réelle reste
celle du parseur Codefun, décrite dans
[docs/script-language.md](script-language.md).

Les évolutions possibles :

1. coloration et autocomplétion spécifiques aux helpers Codefun ;
2. validation syntaxique locale à la saisie ;
3. points d'arrêt et exécution pas-à-pas.

## Points d'arrêt (reportés)

Le déblocage demande un runtime qui sait s'arrêter **entre deux instructions**. Piste retenue
pour plus tard :

- parser le script avec **Acorn** ;
- insérer `yield <ligne>` devant chaque instruction d'un bloc ;
- compiler en générateur et avancer avec `next()` ;
- au yield, si la ligne est marquée, afficher l'éditeur en pause avec Continuer / Pas à pas.

Limites prévisibles : pas d'entrée dans les fonctions, pas d'inspection des variables locales,
corps sans accolades non instrumentés. Une alternative serait JS-Interpreter (sandbox, pas-à-pas
dans les fonctions, mais ES5 et sémantique différente).

## Questions ouvertes

- Grammaire exacte du langage Codefun et règles de compatibilité entre versions.
- Les points d'arrêt servent-ils seulement au bouton « Tester » ou aussi pendant le jeu ?
- Faut-il persister les points d'arrêt (par jeu/script) ou les garder en session ?
- Validation syntaxique dans l'éditeur avant enregistrement ?
