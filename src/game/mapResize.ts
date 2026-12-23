import type { MapData, NamedTile } from './GameMap'

/** Which point of the old map stays aligned with the same point of the new map. */
export type MapResizeAnchor =
  | 'nw' | 'n' | 'ne'
  | 'w' | 'center' | 'e'
  | 'sw' | 's' | 'se'

export interface MapResizeResult {
  map: MapData
  dx: number
  dy: number
  keptCells: number
  removedCells: number
  removedAliases: number
  removedNamedTiles: number
}

const ANCHOR_AXES: Record<MapResizeAnchor, { x: 'w' | 'center' | 'e'; y: 's' | 'center' | 'n' }> = {
  nw: { x: 'w', y: 'n' },
  n: { x: 'center', y: 'n' },
  ne: { x: 'e', y: 'n' },
  w: { x: 'w', y: 'center' },
  center: { x: 'center', y: 'center' },
  e: { x: 'e', y: 'center' },
  sw: { x: 'w', y: 's' },
  s: { x: 'center', y: 's' },
  se: { x: 'e', y: 's' },
}

function clampSide(value: number): number {
  return Math.max(1, Math.min(256, Math.trunc(Number(value)) || 1))
}

function axisOffset(oldSize: number, newSize: number, anchor: 'start' | 'center' | 'end'): number {
  if (anchor === 'start') return 0
  if (anchor === 'end') return newSize - oldSize
  return Math.floor((newSize - oldSize) / 2)
}

function shiftAliases(
  aliases: Record<string, string>,
  dx: number,
  dy: number,
  width: number,
  height: number,
): { values: Record<string, string>; removed: number } {
  const values: Record<string, string> = {}
  let removed = 0
  for (const [key, value] of Object.entries(aliases)) {
    const match = /^(\d+),(\d+)$/.exec(key)
    if (!match) {
      removed += 1
      continue
    }
    const x = Number(match[1]) + dx
    const y = Number(match[2]) + dy
    if (x < 0 || y < 0 || x >= width || y >= height) {
      removed += 1
      continue
    }
    values[`${x},${y}`] = value
  }
  return { values, removed }
}

/**
 * Returns a resized copy of a map. Coordinates use the game's south-west
 * origin: `anchor: 'sw'` keeps existing x/y coordinates unchanged.
 */
export function resizeMapData(
  map: MapData,
  requestedWidth: number,
  requestedHeight: number,
  anchor: MapResizeAnchor = 'sw',
): MapResizeResult {
  const width = clampSide(requestedWidth)
  const height = clampSide(requestedHeight)
  const axes = ANCHOR_AXES[anchor] ?? ANCHOR_AXES.sw
  const dx = axisOffset(map.size.x, width, axes.x === 'w' ? 'start' : axes.x === 'e' ? 'end' : 'center')
  const dy = axisOffset(map.size.y, height, axes.y === 's' ? 'start' : axes.y === 'n' ? 'end' : 'center')

  const cells: MapData['cells'] = {}
  let keptCells = 0
  let removedCells = 0
  for (const [key, cell] of Object.entries(map.cells ?? {})) {
    const match = /^(\d+),(\d+),(-?\d+)$/.exec(key)
    if (!match) {
      removedCells += 1
      continue
    }
    const x = Number(match[1]) + dx
    const y = Number(match[2]) + dy
    if (x < 0 || y < 0 || x >= width || y >= height) {
      removedCells += 1
      continue
    }
    cells[`${x},${y},${match[3]}`] = cell
    keptCells += 1
  }

  let removedAliases = 0
  const tileAliases = map.tile_aliases
    ? shiftAliases(map.tile_aliases, dx, dy, width, height)
    : null
  removedAliases = tileAliases?.removed ?? 0

  let removedNamedTiles = 0
  const namedTiles: Record<string, NamedTile> = {}
  for (const [name, tile] of Object.entries(map.namedTiles ?? {})) {
    const x = tile.x + dx
    const y = tile.y + dy
    if (x < 0 || y < 0 || x >= width || y >= height) {
      removedNamedTiles += 1
      continue
    }
    namedTiles[name] = { ...tile, x, y }
  }

  const resized: MapData = {
    ...map,
    size: { x: width, y: height },
    spawn: {
      x: Math.max(0, Math.min(width - 1, map.spawn.x + dx)),
      y: Math.max(0, Math.min(height - 1, map.spawn.y + dy)),
      floor: map.spawn.floor,
    },
    cells,
    ...(tileAliases && Object.keys(tileAliases.values).length
      ? { tile_aliases: tileAliases.values }
      : { tile_aliases: undefined }),
    ...(Object.keys(namedTiles).length ? { namedTiles } : { namedTiles: undefined }),
  }
  if (!resized.tile_aliases) delete resized.tile_aliases
  if (!resized.namedTiles) delete resized.namedTiles

  return {
    map: resized,
    dx,
    dy,
    keptCells,
    removedCells,
    removedAliases,
    removedNamedTiles,
  }
}
