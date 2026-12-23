# Codefun - L’Archipel des Murmures

## Pitch

Le monde est un archipel fragmenté. Chaque île porte un souvenir, une compétence ou une
blessure du passé. Le joueur se réveille sur une petite île sans savoir qui il est. Une
voix - le Gardien du Phare - lui apprend à marcher, regarder, parler et interagir.

Chaque région suivante est autonome, chargée à la demande, et introduit un thème de jeu
plus avancé. On peut les voir comme des chapitres jouables, pas comme un open world
continu.

Fil rouge : rallumer le Phare de l’Archipel. Chaque région majeure contient un **Éclat**
qui permet de restaurer une partie du phare et d’ouvrir la route suivante.

## Structure

- **1 région tutoriel** : petite île, très lisible, sans danger.
- **5 régions thématiques** : chacune introduit une mécanique et un ton différents.
- **1 région finale** : le Phare, qui réunit les acquis.
- Une région = un template chargé uniquement quand on y entre.
- Les transitions se font par ports, portes, grottes ou téléporteurs.
- Chaque région doit rester jouable seule, avec ses PNJ, ses scripts et ses assets.
- Le joueur évolue toujours dans une instance ; l’IDE édite la carte source.
- Le détail de l’architecture est dans `docs/game-instances.md`.
- La philosophie du langage est dans `docs/script-language.md`.

## Région 0 - L’L’Île Verte

**Rôle : tutoriel narratif et technique.**

Le joueur se réveille sur une plage. Le Gardien du Phare l’appelle depuis une vieille
lanterne. L’île est petite, calme, et sert à apprendre sans pression.

À apprendre :

- se déplacer et prendre conscience des collisions ;
- parler aux PNJ ;
- ramasser un objet et ouvrir le sac ;
- lire un panneau ;
- utiliser un premier passage vers une autre région.

Contenu minimal :

- 1 Gardien / narrateur, dans une petite grotte ;
- 1 pêcheur qui donne une canne ou un objet simple ;
- 1 panneau « bienvenue » ;
- 1 ponton ou une barque pour quitter l’île ;
- 1 lanterne / balise du phare à rallumer avant le départ.

### Clin d’œil - Le Gardien de la Grotte

Au fond d’une petite grotte, le Gardien attend le joueur avant le premier départ.
Quand le joueur s’approche de la sortie, il prononce exactement :

> « Il est dangereux d’y aller seul ! Prends ceci. »

Il lui remet le **Bâton en bois**, un objet simple mais emblématique, qui servira à
rallumer la lanterne du phare et à repousser la brume dans les premières zones.

Le clin d’œil est volontairement direct : un vieil homme dans une grotte, une phrase
culte, un objet donné au tout début. La suite du jeu décide si ce bâton reste un
gadget affectueux ou devient un vrai outil de progression.

Objectif : rallumer la lanterne et quitter l’île.

Transition : la barque mène à la **Le Pré aux Fleurs**.

## Région 1 - La Le Pré aux Fleurs

**Thème : social, PNJ, dialogues et quêtes simples.**

Un pré fleuri habité par des personnages qui se parlent entre eux. Le joueur découvre
que les PNJ ont des routines et des problèmes quotidiens, et part cueillir des fleurs.

Mécaniques :

- quêtes courtes à base de dialogue ;
- PNJ avec plusieurs états ;
- choix de réponse dans les dialogues ;
- premiers scripts `walk` / `interact`.

Objectif : réconcilier deux familles ou retrouver un enfant perdu. Récompense : premier
Éclat.

Transition : un chemin forestier mène aux **Ateliers de Vesper**.

## Région 2 - Les Ateliers de Vesper

**Thème : économie, inventaire, artisanat et construction légère.**

Une petite ville d’artisans où tout se fabrique et s’échange. Le joueur apprend que les
objets ont de la valeur et que les ressources changent le monde.

Mécaniques :

- or, achat/vente ;
- recettes simples ;
- objets combinables ;
- réparation d’un pont ou d’une machine avec des ressources ;
- premières interactions avec des assets custom.

Objectif : réparer la grande roue de l’atelier. Récompense : deuxième Éclat.

Transition : la roue alimente un ascenseur vers les **Hauteurs de Verre**.

## Région 3 - Les Hauteurs de Verre

**Thème : verticalité, étages, pentes et exploration.**

Une région montagneuse avec plusieurs niveaux, des escaliers, des plateformes et des
raccourcis. C’est ici que le joueur comprend vraiment que `floor` et `dz` servent à
construire du relief.

Mécaniques :

- montée/descente d’étages ;
- pentes et chemins en lacets ;
- passages secrets verticaux ;
- chutes et raccourcis ;
- vue dégagée sur l’archipel.

Objectif : atteindre le sommet et rallumer le miroir solaire. Récompense : troisième Éclat.

