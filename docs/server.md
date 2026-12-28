# Serveur et stockage

Statut : **POC**. Le serveur tient dans un processus Node sans dépendance HTTP
externe. Les jeux, joueurs, parties et assets sont des fichiers JSON ou PNG
sous `deltastore/store/`. Le même processus sert l'API et, en production, le build `dist/`.

## Organisation des données

```text
deltastore/store/
  players/p<uid>/
    player.json              # profil public
    secret.json              # hashes de tokens, données privées

  games/<gameId>/
    game.json                # manifeste, variables, script, libraries
    maps/<mapId>.json        # carte codefun-map@5
    maps/<mapId>.thumb.png   # miniature
    tiles/<assetId>.png|json # assets du jeu ou overrides
    chars/                   # personnages et retouches
    ui/codefun/icons/        # icônes UI
    effects/                 # effets plein écran
    musics/                  # musiques
    sounds/                  # bruitages
    i18n/                    # traductions du jeu

  saves/<game>_p<uid>_g<n>.json
```

Une partie a un identifiant stable de la forme `g2_p1_g1`. L'URL canonique
est `/g2/p1/s1` ; le format court `/2/1/1` est redirigé vers elle. Le numéro
final est attribué par couple jeu/propriétaire. Les vues de l'IDE s'ajoutent
sous `/code/...` avec le même préfixe de partie.

Un jeu peut déclarer `"libraries": ["g1"]` dans `game.json`. La résolution
des assets (tuiles, effets, personnages, icônes UI) cherche d'abord dans le
jeu, puis dans ses librairies, dans l'ordre déclaré. `g1` est le jeu
librairie, jouable via une mini carte de présentation ; `g2` est le jeu de
jeu qui l'utilise.

`deltastore/store/` est une donnée d'exécution de codefun.fr, absente de Git.

## Jeu, carte et partie

Trois niveaux distincts :

- **jeu** : `games/<id>/game.json`, le manifeste, les variables globales et
  le script qui contient les fonctions communes ;
- **carte** : `games/<id>/maps/<map>.json`, la carte source éditée dans l'IDE ;
- **partie** : `saves/<game>_p<player>_g<n>.json`, l'état partagé et les
  variables du joueur.

Une partie contient :

```json
{
  "format": "codefun-save@1",
  "id": "g2_p1_g1",
  "game": "g2",
  "owner": "p1",
  "players": {
    "p1": { "playervars": {} }
  },
  "shared": {
    "gamevars": {},
    "maps": {}
  },
  "revision": 0
}
```

`playervars` est aplati : pas de dictionnaire de PNJ, pas de suivi de dialogues.
Les PNJ sont des placements de carte et le runtime crée une instance par
placement. Le serveur ne gère pas leur persistance.

## Cache d'assets client

Le serveur ne persiste plus de bundle d'assets dans les cartes. Le client
demande en une requête les fichiers dont il a besoin :

`POST /api/games/:id/assets/sync` avec `{ files: [{ path, mtimeMs }] }`.

Chaque fichier est résolu dans le jeu puis ses librairies. Le serveur compare
le `mtimeMs` fourni au fichier courant et renvoie, pour chaque entrée :
`unchanged` avec son `mtimeMs`, `changed` avec son contenu base64 et son
nouveau `mtimeMs`, ou `missing`. Le client met son cache IndexedDB à jour.

## API

