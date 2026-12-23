# Gap RPG Maker -> Codefun

Statut : **document de correspondance**. Ce n'est ni un importateur ni une spécification
complète du langage Codefun.

Dernière mise à jour : **2026-12-20**, d'après `src/game/scriptLanguage.ts`,
`src/game/game.ts`, `src/game/GameMap.ts`, `docs/script-language.md` et les scripts
de la démo.

Version de travail : **v1**. La décision détaillée et la version de chaque commande
font foi dans [`rpg-maker-commands/rpg-maker-mv-gap.md`](rpg-maker-commands/rpg-maker-mv-gap.md).

Version de référence : **RPG Maker MV / MZ**, dont les commandes d'événement sont
quasi identiques. Quelques idées issues de XP / VX Ace sont signalées quand elles sont
utiles, mais elles ne changent pas le tableau principal.

> Le runtime ne contient aucune notion RPG Maker (switch, self switch, charset, tileset
> A1-A5, etc.). Les correspondances ci-dessous décrivent ce que le langage Codefun actuel
> permet de reproduire, pas une compatibilité d'import.
>
> **Un importateur RPG Maker n'est pas dans le scope actuel.** C'est une possibilité
> lointaine ; le format Codefun reste la cible et les formats RPG Maker ne sont que des
> formats d'entrée éventuels.

## Légende

| Statut | Sens |
|---|---|
| **OK v1** | Un équivalent direct existe aujourd'hui en v1. |
| **Partiel v1** | Une solution existe en v1, avec une limite de comportement ou de modèle. |
| **Démo v1** | Fonctionnement démontré par un script de démo modifiable, pas une commande native. |
| **Prévu v1** | Chantier validé pour la version en cours. |
| **v2** | Backlog, futur lointain. |
| **Non repris** | Choix assumé, remplacé par une autre approche. |
| **Sans objet** | Notion propre à RPG Maker qui n'a pas de sens dans Codefun. |

## Ce que Codefun expose aujourd'hui

D'après `src/game/scriptLanguage.ts` et `docs/script-language.md`.

| Fonction / syntaxe | Rôle |
|---|---|
| `message("texte")` | Afficher un message. |
| `ask("question")` | Question oui/non, retourne un booléen. |
| `ask("question", ["A", "B"])` | Choix multiples, retourne un index à partir de 1. |
| `prompt("question")` | Saisie libre, retourne une chaîne ou `null`. |
| `say(...)`, `think(...)`, `notice(...)` | Bulles temporaires au-dessus du joueur, d'un PNJ ou d'une case (`player.*`, `pnj.*`, `tile.*`). |
| `give("objet", 2)` | Donner un objet. |
| `take("objet", 1)` | Retirer un objet. |
| `has("objet", 1)` | Vérifier la possession. |
| `user.gold += 100` | Ajouter ou retirer de l'or. |
| `user.gold` | Lire l'or possédé. |
| `teleport(10, 10, { floor: 0, map: "surface" })` | Téléporter le joueur. |
| `wait(2)` | Attendre, en secondes. |
| `walk(dx, dy, options?)` / `walkTo(x, y, options?)` | Déplacer le PNJ courant (scripts `movement` / `interact` de PNJ). |
| `player.walkTo(tile, options?)` / `player.walkTo(x, y, options?)` | Déplacer le joueur avec pathfinding. |
| `stepAway(distance?)` | Écarter l'acteur courant de quelques pixels sans changer sa direction. |
| `pause()`, `resume()`, `reboot()`, `pnj.stop()`, `pnj.resume()`, `pnj.reboot()` | Contrôler le comportement du PNJ courant. |
| `play("id", options?)` / `stop("id", options?)` | Activer/désactiver un asset : audio, effet écran, effet jeu ou transition. |
| `save("nom")`, `load("nom")`, `deleteSave("nom")` | Créer, charger ou supprimer une sauvegarde nommée dans la partie courante. |
| `setTitle("texte")` | Afficher un texte dans le bandeau de titre. |
| `hud(options?)` | Créer un HUD runtime non persistant (`text`, `image`, `icon`, `bar`, `button`). |
| `dialog(titre?, options?)` | Créer une fenêtre dynamique (champs, boutons, choix). |
| `watch([variables], callback)` | Rappeler un callback quand des variables changent. |
| `volume("music"/"sound", valeur?)` | Lire ou régler le volume utilisateur. |
| `send(event)` / `readEvent(...types)` | Émettre et lire des événements joueur. |
| `quit()` | Quitter la partie et revenir à l'écran de démarrage. |
| `var nom = valeur` | Variable racine ou locale. |
| `game.nom`, `user.nom`, `map.nom` | Variables de portée explicite. |
| `if`, `else`, `switch`, `while`, `for...of` | Contrôle de flux. |
| `function nom(...) { ... }` | Fonction de carte réutilisable. |
| `tile(x, y, floor?, map?)` | Référence une case. |
| `tile.ground`, `tile.decor`, `tile.data.cle` | Lire ou modifier une case. |
| `setDecor(tile, "decor")` | Changer le décor d'une case. |
| `revertTile(tile)` | Annuler les modifications d'une case. |
| `isVariant(x, y, variante)` | Tester une variante de case. |
| `complete(n)` / `estTermine(n)` | Marquer ou tester un niveau terminé. |
| `mapTiles()` | Lister les cases de la map courante. |
| `now()`, `len()`, `range()`, `min()`, `max()`, `random()` | Petits utilitaires. |

