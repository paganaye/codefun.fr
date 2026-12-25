import { DEBUG, TILE } from './AppConsts'
import { TILE_FORMAT } from '../shared/tileMeta'
import type { DitherMode } from './bitmap/quantize'
import type { Orientation, TileCenter } from './game/anchor'
import {
  deleteGameAsset as deleteGameAssetApi,
  loadGameAssetCatalog,
  saveGameAsset as saveGameAssetApi,
} from './game/api'
import { buildUsageIndex, type UsageEntry } from './game/assetUsages'
import type {
  AssetMapUsage,
  AssetUsage,
  CodefunTileMeta,
  Collision,
} from './game/codefunPng'
import type { GameAsset, GameAssetKind } from './game/GameMap'

export interface CreateImageInput {
  /** Proposed id for a new image, reused for the first usage when possible. */
  id?: string
  name: string
  png: string
  kind: GameAssetKind
  collision?: Collision
  variantCollisions?: Collision[]
  width?: number
  height?: number
  variants?: number
  layer?: string
  role?: string
  autotile?: string
  tags?: string[]
  category?: string
  custom?: Record<string, unknown>
  mapUsage?: boolean
  usages?: AssetUsage[]
  orientation?: Orientation
  tileCenter?: TileCenter | null
  walkSound?: string
  walkCost?: number
  fps?: number
  loop?: boolean
  dither?: DitherMode
}

export interface UpdateImageInput {
  name?: string
  png?: string
  collision?: Collision
  variantCollisions?: Collision[]
  width?: number
  height?: number
  variants?: number
  kind?: GameAssetKind
  layer?: string
  role?: string
  autotile?: string
  tags?: string[]
  category?: string
  custom?: Record<string, unknown>
  mapUsage?: boolean
  usages?: AssetUsage[]
  orientation?: Orientation
  tileCenter?: TileCenter | null
  walkSound?: string
  walkCost?: number
  fps?: number
  loop?: boolean
  dither?: DitherMode
}

export interface ImageSaveResult {
  asset: GameAsset
  meta: CodefunTileMeta
}

export interface CreateImageOptions {
  /** Ids already used outside the catalog, such as loaded runtime tiles. */
  reservedIds?: Iterable<string>
}

export interface UpdateImageOptions {
  /** Name to use when the caller does not provide one. */
  fallbackName?: string
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read blob'))
    reader.readAsDataURL(blob)
  })
}

/**
 * Image asset catalog and persistence. The IDE and the game runtime both use
 * this store; runtime reactions stay in their own consumers.
 */
export class AssetManager {
  private catalog: CodefunTileMeta[] = []
  private usageIndexMap = new Map<string, UsageEntry>()
  private catalogComplete = false

  constructor(readonly gameId: string) {}

  get images(): readonly CodefunTileMeta[] {
    return this.catalog
  }

  get usageIndex(): ReadonlyMap<string, UsageEntry> {
    return this.usageIndexMap
  }

  get complete(): boolean {
    return this.catalogComplete
  }

  setCatalog(images: CodefunTileMeta[], complete: boolean): void {
    this.catalog = images
    this.usageIndexMap = buildUsageIndex(images)
    this.catalogComplete = complete
  }

  /** Loads image metadata only; pixels stay on demand. */
  async load(): Promise<boolean> {
    if (this.catalogComplete) return false
    const full = await loadGameAssetCatalog(this.gameId)
    if (!full) return false
    this.setCatalog(full, true)
    return true
  }

  image(id: string): CodefunTileMeta | undefined {
    return this.catalog.find((meta) => meta.id === id)
  }

  usageEntry(id: string): UsageEntry | undefined {
    return this.usageIndexMap.get(id)
  }

  /** Image that declares a usage, or null for an unknown id. */
  imageIdForUsage(usageId: string): string | null {
    const entry = this.usageIndexMap.get(usageId)
    if (entry) return entry.image.id
    if (this.catalog.some((meta) => meta.id === usageId)) return usageId
    return null
  }

  /** True when an id is already used by an image or any of its usages. */
  assetIdTaken(id: string): boolean {
    if (this.usageIndexMap.has(id)) return true
    return this.catalog.some((meta) =>
      meta.id === id || (meta.usages ?? []).some((usage) =>
        usage.id === id || usage.ground?.id === id || usage.decor?.id === id))
  }

  /** Free image id for a new asset, never colliding with an image or usage. */
  nextImageId(kind: string): string {
    const taken = new Set<string>()
    for (const meta of this.catalog) {
      taken.add(meta.id)
      for (const usage of meta.usages ?? []) {
        taken.add(usage.id)
        if (usage.ground) taken.add(usage.ground.id)
        if (usage.decor) taken.add(usage.decor.id)
      }
    }
    let index = 1
    while (taken.has(`${kind}_${index}`)) index += 1
    return `${kind}_${index}`
  }

  /** All image ids touched by the given usage ids. */
  imageIdsForUsages(ids: Iterable<string>): string[] {
    const images = new Set<string>()
    for (const id of ids) {
      const imageId = this.imageIdForUsage(id)
      if (imageId) images.add(imageId)
    }
    return [...images]
  }