| Méthode | Route | Corps / réponse |
|---|---|---|
| GET | `/api/health` | `{ ok, games }` |
| GET | `/api/me` | profil du joueur |
| PUT | `/api/me` | mettre à jour le profil |
| POST | `/api/recovery/request` | `{ email }` : envoie un lien de récupération si le compte existe |
| POST | `/api/recovery/:code` | consomme le lien et renvoie un nouveau jeton |
| GET | `/api/saves` | parties du joueur |
| POST | `/api/saves` | créer une partie |
| GET | `/api/saves/:id` | rejoindre et lire une partie |
| PUT | `/api/saves/:id` | sauvegarder l'état partagé et le joueur |
| GET | `/api/admin/users` | profils publics des utilisateurs (admin) |
| PATCH | `/api/admin/users/:uid` | rôle `player` ou `admin` (admin) |
| DELETE | `/api/admin/users/:uid` | supprimer compte et sauvegardes, libérer les jeux (admin) |
| GET | `/api/games` | liste des manifestes |
| GET | `/api/games/:id` | jeu + carte par défaut + bundle |
| PUT | `/api/games/:id` | réglages du jeu |
| GET | `/api/games/:id/maps/:map` | une carte + bundle |
| PUT | `/api/games/:id/maps/:map` | sauvegarder une carte |
| DELETE | `/api/games/:id/maps/:map` | supprimer une carte |
| POST | `/api/games/:id/maps` | créer une carte |
| GET/PUT | `/api/games/:id/maps/:map/thumbnail` | miniature |
| GET | `/api/games/:id/npcs` | fiches PNJ assemblées |
| PUT/DELETE | `/api/games/:id/npcs/:npc` | écrire ou supprimer `npcs/<id>.json` |
| GET | `/api/games/:id/items` | catalogue d'objets assemblé |
| PUT/DELETE | `/api/games/:id/items/:item` | écrire ou supprimer `items/<id>.json` |
| PUT | `/api/games/:id/script` | script et variables du jeu |
| GET | `/api/games/:id/audio` | assets audio |
| GET | `/api/games/:id/audio/:kind/:id` | fichier audio |
| GET | `/api/games/:id/effects` | effets |
| DELETE | `/api/games/:id/effects/:id` | supprimer un effet |
| GET | `/api/games/:id/assets` | liste fusionnée jeu + librairies |
| POST | `/api/games/:id/assets/sync` | fichiers demandés + versions mtime |
| GET | `/api/games/:id/assets/*` | fichier d'asset, le jeu gagne |
| PUT | `/api/games/:id/assets/tiles/:id` | créer/modifier un asset |
| GET | `/api/chars` | sets et couches de personnages |
| GET/PUT | `/api/chars/*` | fichier de personnage, override jeu possible |
| GET | `/api/i18n/engine/:lang` | traductions du moteur |
| GET | `/api/games/:id/i18n/:lang` | traductions du jeu |

Erreurs HTTP attendues : `400` validation, `401` token absent, `403` écriture
refusée, `404` ressource inconnue, `405` méthode non permise, `413` corps trop
volumineux.

## Identité

Le client crée un token dans `localStorage`. Le profil public reçoit un uid court
`1`, `2`, `3` et un dossier `players/p<uid>/`.

```http
X-Codefun-User: 1
Authorization: Bearer <token>
```

Le serveur vérifie le hash du token dans `secret.json`. Plusieurs tokens peuvent
être associés à un même profil. Ce n'est pas encore une authentification
complète : posséder le token suffit.

`secret.json` contient aussi l'email de récupération (`email`, unique entre les
comptes) et les hashes des liens de récupération en cours, valables 30 minutes
et à usage unique. Consommer un lien ajoute un jeton sans révoquer les anciens.
Voir [email-and-recovery.md](email-and-recovery.md) pour le flux détaillé et
la configuration SMTP/DNS de production.

## MCP

`/mcp` utilise le même jeton joueur que l'API REST. Il n'y a plus de jeton MCP
séparé. `mcp/http.mjs` résout le token avec `PlayerStore.authenticate()`, qui ne
crée jamais de compte pour un token inconnu.

Le pont stdio `mcp/server.mjs` lit `CODEFUN_TOKEN` ou
`~/.config/codefun/mcp-token`. Ce fichier doit contenir un token de joueur.
Dans le site, le panneau `Accounts > MCP key` affiche et copie ce token, qui
est la clé à coller dans un client MCP comme Mammouth.

