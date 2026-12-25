# Langage de script Codefun

Statut : **philosophie et cible**.

## Objectif

Le langage doit servir deux niveaux de scripteurs :

1. **facile** : écrire quelques phrases ou affectations lisibles ;
2. **avancé** : modifier plusieurs cases en batch, optimiser et contrôler finement.

Les deux niveaux produisent le même résultat interne : des `CellPatch`.

## Mode facile

Le script reçoit automatiquement `tile`.

```js
tile.variant = 4
tile.ground = 'grass'
tile.surface = 'path_01'
tile.decor = 'chest-01'
```

Les lectures sont possibles :

```js
if (tile.variant == 1) {
  message('La porte est ouverte.')
}
```

`message(...)` ouvre la boîte de dialogue bloquante en bas. `say(...)` affiche
une bulle de parole temporaire au-dessus du personnage, et `think(...)` une
bulle de pensée. `notice(...)` affiche un message d'action carré sous le joueur,
à la troisième personne, pendant deux secondes par défaut. Ces retours sont non
bloquants.

Sur une tuile, les mêmes retours peuvent être ancrés à la case :

```js
tile.say("I am a talking bush.")
tile.think("A visitor...")
tile.notice("You inspect the bush.")
```

`tile.say` et `tile.think` placent la bulle au-dessus de la case. `tile.notice`
place l'encart carré sous la case.

### Variables

Une variable de racine est déclarée avec `var`. Le fichier où elle est écrite
détermine sa portée :

```js
// éditeur Jeu
var or = 10

// éditeur Joueur
var nom = "Mira"

// éditeur Carte
var fleurs = 0
var tuto = tile(8, 4, 0)
```

Un nom simple est autorisé seulement s'il existe une seule variable de ce nom
parmi `map`, `user` et `game` :

```js
message(fleurs)     // la carte
message(user.nom)   // le joueur
message(game.or)    // le jeu
```

Les collisions entre variables de racine sont refusées. Dans une fonction, une
variable locale peut masquer une variable de racine :

```js
var or = 10

function exemple() {
  let or = 3
  message(or)       // 3
  message(map.or)   // erreur : or n'est pas dans la carte
  message(game.or)  // 10
}
```

`game.foo` lit ou écrit la gamevar `foo`. `game.foo()` appelle la fonction `foo`
visible depuis le monde racine (fonctions du jeu, de la carte et des librairies
déclarées). Les parenthèses distinguent donc la variable de la fonction.

Valeurs acceptées à la racine : littéraux JSON, tableaux, objets, ou
`tile(x, y[, floor[, map]])`. Une variable racine peut être réaffectée plus tard,
y compris une variable qui contient une tuile.

```js
var tileDuTresor = tile(1, 2, 3)

function deplacer_tresor() {
  tileDuTresor = tile(10, 4, 3)
}
```

### Fonctions de carte

Une carte peut déclarer un script `startup`, chargé une fois :

```json
{
  "startup": "function cueille_fleur(tile) {\n  if (tile.variant == 1) {\n    give('fleur-lune')\n    tile.decor = 'buisson-feuillu'\n  }\n}"
}
```

Les scripts de cases peuvent ensuite appeler la fonction :

```js
cueille_fleur(tile)
```

`tile` est une référence à la case courante ; `tile.variant` et `tile.decor`
sont lus et modifiés sur cette case.

Le décor accepte aussi ses transformations, persistées dans l'instance partagée :

```js
tile.decorTint = "#88aaff"   // ou null
tile.decorFlip = "x"         // "y" | "xy" | null
tile.decorOffset = { x: 0, y: 4, z: 0 }  // ou null
```

La rotation n'est pas supportée par les items de carte. Les transformations
restent visibles pour les autres joueurs comme le décor lui-même.

### Coordonnées

Le repère exposé aux scripts est **sud-ouest** :

- `tile(0, 0)` = coin bas-gauche ;
- `x` va vers la droite ;
- `y` va vers le haut ;
- `nord` = `y + 1`, `sud` = `y - 1`.

Le stockage interne des cartes utilise désormais le même repère.

### Noms de propriétés

- `ground` : sol ;
- `surface` : revêtement ;
- `decor` : décor ;
- `wallExt` / `wallInt` : murs ;
- `roof` : toit ;
- `floor` : **étage**, jamais un asset de sol.