L'or est la variable `user.gold`. C'est la même valeur que l'or de l'inventaire et du HUD,
et elle est persistée avec les variables utilisateur. `game.gold` n'est pas branché sur cette
monnaie : toujours utiliser `user.gold` dans les scripts.

## 1. Message

| Commande RPG Maker MV/MZ | Équivalent Codefun | Statut | Notes |
|---|---|---|---|
| Show Text | `message("Bonjour")` | OK v1 | Plusieurs lignes possibles avec `\n`. |
| Show Choices | `ask("Question ?", ["Oui", "Non"])` | OK v1 | Retourne `1..N` avec un tableau, booléen sans tableau. |
| Input Number | `prompt("Combien ?")` | Partiel v1 | Retourne une chaîne ou `null`, à convertir avec `Number(...)`. |
| Select Item | `itemsWithTag`, `bag`, `dialog().choice` | Démo v1 | Sélection dynamique scriptée, utilisée pour les graines dans la démo. |
| Show Scrolling Text | `message("...")` | Partiel v1 | Pas d'effet de défilement. |
| Script | sous-ensemble JavaScript Codefun | Partiel v1 | Pas de JS arbitraire, pas de `eval`, pas de classes. |
| Plugin Command | - | v2 | Remplacé à terme par des librairies externes d'assets et de scripts. |
| Comment | `// commentaire` | OK v1 | |

## 2. Progression

| Commande RPG Maker MV/MZ | Équivalent Codefun | Statut | Notes |
|---|---|---|---|
| Control Switches | `game.nom = true` / `if (game.nom)` | OK v1 | La sémantique est couverte par les variables de portée `game`, `user` et `map`, persistées. Il manque seulement un viewer de variables dans l'éditeur, pas un mécanisme de langage. |
| Control Variables | `var nom = 10` ou `game.nom = 10` | OK v1 | Portées `game`, `user`, `map`. |
| Control Self Switch | `tile.data.cle = true` | Partiel v1 | Données de case persistées ; pas de self switch par événement, mais Codefun n'a pas non plus de pages d'événement. |
| Control Timer | `setTitle(...)` + `var fin = now() + 60` / `while (now() < fin) wait(1)` | Partiel v1 | Un compte à rebours scripté et affiché dans le bandeau de titre ou un `hud()` est possible. Pas d'événement parallèle à zéro ; non prioritaire tant qu'un usage concret ne le demande. |

## 3. Équipe

