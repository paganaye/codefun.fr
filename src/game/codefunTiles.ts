import type { DitherMode } from '@/bitmap/quantize'
import { normalizeTileMeta, tileBlocks, type Collision, type CodefunTileMeta, type MapUsage } from './codefunPng'
import { resolveAnchor, resolveOrientation, type AssetAnchor, type Orientation, type TileCenter } from './anchor'
import type { ImageColors } from './imageColors'

export interface TileFrame {
  x: number
  y: number
  w: number
  h: number
}

/** Tuile du format Codefun, chargée depuis les assets du jeu. */
export interface CodefunTile {
  meta: CodefunTileMeta
  /** Image source complète (variantes empilées verticalement). */
  image: ImageBitmap
  /** Une frame par variante, à la colonne 0. */
  frames: TileFrame[]
  /** Frames complètes : `frames[variant * anim + frame]`. */
  cells: TileFrame[]
  solid: boolean
  kind: 'ground' | 'decor'
  orientation: Orientation
  /** Placement offset precomputed once for the asset. */
  anchor: AssetAnchor
  /** Original PNG bytes, kept for saving metadata without re-encoding. */
  blob: Blob
  /** Optional hand-drawn shadow, read from `<id>.shadow.png`. */
  shadowImage?: ImageBitmap
}

export interface CodefunTiles {
  tiles: Map<string, CodefunTile>
  has(id: string): boolean
  get(id: string): CodefunTile | undefined
  groundIds: string[]
  decorIds: string[]
}

function isTileMeta(value: unknown): value is CodefunTileMeta {
  if (!value || typeof value !== 'object') return false
  const meta = value as Partial<CodefunTileMeta>
  return (
    meta.format === 'codefun-tile@1' &&
    typeof meta.id === 'string' &&
    typeof meta.name === 'string' &&
    typeof meta.w === 'number' &&
    typeof meta.h === 'number' &&
    typeof meta.anim === 'number' &&
    typeof meta.variants === 'number'
  )
}

function frame(col: number, row: number, w: number, h: number): TileFrame {
  return { x: col * w, y: row * h, w, h }
}

export async function loadCodefunTile(
  baseUrl: string,
  id: string,
  resolveUrl: (url: string) => string = (url) => url,
): Promise<CodefunTile> {
  const name = encodeURIComponent(id)
  const url = resolveUrl(`${baseUrl}/tiles/${name}.png`)
  const metaUrl = resolveUrl(`${baseUrl}/tiles/${name}.json`)
  const [response, metaResponse] = await Promise.all([
    fetch(url, { cache: 'no-store' }),
    fetch(metaUrl, { cache: 'no-store' }),
  ])
  if (!response.ok) throw new Error(`${response.status} ${url}`)
  if (!metaResponse.ok) throw new Error(`${metaResponse.status} ${metaUrl}`)
  const metadata: unknown = await metaResponse.json()
  const meta = normalizeTileMeta(metadata)
  if (!isTileMeta(meta) || meta.id !== id) {
    throw new Error(`Métadonnées Codefun invalides pour ${id}`)
  }
  const blob = await response.blob()
  const image = await createImageBitmap(blob)
  let shadowImage: ImageBitmap | undefined
  if (meta.hasShadow === true) {
    const shadowUrl = resolveUrl(`${baseUrl}/tiles/${name}.shadow.png`)
    const shadowResponse = await fetch(shadowUrl, { cache: 'no-store' }).catch(() => null)
    if (shadowResponse?.ok) {
      try {
        shadowImage = await createImageBitmap(await shadowResponse.blob())
      } catch {
        // Unreadable shadow file: the asset simply casts no shadow.
      }
    }
  }

  const cells: TileFrame[] = []
  const frames: TileFrame[] = []
  for (let variant = 0; variant < meta.variants; variant++) {
    frames.push(frame(0, variant, meta.w, meta.h))
    for (let index = 0; index < meta.anim; index++) {
      cells.push(frame(index, variant, meta.w, meta.h))
    }
  }

  return {
    meta,
    image,
    frames,
    cells,
    solid: tileBlocks(meta),
    kind: meta.kind === 'ground' ? 'ground' : 'decor',
    orientation: resolveOrientation(meta),
    anchor: resolveAnchor(meta),
    blob,
    shadowImage,
  }
}

