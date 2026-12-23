/**
 * Quantification commune à l'éditeur et au préprocesseur Pipoya.
 * Les couleurs sont comparées en Oklab ; le tramage est un Bayer ordonné.
 */

import { PALETTE } from './palette.ts'

export type Lab = [number, number, number]

/** sRGB (0-255) → linéaire. */
function toLinear(value: number): number {
  const channel = value / 255
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

/** sRGB (0-255) → Oklab. */
function toOklab(red: number, green: number, blue: number): Lab {
  const r = toLinear(red)
  const g = toLinear(green)
  const b = toLinear(blue)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

const PALETTE_RGB = PALETTE.map((hex) => {
  const value = Number.parseInt(hex.slice(1), 16)
  return { r: (value >> 16) & 0xff, g: (value >> 8) & 0xff, b: value & 0xff }
})
const PALETTE_OKLAB: Lab[] = PALETTE_RGB.map(({ r, g, b }) => toOklab(r, g, b))

export type DitherMode = 'bayer2' | 'bayer3' | 'bayer4' | 'floyd' | 'nearest' | 'truecolor'

/** Matrices de Bayer disponibles. */
const BAYER_2X2 = [
  [0, 2],
  [3, 1],
] as const
const BAYER_3X3 = [
  [0, 7, 3],
  [6, 5, 2],
  [4, 1, 8],
] as const
const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
] as const

/** Amplitude du biais de clarté appliqué avant la recherche du plus proche. */
const BAYER_LIGHTNESS = 0.12

/** Index de la couleur de palette la plus proche en Oklab. */
function nearestPalette(lab: Lab): number {
  let best = 0
  let bestDistance = Number.POSITIVE_INFINITY
  for (let entry = 0; entry < PALETTE_OKLAB.length; entry++) {
    const candidate = PALETTE_OKLAB[entry]!
    const dl = lab[0] - candidate[0]
    const da = lab[1] - candidate[1]
    const db = lab[2] - candidate[2]
    const distance = dl * dl + da * da + db * db
    if (distance < bestDistance) {
      bestDistance = distance
      best = entry
    }
  }
  return best
}

function hexToLab(hex: string): Lab {
  const value = hex.replace('#', '')
  return toOklab(
    Number.parseInt(value.slice(0, 2), 16),
    Number.parseInt(value.slice(2, 4), 16),
    Number.parseInt(value.slice(4, 6), 16),
  )
}

/** Couleur de `candidates` la plus proche de `hex` (distance Oklab). */
export function nearestColor(hex: string, candidates: string[]): string {
  const lab = hexToLab(hex)
  let best = candidates[0] ?? hex
  let bestDistance = Number.POSITIVE_INFINITY
  for (const candidate of candidates) {
    const other = hexToLab(candidate)
    const dl = lab[0] - other[0]
    const da = lab[1] - other[1]
    const db = lab[2] - other[2]
    const distance = dl * dl + da * da + db * db
    if (distance < bestDistance) {
      bestDistance = distance
      best = candidate
    }
  }
  return best
}

/** Couleur de palette la plus proche d'un RGB (distance Oklab). */
export function quantizeRgb(red: number, green: number, blue: number): string {
  return PALETTE[nearestPalette(toOklab(red, green, blue))] ?? '#000000'
}

/** Couleur la plus proche dans la palette (distance Oklab). */
export function quantizeHex(hex: string): string {
  const value = hex.replace('#', '')
  const r = Number.parseInt(value.slice(0, 2), 16)
  const g = Number.parseInt(value.slice(2, 4), 16)
  const b = Number.parseInt(value.slice(4, 6), 16)
  return quantizeRgb(r, g, b)
}

/** Applique un biais de Bayer à la clarté Oklab avant la recherche. */
function bayerLab(lab: Lab, x: number, y: number, mode: 'bayer2' | 'bayer3' | 'bayer4'): Lab {
  const matrix =
    mode === 'bayer4' ? BAYER_4X4 : mode === 'bayer3' ? BAYER_3X3 : BAYER_2X2
  const size = matrix.length
  const threshold = (matrix[y % size]![x % size]! + 0.5) / (size * size) - 0.5
  return [lab[0] + threshold * BAYER_LIGHTNESS, lab[1], lab[2]]
}

function nearestPaletteRgb(red: number, green: number, blue: number): number {
  let best = 0
  let bestDistance = Number.POSITIVE_INFINITY
  for (let entry = 0; entry < PALETTE_RGB.length; entry++) {
    const candidate = PALETTE_RGB[entry]!
    const dr = red - candidate.r
    const dg = green - candidate.g
    const db = blue - candidate.b
    const distance = dr * dr + dg * dg + db * db
    if (distance < bestDistance) {
      bestDistance = distance
      best = entry
    }
  }
  return best
}

/** Floyd-Steinberg en RGB, sur les pixels non transparents. */
function floydQuantize(pixels: Uint32Array, width: number, height: number): number {
  const reds = new Float32Array(width * height)
  const greens = new Float32Array(width * height)
  const blues = new Float32Array(width * height)
  for (let index = 0; index < pixels.length; index++) {
    const value = pixels[index] ?? 0
    reds[index] = value & 0xff
    greens[index] = (value >> 8) & 0xff
    blues[index] = (value >> 16) & 0xff
  }

  let changed = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x
      const value = pixels[index] ?? 0
      const alpha = (value >>> 24) & 0xff
      if (alpha === 0) continue
      const red = Math.max(0, Math.min(255, reds[index]!))
      const green = Math.max(0, Math.min(255, greens[index]!))
      const blue = Math.max(0, Math.min(255, blues[index]!))
      const best = nearestPaletteRgb(red, green, blue)
      const rgb = PALETTE_RGB[best]!
      const errorR = red - rgb.r
      const errorG = green - rgb.g
      const errorB = blue - rgb.b
      const distribute = (dx: number, dy: number, factor: number): void => {
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) return
        const target = ny * width + nx
        reds[target] = (reds[target] ?? 0) + errorR * factor
        greens[target] = (greens[target] ?? 0) + errorG * factor
        blues[target] = (blues[target] ?? 0) + errorB * factor
      }
      distribute(1, 0, 7 / 16)
      distribute(-1, 1, 3 / 16)
      distribute(0, 1, 5 / 16)
      distribute(1, 1, 1 / 16)
      const pixel = (((alpha << 24) >>> 0) | (rgb.b << 16) | (rgb.g << 8) | rgb.r) >>> 0
      if ((pixel & 0x00ffffff) !== (value & 0x00ffffff)) changed++
      pixels[index] = pixel
    }
  }
  return changed
}

