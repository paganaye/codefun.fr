import { quantizeRgb, quantizeRgba } from '../bitmap/quantize'

/** Operations available in a global image filter preset. */
export interface ReplaceColorMapping {
  from: string
  to: string
}

export type DitherFilterMode = 'bayer2' | 'bayer3' | 'bayer4' | 'nearest'
export type FilterFlipMode = 'x' | 'y' | 'xy' | null

export type FilterOp =
  | { type: 'adjust'; hue: number; saturation: number; contrast: number; luminance: number }
  | { type: 'colorize'; hue: number; saturation: number; mix: number }
  | { type: 'replace_color'; mappings: ReplaceColorMapping[] }
  | { type: 'pixelate'; size: number }
  | { type: 'rotate'; angle: number; flip: FilterFlipMode }
  | { type: 'dither'; mode: DitherFilterMode }

export interface FilterPreviewRef {
  asset: string
  variant?: number | string
}

export interface FilterSheetMeta {
  w: number
  h: number
  anim: number
  variants: number
}

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)))
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return [h / 6, s, l]
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const value = l * 255
    return [value, value, value]
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const hue = (t: number): number => {
    let x = t
    if (x < 0) x += 1
    if (x > 1) x -= 1
    if (x < 1 / 6) return p + (q - p) * 6 * x
    if (x < 1 / 2) return q
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6
    return p
  }
  return [hue(h + 1 / 3) * 255, hue(h) * 255, hue(h - 1 / 3) * 255]
}

function applyPixelOp(data: ImageData, op: FilterOp): void {
  const pixels = data.data
  if (op.type === 'adjust') {
    const hueShift = Number.isFinite(op.hue) ? op.hue / 360 : 0
    const saturationShift = Number.isFinite(op.saturation) ? op.saturation / 100 : 0
    const luminanceShift = Number.isFinite(op.luminance) ? op.luminance / 100 : 0
    const factor = (100 + (Number.isFinite(op.contrast) ? op.contrast : 0)) / 100
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] === 0) continue
      let r = pixels[i]!
      let g = pixels[i + 1]!
      let b = pixels[i + 2]!
      if (hueShift || saturationShift || luminanceShift) {
        const [h, s, l] = rgbToHsl(r, g, b)
        const adjusted = hslToRgb(
          (h + hueShift + 1) % 1,
          Math.max(0, Math.min(1, s + saturationShift)),
          Math.max(0, Math.min(1, l + luminanceShift)),
        )
        r = adjusted[0]
        g = adjusted[1]
        b = adjusted[2]
      }
      if (factor !== 1) {
        r = (r - 128) * factor + 128
        g = (g - 128) * factor + 128
        b = (b - 128) * factor + 128
      }
      pixels[i] = clampChannel(r)
      pixels[i + 1] = clampChannel(g)
      pixels[i + 2] = clampChannel(b)
    }
    return
  }
  if (op.type === 'colorize') {
    const hue = ((Number.isFinite(op.hue) ? op.hue : 0) % 360 + 360) % 360 / 360
    const saturation = Math.max(0, Math.min(1, (Number.isFinite(op.saturation) ? op.saturation : 0) / 100))
    const mix = Math.max(0, Math.min(1, (Number.isFinite(op.mix) ? op.mix : 0) / 100))
    if (!mix) return
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] === 0) continue
      const r = pixels[i]!
      const g = pixels[i + 1]!
      const b = pixels[i + 2]!
      const [, , l] = rgbToHsl(r, g, b)
      const tinted = hslToRgb(hue, saturation, l)
      pixels[i] = clampChannel(r + (tinted[0] - r) * mix)
      pixels[i + 1] = clampChannel(g + (tinted[1] - g) * mix)
      pixels[i + 2] = clampChannel(b + (tinted[2] - b) * mix)
    }
    return
  }
  if (op.type === 'replace_color') {
    const targets = new Map<string, string>()
    for (const mapping of op.mappings) {
      if (!mapping?.from || !mapping?.to) continue
      targets.set(mapping.from.toLowerCase(), mapping.to)
    }
    if (!targets.size) return
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] === 0) continue
      const nearest = quantizeRgb(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!)
      const target = targets.get(nearest.toLowerCase())
      if (!target) continue
      const value = target.replace('#', '')
      pixels[i] = Number.parseInt(value.slice(0, 2), 16)
      pixels[i + 1] = Number.parseInt(value.slice(2, 4), 16)
      pixels[i + 2] = Number.parseInt(value.slice(4, 6), 16)
    }
  }
}