| Commande RPG Maker MV/MZ | Équivalent Codefun | Statut | Notes |
|---|---|---|---|
| Change Gold | `user.gold += 100` / `user.gold -= 50` | OK v1 | Variable utilisateur synchronisée avec l'inventaire. |
| Change Items | `give("objet", 2)` / `take("objet", 1)` | OK v1 | |
| Change Weapons | `give("arme", 1)` | Partiel v1 | Catégorie `equipment` et slot `hand` disponibles, mais pas de stats ni d'effets de combat. |
| Change Armors | `give("armure", 1)` | Partiel v1 | Slots `hat`, `costume` et `cape` disponibles pour l'apparence, sans stats ni effets. |
| Change Party Member | - | Non repris | Pas de groupe de héros. |

## 4. Acteur

| Commande RPG Maker MV/MZ | Équivalent Codefun | Statut | Notes |
|---|---|---|---|
| Change HP / MP | `user.life`, `user.mana` | Partiel v1 | Variables persistées et affichées dans le HUD. |
| Change TP | - | Non repris | Pas de ressource TP. |
| Change State | - | v2 | États en variables et scripts, comme le combat. |
| Recover All | `user.life` / `user.mana` au maximum | Partiel v1 | Pas de states à soigner. |
| Change EXP | - | v2 | Expérience en variable et courbe scriptée. |
| Change Level | - | v2 | Niveau en variable et montée scriptée. |
| Change Parameters | `user.attack`, `user.magicAttack`, `user.defense` | Partiel v1 | Seules les statistiques existantes sont modifiables. |
| Change Skills | - | v2 | Compétences en variables et effets scriptés. |
| Change Equipment | Objets avec `equipSlots`, menu Inventaire / Équipement | Partiel v1 | Apparence et outil actif ; pas d'API de script ni d'effet sur des statistiques. |
| Change Name | `user.nom = "..."` | Partiel v1 | Met à jour le nom affiché localement. |
| Change Nickname | - | Non repris | Un seul nom affiché. |
| Change Profile | `player.profile` / `pnj.profile` | v2 | Champ texte scripté. |
| Change Class | - | v2 | Classe en variable et tables scriptées. |

## 5. Déplacement

| Commande RPG Maker MV/MZ | Équivalent Codefun | Statut | Notes |
|---|---|---|---|
| Set Movement Route | `walk(dx, dy)` / `walkTo(x, y, { speed, face })`, `player.walkTo(...)`, `stepAway(...)` | OK v1 | Une fonction ou une variable d'étapes enchaîne les déplacements et les `wait` / `face` ; le pathfinding est intégré. |
| Scroll Map | `camera.scrollTo(x, y, { duration })` / `camera.scrollBy(dx, dy, { duration })` | OK v1 | Coordonnées de case, décimales acceptées ; `camera.followPlayer()` reprend le suivi. |
| Set Event Location | `walkTo(x, y)` | OK v1 | Déplacement animé d'un PNJ vers une case avec pathfinding ; un même personnage peut déjà être placé plusieurs fois sur une carte ou sur plusieurs cartes. |
| Swap Event Locations | - | Non repris | Le même personnage peut être placé plusieurs fois : il n'y a pas d'instance unique à échanger. |
| Get Location Info | `tile(x, y)`, `tile.ground`, `tile.decor`, `tile.data.*` | Partiel v1 | Lecture de la case et de ses données. Pas de terrain tags, régions ni flags de passage RPG Maker. |

## 6. Personnage et écran

