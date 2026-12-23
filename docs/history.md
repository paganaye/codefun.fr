# Histoire - ce que v1 apportait

v1 a été supprimé du dépôt. Ce document garde la trace de ses fonctionnalités et
de leur état dans v2. Les fichiers sources historiques ne sont plus présents.

## Éléments conservés

- `docs/roles.md` : réflexion sur les rôles `guest`, `player`, `landlord`, `god`.
- `docs/v1-readme.md` : README détaillé de v1.
- `docs/v1-swot.md` : forces et faiblesses du projet à l'époque.
- `docs/v1-log.md` : journal de bord v1.
- `deltastore/store/games/g1/musics/` : musiques de démo.
- `deltastore/store/games/g1/sounds/` : sons de pas et bruitages.

## Écarts v1 vers l'état actuel de v2

| Capacité v1 | État v2 actuel | Décision |
|---|---|---|
| Jeu en fragments chargés à la demande | Plusieurs cartes `codefun-map@5`, une seule chargée à la fois | Repris différemment |
| Multi-cartes `l/m/x/z` | `games/<id>/maps/<map>.json` | OK |
| Présence des autres joueurs | Socket.io, positions, apparences et chat | OK, sans autorité serveur |
| Chat global et commandes slash | Chat avec `/help`, `/who`, `/me`, `/msg` | OK |
| Interpréteur AST | Parseur et interpréteur Codefun sans `new Function` | OK |
| Scripts d'initialisation | `on_enter_map` et scripts de PNJ | Partiel |
| Musique de fond et volumes | Audio par asset, musique par carte, volumes joueur | Partiel |
| Profils et réglages persistés | `players/p<uid>/player.json` et token local | Partiel |
| Deep-link de position | URLs de partie `/g1/p1/g1`, pas de position dans l'URL | Repris autrement |
| Éditeurs de personnages, PNJ et carte | Intégrés dans l'IDE | Plus complets |
| Inventaire, or, équipement, creusage | Fonctionnels | OK |
| Assets Codefun avec JSON sidecar | Bundle par carte et overrides par jeu | OK |
| Rendu 3D interne | Three.js, élévation et tri des décors | OK |

## Ce que v2 fait déjà mieux

- Un seul format de carte et un seul format d'asset.
- IDE intégré, pages lourdes chargées à la demande.
- Éditeur de map avec sol, revêtement, murs, toits, clôtures, autotile,
  élévation et undo.
- Bundle d'assets par carte, sans lecture globale au démarrage.
- Sauvegarde serveur validée et atomique, sans brouillon `localStorage`.
- Partie identifiée `g1_p1_g1`, avec état partagé et `playervars` aplatis.

## Points à reprendre

1. Synchronisation temps réel des cartes et variables.
2. Autorité serveur sur les déplacements et les sauvegardes.
3. Combat, boutiques, équipement et statistiques.
4. Création et partage de jeux complets.
