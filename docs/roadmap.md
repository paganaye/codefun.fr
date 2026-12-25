# Roadmap

Dernière mise à jour : **2026-12-25**.
Version de travail : **v1**.

Notes de travail : uniquement ce qui reste à faire. Les décisions et mesures déjà
appliquées vivent dans le code et l'historique Git.

## Principe directeur

- Le rendu final doit garder un look rétro 2D SNES avec une palette limitée.
- En interne, on peut utiliser des concepts 3D sans que l'utilisateur ait à s'en soucier,
  tant que le résultat visible reste cohérent avec ce look.
- Un choix de rendu se juge d'abord à l'œil, puis avec une métrique qui sert de garde-fou,
  pas l'inverse.
- Une petite tranche jouable et vérifiable passe avant un gros chantier supposé.

## Fait - v1

Ces points sont en place et ne doivent pas être replanifiés.

- IDE fusionné : Game, Editor, Characters, Variables, Items, Resources.
- Sous-pages de l'éditeur : Paint, Tile, Script, avec bouton Play/Stop séparé.
- Élévation locale des cases (`dz`, pentes et flancs) dans le rendu 3D.
- Étages et toits : toits rendus comme surfaces horizontales au-dessus des murs, masqués
  quand un sol existe à l'étage supérieur, outil Toit (gable et latéral) et édition par étage.
- Collisions avancées : boîtes multiples par asset, collisions par variante, occupants
  multi-cases et zones d'exclusion des personnages.
- Interactions et déplacement : scripts d'interaction de case et de PNJ, déclencheurs de
  marche, `walk` / `walkTo` des PNJ, `player.walkTo`, `stepAway` et mouvement latéral.
- Portes animées par variantes et scripts d'ouverture.
- Sauvegardes nommées accessibles aux scripts : `save`, `load` et `deleteSave`.
- Assets au format Codefun avec JSON sidecar, overrides par jeu et éditeur 32×32.
- Bundle d'assets par carte : tuiles, PNJ, audio, effets, objets et icônes.
- Démarrage sans lecture de tous les JSON d'assets : seuls les PNG utilisés sont chargés.
- Pages lourdes de l'IDE et CodeMirror en imports asynchrones.
- Langage Codefun analysé et interprété sans `new Function`.
- Parties identifiées `g1_p1_g1`, URLs `/1/1/1` et `/g1/p1/g1`.
- Écriture JSON compacte en production, `--pretty-json` en développement.
- Message d'erreur unique et clair si l'API est indisponible au lancement.
- Combat de démo scripté et modifiable (`on_event` / `fight`) : attaque au contact,
  PNJ hostiles, embryon d'arme/équipement, messages et effets existants. Pas de moteur
  de combat hard-codé.
- Choix de jeu assumé : pas de mort/respawn pour la v1 multi-joueurs ; `life = 0`
  est un état de jeu, pas un écran de fin.
- Éditeur son avancé : enveloppe, presets, séquences de plusieurs ZzFX, preview
  waveform, maintien sustain/release, `play()` avec handle `.stop()`.
- Éditeur bitmap intégré à la page Image, renommé `BitmapEditor` ; mode split
  supprimé et toute trace de Piskel retirée.
- HUD scriptable minimal : `hud({})`, handles réécritables `text`, `image`, `icon`,
  `bar`, `button`, `remove()`, non persistant et recréé au démarrage du jeu ; exemple
  de HUD joueur global à droite dans la démo.
- Variables `player.*` / `game.*` exposées comme références vivantes, avec `watch(...)`
  pour recalculer explicitement un HUD ou une logique quand une variable change.
- Thème UI centralisé dans `src/game/ui/theme.ts`, surchargeable via
  `gamevars.uiTheme` ; utilisé par le HUD, les dialogues, l'inventaire et le menu.
- Décor de carte scriptable : `tile.decorTint`, `tile.decorFlip` et `tile.decorOffset`,
  persistés dans l'instance partagée avec l'équipe.
- Effets plein écran persistants locaux : `screen-tint` et `weather` (`rain` / `snow`),
  pilotés par `play` / `stop`.
- Audio scriptable : `fadeIn`, `fadeOut` et handle `play()` avec `setVolume` / `stop`.
- Contrôles moteur scriptables : `player.opacity` / `pnj.opacity`,
  `camera.scrollTo` / `camera.scrollBy` / `camera.followPlayer`, et variables
  `game.menuEnabled` / `game.saveEnabled`.
