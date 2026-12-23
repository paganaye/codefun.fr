# Tags et variables custom

## Tags

Les tags existent sur deux types d'objets seulement.

### Items

- Champ : `ItemDef.tags`, dans `src/game/items.ts`.
- Données : `tags` dans `deltastore/store/games/g1/items/<id>.json`.
- Rôle : facettes libres pour filtrer, classer ou lire depuis les scripts.
- Accès script : `item.tags`.
- Édition : champ `Tags (comma separated)` dans `ItemFields.vue`.

Exemples de valeurs : `key`, `ingredient`, `flower`, `wood`, `metal`, `fruit`.

### Assets de tuiles et de décors

- Champs : `CodefunTileMeta.tags` dans `src/game/codefunPng.ts` et `GameAsset.tags` dans `src/game/GameMap.ts`.
- Données : `tags` dans les JSON de `deltastore/store/**/tiles/*.json`.
- Rôle : tags techniques, non affichés aux joueurs.
- Accès script : tags exposés avec les assets chargés (`getLoadedTiles()` et les assets de script).
- Édition : champ `Tags (comma separated)` dans `BitmapEditor.vue`.

Exemples de valeurs : `plant`, `flower`, `crop`, `harvestable`, `seed`.

Les tags des assets ne sont pas recopiés dans les cartes : le client lit les métadonnées depuis le cache d'assets.

### Objets sans tags

Il n'y a pas de tags sur :

- les cartes ;
- les cases (`CellData`, `tile.data`) ;
- les PNJ ;
- les joueurs ;
- les variables ;
- les assets audio et effets.

## Variables custom

Le seul champ générique `custom` est sur les items :

- champ : `ItemDef.custom`, objet JSON libre dans `src/game/items.ts` ;
- données : `custom` dans `deltastore/store/games/g1/items/<id>.json` ;
- rôle : données libres lisibles par les scripts ;
- accès script : `item.custom` ;
- édition : `JsonObjectEditor` dans `ItemFields.vue`, libellé `Custom data (readable by scripts)` avec le bouton `+ Add custom variable`.

Exemples d'utilisation actuels : paramètres de pousse d'une graine (`plantDecor`, `plantVariant`, `yield`, `growSeconds`) lus par les scripts de `m2.json`.

Il n'y a pas de `custom` générique sur les tuiles/décors, les PNJ, les cartes ou les joueurs.

## Autres données libres, hors `custom`

Les variables libres existantes sont des mécanismes séparés :

| Mécanisme | Portée | Stockage / accès |
| --- | --- | --- |
| `gamevars` | Jeu ou partie | Source du jeu + état de partie |
| `mapvars` | Carte | Source de la carte + état de partie |
| `vars` joueur | Joueur | État du joueur |
| `vars` PNJ | PNJ | Placement de la map + état runtime de partie |
| `tile.data` | Case et étage | Données de case + overrides d'instance |

Ces champs ne sont pas des `customvars` d'objet et ne sont pas exposés sous un nom `custom`.
