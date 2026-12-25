import type { GameEffectAsset } from './api'
import {
  usageTileMeta,
  type AssetMapUsage,
  type AssetUsage,
  type CodefunTileMeta,
} from './codefunPng'
import type { FilterOp } from './imageFilters'

export type AssetMapType = 'ground' | 'decor'

export interface UsageEntry {
  image: CodefunTileMeta
  usage: AssetUsage
  map?: AssetMapUsage
  mapType?: AssetMapType
}

/** Lists the map placements declared by one usage. */
export function usageMapEntries(
  usage: AssetUsage,
): Array<{ type: AssetMapType; map: AssetMapUsage }> {
  const entries: Array<{ type: AssetMapType; map: AssetMapUsage }> = []
  if (usage.ground) entries.push({ type: 'ground', map: usage.ground })
  if (usage.decor) entries.push({ type: 'decor', map: usage.decor })
  return entries
}

/** Indexes every usage and map tile id by its global id. */
export function buildUsageIndex(images: Iterable<CodefunTileMeta>): Map<string, UsageEntry> {
  const index = new Map<string, UsageEntry>()
  for (const image of images) {
    for (const usage of image.usages ?? []) {
      for (const entry of usageMapEntries(usage)) {
        if (!index.has(entry.map.id)) {
          index.set(entry.map.id, {
            image,
            usage,
            map: entry.map,
            mapType: entry.type,
          })
        }
      }
      if (!index.has(usage.id)) index.set(usage.id, { image, usage })
    }
  }
  return index
}

/** Resolves a usage filter list into ordered operations. */
export function resolveUsageFilterOps(
  filters: AssetUsage['filters'],
  effects: GameEffectAsset[],
): FilterOp[] {
  const ops: FilterOp[] = []
  for (const filter of filters ?? []) {
    if ('preset' in filter) {
      const effect = effects.find((entry) => entry.kind === 'filter' && entry.id === filter.preset)
      if (effect?.ops?.length) ops.push(...effect.ops)
    } else {
      ops.push(filter)
    }
  }
  return ops
}

/** Ordered operations needed to render one usage. */
export function usageRenderOps(usage: AssetUsage, effects: GameEffectAsset[]): FilterOp[] {
  return resolveUsageFilterOps(usage.filters, effects)
}

/** Builds the runtime tile metadata of a usage. */
export function usageTile(entry: UsageEntry, effects: GameEffectAsset[]): CodefunTileMeta {
  if (!entry.map || !entry.mapType) {
    throw new Error(`Usage ${entry.usage.id} has no map placement`)
  }
  const meta = usageTileMeta(entry.image, entry.usage, entry.map, entry.mapType)
  const ops = usageRenderOps(entry.usage, effects)
  return ops.length ? { ...meta, renderOps: ops } : meta
}

/** Registers every usage of an image as a runtime tile. */
export function usageTileMetas(
  images: Iterable<CodefunTileMeta>,
  effects: GameEffectAsset[],
): Map<string, CodefunTileMeta> {
  const metas = new Map<string, CodefunTileMeta>()
  for (const [id, entry] of buildUsageIndex(images)) {
    if (!entry.map || !entry.mapType) continue
    metas.set(id, usageTile(entry, effects))
  }
  return metas
}