| Commande RPG Maker MV/MZ | Équivalent Codefun | Statut | Notes |
|---|---|---|---|
| Show / Move / Tint / Erase Picture | `tile.decor`, `tile.decorOffset`, `tile.decorTint` | Partiel v1 | Image posée en décor de carte, persistante et partagée ; pas de rotation ni d'image écran. |
| Set Weather | `play("weather", { type, intensity })` / `stop("weather")` | OK v1 | Météo persistante locale : `rain` ou `snow`. |
| Show Animation | `tile(x, y).play("explosion-pipoya")` ; `player.play(...)` ; `pnj.play(...)` | OK v1 | Effet image ou JS one-shot, ancré sur une case, le joueur ou le PNJ courant. |
| Show Balloon Icon | `say(...)`, `think(...)`, `notice(...)` | Partiel v1 | Bulles texte ancrées sur le joueur, un PNJ ou une case ; pas de jeu d'icônes d'émotion RPG Maker. |
| Erase Event | - | Sans objet | Un script de case se termine naturellement. |
| Change Transparency | `player.opacity` / `pnj.opacity` | OK v1 | Valeur entre 0 et 1. |
| Change Player Followers | - | Non repris | Pas de followers. |
| Gather Followers | - | Non repris | Pas de followers. |
| Fadeout / Fadein Screen | `play("fade", ...)` / `stop("fade", ...)` | OK v1 | Effet intégré avec couleur et durée ; `play` va vers la couleur, `stop` revient au jeu. |
| Flash / Shake Screen | `play("flash", { duration, color })` ; `cameraShake` d'un effet | OK v1 | Flash plein écran et secousse caméra via les métadonnées d'effet. |
| Tint Screen | `play("screen-tint", { color, opacity })` / `stop` | OK v1 | Effet persistant local. |
| Wait | `wait(2)` | OK v1 | En secondes. |

## 7. Audio et vidéo

| Commande RPG Maker MV/MZ | Équivalent Codefun | Statut | Notes |
|---|---|---|---|
| Play BGM | `music` dans la carte, ou `play("bensound-ukulele")` | OK v1 | Une seule piste à la fois. La musique d'une carte reprend à sa position mémorisée quand on y revient ; un `play` scripté la remplace. |
| Fadeout BGM | `stop("musique", { fadeOut: 1 })` | OK v1 | Fondu audio. |
| Save / Replay BGM | - | v2 | Backlog. |
| Play BGS | `play("id")` | Partiel v1 | Même canal son que les SE, pas de canal BGS dédié. |
| Fadeout BGS | `stop("id", { fadeOut: 1 })` | OK v1 | Fondu audio. |
| Play ME / Play SE / Stop SE | `play("id", volume?)` / `stop("id")` | OK v1 | Sons superposables ; `stop()` sans argument coupe tout. |
| Play Movie | - | Non repris | Pas de lecteur vidéo. |

## 8. Contrôle de scène

| Commande RPG Maker MV/MZ | Équivalent Codefun | Statut | Notes |
|---|---|---|---|
| Battle Processing | `on_event` / `fight` | Démo v1 | Combat scripté de démo, modifiable, sans moteur hard-codé. |
| Shop Processing | `openShop` | Démo v1 | Boutique scriptée de démo, modifiable. |
| Name Input Processing | `user.nom = prompt("Nom ?")` | OK v1 | `prompt` retourne une chaîne ou `null` ; affecter `user.nom` met à jour l'affichage local. |
| Change Menu Access | `game.menuEnabled = false` | OK v1 | Bloque l'ouverture du menu par la touche Inventaire. |
| Change Encounter | - | v2 | Backlog. |
| Change Formation | - | v2 | Pas de formation. |
| Change Window Color | - | v2 | Backlog. |
| Change Actor Images | - | v2 | Backlog. |
| Change Vehicle Image | - | v2 | Pas de véhicules. |
| Change Save Access | `game.saveEnabled = false` | OK v1 | Bloque les sauvegardes nommées (`save` / `load`). |

## 9. Système

| Commande RPG Maker MV/MZ | Équivalent Codefun | Statut | Notes |
|---|---|---|---|
| Open Menu Screen | menu joueur de la démo | Démo v1 | Modifiable, sans API d'ouverture depuis un script. |
| Open Save Screen | - | v2 | `save` / `load` existent sans écran. |
| Return to Title Screen | `quit()` | OK v1 | Quitte la partie et revient à l'écran de démarrage. |
| Game Data (sauvegarde / chargement) | `save("nom")` / `load("nom")` / `deleteSave("nom")` | Partiel v1 | Sauvegardes nommées dans la partie courante ; pas d'écran de sauvegarde/chargement ni de slots globaux. |
| Change Battle BGM | `play("bensound_theduel")` dans la démo | Démo v1 | Modifiable. |
| Change Victory ME / Defeat ME | - | v2 | Backlog. |
| Change Vehicle BGM | - | v2 | Pas de véhicules. |
| Change Encounter | - | v2 | Backlog. |

