# Sons de la démo

Sons ponctuels de la démo, au format `codefun-audio@1` : un fichier audio et son JSON.

- Pas : pack Jute `jute-dh-steps`, récupéré de l'historique v1.
- Source : https://opengameart.org/content/foot-walking-step-sounds-on-stone-water-snow-wood-and-dirt
- Familles : terre, neige, pierre, eau, bois.
- `door-open`, `door-close` et `teleport` sont générés par ZzFX : leur JSON décrit
  les paramètres du synthétiseur, sans fichier audio.
- Licence : GPL 3.0 / GPL 2.0 indiquée sur OpenGameArt. La démo est open source : cette licence
  est acceptée pour ses assets. Conserver l'attribution et la source.

Un asset son se déclare avec `"kind": "sound"`, `"loop": false` et un `volume` propre.
Le volume final est `asset.volume * user.soundVolume`, avec un override optionnel.