Dans les cartes, la variante est portée par l’asset : `asset@N` (`@0` est omis).

## Mode avancé

```js
modifyMap([
  { x: 10, y: 10, floor: 0, ground: 'grass' },
  { x: 11, y: 10, floor: 0, ground: 'grass_01', surface: 'path_01' },
])
```

```js
modifyMap({
  map: 'surface',
  cells: {
    '10,10,0': { ground: 'grass', decor: 'tree-01' },
    '11,10,0': { surface: 'path_01@7' },
  },
})
```

`modifyMap` suit le `mapMode` du jeu.

`modifyUserMap` est réservé à un futur override strictement personnel.

## `mapMode`

`mapMode` est défini dans `game.json` et est readonly pour les scripts.

```json
{
  "format": "codefun-game@1",
  "id": "demo",
  "mapMode": "instance"
}
```

- `global` : les écritures vont dans l’état global du jeu ;
- `instance` : les écritures vont dans l’état de l’instance courante.

Un script n’a donc pas à choisir la couche :

```js
tile.variant = 4
```

## Interne

Le mode facile et le mode avancé compilent vers :

```ts
interface CellPatch {
  x: number
  y: number
  floor: number
  ground?: string
  surface?: string | null
  decor?: string | null
  wallExt?: string | null
  wallInt?: string | null
  roof?: string | null
}
```

Tous les patches d’un script sont appliqués en une fois :

- une seule requête ;
- un seul rebuild du renderer ;
- une seule sauvegarde.

## Syntaxe

Sous-ensemble JavaScript :

- appels de fonctions ;
- chaînes et nombres ;
- tableaux ;
- objets simples ;
- variables locales avec `let`, `const` ou `var` ;
- variables racine avec `var` uniquement ;
- accès explicites `game.nom`, `user.nom`, `map.nom` ;
- affectations de propriétés ;
- `if` / `else` ;
- comparaisons ;
- commentaires `//`.

Pas de classes, `new`, `this`, ni `eval`. Les fonctions locales et les closures sont
supportées.

## Async automatique

Les fonctions lentes sont attendues par l’interpréteur :

```js
message('Bonjour')
give('clé')
teleport(10, 10, { floor: 0, map: 'surface' })
```

Pas besoin d’écrire `await`.

## Personnages et PNJ

Une fiche `npcs/<id>.json` ne contient plus que l'identité visuelle du personnage :

```json
{
  "format": "codefun-npc@1",
  "id": "sage-ile-eveil",
  "name": "Le Vieux",
  "appearance": { "set": "pipoya32x32_oldman", "layers": {} }
}
```

Le placement appartient à la carte. Une case peut déclarer un PNJ de départ :

```json
"11,6,0": {
  "ground": "grass-01",
  "npc": {
    "id": "npc1",
    "type": "sage-ile-eveil",
    "interact": ["message('Bonjour')"],
    "movement": ["walk(0, 1)", "walk(0, -1)"]
  }
}
```

`npcs/<id>.json` contient les valeurs par défaut du type (nom, apparence, stats, scripts).
Le placement `npc` est un override : `id` identifie l'instance runtime et `type`
référence la fiche. La même instance peut être placée dans plusieurs maps et conserve
alors ses `npcVars`. Une case ne contient qu'un seul PNJ.

## Déplacement des PNJ

Dans l'atelier de scripts, les scripts de case et de PNJ sont générés avec des
noms explicites :

```js
on_tile_15_6_walk(tile)
on_tile_15_6_interact(tile)
on_pnj_9_13_spawn(pnj)
on_pnj_9_13_interact(pnj, auto)
```

Le suffixe d'étage se place avant l'événement : `on_pnj_9_13_m1_spawn(pnj)`.
Le script `spawn` correspond au champ `movement` de la case et est relancé par
`reboot()`.

Dans un script d'interaction de PNJ, `auto` vaut `true` quand l'interaction vient
de l'auto-engagement (le PNJ a vu le joueur) et `false` pour une interaction
manuelle.

Les scripts `movement` et `interact` d'un PNJ disposent de `walk(dx, dy)`,
`walkTo(...)` et de la tuile `origin` :

```js
walk(0, 1)
walkTo(10, 20, { speed: 0.5, face: 's' })
walk(-2, 1)
walkTo(origin.offset(10, 0))
```