Les outils MCP appliquent les mêmes droits que le site (`server/access.mjs`) :

- `list_games` ne renvoie que les jeux accessibles au joueur ;
- lire un jeu demande `canPlayGame`, modifier un jeu demande `canEditGame`
  (propriétaire ou admin) ;
- les calques locaux (`scope: "local"`) demandent seulement l'accès au jeu ;
- les outils `game_*` demandent l'accès au jeu ouvert dans la session de test.

La session de jeu lancée par `game_open` garde son propre compte agent et son
fichier de sauvegarde ; l'accès est contrôlé avec le token de l'appelant MCP.

## Temps réel

Socket.io écoute sur `/api/socket.io`. Le serveur relaie :

- les états de déplacement et l'apparence des joueurs ;
- l'arrivée et le départ des joueurs ;
- le chat et ses commandes `/help`, `/who`, `/me`, `/msg` ;
- un signal `map-updated` quand une carte change.

Le serveur ne simule pas les joueurs et ne fait pas encore d'autorité sur les
déplacements ou les variables.

## Dev et prod

```bash
pnpm dev          # Vite sur 5173, /api proxifié vers https://codefun.fr
pnpm build        # type-check + Vite vers dist/
pnpm start        # serveur + dist/
```

Aucun serveur API local n'est utilisé pendant le développement : Vite parle
directement à codefun.fr. Le serveur du dépôt ne tourne que pour codefun.fr.

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `3001` | port d'écoute |
| `HOST` | `127.0.0.1` | interface ; `0.0.0.0` pour exposer |
| `DIST_DIR` | `./dist` | build servi en production |
| `DELTASTORE_DIR` | `./deltastore` | racine des données |
| `DELTASTORE_STORE_DIR` | `$DELTASTORE_DIR/store` | fichiers JSON et binaires |
| `DELTASTORE_SNAPSHOTS_DIR` | `$DELTASTORE_DIR/snapshots` | snapshots |
| `CODEFUN_SMTP_URL` | vide | URL SMTP complète, prioritaire sur les champs ci-dessous |
| `CODEFUN_SMTP_HOST` | vide | hôte SMTP ; sans lui, aucun email n'est envoyé |
| `CODEFUN_SMTP_PORT` | `587` | port SMTP |
| `CODEFUN_SMTP_SECURE` | `true` si port 465 | TLS implicite |
| `CODEFUN_SMTP_USER` | vide | utilisateur SMTP |
| `CODEFUN_SMTP_PASS` | vide | mot de passe SMTP |
| `CODEFUN_SMTP_TLS_REJECT_UNAUTHORIZED` | `true` | mettre `false` pour un certificat SMTP auto-signé |
| `CODEFUN_MAIL_FROM` | vide | expéditeur des emails ; requis pour activer l'envoi |
| `CODEFUN_PUBLIC_URL` | origine de la requête | base des liens de récupération, ex. `https://codefun.fr` |

Le formatage des JSON est une option CLI explicite :

```bash
node server/index.mjs --pretty-json
```

Pas de `NODE_ENV`. En production, les fichiers restent compacts.

## Sécurité : état actuel

- le serveur écoute sur `127.0.0.1` par défaut ;
- `HOST=0.0.0.0` journalise un avertissement ;
- les écritures de jeu vérifient le propriétaire ou le rôle `admin` ;
- les scripts sont interprétés par un parseur maison, sans `eval`, mais ne sont
  pas encore isolés dans un worker ;
- une exposition publique demande HTTPS, une vraie gestion de compte et une
  limite de débit.

## Prochaines étapes serveur

1. Rendre la sauvegarde serveur autoritaire pour les variables et la position.
2. Synchroniser les modifications de carte et de variables en temps réel.
3. Isoler les scripts dans un worker si l'édition devient publique.
4. Ajouter création/suppression de jeux et gestion des droits.
