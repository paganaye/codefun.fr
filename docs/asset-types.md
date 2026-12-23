une librairie c'est un tas d'assets
chaque asset a un type:

Type de l:asset:
    Images (animé ou pas)
        Ground tile
        Surface tile
        Decor tile
            Fence tile
            Heap tile
        House
            Wall tile
            Roof tile
            Door tile
        Character 
            Body
            Eyes
            ²Glasses
            Makeup
            Ears
            Item
            Costume
            Hair
            Hats
            Cape
            Beard
            Tail
            Shadow
        Other
            Icons
            Background images
            Cursor
            Emotes
            Portrait
            Vehicle
            Image Effect
                Particle Effect
                Three.JS Effect
                compound effect
                Shader effect
                Font
                Window layout
                    CSS
                    Image 9 parts
                Theme
                Palette : jeu de couleurs.
    Music & Sounds
        Music MP3
        Sound Effects
            MP3
            VST
                start + stop
                start only
    Other
        Map 
        Character
        Item
        Variable
            variable user
            variable game
        Fonction js
        Plain Text
        JSON Content

en plus chaque asset a
    * un id unique
    * des tags
    * des variants
    * des dépendances?
    * des meta data JSON ancrage...
    * une license
    


Type principal:
    Images (animé ou pas)
        Characters
    Music & Sounds
    Visual effects
    Other

## Arbre utilisé par le filtre de la Library

Implémentation actuelle :

- Images
    - Ground
    - Surface
    - Decor
        - All
        - Horizontal
        - Vertical
        - Fence
        - Heap
        - Outdoor
        - Indoor
    - House
        - All
        - Wall tile
        - Roof tile
        - Door tile
        - Window tile
        - Other
    - Character
        - All
        - Skin
        - Costume
        - Eyes
        - Hair
        - Hair under hat
        - Strands
        - Hat
        - Glasses
        - Cape
        - Makeup
        - Beard
        - Ears
        - Tail
        - Item
        - Shadow
    - Other
- Music & Sounds
    - Music
        - All
        - Music MP3
    - Sound Effects
        - All
        - MP3
        - VST
- Visual effects
    - Image effect
    - Image filter

Les branches `Other` (type principal et sous-type d'`Images`) sont présentes
dans le filtre, mais vides pour le moment.

`All` est disponible à partir du troisième niveau de filtre ; les deux premiers
niveaux (`Type` et `Subtype`) sont obligatoires.

À l'ouverture de la Library, le premier type et le premier sous-type sont
sélectionnés automatiquement : il n'y a pas d'état sans filtre.

Un asset peut avoir plusieurs types : un visual effect qui a du son est aussi
classé dans `Music & Sounds / Sound Effects`.

Un décor `place: "both"` est classé à la fois dans `Outdoor` et `Indoor`.