/** Charge les tuiles d'un jeu, une seule fois par identifiant. */
export async function loadCodefunTiles(
  baseUrl: string,
  grounds: Iterable<string>,
  decors: Iterable<string>,
  resolveUrl: (url: string) => string = (url) => url,
): Promise<CodefunTiles> {
  const ids = [...new Set([...grounds, ...decors])]
  const loaded = (await Promise.all(
    ids.map((id) => loadCodefunTile(baseUrl, id, resolveUrl).catch(() => null)),
  )).filter(
    (tile): tile is CodefunTile => tile !== null,
  )
  const tiles = new Map(loaded.map((tile) => [tile.meta.id, tile] as const))
  return {
    tiles,
    has: (id) => tiles.has(id),
    get: (id) => tiles.get(id),
    groundIds: [...grounds].filter((id) => tiles.has(id)),
    decorIds: [...decors].filter((id) => tiles.has(id)),
  }
}

/** Complete tile metadata, without its pixels loaded. */
export interface GameTileInfo {
  id: string
  name: string
  kind: 'ground' | 'decor'
  w: number
  h: number
  anim: number
  variants: number
  fps?: number
  loop?: boolean
  dither?: DitherMode
  solid: boolean
  collision: Collision
  variantCollisions?: Collision[]
  tileCenter?: TileCenter
  anchorVector: AssetAnchor
  orientation: Orientation
  layer?: string
  autotile?: string
  role?: string
  tags?: string[]
  category?: string
  custom?: Record<string, unknown>
  mapUsage?: boolean
  mapUsages?: MapUsage[]
  walkSound?: string
  walkCost?: number
  shadow?: { asset: string; w?: number; h?: number }
  shoreFoam?: string
  colors?: ImageColors
  url: string
}

/** Builds a catalog entry from metadata only. */
export function gameTileInfoFromMeta(meta: CodefunTileMeta, url: string): GameTileInfo {
  return {
    id: meta.id,
    name: meta.name,
    kind: meta.kind === 'ground' ? 'ground' : 'decor',
    w: meta.w,
    h: meta.h,
    anim: Math.max(1, meta.anim),
    variants: Math.max(1, meta.variants),
    fps: meta.fps,
    loop: meta.loop,
    dither: meta.dither,
    solid: tileBlocks(meta),
    collision: meta.collision,
    variantCollisions: meta.variantCollisions,
    tileCenter: meta.tileCenter,
    anchorVector: resolveAnchor(meta),
    orientation: resolveOrientation(meta),
    layer: meta.layer,
    autotile: meta.autotile,
    role: meta.role,
    tags: meta.tags,
    category: meta.category,
    custom: meta.custom,
    mapUsage: meta.mapUsage,
    mapUsages: meta.mapUsages,
    walkSound: meta.walkSound,
    walkCost: meta.walkCost,
    shadow: meta.shadow,
    shoreFoam: meta.shoreFoam,
    colors: meta.colors,
    url,
  }
}

/** Choisit une frame animée pour un temps donné. */
export function frameAt(tile: CodefunTile, time: number, variant = 0): TileFrame {
  const anim = Math.max(1, tile.meta.anim)
  const variants = Math.max(1, tile.meta.variants)
  const row = Math.min(Math.max(variant, 0), variants - 1)
  if (anim === 1) return tile.cells[row] ?? tile.frames[row]!
  const fps = tile.meta.fps ?? 4
  const raw = Math.floor(time * fps)
  const index = tile.meta.loop === false ? Math.min(raw, anim - 1) : raw % anim
  return tile.cells[row * anim + index] ?? tile.frames[row]!
}

export function drawTileFrame(
  ctx: CanvasRenderingContext2D,
  tile: CodefunTile,
  frame: TileFrame,
  dx: number,
  dy: number,
  dw = frame.w,
  dh = frame.h,
): void {
  ctx.drawImage(tile.image, frame.x, frame.y, frame.w, frame.h, dx, dy, dw, dh)
}
