/** Couleurs UI dérivées d'une image : fond clair et bordure plus soutenue. */
export interface ImageColors {
  background: string
  border: string
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function rgbToHsl(red: number, green: number, blue: number): { h: number; s: number; l: number } {
  const r = red / 255
  const g = green / 255
  const b = blue / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const lightness = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l: lightness }
  const delta = max - min
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min)
  let hue: number
  if (max === r) hue = (g - b) / delta + (g < b ? 6 : 0)
  else if (max === g) hue = (b - r) / delta + 2
  else hue = (r - g) / delta + 4
  return { h: hue * 60, s: saturation, l: lightness }
}

function hslToRgb(hue: number, saturation: number, lightness: number): [number, number, number] {
  const h = ((hue % 360) + 360) % 360
  const c = (1 - Math.abs(2 * lightness - 1)) * saturation
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = lightness - c / 2
  let r = 0
  let g = 0
  let b = 0
  if (h < 60) [r, g, b] = [c, x, 0]
  else if (h < 120) [r, g, b] = [x, c, 0]
  else if (h < 180) [r, g, b] = [0, c, x]
  else if (h < 240) [r, g, b] = [0, x, c]
  else if (h < 300) [r, g, b] = [x, 0, c]
  else [r, g, b] = [c, 0, x]
  return [
    clamp(Math.round((r + m) * 255), 0, 255),
    clamp(Math.round((g + m) * 255), 0, 255),
    clamp(Math.round((b + m) * 255), 0, 255),
  ]
}

function toHex(red: number, green: number, blue: number): string {
  return `#${[red, green, blue]
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')}`
}

/**
 * Extrait une teinte dominante des pixels opaques et en déduit un fond clair
 * et une bordure plus soutenue pour les vignettes de l'interface.
 */
export function colorsFromRgba(
  data: ArrayLike<number>,
  width: number,
  height: number,
): ImageColors | null {
  const bins = new Map<number, { count: number; red: number; green: number; blue: number }>()
  let total = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4
      if (Number(data[index + 3]) < 128) continue
      const red = Number(data[index])
      const green = Number(data[index + 1])
      const blue = Number(data[index + 2])
      const key = ((red >> 3) << 10) | ((green >> 3) << 5) | (blue >> 3)
      let bin = bins.get(key)
      if (!bin) {
        bin = { count: 0, red: 0, green: 0, blue: 0 }
        bins.set(key, bin)
      }
      bin.count += 1
      bin.red += red
      bin.green += green
      bin.blue += blue
      total += 1
    }
  }
  if (!total) return null

  type ColorCandidate = {
    count: number
    red: number
    green: number
    blue: number
    chroma: number
  }
  let dominant: ColorCandidate | null = null
  let colorful: ColorCandidate | null = null
  for (const bin of bins.values()) {
    const red = bin.red / bin.count
    const green = bin.green / bin.count
    const blue = bin.blue / bin.count
    const chroma = Math.max(red, green, blue) - Math.min(red, green, blue)
    const candidate = { count: bin.count, red, green, blue, chroma }
    if (!dominant || candidate.count > dominant.count) dominant = candidate
    if (chroma >= 18 && (!colorful || candidate.count > colorful.count)) colorful = candidate
  }
  const chosen = colorful ?? dominant
  if (!chosen) return null

  const { h, s, l } = rgbToHsl(chosen.red, chosen.green, chosen.blue)
  const grayscale = chosen.chroma < 8 || s < 0.04
  const backgroundSaturation = grayscale ? 0 : clamp(s * 0.4, 0.1, 0.38)
  const borderSaturation = grayscale ? 0 : clamp(s * 0.8, 0.18, 0.65)
  const borderLightness = clamp(l * 0.6 + 0.18, 0.42, 0.62)
  const background = hslToRgb(h, backgroundSaturation, 0.93)
  const border = hslToRgb(h, borderSaturation, borderLightness)
  return {
    background: toHex(background[0], background[1], background[2]),
    border: toHex(border[0], border[1], border[2]),
  }
}
