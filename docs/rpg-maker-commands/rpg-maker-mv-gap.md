# Actions RPG Maker — liste de référence

Liste des commandes d'événement visibles sur les captures de ce dossier. Elle sert de
checklist de travail pour décider ce que Codefun doit reprendre ; le mapping détaillé
avec l'existant se trouve dans [`../rpgmaker-to-codefun.md`](../rpgmaker-to-codefun.md).

> Règle de lecture : toute fonctionnalité présente dans la démo (`game.json`, scripts de cartes ou UI de jeu) compte comme implémentée et modifiable, même si elle passe par un script et non par une commande native.

## Légende

- `[x]` : fait en v1.
- `[x] (v1 partiel)` : existe en v1 avec une limite de comportement ou de modèle.
- `[ ]` : prévu en v1.
- `[ ] (v2)` : backlog, futur lointain.
- `[/]` : non repris, choix assumé.
- `(sans objet)` : notion RPG Maker qui n'a pas de sens dans Codefun.

Captures sources :
- [`rpgm-event-commands-1.png`](rpgm-event-commands-1.png)
- [`rpgm-event-commands-2.png`](rpgm-event-commands-2.png)
- [`rpgm-event-commands-3.png`](rpgm-event-commands-3.png)

## Page 1

### Message
- [x] (v1 fait) Show Text : `message("...")`
- [x] (v1 fait) Show Choices : `ask("...", ["A", "B"])`
- [x] (v1 fait) Input Number : `Number(prompt("..."))`
- [x] (v1 fait) Select Item : sélection dynamique via `itemsWithTag`, `bag` et `dialog().choice` (utilisée pour les graines dans la démo)
- [x] (v1 fait) Show Scrolling Text : `message("...")` multi-ligne, sans défilement

### Party
- [x] (v1 fait) Change Gold : `user.gold += n` / `user.gold -= n`
- [x] (v1 fait) Change Items : `give("objet", n)` / `take("objet", n)`
- [x] (v1 fait) Change Weapons : `give("arme", n)` + équipement slot `hand`
- [x] (v1 fait) Change Armors : `give("armure", n)` + slots `hat`, `costume`, `cape`
- [/] (non repris) Change Party Member : absent, Codefun n'a pas de groupe de héros

### Game Progression
- [x] (v1 fait) Control Switches : `game.nom = true` / `if (game.nom)`
- [x] (v1 fait) Control Variables : `var nom = ...` ou `game.nom = ...`
- [x] (v1 fait) Control Self Switch : `tile.data.cle = true`
- [x] (v1 fait) Control Timer : `setTitle(...)` + `now()` / `wait()`

### Actor
- [x] (v1 fait) Change HP : `user.life = ...`
- [x] (v1 fait) Change MP : `user.mana = ...`
- [/] (non repris) Change TP : absent, pas de ressource TP
- [ ] (v2) Change State : états en variables et scripts, comme le combat
- [x] (v1 fait) Recover All : remettre `user.life` et `user.mana` au maximum
- [ ] (v2) Change EXP : expérience en variable et courbe scriptée
- [ ] (v2) Change Level : niveau en variable et montée scriptée
- [x] (v1 fait) Change Parameters : `user.attack`, `user.magicAttack`, `user.defense`
- [ ] (v2) Change Skills : compétences en variables et effets scriptés
- [x] (v1 fait) Change Equipment : objets avec `equipSlots`, menu Inventaire / Équipement
- [x] (v1 fait) Change Name : `user.nom = "..."` met à jour le nom affiché localement
- [ ] (v2) Change Class : classe en variable et tables scriptées
- [/] (non repris) Change Nickname : absent, un seul nom affiché
- [ ] (v2) Change Profile : champ texte `player.profile` / `pnj.profile`

### Flow Control
- [x] (v1 fait) Conditional Branch : `if (...) { ... } else { ... }`
- [x] (v1 fait) Loop : `while (...) { ... }` ou `for (...) { ... }`
- [x] (v1 fait) Break Loop : `break`
- [x] (v1 fait) Exit Event Processing : `return`
- [x] (v1 fait) Common Event : `function nom() { ... }`, fonction de carte réutilisable
- [/] (non repris) Label : non repris, équivalent JS/Codefun avec fonctions et boucles
- [/] (non repris) Jump to Label : non repris, équivalent JS/Codefun avec `return` et appels de fonctions
- [x] (v1 fait) Comment : `// commentaire`

## Page 2

### Movement
- [x] (v1 fait) Transfer Player : `teleport(x, y, { floor, map })`
- [ ] (v2) Set Vehicle Location : absent, pas de véhicules
- [x] (v1 fait) Set Event Location : `walkTo(x, y)` pour déplacer un PNJ ; un même personnage peut être placé plusieurs fois sur une carte ou sur plusieurs cartes
- [x] (v1 fait) Scroll Map : `camera.scrollTo(x, y, { duration })` / `camera.scrollBy(dx, dy, { duration })`
- [x] (v1 fait) Set Movement Route : `walk(dx, dy)` / `walkTo(x, y, options)` / `player.walkTo(...)`
- [ ] (v2) Get on/off Vehicle : absent, pas de véhicules

### Character
- [x] (v1 fait) Change Transparency : `player.opacity` / `pnj.opacity`
- [/] (non repris) Change Player Followers : absent, pas de followers
- [/] (non repris) Gather Followers : absent, pas de followers
- [x] (v1 fait) Show Animation : `tile(x, y).play("...")`, `player.play(...)` ou `pnj.play(...)`
- [x] (v1 fait) Show Balloon Icon : `say(...)`, `think(...)` ou `notice(...)` en texte
- [x] (v1 fait - sans objet) Erase Event : un script de case se termine naturellement

