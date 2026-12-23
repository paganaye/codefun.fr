/**
 * Autotile « blob » à 47 variantes (grille 8×6 de Pipoya).
 *
 * Chaque variante correspond à une combinaison de voisins : 4 cardinaux et
 * 4 diagonales, une diagonale ne comptant que si ses deux cardinaux sont
 * présents. L'ordre ci-dessous est celui de la planche source (relevé sur
 * Vérifié sur une planche d'autotile à 47 masques distincts.
 *
 * Bits : N=1, E=2, S=4, W=8, NE=16, SE=32, SW=64, NW=128.
 */
export const BLOB47_ORDER = [
  0x00, 0x02, 0x0a, 0x08, 0x04, 0x26, 0x6e, 0x4c, 0x06, 0x0c, 0x07, 0x0e, 0x05, 0x37, 0xff, 0xcd,
  0x03, 0x09, 0x0b, 0x0d, 0x01, 0x13, 0x9b, 0x89, 0x17, 0x8d, 0x4e, 0x2e, 0xdf, 0xbf, 0x8f, 0x1f,
  0x27, 0x4d, 0x8b, 0x1b, 0xef, 0x7f, 0x4f, 0x2f, 0x6f, 0x9f, 0xcf, 0x3f, 0xaf, 0x5f, 0x0f,
]

const VARIANT_FOR_MASK = new Int16Array(256).fill(-1)
BLOB47_ORDER.forEach((mask, variant) => {
  VARIANT_FOR_MASK[mask] = variant
})

/**
 * Variante à poser sur une case d'après ses voisines.
 * `same(dx, dy)` dit si la case décalée porte la même tuile.
 * Les cases sont en repère sud-ouest (y vers le haut) : le nord est `y + 1`.
 */
export function blobVariant(same: (dx: number, dy: number) => boolean): number {
  const n = same(0, 1)
  const e = same(1, 0)
  const s = same(0, -1)
  const w = same(-1, 0)
  const mask =
    (n ? 1 : 0) |
    (e ? 2 : 0) |
    (s ? 4 : 0) |
    (w ? 8 : 0) |
    (n && e && same(1, 1) ? 16 : 0) |
    (s && e && same(1, -1) ? 32 : 0) |
    (s && w && same(-1, -1) ? 64 : 0) |
    (n && w && same(-1, 1) ? 128 : 0)
  return Math.max(0, VARIANT_FOR_MASK[mask] ?? -1)
}

/**
 * Clôtures : 16 variantes, une par combinaison de voisins cardinaux
 * (N=1, E=2, S=4, W=8). L'ordre de la planche est relevé sur les trois
 * clôtures : `[15, 9, 12, 10, 1, 0, 2, 13, 4, 11, 8, 5, 3, 14, 6, 7]`.
 */
const FENCE16_ORDER = [15, 9, 12, 10, 1, 0, 2, 13, 4, 11, 8, 5, 3, 14, 6, 7]
const FENCE16_MASK_BY_VARIANT = new Int8Array(16)
FENCE16_ORDER.forEach((variant, mask) => {
  FENCE16_MASK_BY_VARIANT[variant] = mask
})

/** Variante de clôture à poser d'après ses voisines cardinales (y vers le haut). */
export function fenceVariant(same: (dx: number, dy: number) => boolean): number {
  const mask =
    (same(0, 1) ? 1 : 0) |
    (same(1, 0) ? 2 : 0) |
    (same(0, -1) ? 4 : 0) |
    (same(-1, 0) ? 8 : 0)
  return FENCE16_ORDER[mask] ?? 0
}

/** Masque cardinal (N=1, E=2, S=4, W=8) d'une variante de clôture. */
export function fenceMaskForVariant(variant: number): number {
  return FENCE16_MASK_BY_VARIANT[variant] ?? 0
}

/** Variante de clôture correspondant à un masque cardinal. */
export function fenceVariantForMask(mask: number): number {
  return FENCE16_ORDER[mask & 15] ?? 0
}

/**
 * Murs : 4 variantes, dans l'ordre de la planche - 0 gauche, 1 milieu,
 * 2 droite, 3 isolé. Seuls les voisins gauche et droit comptent.
 */
export function wallVariant(hasLeft: boolean, hasRight: boolean): number {
  if (hasLeft && hasRight) return 1
  if (hasRight) return 0
  if (hasLeft) return 2
  return 3
}

/**
 * Toits : mêmes voisins que les murs, avec les pièces du set - 0 bord gauche,
 * 1 remplissage, 7 bord droit, 4 sommet (case seule).
 */
export function roofVariant(hasLeft: boolean, hasRight: boolean): number {
  if (hasLeft && hasRight) return 1
  if (hasRight) return 0
  if (hasLeft) return 7
  return 4
}
