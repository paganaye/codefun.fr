# Rôles, éditeurs et périmètre - document de travail

> État : **réflexion**. Rien n'est décidé ni implémenté. Ce document reformule à l'écrit ce qui
> a été dit à l'oral, pour qu'on puisse le corriger avant de coder.

## 1. Reformulation du plan

On ne construit pas le système de rôles complet maintenant. L'objectif de l'étape 1 est
**un jeu jouable** : un moteur qui tourne, un jeu ouvert unique (`l0` / `m0`) partagé, et des
outils d'édition volontairement **rustiques**, utilisables par nous seulement. Un seul landlord
pour l'instant : moi.

« Jeu ouvert » reste le principe : la carte n'est pas découpée en zones privées et, à ce
stade, **rien ne bloque techniquement** l'édition (le serveur accepte n'importe quel `POST`).
La restriction est sociale, pas encore technique : seuls ceux qui ont les outils construisent.

Les 4 rôles sont la **cible**, pas le livrable de l'étape 1. En pratique, deux niveaux
suffisent au départ :

- **landlord / god** - moi et nous : on construit, on scripte, on téléporte ;
- **guest / player** - ceux qui jouent : ils se déplacent, regardent, discutent, et ne voient
  même pas les outils d'édition.

Si l'étape 1 passe (on arrive à jouer sans être dans le code), alors :

1. on remplace les éditeurs rustiques par de vrais éditeurs ;
2. on ouvre le rôle `landlord` à d'autres personnes ;
3. puis on décide du découpage foncier.

**Le découpage foncier (`l`, `m` ou parcelle) est une décision repoussée.** On ne code pas de
registre maintenant ; on évite simplement de s'enfermer, en faisant passer toute autorisation
future par une seule couche (voir §5).

## 2. Les rôles (cible)

Quatre niveaux, dans cet ordre : `guest` (0), `player` (1), `landlord` (2), `god` (3).

| Capacité | `guest` | `player` | `landlord` | `god` |
|---|---|---|---|---|
| se déplacer, voir le jeu, discuter | ✓ | ✓ | ✓ | ✓ |
| email confirmé | - | ✓ | ✓ | ✓ |
| **apparence** (constructeur de personnage) | ✗ | ✗ | ✓ | ✓ |
| **argent** | aucun | oui, gagné et dépensé | oui, gagné et dépensé | **infini** |
| construire, scripter | ✗ | ✗ | ✓ (étape 1 : nous) | ✓ |
| admin (nommer un landlord, modérer, restaurer une map) | ✗ | ✗ | ✗ | ✓ |

Notes :
- Il n'y a **pas** de 5e rôle (décision prise).
- **L'apparence est une capacité de landlord.** Un guest ou un player ne peut pas ouvrir le
  constructeur de personnage : il en reçoit une par défaut. C'est une décision de conception,
  pas un oubli - ça donne une raison de devenir landlord.
- **L'argent** : le guest n'a pas de porte-monnaie (rien à donner, rien à dépenser) ; le player
  et le landlord ont un solde réel, gagné et dépensé ; god est **infiniment riche**, ce qui doit
  être un état explicite dans le code (« solde illimité »), pas un très grand nombre.
- « Soumis à la physique » ne veut rien dire pour l'instant : le moteur n'a que la marche
  (`canWalk`) et les élévations. Le jour où god aura un vol libre / passage à travers les murs,
  ce sera un drapeau du rôle, pas un mode séparé.
- `guest` vs `player` : deux différences - **l'email confirmé** (identité stable, brique
  indispensable pour la suite) et **l'argent**.
- Deux endroits du code mentent déjà par rapport à ces règles : le champ `Gold` de l'onglet
  Player (`CharPalette.ts` (v1)) est un `NumberInput` décoratif, et le
  message d'accueil (chat et page d'aide) invite tout le monde à personnaliser son personnage.
  À ajuster quand les capacités seront branchées.

## 3. Ce que « éditeurs rustiques » veut dire

Il y a déjà des outils dans le code, il s'agit de les remettre en état et de les réserver, pas
de repartir de zéro :

| Outil | État | Fichier |
|---|---|---|
| peindre une tuile (sol, extérieur, intérieur) | existe, `godMode = true` en dur | `TilePalette.ts` (v1) |
| couleur d'une tuile | existe | `ColorPainterTab` |
| bulldozer, monter le sol, déplacer/zoomer la map, rotation | existe, boutons par section | `TilePalette` |
| constructeur de personnage | existe, complet - **à réserver au landlord** | `CharPalette.ts` (v1) |
| scripts par cellule | existe | `CodeWindow`, `IntepreterGlobals` |
| sauvegarde d'un fragment | existe (auto-save 1 s) | `MapData.ts` (v1) |

« Rustique » = utilisable par nous, pas joli, pas sûr :

- pas de sélection multiple, pas d'annulation fiable, pas de règles de placement ;
- pas de contrôle de droits côté serveur ;
- l'interface est directement câblée dans le HUD, pas dans une couche « mode édition ».