## 10. Combat

Pas de moteur de combat natif ni hard-codé. La démo fournit un combat scripté et
modifiable (`on_event` / `fight`) qui couvre une partie des commandes : HP ennemi,
état mort/vivant, apparition par événement `join`, animation d'attaque, action forcée
et abandon par fuite. Le reste (MP/TP ennemi, récupération complète, transformation)
reste en v2.

## 11. Flux

| Commande RPG Maker MV/MZ | Équivalent Codefun | Statut | Notes |
|---|---|---|---|
| Conditional Branch | `if (...) { ... } else { ... }` | OK v1 | Conditions sur variables, objets, cases. |
| Loop | `while (...) { ... }` ou `for (...) { ... }` | OK v1 | |
| Break Loop | `break` | OK v1 | |
| Exit Event Processing | `return` | OK v1 | Sort de la fonction de carte. |
| Common Event | `function nom() { ... }` | Partiel v1 | Fonction de carte réutilisable ; pas de common event global appelable depuis n'importe où. |
| Label | - | Non repris | Remplacé par les fonctions et boucles JS/Codefun. |
| Jump to Label | - | Non repris | Remplacé par `return` et les appels de fonctions. |
| Comment | `// commentaire` | OK v1 | |

## Exemples de traduction

### Texte et choix

RPG Maker :

```text
Show Text: "Ouvrir le coffre ?"
Show Choices: Oui, Non
  Oui: Change Items: clé +1
  Non: -
```

Codefun :

```js
const choix = ask("Ouvrir le coffre ?", ["Oui", "Non"])
if (choix == 1) {
  give("clé")
}
```

### Or et objets

```js
user.gold += 100
give("potion", 2)
take("clé", 1)
```

### Téléportation

```js
teleport(10, 10, { floor: 0, map: "surface" })
```

### Condition sur une case

```js
if (tile.data.ouvert != true) {
  give("potion")
  tile.data.ouvert = true
  tile.decor = "chest-02"
}
```

### Déplacement d'un PNJ

RPG Maker :

```text
Set Movement Route: ce PNJ
  Move Down
  Wait: 30 frames
  Move Toward Player
```

Codefun, dans le script `movement` du PNJ :

```js
walk(0, 1)
wait(0.5)
walkTo(9, 13, { speed: 0.5, face: "s" })
```

`walk` avance d'une case, `walkTo` utilise le pathfinding. Le contrôle
`pause()` / `resume()` / `reboot()` est aussi disponible dans les scripts de PNJ.

## Ce qui manque le plus

Par ordre d'impact pour écrire des événements proches de RPG Maker (relégué en v2,
ou non repris pour les deux derniers points) :

1. images écran et rotation de décor (v2 ; le décor de carte couvre l'affichage, le
   déplacement et la teinte d'une image persistante) ;
2. progression acteur : states, EXP, niveau, classe, compétences, profil (v2) ;
3. généralisation des boutiques, équipements et stats au-delà des scripts de démo (v2) ;
4. labels et sauts (non repris ; les fonctions de jeu et librairies couvrent les
   common events globaux).

Les animations d'événement sont couvertes avec `tile(...).play(...)`,
`player.play(...)` et `pnj.play(...)`. Les effets d'écran (fade, flash, shake,
pixelisation, tint, météo), les fondus audio, la caméra, l'opacité des acteurs
et les accès menu/sauvegarde sont également en place.

Les switches et les variables de scénario ne sont **pas** dans cette liste : les portées
`game`, `user` et `map` couvrent le besoin. Un timer global scripté est possible avec
`now()`, `wait()` et `hud()` ; seul un timer natif manquerait, et ce n'est pas prioritaire.

L'importateur RPG Maker, lui, n'est pas une priorité : c'est un projet lointain et hors
scope du runtime Codefun.