- Librairie G1 : base générique (portes, HUD, menu pause) et briques RPG
  optionnelles (vie/mana/or, combat, boutiques). Switches are game variables
  (`game.useLife`, `useMana`, `useGold`, `useDiamonds`, `useCombat`, `useShop`).
  Life and gold are enabled by default; mana, diamonds, combat and shops start at
  `false` and can be enabled from the editor.
- Surcharge de fonction de librairie depuis un jeu : `libA.foo = maFonction`,
  valable pour la session et pour tous les appelants de la librairie.
- Accès à la portée du jeu depuis une librairie : `game.foo` cible les gamevars
  du jeu hôte, `game.foo()` appelle une fonction visible depuis le monde racine.
- G1 fournit des PNJ génériques privés (`merchant`, `slime`, `boar`, `imp`)
  utilisables par id dans les jeux qui importent la librairie, sans apparaître
  dans leur catalogue public.

## v1 - Vérification immédiate

La boucle création de partie, URL, sauvegarde et reprise est déjà branchée.
Avant un nouveau gros chantier, il reste à la valider manuellement :

1. créer une partie depuis le menu ;
2. recharger l'URL `/g1/p1/g1` ;
3. changer de carte, gagner un objet et modifier une variable ;
4. redémarrer le serveur et vérifier que tout revient ;
5. confirmer le message d'erreur unique quand l'API est coupée.

Cette vérification ne demande pas de nouvelle architecture.

## v2 - Temps réel (backlog)

Le combat minimal est en place ; le prochain manque structurel est la
synchronisation multi-joueurs.

- synchroniser les modifications de carte et les variables entre joueurs ;
- définir l'autorité serveur sur les déplacements et les actions ;
- garder la présence actuelle comme base, sans la réécrire ;
- traiter les conflits et les reconnexions sans bloquer la boucle de jeu.

## Non repris / abandonné (v1)

- Personnages humains 32×64 dédiés : on reste sur les personnages Pipoya 32×32.
- Labels et sauts : non repris, remplacés par les fonctions et boucles JS.
- Pictures écran : remplacées par le décor de carte (persistant et partagé) ; la
  rotation d'un item de carte n'est pas supportée.

## v2 - Idées

### Ombres par blocs façon RPG Maker

Le rendu actuel d'ombres par silhouettes (personnages, PNJ, décors et fichiers
`.shadow.png`) existe dans le code derrière `DEBUG.SHADOW`, désactivé pour l'instant.
À reprendre plus tard :

- calque d'ombre séparé, au-dessus des sols et en dessous des objets et des personnages ;
- blocs de quart de tuile (16x16 pour une tuile de 32) peints sur le sol ;
- autoshadows des murs et des toits projetées sur le sol ;
- ombres personnages dérivées de leur silhouette, ombres dessinées à la main via
  `.shadow.png` pour les formes qui le demandent ;
- conserver les ombres cuites existantes tant que le nouveau système n'est pas validé.

### Alias automatiques de cases `tile_x_y`

Rendre les cases directement accessibles dans le langage sans déclaration préalable,
pour simplifier les scripts des débutants :

```js
tile_12_14       // tile(12, 14, 0)
tile_12_14_m2    // tile(12, 14, -2)
```

Le renommage dans l'éditeur ajoute un alias lisible sans supprimer l'alias automatique :

```js
var porte = tile_12_14
```

Les deux noms restent valides.

Pas d'alias automatique pour les PNJ : ils ont déjà un nom stable (`mira`,
`the_sage`, etc.) et peuvent se déplacer. Un nom comme `pnj_9_13_m1` désignerait une
position de départ, pas l'instance runtime, et n'a donc pas de sens. Les mobs suivent
la même règle avec leurs noms (`guard[0]`, `guard2`, etc.).

Points à trancher avant implémentation :

- résolution paresseuse uniquement quand le nom est utilisé, pour ne pas générer une
  variable par case dans le source ;
- alias automatiques en lecture seule et préfixe `tile_` réservé ;
- priorité claire entre variable locale, alias nommé et alias automatique ;
- comportement quand une case est modifiée, remplacée ou que la carte change.

## v2 - Backlog

### Boutiques, équipement et stats

- généraliser les boutiques, l'équipement et les stats au-delà des scripts de démo.

### Charsets configurables