- `walk(dx, dy)` avance d'une case à la fois, sans pathfinding ni destination finale.
  Si la case suivante est occupée, le PNJ attend. Un mur ou le bord de la map
  bloque le script au lieu d'être ignoré.
- `walkTo(x, y)` vise une case absolue avec le pathfinding et les vitesses de sol.
  `walkTo` accepte aussi une `TileRef`, par exemple `walkTo(origin.offset(10, 0))`.
  Si la destination est occupée, il s'approche d'une case adjacente comme le joueur.
- `origin` est la case de départ du PNJ dans la map. Elle n'est jamais modifiée
  par le déplacement runtime. `origin.offset(dx, dy)` renvoie une nouvelle tuile
  décalée en conservant l'étage et la carte.
- Un argument d'options règle `speed` (multiplicateur, `1` par défaut) et `face`
  (`n`, `s`, `e`, `w` ou `up`, `down`, `left`, `right`). Avec une tuile cible,
  les options se placent en deuxième argument : `walkTo(origin, { speed: 0.5 })`.
- Les appels s'enchaînent : `walkTo(10, 20)` puis `walk(-2, 1)` fait un trajet
  en deux étapes.
- Quand le script se termine, le PNJ reste sur place. Pour revenir à sa case de
  départ, il faut l'écrire explicitement avec `walkTo(origin)` ou `reboot()`.

Le créateur peut mettre de la logique autour des déplacements :

```js
if (has('clé')) {
  walk(0, 3)
  wait(1)
  walk(0, -3)
}
```

Le script peut contrôler le PNJ courant :

```js
pause()
wait(2)
resume()
```

- `pause()` et `resume()` gèrent le compteur de pause du PNJ ;
- `reboot()` annule le déplacement en cours, remet le PNJ sur sa case de départ
  et relance son comportement depuis le début ;
- `pnj.stop()`, `pnj.resume()` et `pnj.reboot()` restent disponibles comme alias
  explicites ;
- une interaction avec un PNJ fait un `pause()` au début et un `resume()` à la fin.

`walk`, `walkTo`, `pause`, `resume` et `reboot` sont disponibles dans le script
du PNJ et dans son déclencheur **À l'interaction**. Ils ne le sont pas dans
un script de case.

Les scripts asynchrones sont liés à l'instance du PNJ et à la génération de map :
après chaque `await`, l'interpréteur vérifie que le PNJ et la map sont toujours
les mêmes avant d'exécuter l'instruction suivante.

## Audio

```js
play('bensound-ukulele')
play('stepdirt-1')
stop('bensound-ukulele')
stop()
```

`play(id)` résout l'asset par son identifiant et dispatche selon son type
(audio, effet écran, effet jeu). Pour l'audio, il utilise les métadonnées
`codefun-audio@1` du jeu :

Le téléportement accepte des options, dont un son :

```js
teleport(10, 10, { floor: 0, map: 'surface', sound: 'teleport' })
teleport(10, 10, { sound: null })
```

- `kind` vaut `music` ou `sound` ;
- `volume` est le volume propre à l’asset ;
- `loop` indique si la musique tourne en boucle ;
- `license` documente la licence de l’asset.

Le gain réel est `asset.volume * volume utilisateur`, avec un override optionnel :
`play('stepdirt-1', 0.5)`. Les volumes utilisateur sont `musicVolume` et
`soundVolume`, réglables dans Options. Un script peut les lire et les modifier
avec `volume`, sur une échelle de 0 à 1 :

```js
var music = volume('music')
volume('music', music * 0.5)
volume('sound', 0.8)
```

Pour un audio, `play` accepte `fadeIn` et retourne un handle avec `setVolume` et
`stop` ; `stop` accepte `fadeOut` :

```js
var music = play('theme', { fadeIn: 1, volume: 0.8 })
music.setVolume(0.4, { duration: 2 })
music.stop({ fadeOut: 1 })

stop('stepdirt-1', { fadeOut: 0.2 })
```

## Thème UI

Les styles des panneaux sont centralisés dans `src/game/ui/theme.ts` et peuvent être
surchargés par l'objet `uiTheme` des `gamevars` du jeu :

