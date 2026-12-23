# Characters et Mobs

Note de conception pour le modèle des PNJ.

## Principe

On distingue deux natures de PNJ.

### People / Characters uniques

Exemples : The Elder, Mira, Vesper.

- Un personnage unique existe une seule fois dans tout le jeu.
- Son état runtime est global à la partie.
- Il n'est pas dupliqué par map.
- Le nom affiché vient de sa fiche, sans suffixe automatique.

### Mobs

Exemples : boar, guard, merchant.

- Un mob est une définition réutilisable, locale à une map.
- Il peut être hostile ou amical. Le libellé « Mobs » est un nom d'onglet, pas une règle de comportement.
- Chaque map crée ses propres instances : `guard1` de `m1` n'est pas `guard1` de `m2`.
- Deux instances du même type dans une map sont indépendantes et nommées automatiquement (`guard`, `guard2`, ...), avec possibilité d'override via `npc.name`.

Une fiche peut être marquée `private: true`. Elle reste utilisable par son
identifiant dans les cartes et à l'exécution, y compris dans un jeu qui importe
la librairie, mais elle n'apparaît pas dans le catalogue public des PNJ du jeu
hôte. Les fiches de la librairie restent listées dans leur propre jeu.

## Écran Characters

Un seul écran `Characters`, avec deux onglets :

- `People` : catalogue des personnages uniques du jeu.
- `Mobs` : catalogue des définitions réutilisables. Aucune instance ni référence de map ici.

L'édition se fait dans l'accordéon :

- un clic sur une ligne déplie le panneau ;
- le panneau affiche directement le `CharacterEditor` complet et les champs de la fiche ;
- le dialog/modal de composition est abandonné ;
- le bouton crayon, le backdrop et la `npc-compose-dialog` disparaissent.

La page Map se charge des instances :

- placement des People ;
- création et placement des instances de Mobs ;
- noms locaux (`guard`, `guard2`) ;
- variables runtime locales à la map.

## Design time et runtime

### People

- Le placement dans une case référence la fiche unique :
  ```json
  "npc": {
    "character": "mira"
  }
  ```
- Un seul état runtime par id.
- L'état est stocké au niveau de la partie, pas dans la case.
- Le nom affiché est celui de la fiche.

### Mobs

- Le placement dans une case référence un type et donne un id local :
  ```json
  "npc": {
    "id": "guard1",
    "mob": "guard"
  }
  ```
- L'id d'instance est local à la map.
- L'état runtime est stocké par map, dans un tableau d'instances :
  ```json
  [
    {
      "id": "guard1",
      "mob": "guard",
      "gold": 15,
      "bag": [],
      "dead": false
    }
  ]
  ```
- Les valeurs par défaut du type sont dans le catalogue des Mobs ; le placement et l'état runtime peuvent les surcharger.
- Les variables runtime ne sont jamais écrites dans la case.
- Les PV et le mana maximum sont communs (`gameConsts.lifeMax`, `gameConsts.manaMax`) et chaque combat démarre avec les PV pleins. Les statistiques par entité sont `attack`, `magicAttack` et `defense`, bornées à `0..100`.

## Combat

- Une seule fonction commune : `fight()`.
- Elle ne prend plus de configuration en argument.
- Le runtime connaît le PNJ courant via `pnj`.
- People et Mobs exposent la même interface de script (`pnj.hp`, `pnj.attack`, `pnj.gold`, `pnj.bag`, etc.).
- Pour un second ennemi qui rejoint, le combat lit ses vars runtime par son instance (`getNpcVars` / `setNpcVar` ou équivalent).

## Fichiers de données

Proposition de séparation :

- `characters.json` : fiches des People, uniques au jeu.
- `mobs.json` : définitions des Mobs, réutilisables par les maps.

Le fichier `npcs.json` a été migré vers un fichier par personnage (`npcs/<id>.json`).

## Points répondus

- Nom interne définitif du catalogue Mobs : `mobs.json` ou `actors.json`.
tout va dans 
deltastore/store/games/g1/npcs/

- Convention des ids de types : sémantiques (`mira`, `boar`) ou séquentiels (`char1`, `mob1`).
char1 char2 char3
npc1 npc2 npc3

- Un People peut-il être placé dans plusieurs maps, ou un seul placement dans tout le jeu ?
on peut mettre n'importe quel npc plusieurs fois sur une ou plusieurs map.
si c'est un character alors c'est le meme avec les variables internes (si l'un meurt tous meurt)
si c'est un people/mob pars c'est un npc indépendant(si l'un meurt pas les autres)

- Stockage exact des états : conteneurs réservés de la partie et de la map, ou clés exposées dans `gamevars` / `mapvars`.
on ne stoque rien de runtime dans les map
on stoque tous dans un seul fichier pour les sauvegarde maintenant non? deltastore/store/saves/g1_p1_g1.json
les variables des npc des characteres vont dans une section game genre
      "char1": {},

les variables des npc des people mob vont dans une section map genre 
      {"m1":{ npcs:{"npc4": {}}}},


- Migration des sauvegardes existantes et des maps actuelles.
balek