### Timing
- [x] (v1 fait) Wait : `wait(secondes)`

### Screen
- [x] (v1 fait) Fadeout Screen : `play("fade", { color, duration })`
- [x] (v1 fait) Fadein Screen : `stop("fade", { duration })`
- [x] (v1 fait) Tint Screen : `play("screen-tint", { color, opacity })` / `stop("screen-tint")`
- [x] (v1 fait) Flash Screen : `play("flash", { duration, color })`
- [x] (v1 fait) Shake Screen : secousse caméra via les métadonnées `cameraShake` d'un effet
- [x] (v1 fait) Set Weather Effect : `play("weather", { type, intensity })` / `stop("weather")`

### Picture
- [x] (v1 partiel) Show Picture : décor de carte via `tile.decor = "asset"`
- [x] (v1 partiel) Move Picture : `tile.decorOffset = { x, y, z }`
- [ ] (v2) Rotate Picture : rotation non supportée par les items de carte
- [x] (v1 partiel) Tint Picture : `tile.decorTint = "#couleur"`
- [x] (v1 partiel) Erase Picture : `tile.decor = null`

### Audio & Video
- [x] (v1 fait) Play BGM : `play("id")` ou musique de carte
- [x] (v1 fait) Fadeout BGM : `stop("id", { fadeOut: 1 })`
- [ ] (v2) Save BGM : absent, pas de reprise différée native
- [ ] (v2) Replay BGM : absent, pas de reprise différée native
- [x] (v1 fait) Play BGS : `play("id")`, même canal que les sons, sans canal BGS dédié
- [x] (v1 fait) Fadeout BGS : `stop("id", { fadeOut: 1 })`
- [x] (v1 fait) Play ME : `play("id")`
- [x] (v1 fait) Play SE : `play("id", volume?)`
- [x] (v1 fait) Stop SE : `stop("id")` ou `stop()`
- [/] (non repris) Play Movie : absent, pas de lecteur vidéo

## Page 3

### Scene Control
- [x] (v1 fait) Battle Processing : combat scripté de démo (`on_event` / `fight`), sans moteur hard-codé, modifiable
- [x] (v1 fait) Shop Processing : boutique scriptée de démo (`openShop`), modifiable
- [x] (v1 fait) Name Input Processing : `user.nom = prompt("Nom ?")`
- [x] (v1 fait) Open Menu Screen : menu joueur présent dans la démo et modifiable, sans API d'ouverture depuis un script
- [ ] (v2) Open Save Screen : absent, `save("nom")` / `load("nom")` existent sans écran
- [ ] (v2) Game Over : pas de commande native ; le combat de démo gère une défaite par message, sans écran de fin
- [x] (v1 fait) Return to Title Screen : `quit()` quitte la partie et revient à l'écran de démarrage

### System Settings
- [x] (v1 fait) Change Battle BGM : `play("bensound_theduel")` dans le combat de démo
- [ ] (v2) Change Victory ME : absent, pas de ME de victoire dans le combat de démo
- [ ] (v2) Change Defeat ME : absent, pas de ME de défaite dans le combat de démo
- [ ] (v2) Change Vehicle BGM : absent, pas de véhicules
- [x] (v1 fait) Change Save Access : `game.saveEnabled = false`
- [x] (v1 fait) Change Menu Access : `game.menuEnabled = false`
- [ ] (v2) Change Encounter : absent, pas de réglage des rencontres
- [ ] (v2) Change Formation Access : absent, pas de formation
- [ ] (v2) Change Window Color : absent, pas de thème de fenêtre scriptable
- [ ] (v2) Change Actor Images : absent, pas d'API de script pour l'apparence
- [ ] (v2) Change Vehicle Image : absent, pas de véhicules

### Map
- [ ] (v2) Change Map Name Display : absent, `setTitle(...)` permet seulement un texte libre
- [ ] (v2) Change Tileset : absent, le tileset est porté par la carte
- [ ] (v2) Change Battle Back : absent, pas de décor de combat dédié
- [ ] (v2) Change Parallax : absent, pas de parallaxe dynamique
- [x] (v1 fait) Get Location Info : `tile(x, y)`, `tile.ground`, `tile.decor`, `tile.data.*`

### Battle
- [x] (v1 fait) Change Enemy HP : `setNpcVar(id, "hp", n)` dans le combat de démo
- [ ] (v2) Change Enemy MP : absent, le combat de démo ne gère pas de MP ennemi
- [/] (non repris) Change Enemy TP : pas de ressource TP
- [x] (v1 fait) Change Enemy State : `setNpcDead` et vars `dead`/`alive` dans le combat de démo, autres états via variables
- [ ] (v2) Enemy Recover All : absent, pas de récupération complète scriptée dans la démo
- [x] (v1 fait) Enemy Appear : `addEnemy` sur événement `join` pendant le combat de démo
- [ ] (v2) Enemy Transform : absent, pas de transformation d'ennemi dans la démo
- [x] (v1 fait) Show Battle Animation : `play("flash")`, `tiltNpc` et `wait` dans le combat de démo
- [x] (v1 fait) Force Action : tours ennemis et attaques forcées dans le script `on_event`
- [x] (v1 fait) Abort Battle : fuite via `battleDlg.close()` et sortie du combat scripté

### Advanced
- [x] (v1 fait) Script : sous-ensemble JavaScript Codefun, sans JS arbitraire ni `eval`
- [ ] (v2) Plugin Command : librairies externes (assets et scripts importables)

### Architecture
- [x] (v1 fait) Allow Battle engine modifications : le combat reste entièrement en script (`on_event` / `fight`), jamais hard-codé dans le runtime.