- `windowBackground`, `windowBorder`, `windowShadow`, `windowRadius` ;
- `dialogBackground`, `dialogBorder`, `dialogShadow` ;
- `titleBackground`, `titleBorder`, `sectionBackground` ;
- `buttonBackground`, `buttonBorder`, `buttonShadow` ;
- `text`, `textSoft`, `accent`.

Le HUD scripté, le bandeau, les dialogues, les fenêtres dynamiques, l'inventaire et le
menu lisent ce thème. Les valeurs par défaut servent de repli si `gamevars.uiTheme` est
absent. Pour l'instant, une modification du thème s'applique au rechargement de la
partie ; le rendu live pourra venir plus tard.

## Game defaults and feature switches

New games start with player values so the shared HUD has something to show:
`life` 100, `mana` 100, `gold` 0, `diamonds` 0, `attack` 8, `magicAttack` 0 and
`defense` 0.

The G1 library reads its feature switches from game variables. A `true` value
enables the feature; `false` or a missing variable disables it.

```js
game.useLife
game.useMana
game.useGold
game.useDiamonds
game.useCombat
game.useShop
```

Common features, `useLife` and `useGold`, are `true` by default. The advanced ones,
`useMana`, `useDiamonds`, `useCombat` and `useShop`, are created at `false` so they
stay hidden until the game turns them on. They appear in the game editor and in the
Variables list as `game.use*`, so a game can enable them without changing the
library.

`gameConsts` exposes numeric limits and other read-only constants declared in
`game.json`, such as `gameConsts.lifeMax` and `gameConsts.manaMax`.

## HUD scriptable

Un HUD créé par script est une vue runtime, non persistante. Il disparaît au
rafraîchissement de la page. Pour un HUD présent sur toutes les cartes, on le crée dans
`on_enter_game` ; pour un HUD local, on le crée dans `on_enter_map` et on le supprime
explicitement. Les données de jeu restent dans les variables (`game` pour le partagé,
`player` pour le perso).

```js
function on_enter_map(firstTime) {
  var rightHud = hud({ align: "top-right", width: 170, title: "Script HUD" })
  rightHud.image(playerPortrait(), { width: 32, height: 32 })
  var lifeBar = rightHud.bar(player.life, gameConsts.lifeMax, { icon: "heart", color: "#df4656", height: 7 })
  var hp = rightHud.text("", { color: "#ffb3b3", size: 8 })

  function refresh() {
    hp.set("HP " + player.life + " / " + gameConsts.lifeMax)
    lifeBar.set(player.life, gameConsts.lifeMax)
  }

  watch([player.life], refresh)
  // rightHud.remove() supprime le HUD et ses éléments.
}
```

Les éléments disponibles sont `text`, `image`, `icon`, `bar` et `button`. Ils renvoient
des handles avec `set(...)` et `remove()`. `text` accepte `color`, `size` et `icon` ;
`bar` accepte `color`, `height` et `icon` ; `icon` accepte `size`. Un HUD n'a pas besoin de boucle `while` pour
rester affiché. Un bouton envoie un événement joueur (`event` dans les options) qui
peut être lu avec `readEvent`.

### Variables réactives et watch

Les variables `player.*`, `user.*` et `game.*` sont exposées comme des références
vivantes aux API réactives. `watch([player.life, player.mana], refresh)` appelle
`refresh` une fois immédiatement, puis à chaque changement des variables surveillées.
Il renvoie un handle avec `stop()`.

Le callback est une fonction locale ou une fonction nommée. Il doit rester explicite :
le HUD ne fait pas de binding caché, c'est le callback qui met à jour les éléments.
Un watch vit jusqu'à son `stop()` ou au rafraîchissement de la page. Créé dans
`on_enter_game`, il continue de fonctionner sur toutes les cartes.

## Titre HUD

`setTitle()` affiche un texte dans le bandeau de titre, au-dessus du jeu. Contrairement
au titre automatique affiché à l'entrée d'une carte, ce texte reste visible jusqu'au
prochain `setTitle()` ou jusqu'à `setTitle("")` :

```js
function on_enter_map(firstTime) {
  var fin = now() + 60
  while (now() < fin) {
    setTitle("Il reste " + (fin - now()) + " secondes")
    wait(1)
  }
  setTitle("BOUM")
  wait(2)
  setTitle("")
}
```

Le script `on_enter_map` est annulé automatiquement quand on quitte la carte : une
boucle de ce type ne peut pas continuer à modifier le HUD d'une autre carte.