Transition : le miroir projette un rayon vers les **Ruines de l’Horloge**.

## Région 4 - Les Ruines de l’Horloge

**Thème : scripts, énigmes, temps et logique.**

Une cité en ruine où des mécanismes attendent d’être remis en marche. Le joueur manipule
des leviers, des portes, des interrupteurs et des séquences.

Mécaniques :

- leviers et portes à retardement ;
- ordre d’activation ;
- téléporteurs ;
- scripts d’énigme ;
- zones qui changent selon l’état d’un mécanisme.

Objectif : remettre l’Horloge en marche sans la briser. Récompense : quatrième Éclat.

Transition : l’Horloge ouvre un passage vers les **Marais Brumeux**.

## Région 5 - Les Marais Brumeux

**Thème : exploration risquée, secrets, choix et conséquences.**

Une région brumeuse où le joueur retrouve des fragments de son passé. Les chemins se
ressemblent, les PNJ ne disent pas toujours la vérité, et les raccourcis ont un prix.

Mécaniques :

- zones labyrinthiques ;
- objets rares ;
- choix de quête avec conséquences ;
- PNJ ambigus ;
- collecte de souvenirs optionnels.

Objectif : choisir ce que le joueur accepte de retrouver. Récompense : dernier Éclat.

Transition : le marais se vide et révèle le chemin du **Phare de l’Archipel**.

## Région finale - Le Phare de l’Archipel

**Thème : synthèse et conclusion.**

Le phare est un lieu vertical, construit avec les acquis de toutes les régions : ponts,
étages, scripts, PNJ, objets et choix. Le joueur replace les Éclats et décide ce que
devient l’archipel.

Trois fins possibles :

1. **Rallumer le phare** : l’archipel est relié, le monde continue.
2. **Éteindre le phare** : les souvenirs disparaissent, mais les îles deviennent libres.
3. **Devenir le Gardien** : le joueur reprend la lanterne et passe le relais au prochain gardien
   voyageur.

## Hub de l’L’Île Verte

L’L’Île Verte est aussi le hub du jeu.

- Derrière le Vieux se trouvent plusieurs portails ;
- chaque portail mène à une région thématique ;
- le tutoriel peut être fait dans n’importe quel ordre ;
- chaque région introduit une mécanique, propose une quête courte et donne un objet
  qui indique ou débloque le portail suivant.

## Le Pré aux Fleurs - version jouable

Le Pré aux Fleurs doit devenir un petit village, pas une simple carte vide.

Boucle de quête proposée :

1. le joueur arrive au village ;
2. un villageois lui demande de retrouver un objet perdu ;
3. l’objet se trouve dans un coffre ou chez un autre PNJ ;
4. le joueur rapporte l’objet ;
5. il reçoit une récompense ;
6. le PNJ lui indique où se trouve le portail de la région suivante.

La quête doit rester très courte : 3 à 5 interactions maximum.

## Marque de région terminée

Quand une région est terminée, une marque apparaît sous le trou correspondant sur
l’L’Île Verte.

- la complétion doit être enregistrée côté serveur, par utilisateur ;
- la marque ne doit pas être seulement locale au navigateur ;
- elle peut être un petit symbole gravé, une lumière ou une variante de décor ;
- elle indique au joueur quelles régions sont déjà faites ;
- une région terminée doit rester marquée après un refresh ou un redémarrage.

Prévoir un script de fin de région, par exemple :

```js
complete('clairiere-fleurie')
```

qui enregistre la complétion et déclenche l’affichage de la marque sur le hub.

## Forme commune des sous-îles

Chaque sous-île doit partager la même structure de base :

- **au sud**, un trou de retour vers l’L’Île Verte ;
- **au nord**, l’entrée de l’aventure et de la suite de la région ;
- entre les deux, un chemin nord-sud clair ;
- les mêmes repères visuels d’une île à l’autre.

Les régions peuvent ensuite se différencier par leur village, leurs décors, leurs PNJ et
leurs mécaniques, mais le squelette reste identique pour que le joueur comprenne
immédiatement où aller.

## Règles de production

- Ne pas construire toutes les régions d’un coup.
- Commencer par une seule région tutoriel jouable de bout en bout.
- Une région doit avoir un objectif clair, une sortie et une récompense.
- Une mécanique majeure par région, pas plus.
- Réutiliser les assets et les systèmes existants avant d’en créer de nouveaux.
- Chaque région doit rester petite et testable séparément.
- Le lore se raconte par les lieux, les objets et les PNJ, pas par de longs dialogues.

## Prochaine étape

Transformer `surface` en **L’Île Verte** jouable :

1. réduire la carte à une petite île lisible ;
2. placer le Gardien, un panneau, un objet à ramasser et une barque ;
3. écrire les scripts d’interaction ;
4. définir la transition vers `clairiere-fleurie` ;
5. créer la deuxième région vide avec un simple point d’arrivée.
