# Jeux, cartes et instances

Statut : **décision d’architecture**.

## Principe

- L’IDE (F9) travaille sur la **vraie carte source**.
- Un joueur n’est **jamais** sur la carte source.
- Un joueur est toujours dans une **instance**.
- Toutes les modifications faites en jeu par les joueurs sont écrites dans l’instance.
- Le login est commun : on ne choisit pas un serveur. On choisit ou on reçoit une
  instance au moment d’entrer dans un jeu.
- Une instance couvre **tout le monde** : toutes ses cartes partagent la même
  identité d’instance et le même état de session.
- Un donjon n’a pas de statut spécial : c’est une carte comme une autre dans
  l’instance.

## Cartes source et instances

### Carte source

```text
deltastore/store/games/<game>/maps/<map>.json
```

C’est la carte de référence, éditable avec l’IDE. Elle n’est jamais modifiée
directement par le jeu.

### Instance

```text
deltastore/store/games/<game>/instances/<instanceId>/
  meta.json
  maps/
    surface.json
    clairiere-fleurie.json
```

L’instance contient uniquement les **deltas** par rapport aux cartes source.

Exemple de delta :

```json
{
  "map": "surface",
  "cells": {
    "15,6,0": { "decor": "tree_01@1" }
  },
  "flags": {
    "porte-parc-ouverte": true
  }
}
```

## Chargement

Le client charge :

```text
carte source + delta de l’instance
```

Une instance n’est donc pas une copie complète du jeu. Une instance vide est
très légère.

## Identité et choix de l’instance

Une instance est identifiée par :

```text
gameId + instanceId
```

Types possibles :

- instance solo : `user:<uid>` ;
- instance d’équipe : `team:<teamId>` ;
- instance publique ouverte : identifiant généré.

À l’entrée dans un jeu :

1. si le joueur a déjà une instance active, il la rejoint ;
2. sinon il peut rejoindre une instance existante (ami, équipe) via son identifiant ;
3. sinon le serveur crée une instance pour lui.

Une instance solo est persistante : on la retrouve en revenant.

### Capacité

La capacité est prévue pour le futur mais **pas encore appliquée**.

- l’L’Île Verte vise **10 joueurs simultanés** (`maxPlayers: 10`) ;
- valeur cible par défaut pour les autres cartes : 20 joueurs ;
- une invitation peut permettre de dépasser la limite ;
- pour l’instant, aucune contrainte de capacité n’est imposée.

## Propriétaire et invitations

Chaque instance a un propriétaire :

- `ownerUid` pour une instance solo ;
- `ownerTeamId` pour une instance d’équipe.

Le propriétaire peut :

- inviter un joueur à visiter son instance ;
- révoquer une invitation ;
- réinitialiser son instance ;
- choisir si l’instance est privée, partagée ou publique.

Une invitation donne accès à **toutes les cartes** de l’instance, pas seulement à
la carte où se trouve le propriétaire.

```json
{
  "instanceId": "inst-42",
  "ownerUid": "1",
  "visibility": "private",
  "invites": ["2", "7"]
}
```

L’invité rejoint la même instance que le propriétaire et voit donc ses portes
ouvertes, ses coffres vidés et l’état de son jeu.

## `mapMode` : portée des modifications joueurs

`mapMode` est défini dans `game.json` et est **readonly** pour les scripts.

```json
{
  "format": "codefun-game@1",
  "id": "demo",
  "mapMode": "instance"
}
```

Valeurs :

- `global` : toutes les instances partagent le même état mutable du jeu ;
- `instance` : chaque instance a son propre état mutable.

Les scripts écrivent toujours de la même façon :

```js
tile.variant = 4
```

Le moteur choisit automatiquement la couche cible selon `mapMode` :

- `mapMode = global` → état global du jeu ;
- `mapMode = instance` → état de l’instance courante.

`mapMode` ne change pas pendant une session et ne peut pas être modifié par un script.

La carte source (`maps/<map>.json`) reste éditée uniquement par l’IDE. Les
écritures `tile.variant = ...` ne modifient jamais la carte source.

## Trois couches de carte

Une carte effective est le résultat de trois couches :

```text
base     : carte source éditée par l’IDE
instance : modifications partagées par les joueurs de l’instance
user     : overrides propres à un joueur
```

```text
effective = base + instance + user
```

Les deltas `instance` et `user` sont sparse : on ne stocke que les cellules ou
propriétés modifiées.

### Priorité

```text
user > instance > base
```

Un override utilisateur gagne sur l’état de l’instance, qui gagne sur la carte source.

### API de script

Pour rester explicite, les scripts ne doivent pas avoir un `variant()` ambigu :

```js
setInstanceVariant(1)  // visible par tous les joueurs de l’instance
setUserVariant(1)      // visible uniquement par ce joueur
```

Et les lectures :

```js
instanceVariant(15, 6, 0)
userVariant(15, 6, 0)
effectiveVariant(15, 6, 0)
```

`setUserVariant` est utile pour :

- une porte personnelle ;
- un mécanisme qui ne doit changer que pour un joueur ;
- une progression visuelle locale.

L’inventaire et les quêtes restent plutôt des flags utilisateur que des variantes de
décor.

## Interactions en jeu

Quand un joueur ouvre une porte dans son instance :

- la variante du décor est modifiée dans le delta de l’instance ;
- tous les joueurs connectés à la même instance voient la porte ouverte ;
- la carte source et les autres instances ne changent pas.

## Réseau

Les rooms sont scopées par instance :

```text
room = gameId + instanceId
```

Les joueurs de deux instances différentes ne se voient jamais, même dans la même
carte.

## Édition IDE

L’IDE modifie exclusivement :

```text
maps/<map>.json
```

Après publication, les nouvelles instances utilisent la nouvelle carte source.
Les instances existantes continuent de fonctionner avec :

```text
dernière carte source + leur delta
```

Les deltas qui référencent des cellules ou assets disparus sont ignorés.

## API cible

```text
GET  /api/games/:id/maps/:map
GET  /api/games/:id/instances/:instanceId
POST /api/games/:id/instances
GET  /api/games/:id/instances/:instanceId/maps/:map
PUT  /api/games/:id/instances/:instanceId/maps/:map
```

## Règles

- la carte source est immuable en jeu ;
- toutes les modifications joueurs sont des deltas d’instance ;
- une instance est partagée par tous ses joueurs connectés ;
- plusieurs cartes d’un même jeu partagent la même instance ;
- l’IDE est le seul outil qui modifie la carte source ;
- pas de notion spéciale de donjon : uniquement des cartes et des instances.