  async saveImage(meta: CodefunTileMeta, png: string | Blob): Promise<GameAsset | null> {
    const payload = typeof png === 'string' ? png : await blobToDataUrl(png)
    const saved = await saveGameAssetApi(this.gameId, meta, payload)
    if (!saved) return null
    const colors = saved.colors ?? meta.colors
    this.upsertCatalogMeta(colors ? { ...meta, colors } : meta)
    this.usageIndexMap = buildUsageIndex(this.catalog)
    return saved
  }

  async deleteImage(assetId: string): Promise<boolean> {
    const deleted = await deleteGameAssetApi(this.gameId, assetId)
    if (!deleted) return false
    this.catalog = this.catalog.filter((meta) => meta.id !== assetId)
    this.usageIndexMap = buildUsageIndex(this.catalog)
    return true
  }

  async create(input: CreateImageInput, options: CreateImageOptions = {}): Promise<ImageSaveResult | null> {
    const reserved = new Set(options.reservedIds ?? [])
    const requestedId = input.id?.trim()
    const id = requestedId && !this.assetIdTaken(requestedId) && !reserved.has(requestedId)
      ? requestedId
      : this.nextImageId(input.kind)
    const width = input.width ?? TILE
    const height = input.height ?? TILE
    const fallbackType = input.kind === 'ground' ? 'ground' as const : 'decor' as const
    const fallbackMap: AssetMapUsage = {
      id,
      ...(input.orientation ? { orientation: input.orientation } : {}),
      ...(input.tileCenter ? { tileCenter: input.tileCenter } : {}),
      collision: fallbackType === 'ground' ? false : input.collision ?? false,
      ...(input.variantCollisions?.length
        ? { variantCollisions: input.variantCollisions }
        : {}),
      ...(input.walkSound ? { walkSound: input.walkSound } : {}),
      ...(input.walkCost !== undefined ? { walkCost: input.walkCost } : {}),
    }
    const fallbackUsage: AssetUsage = {
      id,
      name: input.name.trim().slice(0, 40) || id,
      ...(fallbackType === 'ground' ? { ground: fallbackMap } : { decor: fallbackMap }),
      ...(input.layer ? { layer: input.layer } : {}),
      ...(input.role ? { role: input.role } : {}),
      ...(input.autotile ? { autotile: input.autotile } : {}),
      ...(input.tags?.length ? { tags: input.tags } : {}),
      ...(input.category ? { category: input.category } : {}),
    }
    const sourceUsages: AssetUsage[] = input.usages?.length
      ? structuredClone(input.usages)
      : [fallbackUsage]
    const firstUsage = sourceUsages[0]
    if (firstUsage) {
      const previousId = firstUsage.id
      firstUsage.id = id
      if (firstUsage.ground && firstUsage.ground.id === previousId) firstUsage.ground.id = id
      if (firstUsage.decor && firstUsage.decor.id === previousId) firstUsage.decor.id = id
    }
    const meta: CodefunTileMeta = {
      format: TILE_FORMAT,
      id,
      name: input.name.trim().slice(0, 40) || id,
      usages: sourceUsages,
      ...(input.custom && Object.keys(input.custom).length ? { custom: input.custom } : {}),
      footprint: [Math.ceil(width / TILE), Math.ceil(height / TILE)],
      w: width,
      h: height,
      anim: 1,
      variants: input.variants ?? 1,
      ...(input.fps ? { fps: input.fps } : {}),
      ...(input.loop !== undefined ? { loop: input.loop } : {}),
    }
    if (DEBUG.ASSETS) {
      console.log('[debug][assets] createGameAsset', { id, meta })
    }
    const saved = await this.saveImage(meta, input.png)
    if (!saved) return null
    return { asset: saved, meta: this.image(id) ?? meta }
  }

  async update(
    id: string,
    input: UpdateImageInput,
    options: UpdateImageOptions = {},
  ): Promise<ImageSaveResult | null> {
    const meta = this.image(id)
    if (!meta) return null
    const nextW = input.width ?? meta.w
    const nextH = input.height ?? meta.h
    const usages = input.usages?.length
      ? structuredClone(input.usages)
      : meta.usages
    if (DEBUG.ASSETS) {
      console.log('[debug][assets] updateGameAsset', { id, input })
    }
    const nextMeta: CodefunTileMeta = {
      ...meta,
      w: nextW,
      h: nextH,
      footprint: [Math.ceil(nextW / TILE), Math.ceil(nextH / TILE)],
      name: (input.name ?? options.fallbackName ?? meta.name).trim().slice(0, 40) || id,
      ...(input.variants ? { variants: input.variants } : {}),
      ...(input.custom !== undefined
        ? { custom: input.custom && Object.keys(input.custom).length ? input.custom : undefined }
        : {}),
      usages,
      ...(input.fps !== undefined ? { fps: input.fps } : {}),
      ...(input.loop !== undefined ? { loop: input.loop } : {}),
    }
    const saved = await this.saveImage(nextMeta, input.png ?? new Blob())
    if (!saved) return null
    return { asset: saved, meta: this.image(id) ?? nextMeta }
  }

  private upsertCatalogMeta(meta: CodefunTileMeta): void {
    const index = this.catalog.findIndex((entry) => entry.id === meta.id)
    if (index >= 0) this.catalog[index] = meta
    else this.catalog.push(meta)
  }
}
