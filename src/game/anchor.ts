import {
  DEFAULT_CHAR_EXCLUSION_ZONE,
  DEFAULT_CHAR_TILE_MIDDLE,
  DEFAULT_TILE_MIDDLE_VERTICAL,
  TILE,
} from '@/AppConsts'
import type { CollisionBox } from './codefunPng'

/** How an asset is projected in the fake-3D game. */
export type Orientation = 'horizontal' | 'vertical'

/** Image point, in frame pixels from the bottom-left, aligned with the tile centre. */
export interface TileCenter {
  x: number
  y: number
}

/** Derived placement offset in tile pixels. `z` is reserved for future lifting. */
export interface AssetAnchor {
  x: number
  y: number
  z: number
}

export interface AnchorSource {
  orientation?: Orientation
  tileCenter?: TileCenter | null
  kind?: string
  role?: string
}

/** Resolve the orientation, with explicit metadata first and sensible defaults after. */
export function resolveOrientation(source: AnchorSource): Orientation {
  if (source.orientation === 'horizontal' || source.orientation === 'vertical') {
    return source.orientation
  }
  if (source.kind === 'ground' || source.role === 'roof' || source.role === 'effect') {
    return 'horizontal'
  }
  return 'vertical'
}

function finitePoint(value: unknown): value is TileCenter {
  if (!value || typeof value !== 'object') return false
  const point = value as Partial<TileCenter>
  return typeof point.x === 'number' && Number.isFinite(point.x)
    && typeof point.y === 'number' && Number.isFinite(point.y)
}

/**
 * Resolve the image point that must land on the tile centre.
 */
export function resolveTileCenter(source: AnchorSource): TileCenter {
  if (finitePoint(source.tileCenter)) {
    return { x: source.tileCenter.x, y: source.tileCenter.y }
  }
  const orientation = resolveOrientation(source)
  const y =
    orientation === 'vertical'
      ? DEFAULT_TILE_MIDDLE_VERTICAL
      : TILE / 2
  return { x: TILE / 2, y }
}

/**
 * Precomputed placement offset for an asset, relative to the cell origin.
 * The image point `tileCenter` is placed at the centre of the tile.
 */
export function resolveAnchor(source: AnchorSource): AssetAnchor {
  const center = resolveTileCenter(source)
  return {
    x: TILE / 2 - center.x,
    y: TILE / 2 - center.y,
    z: 0,
  }
}

/** Placement of a character skin frame, vertical and centred by default. */
export function resolveCharacterAnchor(
  frameWidth: number,
  tileCenter?: TileCenter | null,
): AssetAnchor {
  return resolveAnchor({
    orientation: 'vertical',
    tileCenter: tileCenter ?? {
      x: frameWidth / 2,
      y: DEFAULT_CHAR_TILE_MIDDLE,
    },
  })
}

/**
 * Convert an image-space exclusion box (origin bottom-left) to tile-local
 * coordinates relative to the cell origin. The horizontal anchor follows the
 * sprite, but the vertical anchor only offsets the billboard depth: using it
 * here would move the ground footprint into the cell above the character.
 */
export function exclusionToTile(
  exclusion: CollisionBox,
  anchor: AssetAnchor,
): CollisionBox {
  return {
    x: anchor.x + exclusion.x,
    y: exclusion.y,
    w: exclusion.w,
    h: exclusion.h,
  }
}

/** Derived exclusion of the default character skin, relative to its cell. */
export function defaultCharacterFootprint(): CollisionBox {
  return exclusionToTile(
    DEFAULT_CHAR_EXCLUSION_ZONE,
    resolveCharacterAnchor(TILE),
  )
}