La création de charset existe avec un nom, un identifiant, une taille de frame et une
première couche vide. Il reste à rendre le format et le runtime génériques :

- proposer les tailles de frame 32x32, 32x64 et 64x64 à la création ;
- choisir le nombre de frames par animation ;
- choisir le type et le nombre d'animations (walk, idle, etc.) ;
- adapter `src/game/render/three/characterFrames.ts` pour lire les animations du
  charset au lieu de hardcoder `FRAMES = 3` et les quatre directions ;
- calculer automatiquement les dimensions de la planche à partir du nombre d'animations
  et de frames ;
- garder la compatibilité avec les charsets existants et le fallback `profiles.json`.

### États, progression, classes et compétences

À faire sur le même modèle que le combat de démo : logique majoritairement
scriptée et portée par des variables, sans moteur hard-codé dans le runtime.

- `Change State` : états stockés en variables de joueur/PNJ, avec durée, effets
  et cumul définis par les scripts ;
- `Change EXP` / `Change Level` : expérience et niveau en variables, courbe et
  montée de niveau scriptées ;
- `Change Class` : classe en variable et tables de paramètres/équipement
  définies par les scripts ;
- `Change Skills` : compétences en variables, effets et déblocages résolus par
  les scripts ;
- toutes ces règles doivent rester modifiables depuis les scripts de jeu et de
  carte, comme `on_event` / `fight` pour le combat.

### Sauvegardes par patches

À mûrir avant implémentation. Objectif : le client et le serveur appliquent les mêmes
opérations, et on n'écrit que ce qui a changé.

- patch minimal : `{ path: string, value: unknown }`, avec `null` pour supprimer ;
- chemins canoniques type JSON Pointer, ex. `/player/playervars/gold` ;
- côté client, file `Map<string, value>` pour ne garder que la dernière valeur d'un
  même path ;
- envoi groupé par fichier cible (`game`, `map`, `items`, `npcs`) pour une seule
  écriture atomique par fichier ;
- le serveur applique les mêmes patches sous lock et renvoie seulement
  `{ revision, files, applied }` ;
- valider les préfixes autorisés et interdire `__proto__`, `prototype`, `constructor` ;
- ne jamais envoyer un parent puis un enfant dans le même lot ;
- inventaire par identifiant d'item (`{ "moonflower": 88 }`) plutôt qu'un tableau,
  avec `0` et `null` normalisés en suppression ;
- prévoir la migration des anciens inventaires en tableau, doublons fusionnés ;
- ordre d'affichage à définir si l'inventaire devient un objet ;
- cache mémoire serveur possible avec flush debounce et flush forcé à l'arrêt ;
- conflits multi-clients à traiter avec une révision de base.

Ne pas faire de diff générique : les patches sont produits par les actions de jeu.

### Librairies (v2)

Modèle décidé, à appliquer quand on passera à plusieurs librairies.

- une librairie est une liste plate d'assets ; les ids sont locaux à la librairie ;
- chaque asset a un ou plusieurs types en arbre (type principal puis sous-types)
  pour le filtre, des tags libres pour la recherche et une licence ; le `kind`
  interne reste grossier pour le rendu et le chargement ;
- le filtre de la Library suit cet arbre : on choisit un type principal, puis les
  sous-types ; la liste reste plate ;
- un jeu est une librairie, éventuellement accompagnée d'un manifeste ; il
  référence une ou plusieurs librairies ;
- les références sont figées : pas de lien live, pas de champ de version
  générique. Une librairie publiée est immutable, son id sert de version ;
- à la publication, les fichiers des librairies référencées deviennent readonly.
  Le readonly doit être appliqué par le serveur ; pour modifier une librairie
  publiée, on en crée une nouvelle ou on copie dans le jeu ;
- la copie d'une librairie dans un jeu reste optionnelle ; par défaut on
  référence ;
- les ids locaux imposent de qualifier les références dans le jeu
  (`libId/assetId`) ou de les rendre uniques à l'assemblage : à trancher au
  moment de l'implémentation ;
- pas de résolveur de dépendances ni de graphe générique pour le moment ; les
  dépendances utiles restent explicites (charset vers couches, effet vers
  son/image).

Autres points à garder pour les librairies importables :

- une librairie peut fournir des assets, des scripts et éventuellement des
  commandes prêtes à appeler ;