Le travail de l'étape 1 sur ces outils :

1. remplacer les `let godMode = true; // …` par une capacité lue sur le rôle, y compris pour
   l'apparence (landlord uniquement) ;
2. regrouper les outils d'édition derrière une **seule porte** (`game.can('edit')`), pour que
   la suite n'ait qu'un endroit à modifier ;
3. corriger ce qui empêche de construire une vraie zone : poser des murs, des toits, monter le
   sol, écrire un script, et retrouver le tout après rechargement.

## 4. Authentification simple (inspirée de `~/code/fb`)

`fb` fait plus que nécessaire, mais son modèle est le bon. Ce qu'on reprend :

| Mécanisme `fb` | Fichier `fb` | Ce qu'on en fait ici |
|---|---|---|
| `User.email`, `emailVerified`, `role varchar(16)` | `db/schema.sql` | `server/players/p<uid>/player.json` |
| code à 6 chiffres + lien à jeton, code hashé HMAC avec `SESSION_SECRET` | `api/loginCode.ts` | pareil, avec `node:crypto` |
| session = jeton opaque, envoyé en `Authorization: Bearer`, **pas de cookie** | `api/server.ts` | jeton signé HMAC (pas de base de données chez nous) |
| envoi d'email via `nodemailer`, chaque envoi journalisé | `api/mailer.ts` | transport « console » d'abord, SMTP ensuite |

Ce qu'on ne reprend pas : MySQL, Drizzle, les tables d'emails, l'OAuth, les invitations. Notre
stockage reste des fichiers JSON.

Flux retenu (dev) :

```
POST /api/auth/request  { puid, email }   → crée le compte, affiche le lien dans la console serveur
GET  /api/auth/confirm?t=<token>          → emailVerified = true, role = player, renvoie un jeton
GET  /api/me            (Bearer)          → { puid, role, email, emailVerified }
POST /api/map           (Bearer)          → écriture autorisée selon le rôle (étape 2)
```

Le rôle vit **côté serveur** (`server/players/p<uid>/player.json`), jamais dans le `localStorage`.
Le client ne fait qu'afficher ce que `/api/me` lui donne. C'est la règle qui rend la suite
possible : aujourd'hui `playerId` est un puid aléatoire en localStorage et les `POST` de map ne
portent aucune identité.

## 5. La porte unique des droits

Trois fonctions, à écrire une fois, utilisées partout ensuite :

```
can(puid, 'edit', fragment)      → rôle + propriété du fragment
can(puid, 'script', fragment)    → idem, plus fin
can(puid, 'admin', fragment)     → god seulement
```

Résolution future, en cascade, sans changer les appelants :

1. `god` → vrai partout ;
2. propriétaire du `l` (le level) → vrai dans ce level ;
3. propriétaire du `m` (la map) → vrai dans cette map ;
4. propriétaire de la parcelle `(l, m, x, z)` → vrai sur 16×16 cellules ;
5. sinon faux.

Tant qu'il n'y a qu'un landlord, l'étape 2 se résume à « rôle ≥ landlord → vrai ». Les niveaux
2 à 4 sont ajoutés le jour où on décide du foncier, sans toucher aux appelants.

## 6. Critères de réussite de l'étape 1

- Un joueur non-connecté peut ouvrir le jeu, se déplacer, voir le jeu construit, discuter ;
  ni les outils d'édition ni le constructeur de personnage ne sont **visibles** pour lui.
- Moi (landlord) je peux construire une petite zone : sol, murs, toit, un objet, un script qui
  se déclenche au toucher.
- Après rechargement de la page, la zone est toujours là et le script fonctionne.
- Le parcours complet (arriver, jouer, construire, recharger) ne demande **aucune console**.

## 7. Hors périmètre de l'étape 1

- registre foncier et vente de terrains ;
- économie (or, inventaire, achat) : le concept est posé (qui a de l'argent, qui n'en a pas),
  mais l'étape 1 n'implémente aucun solde ;
- physique réelle (sauts, collisions autres que `canWalk`, chute) ;
- modération, bannissement, rollback ;
- plusieurs landlords, invitation, partage de terrain ;
- vrais éditeurs (grille, sélection, annuler/refaire, copier-coller).

## 8. Questions ouvertes

| Question | État |
|---|---|
| 5e rôle ? | tranché : non, 4 rôles |
| propriété : `l`, `m` ou parcelle ? | repoussé ; cascade prévue pour ne pas s'enfermer |
| email en dev ? | lien + code affichés dans la console serveur ; SMTP plus tard |
| qui est god ? | moi ; plus tard une variable d'environnement (`CODEFUN_GOD_EMAILS`) |
| l'édition reste-t-elle ouverte à tous ? | oui techniquement à l'étape 1, assumé (prototype) |
| apparence des non-landlords ? | à définir : aléatoire stable par puid, ou imposée par le jeu |
| « infiniment riche » ? | drapeau de solde illimité, pas de valeur numérique piégeuse |
