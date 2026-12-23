/**
 * Palette OKLCH de l'éditeur : 11 niveaux de clarté. Chaque niveau est un
 * disque hexagonal où l'angle donne la teinte et le rayon le chroma (0 au
 * centre, maximal au bord).
 *
 * Structure : 1 + 7 + 3 × 19 + 3 × 37 + 61 + 7 + 1 = 245 couleurs, toutes
 * distinctes. Les niveaux de clarté sont optimisés pour minimiser le plus grand
 * écart perceptuel entre voisins.
 */

export type PaletteCell = {
  hex: string
  /** Numéro affiché dans l'éditeur : 1-based, 0 étant réservé au transparent. */
  index: number
  /** Position du centre, en % du carré du disque. */
  left: number
  top: number
  /** Taille du losange CSS, en px. */
  width: number
  height: number
}

export type PaletteLevel = {
  /** Clarté OKLCH du niveau (0 = noir, 1 = blanc). */
  lightness: number
  /** Gris du niveau, pour la barre de sélection. */
  grey: string
  cells: PaletteCell[]
}

/** Couronnes de chaque niveau, du noir au blanc. */
const RINGS = [0, 1, 2, 2, 3, 4, 3, 3, 2, 1, 0]
/** Clarté OKLCH optimisée de chaque niveau. */
const LIGHTNESS = [0, 0.10346, 0.23526, 0.34108, 0.44598, 0.55229, 0.65329, 0.78012, 0.84529, 0.92813, 1]
/** Rayon visuel du disque et taille max d'une cellule, en px. */
const DISK_RADIUS = 88
const MAX_CELL = 40
/** Taille de l'unique cellule des niveaux noir et blanc. */
const SINGLE_CELL = 26
/** Côté du carré conteneur du disque, en px. */
const DISK_BOX = 180

/** OKLCH → sRGB gamma (composantes 0-1). */
function oklchToSrgb(lightness: number, chroma: number, hueDeg: number): [number, number, number] {
  const hue = (hueDeg * Math.PI) / 180
  const a = chroma * Math.cos(hue)
  const b = chroma * Math.sin(hue)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return linear.map((value) =>
    value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055,
  ) as [number, number, number]
}

function inGamut(rgb: [number, number, number]): boolean {
  return rgb.every((channel) => channel >= -1e-4 && channel <= 1 + 1e-4)
}

/** Chroma maximal tenant dans le gamut sRGB pour cette clarté et cette teinte. */
function maxChroma(lightness: number, hue: number): number {
  let chroma = 0.4
  while (chroma > 0 && !inGamut(oklchToSrgb(lightness, chroma, hue))) chroma -= 0.002
  return Math.max(chroma, 0)
}

function toHex(rgb: [number, number, number]): string {
  return `#${rgb
    .map((channel) =>
      Math.round(Math.min(1, Math.max(0, channel)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

let nextPaletteIndex = 1

export const PALETTE_LEVELS: PaletteLevel[] = RINGS.map((rings, index) => {
  const lightness = LIGHTNESS[index] ?? index / (RINGS.length - 1)
  const grey = toHex(oklchToSrgb(lightness, 0, 0))
  const cells: PaletteCell[] = []
  if (rings === 0) {
    const cell = SINGLE_CELL
    cells.push({
      hex: grey,
      index: nextPaletteIndex++,
      left: 50,
      top: 50,
      width: cell * Math.sqrt(3) * 0.96,
      height: cell * 2 * 0.96,
    })
  } else {
    const size = Math.min(MAX_CELL, DISK_RADIUS / (rings * Math.sqrt(3) + 1))
    for (let q = -rings; q <= rings; q++) {
      for (let r = -rings; r <= rings; r++) {
        if (Math.abs(q + r) > rings) continue
        const distance = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r))
        const x = size * Math.sqrt(3) * (q + r / 2)
        const y = size * 1.5 * r
        // Décalage de 30° : les axes de teintes tombent sur les angles des hexagones.
        const hue = ((Math.atan2(y, x) * 180) / Math.PI + 30 + 360) % 360
        const chroma = maxChroma(lightness, hue) * (distance / rings)
        cells.push({
          hex: toHex(oklchToSrgb(lightness, chroma, hue)),
          index: nextPaletteIndex++,
          left: 50 + (x / DISK_BOX) * 100,
          top: 50 + (y / DISK_BOX) * 100,
          width: size * Math.sqrt(3) * 0.96,
          height: size * 2 * 0.96,
        })
      }
    }
  }
  return { lightness, grey, cells }
})

/**
 * Les 245 couleurs opaques de la palette. Les 245 cellules produisent 245 hex
 * différents : aucun doublon à retirer. L'index 0 reste réservé au transparent.
 */
export const PALETTE: string[] = [
  ...new Set(PALETTE_LEVELS.flatMap((level) => level.cells.map((cell) => cell.hex))),
]