function applyGeometryOp(data: ImageData, op: FilterOp): ImageData {
  const { width, height } = data
  const pixels = data.data
  if (op.type === 'dither') {
    const bytes = new Uint8Array(data.data)
    quantizeRgba(bytes, width, height, op.mode)
    data.data.set(bytes)
    return data
  }
  if (op.type === 'pixelate') {
    const size = Math.max(1, Math.round(Number(op.size) || 1))
    if (size <= 1) return data
    for (let y = 0; y < height; y += size) {
      for (let x = 0; x < width; x += size) {
        const source = (y * width + x) * 4
        const r = pixels[source]!
        const g = pixels[source + 1]!
        const b = pixels[source + 2]!
        const a = pixels[source + 3]!
        for (let dy = 0; dy < size && y + dy < height; dy++) {
          for (let dx = 0; dx < size && x + dx < width; dx++) {
            const target = ((y + dy) * width + (x + dx)) * 4
            pixels[target] = r
            pixels[target + 1] = g
            pixels[target + 2] = b
            pixels[target + 3] = a
          }
        }
      }
    }
    return data
  }
  if (op.type !== 'rotate') return data
  const rawAngle = Number(op.angle)
  if (!Number.isFinite(rawAngle)) return data
  const angle = ((Math.round(rawAngle / 90) * 90) % 360 + 360) % 360
  const flip = op.flip === 'x' || op.flip === 'y' || op.flip === 'xy' ? op.flip : null
  if (!angle && !flip) return data
  const flipX = flip?.includes('x') === true
  const flipY = flip?.includes('y') === true
  const radians = (angle * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const out = new ImageData(width, height)
  const target = out.data
  const cx = width / 2
  const cy = height / 2
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const targetX = flipX ? width - 1 - x : x
      const targetY = flipY ? height - 1 - y : y
      const dx = targetX + 0.5 - cx
      const dy = targetY + 0.5 - cy
      const sx = dx * cos + dy * sin + cx
      const sy = -dx * sin + dy * cos + cy
      const sourceX = Math.floor(sx)
      const sourceY = Math.floor(sy)
      if (sourceX < 0 || sourceX >= width || sourceY < 0 || sourceY >= height) continue
      const sourceIndex = (sourceY * width + sourceX) * 4
      const targetIndex = (y * width + x) * 4
      target[targetIndex] = pixels[sourceIndex]!
      target[targetIndex + 1] = pixels[sourceIndex + 1]!
      target[targetIndex + 2] = pixels[sourceIndex + 2]!
      target[targetIndex + 3] = pixels[sourceIndex + 3]!
    }
  }
  return out
}

/** Applies an ordered preset to one frame. */
export function applyFilterOpsToImageData(source: ImageData, ops: FilterOp[]): ImageData {
  let current = new ImageData(new Uint8ClampedArray(source.data), source.width, source.height)
  for (const op of ops) {
    if (op.type === 'adjust' || op.type === 'colorize' || op.type === 'replace_color') {
      applyPixelOp(current, op)
    } else {
      current = applyGeometryOp(current, op)
    }
  }
  return current
}

/** Applies a preset to an image frame and returns a canvas containing the result. */
export function applyFilterOpsToCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  ops: FilterOp[],
): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(source, 0, 0, width, height, 0, 0, canvas.width, canvas.height)
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  ctx.putImageData(applyFilterOpsToImageData(image, ops), 0, 0)
  return canvas
}

/**
 * Applies a preset to every frame of a sheet. The sheet layout matches the
 * tile format: one row per variant, one column per animation frame.
 */
export function applyFilterOpsToSheet(
  source: CanvasImageSource,
  meta: FilterSheetMeta,
  ops: FilterOp[],
): HTMLCanvasElement {
  const cellW = Math.max(1, Math.round(meta.w))
  const cellH = Math.max(1, Math.round(meta.h))
  const anim = Math.max(1, Math.round(meta.anim))
  const variants = Math.max(1, Math.round(meta.variants))
  const canvas = document.createElement('canvas')
  canvas.width = cellW * anim
  canvas.height = cellH * variants
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas
  ctx.imageSmoothingEnabled = false
  const frameCanvas = document.createElement('canvas')
  frameCanvas.width = cellW
  frameCanvas.height = cellH
  const frameCtx = frameCanvas.getContext('2d')
  if (!frameCtx) return canvas
  frameCtx.imageSmoothingEnabled = false
  for (let variant = 0; variant < variants; variant++) {
    for (let frame = 0; frame < anim; frame++) {
      frameCtx.clearRect(0, 0, cellW, cellH)
      frameCtx.drawImage(
        source,
        frame * cellW,
        variant * cellH,
        cellW,
        cellH,
        0,
        0,
        cellW,
        cellH,
      )
      const image = frameCtx.getImageData(0, 0, cellW, cellH)
      const filtered = applyFilterOpsToImageData(image, ops)
      ctx.putImageData(filtered, frame * cellW, variant * cellH)
    }
  }
  return canvas
}
