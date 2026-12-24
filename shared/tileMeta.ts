import { isValidId } from './ids.mjs'

/** Version of the stored tile metadata schema. Bump it on breaking changes. */
const TILE_FORMAT_VERSION = 2

export const TILE_FORMAT = `codefun-tile@${TILE_FORMAT_VERSION}`
export const ASSET_CATALOG_FORMAT = `codefun-assets-catalog@${TILE_FORMAT_VERSION}`

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function isImageColors(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.background === 'string' &&
    /^#[0-9a-fA-F]{6}$/.test(value.background) &&
    typeof value.border === 'string' &&
    /^#[0-9a-fA-F]{6}$/.test(value.border)
  )
}

function isCollisionBox(value: unknown): boolean {
  if (!isRecord(value)) return false
  return (
    (Number.isFinite(value.x) &&
      Number.isFinite(value.y) &&
      Number.isFinite(value.w) &&
      Number.isFinite(value.h)) ||
    (Number.isFinite(value.x1) &&
      Number.isFinite(value.y1) &&
      Number.isFinite(value.x2) &&
      Number.isFinite(value.y2))
  )
}

export function isCollision(value: unknown): boolean {
  return (
    value === false ||
    isCollisionBox(value) ||
    (Array.isArray(value) && value.length > 0 && value.every(isCollisionBox))
  )
}

export function isFilterOp(value: unknown): boolean {
  if (!isRecord(value)) return false
  switch (value.type) {
    case 'adjust':
      return (
        typeof value.hue === 'number' &&
        Number.isFinite(value.hue) &&
        typeof value.saturation === 'number' &&
        Number.isFinite(value.saturation) &&
        typeof value.contrast === 'number' &&
        Number.isFinite(value.contrast) &&
        typeof value.luminance === 'number' &&
        Number.isFinite(value.luminance)
      )
    case 'colorize':
      return (
        typeof value.hue === 'number' &&
        Number.isFinite(value.hue) &&
        typeof value.saturation === 'number' &&
        Number.isFinite(value.saturation) &&
        typeof value.mix === 'number' &&
        Number.isFinite(value.mix)
      )
    case 'replace_color':
      return (
        Array.isArray(value.mappings) &&
        value.mappings.length > 0 &&
        value.mappings.every(
          (mapping) =>
            isRecord(mapping) &&
            typeof mapping.from === 'string' &&
            /^#[0-9a-fA-F]{6}$/.test(mapping.from) &&
            typeof mapping.to === 'string' &&
            /^#[0-9a-fA-F]{6}$/.test(mapping.to),
        )
      )
    case 'pixelate':
      return (
        typeof value.size === 'number' &&
        Number.isInteger(value.size) &&
        value.size >= 1 &&
        value.size <= 64
      )
    case 'rotate':
      return (
        typeof value.angle === 'number' &&
        Number.isFinite(value.angle) &&
        Math.abs(value.angle) <= 360 &&
        Math.round(value.angle / 90) * 90 === value.angle &&
        (value.flip === null ||
          value.flip === 'x' ||
          value.flip === 'y' ||
          value.flip === 'xy')
      )
    case 'dither':
      return (
        value.mode === 'bayer2' ||
        value.mode === 'bayer3' ||
        value.mode === 'bayer4' ||
        value.mode === 'nearest'
      )
    default:
      return false
  }
}

function isTileCenter(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.x === 'number' &&
    Number.isFinite(value.x) &&
    typeof value.y === 'number' &&
    Number.isFinite(value.y)
  )
}

