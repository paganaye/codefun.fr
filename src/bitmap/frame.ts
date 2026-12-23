/**
 * Noyau de pixels de l'éditeur bitmap : frame, couleurs et opérations de dessin.
 */

import { quantizePixels, type DitherMode } from './quantize.ts'

/**
 * Ramène une cellule entière dans la palette. La couleur la plus proche est
 * cherchée en Oklab ; avec `dithering`, un Bayer 2×2 module la clarté avant la
 * recherche. L'alpha d'origine est conservé, les pixels transparents sont ignorés.
 */
export function quantizeFrame(frame: Frame, mode: DitherMode = 'bayer2'): number {
  return quantizePixels(frame.pixels, frame.width, frame.height, mode)
}

export const TILE_SIZE = 32
export const TRANSPARENT = 0

export type Cell = { x: number; y: number }

let colorContext: CanvasRenderingContext2D | null = null
const colorCache = new Map<string, number>()

function context1x1(): CanvasRenderingContext2D {
  if (colorContext) return colorContext
  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas 2D indisponible')
  colorContext = ctx
  return ctx
}

/** Convertit une couleur CSS en entier AABBGGRR. */
export function colorToInt(color: string): number {
  if (!color) return TRANSPARENT
  const cached = colorCache.get(color)
  if (cached !== undefined) return cached

  const ctx = context1x1()
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 1, 1)
  const [r = 0, g = 0, b = 0, a = 0] = ctx.getImageData(0, 0, 1, 1).data
  const int = a === 0 ? TRANSPARENT : (((a << 24) >>> 0) + (b << 16) + (g << 8) + r) >>> 0
  colorCache.set(color, int)
  return int
}

export function intToHex(value: number): string {
  const r = value & 0xff
  const g = (value >> 8) & 0xff
  const b = (value >> 16) & 0xff
  return `#${[r, g, b].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

export function intAlpha(value: number): number {
  return ((value >>> 24) & 0xff) / 255
}

export class Frame {
  readonly width: number
  readonly height: number
  pixels: Uint32Array

  constructor(width = TILE_SIZE, height = TILE_SIZE) {
    this.width = width
    this.height = height
    this.pixels = new Uint32Array(width * height)
  }

  static empty(): Frame {
    return new Frame()
  }

  getPixels(): Uint32Array {
    return new Uint32Array(this.pixels)
  }

  setPixels(pixels: Uint32Array): void {
    this.pixels = new Uint32Array(pixels)
  }

  containsPixel(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height
  }

  getPixel(x: number, y: number): number {
    if (!this.containsPixel(x, y)) return TRANSPARENT
    return this.pixels[y * this.width + x] ?? TRANSPARENT
  }

  setPixel(x: number, y: number, color: string | number): void {
    if (!this.containsPixel(x, y)) return
    const value = typeof color === 'string' ? colorToInt(color) : color >>> 0
    this.pixels[y * this.width + x] = value
  }

  clear(): void {
    this.pixels = new Uint32Array(this.width * this.height)
  }
}

/** Ligne de Bresenham. */
export function linePixels(x0: number, y0: number, x1: number, y1: number): Cell[] {
  const pixels: Cell[] = []
  const dx = Math.abs(x1 - x0)
  const dy = Math.abs(y1 - y0)
  const sx = x0 < x1 ? 1 : -1
  const sy = y0 < y1 ? 1 : -1
  let err = dx - dy
  while (true) {
    pixels.push({ x: x0, y: y0 })
    if (x0 === x1 && y0 === y1) break
    const e2 = 2 * err
    if (e2 > -dy) {
      err -= dy
      x0 += sx
    }
    if (e2 < dx) {
      err += dx
      y0 += sy
    }
  }
  return pixels
}

/** Carré centré sur la cellule. */
export function brushPixels(x: number, y: number, size: number): Cell[] {
  const pixels: Cell[] = []
  const offset = Math.floor(size / 2)
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      pixels.push({ x: x - offset + col, y: y - offset + row })
    }
  }
  return pixels
}

/** Remplissage par diffusion 4-connexe. */
export function fillConnected(frame: Frame, x: number, y: number, color: string | number): number {
  if (!frame.containsPixel(x, y)) return 0
  const target = frame.getPixel(x, y)
  const replacement = typeof color === 'string' ? colorToInt(color) : color >>> 0
  if (target === replacement) return 0

  const visited = new Uint8Array(frame.width * frame.height)
  const stack: Cell[] = [{ x, y }]
  let count = 0
  while (stack.length) {
    const cell = stack.pop()!
    if (!frame.containsPixel(cell.x, cell.y)) continue
    const index = cell.y * frame.width + cell.x
    if (visited[index]) continue
    visited[index] = 1
    if (frame.getPixel(cell.x, cell.y) !== target) continue
    frame.setPixel(cell.x, cell.y, replacement)
    count++
    stack.push({ x: cell.x + 1, y: cell.y })
    stack.push({ x: cell.x - 1, y: cell.y })
    stack.push({ x: cell.x, y: cell.y + 1 })
    stack.push({ x: cell.x, y: cell.y - 1 })
  }
  return count
}

export async function decodePng(png: string): Promise<ImageData> {
  const image = new Image()
  image.src = png
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas 2D indisponible')
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(image, 0, 0)
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

function copyCellPixels(source: ImageData, target: Frame, sourceX: number, sourceY: number): void {
  for (let y = 0; y < target.height; y++) {
    for (let x = 0; x < target.width; x++) {
      const offset = ((sourceY + y) * source.width + sourceX + x) * 4
      const alpha = source.data[offset + 3] ?? 0
      if (!alpha) continue
      target.pixels[y * target.width + x] =
        (((alpha << 24) >>> 0) +
          ((source.data[offset + 2] ?? 0) << 16) +
          ((source.data[offset + 1] ?? 0) << 8) +
          (source.data[offset] ?? 0)) >>>
        0
    }
  }
}

function extractCellAt(
  source: ImageData,
  cellWidth: number,
  cellHeight: number,
  column: number,
  row: number,
): Frame {
  const cellsWide = Math.max(1, Math.floor(source.width / cellWidth))
  const cellsHigh = Math.max(1, Math.floor(source.height / cellHeight))
  const clampedColumn = Math.min(Math.max(column, 0), cellsWide - 1)
  const clampedRow = Math.min(Math.max(row, 0), cellsHigh - 1)
  const result = new Frame(cellWidth, cellHeight)
  copyCellPixels(source, result, clampedColumn * cellWidth, clampedRow * cellHeight)
  return result
}

/** Cellule d'un ImageData déjà décodé. */
export function extractCell(
  source: ImageData,
  cellWidth: number,
  cellHeight: number,
  anim: number,
  variant: number,
): Frame {
  return extractCellAt(source, cellWidth, cellHeight, anim, variant)
}