- elle doit rester séparée du runtime pour ne pas hard-coder les contenus tiers ;
- il faudra définir le format des manifestes, le point d'entrée, le chargement et
  le déchargement ;
- la provenance et la licence devront être déclarées, comme pour les assets de
  la démo ;
- les noms exposés devront éviter les collisions avec les variables, fonctions et
  assets du jeu.

### Démo open source avec assets redistribuables

La démo actuelle n'est pas open source de bout en bout : les tuiles et personnages Pipoya
interdisent la redistribution, et les musiques Bensound ont leurs propres conditions.

- Refaire la démo avec des assets dont la licence autorise explicitement la redistribution.
- Ajouter un champ `license` dans les métadonnées JSON de tous les assets.
- Utiliser des identifiants SPDX quand ils existent (`CC0-1.0`, `OFL-1.1`,
  `GPL-2.0-or-later OR GPL-3.0-or-later`, etc.).
- Pour les charsets, déclarer la licence une fois au niveau du pack et la faire hériter aux
  couches au lieu de dupliquer la même string des centaines de fois.
- Garder la provenance et l'attribution dans `THIRD_PARTY_NOTICES.md`.
- Décider la licence du code et des assets Codefun maison.
- Vérifier qu'aucun asset non redistribuable ne reste dans le dépôt public.

### Sons de pas spatialisés

Les sons de pas existent dans `deltastore/store/games/g1/sounds/`, mais ne sont pas encore reliés aux
sols ni déclenchés automatiquement.

- Ajouter un champ `walkSound` aux assets de sol marchables (`dirt`, `stone`, `water`,
  `snow`, `wood`).
- Au changement de frame de marche, lire le sol sous les pieds et jouer une variante
  aléatoire de la famille.
- Ajouter un champ de poids par personnage, par exemple `stepWeight`, qui module le volume
  du pas : enfant plus léger, adulte normal, colosse plus fort.
- Calculer le gain final :
  `asset.volume * user.soundVolume * facteurDistance * stepWeight`.
- Ajouter un panoramique gauche/droite et un cutoff de distance pour les PNJ et les
  autres joueurs.
- Espacer les pas par entité, limiter le nombre de sons simultanés et ne jouer que sur les
  changements de frame de marche.
- Passer du simple `HTMLAudioElement` à un petit graphe Web Audio pour gérer gain,
  distance et panoramique.

### Validation de la palette sur les assets réels

- Quantifier le corpus de démo avec et sans tramage, comparer les pires erreurs et les
  planches à l'œil.
- Garde-fou avant de figer définitivement la palette, mais ne bloque pas l'élévation.

### Texturing / poses

- Dessiner une vue de face et une vue de dos de chaque vêtement.
- Certains types de charset appliquent une bijection 2D `(x, y) => (x, y)` sur chaque pixel
  pour produire d'autres poses.
- Objectif : éviter de décupler le nombre de dessins 2D, surtout pour les vêtements.

### Personnages 3D → sprites 2D

- Utiliser un modèle 3D de personnage en interne, avec des poses toutes faites (marche, etc.).
- En déduire les images 2D par raytracing ou une autre technique de rendu.
- L'utilisateur dessine seulement un vêtement ou un visage de face ; son image est mappée sur
  le modèle.
- Le système fabrique ensuite automatiquement les N images 2D nécessaires (vues et poses).

### Langages de programmation

- Laisser les utilisateurs taper le code qu'ils veulent.
- Le convertir en AST.
- L'AST contient les lignes vides et les commentaires.
- L'interpréteur interprète l'AST et compile certaines parties s'il le souhaite.
- Pouvoir passer automatiquement de TS/JS à Python et vice versa.

### Scripts attachés aux assets

Idée non décidée : pouvoir attacher des scripts à un décor ou une tuile plutôt qu'à une
case précise.

- les scripts seraient définis au niveau du jeu ;
- une carte pourrait les surcharger ;
- le script de case resterait le plus spécifique ;
- il faut décider si une seule définition gagne ou si plusieurs scripts s'enchaînent ;
- les événements possibles restent à définir (`walk`, `interact`, autres).

Ne pas implémenter tant que la précédence et le niveau d'override ne sont pas tranchés.

### Téléphone et tactile

- barre d'espace ;
- étendre l'écran ;
- zoom à deux doigts ;
- support téléphone.

### Shadow ###
j'aimerai bien que les batiments et certains objets fasse des ombres automatiquement