function isMapUsage(value: unknown): boolean {
  if (!isRecord(value) || !isValidId(value.id)) return false
  if (
    value.orientation !== undefined &&
    value.orientation !== 'horizontal' &&
    value.orientation !== 'vertical'
  ) {
    return false
  }
  if (value.tileCenter !== undefined && !isTileCenter(value.tileCenter)) return false
  if (value.collision !== undefined && !isCollision(value.collision)) return false
  if (
    value.variantCollisions !== undefined &&
    (!Array.isArray(value.variantCollisions) ||
      !value.variantCollisions.length ||
      !value.variantCollisions.every(isCollision))
  ) {
    return false
  }
  if (
    value.walkSound !== undefined &&
    (typeof value.walkSound !== 'string' || !value.walkSound.trim())
  ) {
    return false
  }
  if (
    value.walkCost !== undefined &&
    (typeof value.walkCost !== 'number' || value.walkCost < 1 || value.walkCost > 1000)
  ) {
    return false
  }
  return true
}

function isAssetUsage(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (!isValidId(value.id) || typeof value.name !== 'string' || !value.name.trim()) {
    return false
  }
  const hasGround = value.ground !== undefined
  const hasDecor = value.decor !== undefined
  if (value.ground !== undefined && !isMapUsage(value.ground)) return false
  if (value.decor !== undefined && !isMapUsage(value.decor)) return false
  if (value.item !== undefined && typeof value.item !== 'boolean') return false
  const hasItem = value.item === true
  if (!hasGround && !hasDecor && !hasItem) return false
  if (hasItem && !isValidId(value.itemId)) return false
  if (value.itemId !== undefined && !isValidId(value.itemId)) return false
  if (value.filters !== undefined) {
    if (!Array.isArray(value.filters)) return false
    for (const filter of value.filters) {
      if (!isRecord(filter)) return false
      if (typeof filter.preset === 'string') {
        if (!isValidId(filter.preset)) return false
      } else if (!isFilterOp(filter)) {
        return false
      }
    }
  }
  if (value.category !== undefined && typeof value.category !== 'string') return false
  if (
    value.tags !== undefined &&
    (!Array.isArray(value.tags) || !value.tags.every((tag) => typeof tag === 'string'))
  ) {
    return false
  }
  if (value.role !== undefined && typeof value.role !== 'string') return false
  if (value.autotile !== undefined && typeof value.autotile !== 'string') return false
  if (value.layer !== undefined && typeof value.layer !== 'string') return false
  if (value.impassable !== undefined && typeof value.impassable !== 'boolean') return false
  if (value.digInto !== undefined && typeof value.digInto !== 'string') return false
  return true
}

/** Validates a tile metadata document read from disk or from the catalog. */
export function isTileMeta(meta: unknown, id: string): boolean {
  if (!isRecord(meta)) return false
  const usages = Array.isArray(meta.usages) ? meta.usages : []
  const usageIds = new Set<string>()
  const mapIds = new Set<string>()
  for (const usage of usages) {
    if (!isAssetUsage(usage)) return false
    const record = usage as Record<string, unknown>
    if (usageIds.has(record.id as string)) return false
    usageIds.add(record.id as string)
    for (const map of [record.ground, record.decor]) {
      if (!isRecord(map)) continue
      const mapId = map.id as string
      if (mapIds.has(mapId)) return false
      mapIds.add(mapId)
    }
  }
  return (
    meta.format === TILE_FORMAT &&
    meta.id === id &&
    typeof meta.name === 'string' &&
    typeof meta.w === 'number' &&
    typeof meta.h === 'number' &&
    typeof meta.anim === 'number' &&
    typeof meta.variants === 'number' &&
    (meta.collision === undefined || isCollision(meta.collision)) &&
    (meta.variantCollisions === undefined ||
      (Array.isArray(meta.variantCollisions) &&
        meta.variantCollisions.length > 0 &&
        meta.variantCollisions.length <= (meta.variants as number) &&
        meta.variantCollisions.every(isCollision))) &&
    (meta.orientation === undefined ||
      meta.orientation === 'horizontal' ||
      meta.orientation === 'vertical') &&
    (meta.colors === undefined || isImageColors(meta.colors)) &&
    (meta.usages === undefined || Array.isArray(meta.usages))
  )
}