## Effets plein écran

`play()` lance un effet nommé. La durée vient de l'asset ; elle peut être
surchargée dans les options :

```js
play("explosion")
play("flash", { duration: 0.15, color: "#fff" })
```

Les effets sont one-shot : ils sont supprimés automatiquement à la fin. Plusieurs
effets peuvent se superposer. Le calque est au-dessus du jeu et sous l'UI.

Deux effets JS sont intégrés : `explosion` et `flash`.

Les effets image vivent dans le jeu :

```text
deltastore/store/games/<id>/effects/<id>.png
deltastore/store/games/<id>/effects/<id>.json
```

Ils apparaissent dans **Ressources > Effets** et s'appellent par leur identifiant,
par exemple `play("explosion-pipoya")`.

Un effet image peut déclarer un son dans son JSON (`"sound": "explosion-sound"`). Le son
est joué au lancement de l'effet. On peut le couper ou le remplacer à l'appel :

```js
play("explosion-pipoya", { sound: false })
play("explosion-pipoya", { sound: "autre-son" })
```

### Fondus

Les fondus sont des effets intégrés, pas des mots-clés supplémentaires :

```js
play("fade", { color: "red", duration: 1 })
wait(1)
stop("fade", { duration: 1 })
```

`play("fade")` va vers la couleur demandée ; `stop("fade")` revient au jeu.
La couleur et la durée sont optionnelles (noir et 0,5 s par défaut).

Même principe pour la pixelisation :

```js
play("pixelate", { pixelSize: 12, duration: 0.5 })
wait(0.5)
stop("pixelate", { duration: 0.5 })
```

Les anciens IDs `fadeOut`, `fadeIn`, `pixelateOut`, `pixelateIn` restent des
alias des deux directions.

### Teinte et météo persistantes

La teinte plein écran et la météo sont des effets persistants, locaux au joueur,
arrêtés par `stop` :

```js
play("screen-tint", { color: "#1a2a4a", opacity: 0.35, duration: 0.5 })
stop("screen-tint", { duration: 0.5 })

play("weather", { type: "rain", intensity: 0.7 })
stop("weather", { duration: 0.5 })
```

Types de météo : `rain` et `snow`. `intensity` va de 0 à 1.

### Effets ancrés dans le jeu

Un effet peut être lancé sur une case avec `tile(x, y).play()` :

```js
tile(11, 7).play("explosion-pipoya")
tile(11, 7).play("explosion-pipoya", { duration: 0.8, sound: false })
```

Un effet peut aussi suivre une entité pendant sa durée :

```js
player.play("poussiere")
player.play("poussiere", { duration: 0.8 })
pnj.play("explosion-pipoya")
```

`player.play(...)` est disponible dans tous les scripts. `pnj.play(...)` est
réservé aux scripts du PNJ courant (`movement` et `interact`). L'effet est
dessiné à la position de l'entité et continue de la suivre pendant son
animation. Pour un effet image, le rendu passe par le jeu 3D ; les effets JS
intégrés comme `poussiere` passent par le calque projeté.

L'asset est dessiné à la position écran de la case, avec la caméra courante.
Le tri de profondeur fin (derrière un arbre, devant un mur) viendra ensuite.

## Caméra, opacité et accès

```js
player.opacity = 0.5
pnj.opacity = 0.25

camera.scrollTo(10.5, 4, { duration: 1 })
camera.scrollBy(0, 2, { duration: 0.5 })
camera.followPlayer()

game.menuEnabled = false
game.saveEnabled = false
```

- `camera.scrollTo(x, y, { duration })` centre la caméra sur une case, avec
  décimales éventuelles ; `scrollBy` décale depuis le centre courant.
- `camera.followPlayer()` reprend le suivi automatique du joueur.
- `game.menuEnabled` contrôle l'ouverture du menu par la touche Inventaire ;
  `game.saveEnabled` contrôle les sauvegardes nommées.

## Erreurs

Chaque erreur doit indiquer :

- la ligne ;
- la fonction ou la propriété concernée ;
- une correction lisible.

## Philosophie

- le débutant décrit **ce qui change** ;
- l’avancé décrit **comment le changer efficacement** ;
- le moteur décide de la couche et de l’optimisation ;
- les deux niveaux partagent le même modèle de données.
