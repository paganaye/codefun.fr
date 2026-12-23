/**
 * Détection de bijections de palette entre images PNG.
 *
 * Deux images sont équivalentes si elles ont les mêmes dimensions et si l'on
 * peut remplacer chaque couleur de l'une par une couleur de l'autre sans
 * changer la disposition des pixels. La correspondance est déduite de la
 * première apparition de chaque couleur : inutile de tester les permutations.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { PNG } from 'pngjs'

/** Clé RGBA stable ; les pixels totalement transparents sont tous équivalents. */
export function colorKey(data, offset) {
  if (data[offset + 3] === 0) return 'transparent'
  return `${data[offset]},${data[offset + 1]},${data[offset + 2]},${data[offset + 3]}`
}

/**
 * Normalise une image : chaque couleur est remplacée par son rang de première
 * apparition. Deux images équivalentes ont exactement le même tableau d'ids.
 */
export function canonicalizePng(png) {
  const palette = []
  const colorToId = new Map()
  const ids = new Uint32Array(png.width * png.height)

  for (let offset = 0, pixel = 0; offset < png.data.length; offset += 4, pixel++) {
    const key = colorKey(png.data, offset)
    let id = colorToId.get(key)
    if (id === undefined) {
      id = palette.length
      colorToId.set(key, id)
      palette.push(key)
    }
    ids[pixel] = id
  }

  const hash = createHash('sha256')
    .update(`${png.width}x${png.height}\0`)
    .update(Buffer.from(ids.buffer))
    .digest('hex')

  return { width: png.width, height: png.height, palette, ids, hash }
}

/** Lit et normalise un PNG. */
export function analyzePngFile(file) {
  const png = PNG.sync.read(readFileSync(file))
  return { file, ...canonicalizePng(png) }
}

/** Correspondance couleur à couleur entre deux images de même signature. */
export function paletteMapping(from, to) {
  return from.palette.map((source, index) => ({
    from: source,
    to: to.palette[index] ?? null,
  }))
}
