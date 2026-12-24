import type { GameEffectAsset } from './api'
import {
  usageTileMeta,
  type AssetUsage,
  type CodefunTileMeta,
} from './codefunPng'
import type { FilterOp } from './imageFilters'

export interface UsageEntry {
  image: CodefunTileMeta
  usage: AssetUsage
}

/** Indexes every named usage by its global id. */
export function buildUsageIndex(images: Iterable<CodefunTileMeta>): Map<string, UsageEntry> {
  const index = new Map<string, UsageEntry>()
  for (const image of images) {
    for (const usage of image.usages ?? []) {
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
      ops.push(...filter.ops)
    }
  }
  return ops
}

/** Ordered operations needed to render one usage. */
export function usageRenderOps(usage: AssetUsage, effects: GameEffectAsset[]): FilterOp[] {
  const ops = resolveUsageFilterOps(usage.filters, effects)
  if (usage.dither && usage.dither !== 'truecolor') {
    ops.push({ type: 'dither', mode: usage.dither })
  }
  return ops
}

/** Builds the runtime tile metadata of a usage. */
export function usageTile(entry: UsageEntry, effects: GameEffectAsset[]): CodefunTileMeta {
  const meta = usageTileMeta(entry.image, entry.usage)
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
    metas.set(id, usageTile(entry, effects))
  }
  return metas
}