/**
 * Ramène des pixels AABBGGRR (format Frame) dans la palette.
 * Avec `bayer2`/`bayer3`/`bayer4`, la matrice de Bayer module la clarté avant la
 * recherche. `nearest` quantifie sans tramage. `truecolor` conserve les pixels.
 * L'alpha d'origine est conservé, les pixels transparents sont ignorés.
 */
export function quantizePixels(
  pixels: Uint32Array,
  width: number,
  height: number,
  mode: DitherMode = 'bayer2',
): number {
  if (mode === 'truecolor') return 0
  if (mode === 'floyd') return floydQuantize(pixels, width, height)
  let changed = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const index = y * width + x
      const value = pixels[index] ?? 0
      const alpha = (value >>> 24) & 0xff
      if (alpha === 0) continue
      const lab = toOklab(value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff)
      const best = nearestPalette(mode === 'nearest' ? lab : bayerLab(lab, x, y, mode))
      const rgb = PALETTE_RGB[best]!
      const pixel = (((alpha << 24) >>> 0) | (rgb.b << 16) | (rgb.g << 8) | rgb.r) >>> 0
      if ((pixel & 0x00ffffff) !== (value & 0x00ffffff)) changed++
      pixels[index] = pixel
    }
  }
  return changed
}

/**
 * Même quantification sur un buffer RGBA contigu (PNG).
 * Pratique pour les scripts Node qui ne veulent pas dépendre de `Frame`.
 */
export function quantizeRgba(
  data: Uint8Array,
  width: number,
  height: number,
  mode: DitherMode = 'bayer2',
): number {
  const pixels = new Uint32Array(width * height)
  for (let index = 0; index < pixels.length; index++) {
    const at = index * 4
    pixels[index] =
      ((((data[at + 3] ?? 0) << 24) |
        ((data[at + 2] ?? 0) << 16) |
        ((data[at + 1] ?? 0) << 8) |
        (data[at] ?? 0)) >>>
        0)
  }
  const changed = quantizePixels(pixels, width, height, mode)
  for (let index = 0; index < pixels.length; index++) {
    const value = pixels[index] ?? 0
    const at = index * 4
    data[at] = value & 0xff
    data[at + 1] = (value >> 8) & 0xff
    data[at + 2] = (value >> 16) & 0xff
    data[at + 3] = (value >>> 24) & 0xff
  }
  return changed
}
