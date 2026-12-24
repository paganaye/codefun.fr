import {
  createCharset as createCharsetApi,
  createGame as createGameApi,
  createMap as createMapApi,
  createSave as createSaveApi,
  deleteCharset as deleteCharsetApi,
  deleteItem as deleteItemApi,
  deleteMap as deleteMapApi,
  deleteNpc as deleteNpcApi,
  loadMap,
  loadGame,
  loadGameAudio,
  loadEngineTranslations,
  loadGameAssets,
  loadGameAssetCatalog,
  loadGameEffects,
  deleteGameEffect,
  saveGameEffect,
  uploadGameAudio,
  gameAudioUrl,
  loadGameProgram,
  loadGames,
  loadGameVersions,
  loadGamePublication,
  publishGame,
  unpublishGame,
  loadItems,
  loadNpcs,
  loadSave,
  loadTranslations,
  loadUserGame,
  loadUserInstance,
  loadSaves,
  mapThumbnailUrl,
  patchInstance,
  patchSavePlayer,
  saveGame as saveGameApi,
  saveGameLibraries,
  saveGameScript,
  saveItem as saveItemApi,
  saveMap as saveGameMap,
  saveMapThumbnail,
  saveNpc as saveNpcApi,
  saveGameAsset,
  deleteGameAsset,
  saveGameAudio,
  saveUserGame,
  saveUserInstance,
  deleteGameAudio,
  writeSave,
  type CreateCharsetInput,
  type GameAudioAsset,
  type GameEffectAsset,
  type GameMapResponse,
  type GameMeta,
  type GameScriptProgram,
  type GameVersion,
  type GamePublication,
  type PublishGameResult,
  type InstanceData,
  type UserGameData,
  type SaveListItem,
  type SaveView,
} from './api'
import { GameMap, type MapData, type GameAsset, type TileOverride } from './GameMap'
import { MapDocument } from './mapDocument'
import type { ItemDef, ItemFile } from './items'
import type { Npc, NpcAppearance, NpcFile } from './npcs'
import { loadIconManifest } from './pipoya'
import {
  gameTileInfoFromMeta,
  loadCodefunTile,
  loadCodefunTiles,
  loadCodefunUsageTiles,
  type CodefunTile,
  type CodefunTiles,
  type GameTileInfo,
} from './codefunTiles'
import { tileBlocks, type AssetUsage, type CodefunTileMeta } from './codefunPng'
import { resolveAssetUrl, syncGameAssets, tileAssetPaths } from './assetCache'
import { withGameVersion } from './gameVersion'
import { traceBootPhase } from '@/boot'
import { authHeaders, loadMe, saveMe } from './identity'
import { loadOrCreatePlayerAppearance, savePlayerAppearance } from './playerAppearance'
import { loadCharSkinMeta, saveCharSkinMeta } from './charSkinMeta'
import { createCharLayerFile, invalidateCharSets, loadCharSets } from './chars'
import { loadItemIconAssets } from './itemIcons'
import type { InstanceMapPatch } from './instancePatch'
import {
  buildUsageIndex,
  usageMapEntries,
  usageRenderOps,
  usageTile,
  type UsageEntry,
} from './assetUsages'
import { applyFilterOpsToImageData } from './imageFilters'

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read blob'))
    reader.readAsDataURL(blob)
  })
}

export interface GameMapOption {
  id: string
  name: string
}

function gameAssetsFromMetas(metas: CodefunTileMeta[]): GameAsset[] {
  const assets: GameAsset[] = []
  for (const meta of metas) {
    for (const usage of meta.usages ?? []) {
      for (const mapEntry of usageMapEntries(usage)) {
        assets.push({
          id: mapEntry.map.id,
          imageId: meta.id,
          name: usage.name,
          tags: usage.tags,
          category: usage.category,
          colors: meta.colors,
          custom: meta.custom,
          kind: mapEntry.type,
          solid: tileBlocks({
            ...meta,
            collision: mapEntry.map.collision ?? false,
            variantCollisions: mapEntry.map.variantCollisions,
            variants: meta.variants,
          }),
          w: meta.w,
          h: meta.h,
          anim: meta.anim,
          variants: meta.variants,
        })
      }
    }
  }
  return assets
}

/** Expands server image summaries into one map asset per usage. */
function expandServerAssets(assets: GameAsset[]): GameAsset[] {
  const result: GameAsset[] = []
  for (const asset of assets) {
    if (!asset.usages?.length) {
      result.push(asset)
      continue
    }
    for (const usage of asset.usages) {
      for (const mapEntry of usageMapEntries(usage)) {
        result.push({
          ...asset,
          id: mapEntry.map.id,
          imageId: asset.id,
          name: usage.name,
          kind: mapEntry.type,
          tags: usage.tags,
          category: usage.category,
        })
      }
    }
  }
  return result
}

/** Stable object whose methods follow the GameData's current map document. */
function createCurrentMapProxy(getCurrent: () => GameMap): GameMap {
  return new Proxy({} as GameMap, {
    get(_target, property) {
      const current = getCurrent()
      const value = Reflect.get(current, property, current)
      return typeof value === 'function' ? value.bind(current) : value
    },
    set(_target, property, value) {
      return Reflect.set(getCurrent(), property, value, getCurrent())
    },
    has(_target, property) {
      return property in getCurrent()
    },
    getPrototypeOf() {
      return Object.getPrototypeOf(getCurrent())
    },
  })
}

/**
 * Session d'un jeu : manifeste, documents de carte et tuiles.
 * Le runtime utilise le document courant; l'éditeur utilise les mêmes documents.
 */
export class GameData {
  readonly manifest: GameMeta | null
  readonly canEdit: boolean
  readonly map: GameMap
  readonly tiles: CodefunTiles
  gameAssets: GameAsset[]
  /** Complete metadata catalog, independent from loaded pixels. */
  private assetCatalog: CodefunTileMeta[]
  /** Usage id to its image and usage definition. */
  private usageIndex = new Map<string, UsageEntry>()
  audio: GameAudioAsset[]
  effects: GameEffectAsset[]
  items: ItemDef[]
  npcs: Npc[] | null
  readonly icons: Record<string, string>
  readonly maps: GameMapOption[]
  private assetCatalogComplete = false
  private readonly assetRevisions = new Map<string, number>()
  private assetRevision = 0
  private repaired = 0
  private readonly mapDataCache = new Map<string, MapData>()
  private readonly mapDocuments = new Map<string, MapDocument>()
  private currentDocument: MapDocument
  private instanceCommitter: ((mapId: string, patch: InstanceMapPatch) => Promise<void>) | null = null
  private instanceTilesProvider: ((mapId: string) => Record<string, TileOverride>) | null = null

  private constructor(
    private readonly gameId: string,
    manifest: GameMeta | null,
    canEdit: boolean,
    map: GameMap,
    tiles: CodefunTiles,
    gameAssets: GameAsset[],
    audio: GameAudioAsset[],
    effects: GameEffectAsset[],
    items: ItemDef[],
    npcs: Npc[] | null,
    icons: Record<string, string>,
    maps: GameMapOption[],
  ) {
    this.manifest = manifest
    this.canEdit = canEdit
    this.tiles = tiles
    this.gameAssets = gameAssets
    this.assetCatalog = []
    this.audio = audio
    this.effects = effects
    this.items = items
    this.npcs = npcs
    this.icons = icons
    this.maps = maps
    const document = new MapDocument({
      map,
      tiles,
      getNpcType: (id) => this.npcs?.find((npc) => npc.id === id),
      save: (data) => this.saveMapData(data),
      commitInstance: (mapId, patch) => this.commitMapInstance(mapId, patch),
    })
    this.currentDocument = document
    this.mapDocuments.set(document.id, document)
    this.map = createCurrentMapProxy(() => this.currentDocument.map)
  }

  static async loadUserInstanceFor(gameId: string): Promise<InstanceData | null> {
    return loadUserInstance(gameId)
  }

  static async loadUserGameFor(gameId: string): Promise<UserGameData | null> {
    return loadUserGame(gameId)
  }

  static async loadTranslationsFor(
    gameId: string,
    language: string,
  ): Promise<Awaited<ReturnType<typeof loadTranslations>>> {
    return loadTranslations(gameId, language)
  }

  static async loadEngineTranslationsFor(
    language: string,
  ): Promise<Awaited<ReturnType<typeof loadEngineTranslations>>> {
    return loadEngineTranslations(language)
  }

  static async loadProgramFor(gameId: string): Promise<GameScriptProgram | null> {
    return loadGameProgram(gameId)
  }

  static async loadEffectsFor(gameId: string): Promise<GameEffectAsset[] | null> {
    return loadGameEffects(gameId)
  }

  static async patchInstanceFor(
    saveId: string,
    batchId: string,
    patch: Parameters<typeof patchInstance>[2],
    keepalive = false,
  ): Promise<Awaited<ReturnType<typeof patchInstance>>> {
    return patchInstance(saveId, batchId, patch, keepalive)
  }

  static async saveUserGameFor(
    gameId: string,
    input: Parameters<typeof saveUserGame>[1],
    keepalive = false,
  ): Promise<boolean> {
    return saveUserGame(gameId, input, keepalive)
  }

  static async saveUserInstanceFor(
    gameId: string,
    input: Parameters<typeof saveUserInstance>[1],
    keepalive = false,
  ): Promise<boolean> {
    return saveUserInstance(gameId, input, keepalive)
  }

  static async loadPlayerProfile(): Promise<Awaited<ReturnType<typeof loadMe>>> {
    return loadMe()
  }

  static async savePlayerProfile(
    input: Parameters<typeof saveMe>[0],
  ): Promise<Awaited<ReturnType<typeof saveMe>>> {
    return saveMe(input)
  }

  static async loadPlayerAppearance(): Promise<NpcAppearance> {
    return loadOrCreatePlayerAppearance()
  }

  static async createGameFor(input: { name: string; baseLibrary?: string }): Promise<GameMeta | null> {
    return createGameApi(input)
  }

  static async loadNpcsFor(gameId: string): Promise<NpcFile | null> {
    return loadNpcs(gameId)
  }


  static async loadGamesList(): Promise<GameMeta[]> {
    return loadGames()
  }

  static async loadGameVersionsFor(gameId: string): Promise<GameVersion[]> {
    return loadGameVersions(gameId)
  }

  static async publishGameFor(gameId: string, pegi: number): Promise<PublishGameResult | null> {
    return publishGame(gameId, pegi)
  }

  static async loadGamePublicationFor(gameId: string): Promise<GamePublication | null> {
    return loadGamePublication(gameId)
  }

  static async unpublishGameFor(gameId: string): Promise<GamePublication | null> {
    return unpublishGame(gameId)
  }







  static async loadSaveFor(saveId: string): Promise<SaveView | null> {
    return loadSave(saveId)
  }


  static async writeSaveFor(
    saveId: string,
    input: Parameters<typeof writeSave>[1],
    keepalive = false,
  ): Promise<boolean> {
    return writeSave(saveId, input, keepalive)
  }

  static async saveGameScriptFor(
    gameId: string,
    input: Parameters<typeof saveGameScript>[1],
  ): Promise<GameMeta | null> {
    return saveGameScript(gameId, input)
  }

  static async saveLibrariesFor(
    gameId: string,
    libraries: Array<{ name: string; as: string }>,
  ): Promise<GameMeta | null> {
    return saveGameLibraries(gameId, libraries)
  }

  static async createSaveFor(gameId: string): Promise<SaveView | null> {
    return createSaveApi(gameId)
  }

  static async loadSavesList(): Promise<SaveListItem[]> {
    return loadSaves()
  }

  static async createCharsetFor(
    gameId: string,
    input: CreateCharsetInput,
  ): Promise<{ id: string; name: string; frameWidth: number; frameHeight: number } | null> {
    return createCharsetApi(gameId, input)
  }

  static async deleteCharsetFor(gameId: string, charsetId: string): Promise<boolean> {
    return deleteCharsetApi(gameId, charsetId)
  }

  static async load(
    gameId: string,
    fallbackMap: MapData,
    strict = false,
  ): Promise<GameData> {
    const remote = await traceBootPhase('Fetching game data', loadGame(gameId))
    if (!remote && strict) {
      throw new Error('Server unavailable. Reload the page.')
    }
    const map = new GameMap(remote?.map ?? fallbackMap)
    const { grounds, decors } = map.collectTileIds()
    const tileIds = [...new Set([...grounds, ...decors])]
    const [liveAudio, liveEffects, liveItems, icons, images] = await Promise.all([
      traceBootPhase('Loading audio', loadGameAudio(map.data.game).catch(() => null)),
      traceBootPhase('Loading effects', loadGameEffects(map.data.game).catch(() => null)),
      traceBootPhase('Loading items', loadItems(map.data.game).catch(() => null)),
      traceBootPhase('Loading icon manifest', loadIconManifest(map.data.game).catch(() => ({}))),
      traceBootPhase('Loading image catalog', loadGameAssetCatalog(map.data.game)),
    ])
    const audio = liveAudio ?? []
    const effects = liveEffects ?? []
    const items = liveItems?.items ?? []
    const assetCatalog = images ?? []
    const usageIndex = buildUsageIndex(assetCatalog)
    const imageIds = [...new Set(tileIds
      .map((id) => usageIndex.get(id)?.image.id)
      .filter((id): id is string => Boolean(id)))]
    await traceBootPhase(
      'Syncing asset files',
      syncGameAssets(map.data.game, tileAssetPaths(imageIds)).catch(() => undefined),
    )

    // Au démarrage, on ne charge que les tuiles réellement utilisées par la
    // carte. La palette complète de l'IDE est chargée à son ouverture.
    const tiles = await traceBootPhase(
      'Loading map tiles',
      loadCodefunUsageTiles(
        GameData.assetDir(gameId),
        assetCatalog,
        tileIds,
        effects,
        resolveAssetUrl,
      ),
    )
    const gameAssets = gameAssetsFromMetas([...tiles.tiles.values()].map((tile) => tile.meta))
    map.setGameAssets(gameAssets)
    const missing = [...grounds, ...decors].filter((id) => !tiles.has(id))
    if (missing.length) {
      throw new Error(`Missing map tiles: ${missing.join(', ')}. Check the asset metadata catalog.`)
    }
    const repaired = map.setTileMetas(
      new Map([...tiles.tiles].map(([id, tile]) => [id, tile.meta])),
    )
    const maps = remote?.game.maps?.map((map) => ({
      id: map.id,
      name: map.name,
    })) ?? [{ id: map.data.id, name: map.data.name }]
    const session = new GameData(
      gameId,
      remote?.game ?? null,
      remote?.canEdit ?? false,
      map,
      tiles,
      gameAssets,
      audio,
      effects,
      items,
      null,
      icons,
      maps,
    )
    session.assetCatalog = assetCatalog
    session.assetCatalogComplete = true
    session.usageIndex = usageIndex
    await session.buildItemUsageIcons()
    session.repaired = repaired
    return session
  }

  get repairedCount(): number {
    return this.repaired
  }

  /** Signale une mutation de la carte courante par le runtime. */
  notifyCurrentMapChanged(): void {
    this.currentDocument.notifyExternalChange()
  }

  /** Le runtime enregistre l'application autoritaire des overrides d'instance. */
  setInstanceCommitter(
    committer: ((mapId: string, patch: InstanceMapPatch) => Promise<void>) | null,
  ): void {
    this.instanceCommitter = committer
  }

  setInstanceTilesProvider(
    provider: ((mapId: string) => Record<string, TileOverride>) | null,
  ): void {
    this.instanceTilesProvider = provider
  }

  private commitMapInstance(mapId: string, patch: InstanceMapPatch): Promise<void> {
    if (!this.instanceCommitter) {
      return Promise.reject(new Error('Instance state is unavailable.'))
    }
    return this.instanceCommitter(mapId, patch)
  }

  /** Retourne le document d'édition d'une carte s'il est déjà chargé. */
  getLoadedMapDocument(mapId: string): MapDocument | undefined {
    return this.mapDocuments.get(mapId)
  }

  private async createMapDocument(mapId: string, data: MapData): Promise<MapDocument> {
    const map = new GameMap(data)
    const { grounds, decors } = map.collectTileIds()
    await this.ensureTilesLoaded([...new Set([...grounds, ...decors])])
    map.setGameAssets(this.gameAssets)
    map.setTileMetas(this.getTileMetas())
    map.setInstanceOverrides(this.instanceTilesProvider?.(mapId) ?? {})
    const document = new MapDocument({
      map,
      tiles: this.tiles,
      getNpcType: (id) => this.npcs?.find((npc) => npc.id === id),
      save: (next) => this.saveMapData(next),
      commitInstance: (mapId, patch) => this.commitMapInstance(mapId, patch),
    })
    this.mapDocuments.set(mapId, document)
    return document
  }

  /** Enregistre tous les documents de carte qui ont des modifications en attente. */
  async flushMapDocuments(): Promise<boolean> {
    for (const document of this.mapDocuments.values()) {
      if (!document.hasUnsavedMapChanges()) continue
      const saved = await document.saveMapNow()
      if (!saved) return false
    }
    return true
  }

  /** Charge et met en cache le document partagé d'une carte. */
  async loadMapDocument(mapId: string, options: { fresh?: boolean } = {}): Promise<MapDocument | null> {
    const existing = this.mapDocuments.get(mapId)
    if (existing) return existing
    const data = await this.loadMapData(mapId, options)
    if (!data) return null
    return this.createMapDocument(mapId, data)
  }

  /** MapData vivant de la carte courante, ou cache local des autres cartes. */
  getMapData(mapId: string): MapData | null {
    const document = this.mapDocuments.get(mapId)
    if (document) return document.map.toData()
    if (mapId === this.map.data.id) return this.map.toData()
    return this.mapDataCache.get(mapId) ?? null
  }

  /** Retourne le MapData d'une carte, en le chargeant via l'API si besoin. */
  async loadMapData(mapId: string, options: { fresh?: boolean } = {}): Promise<MapData | null> {
    if (!options.fresh) {
      const document = this.mapDocuments.get(mapId)
      if (document) return document.map.toData()
    }
    if (mapId === this.map.data.id) return this.map.toData()
    if (!options.fresh) {
      const cached = this.mapDataCache.get(mapId)
      if (cached) return cached
    }
    const remote = await loadMap(this.gameId, mapId, 4000)
    if (!remote) return null
    this.mapDataCache.set(mapId, remote.map)
    return remote.map
  }

  cacheMapData(data: MapData): void {
    if (data.id === this.map.data.id) return
    this.mapDataCache.set(data.id, data)
  }

  async createMapRecord(input: { name: string; size: { x: number; y: number } }): Promise<string | null> {
    const saved = await createMapApi(this.gameId, input)
    if (!saved) return null
    this.addMap({ id: saved.map.id, name: saved.map.name })
    this.mapDataCache.set(saved.map.id, saved.map)
    return saved.map.id
  }

  async deleteMapRecord(mapId: string): Promise<boolean> {
    const deleted = await deleteMapApi(this.gameId, mapId)
    if (!deleted) return false
    this.removeMap(mapId)
    this.mapDataCache.delete(mapId)
    this.mapDocuments.delete(mapId)
    return true
  }

  async loadForeignMap(gameId: string, mapId: string): Promise<MapData | null> {
    const remote = await loadMap(gameId, mapId, 4000)
    return remote?.map ?? null
  }

  async loadForeignMapPreview(
    gameId: string,
    mapId: string,
  ): Promise<{ map: MapData; assets: GameAsset[] } | null> {
    const [remote, assets] = await Promise.all([
      loadMap(gameId, mapId, 4000),
      loadGameAssets(gameId).catch(() => null),
    ])
    if (!remote) return null
    return { map: remote.map, assets: expandServerAssets(assets ?? []) }
  }

  async loadProgram(): Promise<GameScriptProgram | null> {
    return loadGameProgram(this.gameId)
  }

  async listGames(): Promise<GameMeta[]> {
    return loadGames()
  }

  async loadNpcCatalog(): Promise<NpcFile | null> {
    const file = await loadNpcs(this.gameId)
    if (file) this.npcs = file.npcs
    return file
  }

  async saveGameScriptData(input: {
    script: string[]
    gamevars: Record<string, unknown>
    playervars: Record<string, unknown>
  }): Promise<GameMeta | null> {
    return saveGameScript(this.gameId, input as Parameters<typeof saveGameScript>[1])
  }

  async saveGameSettings(input: Parameters<typeof saveGameApi>[1]): Promise<GameMeta | null> {
    const saved = await saveGameApi(this.gameId, input)
    if (saved && this.manifest) Object.assign(this.manifest, saved)
    return saved
  }





  mapThumbnailUrl(mapId: string): string {
    return mapThumbnailUrl(this.gameId, mapId)
  }

  async saveMapThumbnailData(mapId: string, png: string): Promise<boolean> {
    return saveMapThumbnail(this.gameId, mapId, png)
  }



  static assetDir(gameId: string): string {
    return `/api/games/${encodeURIComponent(gameId)}/assets`
  }

  assetDir(): string {
    return GameData.assetDir(this.gameId)
  }

  assetUrl(id: string): string {
    const imageId = this.imageIdForUsage(id) ?? id
    const revision = this.assetRevisions.get(imageId)
    const base = resolveAssetUrl(`${this.assetDir()}/tiles/${encodeURIComponent(imageId)}.png`)
    if (base.startsWith('blob:')) return base
    return revision ? `${base}?v=${revision}` : base
  }

  bumpAsset(id: string): void {
    const imageId = this.imageIdForUsage(id) ?? id
    this.assetRevisions.set(imageId, ++this.assetRevision)
  }

  /** Image that declares a usage, or null for an unknown id. */
  imageIdForUsage(usageId: string): string | null {
    const entry = this.usageIndex.get(usageId)
    if (entry) return entry.image.id
    if (this.assetCatalog.some((meta) => meta.id === usageId)) return usageId
    return null
  }

  usageEntry(id: string): UsageEntry | undefined {
    return this.usageIndex.get(id)
  }

  imageMeta(id: string): CodefunTileMeta | undefined {
    return this.assetCatalog.find((meta) => meta.id === id)
  }

  /** True when an id is already used by an image or any of its usages. */
  assetIdTaken(id: string): boolean {
    if (this.usageIndex.has(id)) return true
    return this.assetCatalog.some((meta) =>
      meta.id === id || (meta.usages ?? []).some((usage) =>
        usage.id === id || usage.ground?.id === id || usage.decor?.id === id))
  }

  /** Free image id for a new asset, never colliding with an image or usage. */
  nextImageId(kind: string): string {
    const taken = new Set<string>()
    for (const meta of this.assetCatalog) {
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

  /** Met à jour la liste après création d'une carte. */
  addMap(map: GameMapOption): void {
    const index = this.maps.findIndex((item) => item.id === map.id)
    if (index >= 0) this.maps[index] = map
    else this.maps.push(map)
  }

  /** Met à jour la liste après suppression d'une carte. */
  removeMap(map: string): void {
    const index = this.maps.findIndex((item) => item.id === map)
    if (index >= 0) this.maps.splice(index, 1)
  }

  /**
   * Loads the complete metadata catalog for every game asset.
   * No PNG or JSON is read here: files load on demand.
   */
  async loadAssetCatalog(): Promise<boolean> {
    if (this.assetCatalogComplete) return false
    const full = await loadGameAssetCatalog(this.gameId)
    if (!full) return false
    this.assetCatalog = full
    this.assetCatalogComplete = true
    this.usageIndex = buildUsageIndex(full)
    this.gameAssets = gameAssetsFromMetas(full)
    // The map cache may predate some assets. The IDE must edit the complete
    // catalog rather than this snapshot.
    this.map.setGameAssets(this.gameAssets)
    this.syncMapTileMetas()
    return true
  }

  /** Complete tile catalog with current URLs. */
  getTileCatalog(): GameTileInfo[] {
    if (!this.assetCatalogComplete) return []
    return this.assetCatalog.map((meta) => gameTileInfoFromMeta(meta, this.assetUrl(meta.id)))
  }

  hasAssetCatalog(): boolean {
    return this.assetCatalogComplete
  }

  /** Tile metadata usable for cells, from the catalog or loaded tiles. */
  getTileMetas(): Map<string, CodefunTileMeta> {
    const images = this.assetCatalogComplete
      ? this.assetCatalog
      : [...new Map([...this.tiles.tiles.values()]
          .map((tile) => [tile.meta.id, tile.meta] as const)).values()]
    const metas = new Map<string, CodefunTileMeta>()
    for (const image of images) {
      for (const usage of image.usages ?? []) {
        for (const mapEntry of usageMapEntries(usage)) {
          metas.set(mapEntry.map.id, usageTile({
            image,
            usage,
            map: mapEntry.map,
            mapType: mapEntry.type,
          }, this.effects))
        }
      }
    }
    for (const [id, tile] of this.tiles.tiles) {
      if (!metas.has(id)) metas.set(id, tile.meta)
    }
    return metas
  }

  /** Builds single-frame icon URLs for every bag item usage. */
  private async buildItemUsageIcons(): Promise<void> {
    if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return
    const images = new Map<string, ImageBitmap>()
    const seen = new Set<string>()
    for (const entry of this.usageIndex.values()) {
      if (seen.has(entry.usage.id)) continue
      seen.add(entry.usage.id)
      if (!entry.usage.item || !entry.usage.itemId) continue
      const { image: imageMeta, usage } = entry
      let bitmap = images.get(imageMeta.id)
      if (!bitmap) {
        try {
          const response = await fetch(this.assetUrl(imageMeta.id), { cache: 'no-store' })
          if (!response.ok) continue
          bitmap = await createImageBitmap(await response.blob())
          images.set(imageMeta.id, bitmap)
        } catch {
          continue
        }
      }
      try {
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, imageMeta.w)
        canvas.height = Math.max(1, imageMeta.h)
        const context = canvas.getContext('2d')
        if (!context) continue
        context.imageSmoothingEnabled = false
        context.drawImage(
          bitmap,
          0,
          0,
          canvas.width,
          canvas.height,
          0,
          0,
          canvas.width,
          canvas.height,
        )
        const frame = context.getImageData(0, 0, canvas.width, canvas.height)
        context.putImageData(
          applyFilterOpsToImageData(frame, usageRenderOps(usage, this.effects)),
          0,
          0,
        )
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/png'),
        )
        if (blob) this.icons[usage.id] = URL.createObjectURL(blob)
      } catch {
        // The item simply keeps its previous icon.
      }
    }
  }

  /** Recomputes usage rendering after a global filter preset changes. */
  async refreshUsageFilters(): Promise<void> {
    for (const [id, tile] of this.tiles.tiles) {
      const entry = this.usageIndex.get(id)
      if (!entry?.map || !entry.mapType) continue
      tile.meta = usageTile(entry, this.effects)
      tile.solid = tileBlocks(tile.meta)
    }
    await this.buildItemUsageIcons()
  }

  addTile(tile: CodefunTile): void {
    this.tiles.tiles.set(tile.meta.id, tile)
    if (!this.tiles.groundIds.includes(tile.meta.id) && !this.tiles.decorIds.includes(tile.meta.id)) {
      ;(tile.kind === 'ground' ? this.tiles.groundIds : this.tiles.decorIds).push(tile.meta.id)
    }
  }

  /** Loads one image file and registers all of its usage tiles. */
  private async loadUsageImage(imageId: string): Promise<void> {
    const image = this.assetCatalog.find((meta) => meta.id === imageId)
    if (!image) return
    const usageIds = (image.usages ?? []).map((usage) => usage.id)
    if (!usageIds.length) return
    await syncGameAssets(this.gameId, tileAssetPaths([imageId])).catch(() => undefined)
    try {
      const loaded = await loadCodefunUsageTiles(
        this.assetDir(),
        [image],
        usageIds,
        this.effects,
        resolveAssetUrl,
      )
      for (const tile of loaded.tiles.values()) this.addTile(tile)
    } catch (error) {
      console.warn(`[assets] image runtime introuvable : ${imageId}`, error)
    }
  }

  private async loadTileFile(id: string): Promise<boolean> {
    const imageId = this.imageIdForUsage(id)
    if (!imageId) return false
    await this.loadUsageImage(imageId)
    return this.tiles.has(id)
  }

  /** Charge une tuile absente du cache initial, par exemple un décor runtime. */
  async ensureTileLoaded(id: string): Promise<boolean> {
    if (this.tiles.has(id)) return true
    const loaded = await this.loadTileFile(id)
    if (loaded) this.syncMapTileMetas()
    return loaded
  }

  /** Charge en lot des tuiles manquantes : une seule synchro puis lecture locale. */
  async ensureTilesLoaded(ids: Iterable<string>): Promise<void> {
    const missing = [...new Set(ids)].filter((id) => !this.tiles.has(id))
    if (!missing.length) return
    const imageIds = this.imageIdsForUsages(missing)
    await Promise.all(imageIds.map((imageId) => this.loadUsageImage(imageId)))
    this.syncMapTileMetas()
  }

  /** Recharge une tuile après modification de son fichier. */
  async reloadTile(id: string): Promise<CodefunTile | null> {
    const imageId = this.imageIdForUsage(id)
    if (!imageId) return null
    await this.loadUsageImage(imageId)
    return this.tiles.get(id) ?? null
  }

  /** Rôles, ancres et blocages viennent du PNG : le modèle de cases suit. */
  syncMapTileMetas(): number {
    return this.map.setTileMetas(this.getTileMetas())
  }

  async save(): Promise<GameMapResponse | null> {
    const draft = this.map.toData()
    const saved = await saveGameMap(this.gameId, draft)
    if (saved) {
      this.map.data.version = saved.map.version ?? this.map.data.version
      this.currentDocument.markSaved(saved.map.version)
    }
    return saved
  }

  async saveMapData(data: MapData): Promise<MapData | null> {
    const saved = await saveGameMap(this.gameId, data)
    if (!saved) return null
    if (data.id === this.map.data.id) {
      this.map.data.name = saved.map.name
      this.map.data.version = saved.map.version ?? this.map.data.version
    }
    const mapEntry = this.maps.find((entry) => entry.id === saved.map.id)
    if (mapEntry) mapEntry.name = saved.map.name
    this.mapDataCache.set(saved.map.id, saved.map)
    const document = this.mapDocuments.get(saved.map.id)
    if (document) {
      document.map.data.name = saved.map.name
      document.markSaved(saved.map.version)
    }
    return saved.map
  }

  /** Recharge la carte courante depuis le serveur. */
  async reloadCurrentMap(): Promise<boolean> {
    const remote = await loadMap(this.gameId, this.currentDocument.id)
    if (!remote) return false
    this.currentDocument.reloadFromServer(remote.map)
    this.mapDataCache.set(remote.map.id, remote.map)
    this.syncMapTileMetas()
    return true
  }

  /** Charge une autre carte et pointe le runtime sur son document partagé. */
  async switchMap(mapId: string): Promise<boolean> {
    let document = this.mapDocuments.get(mapId)
    if (!document) {
      const data = await this.loadMapData(mapId, { fresh: true })
      if (!data) return false
      document = await this.createMapDocument(mapId, data)
    }
    this.mapDataCache.set(this.currentDocument.id, this.currentDocument.map.toData())
    this.currentDocument = document
    this.mapDataCache.set(document.id, document.map.toData())
    const [liveAudio, liveEffects, liveItems] = await Promise.all([
      loadGameAudio(document.map.data.game).catch(() => null),
      loadGameEffects(document.map.data.game).catch(() => null),
      loadItems(document.map.data.game).catch(() => null),
    ])
    this.audio = liveAudio ?? []
    this.effects = liveEffects ?? []
    this.items = liveItems?.items ?? []
    this.npcs = null
    this.syncMapTileMetas()
    return true
  }

  async saveAsset(meta: CodefunTileMeta, png: string | Blob): Promise<GameAsset | null> {
    const payload = typeof png === 'string' ? png : await blobToDataUrl(png)
    const saved = await saveGameAsset(this.gameId, meta, payload)
    if (!saved) return null
    const previous = this.assetCatalog.find((entry) => entry.id === meta.id)
    const colors = saved.colors ?? meta.colors
    this.upsertCatalogMeta(colors ? { ...meta, colors } : meta)
    this.usageIndex = buildUsageIndex(this.assetCatalog)
    const nextUsages = this.assetCatalog.find((entry) => entry.id === meta.id)?.usages ?? []
    const nextUsageIds = new Set(nextUsages.map((usage) => usage.id))
    const nextItemIds = new Set(
      nextUsages.filter((usage) => usage.item).map((usage) => usage.id),
    )
    for (const usage of previous?.usages ?? []) {
      if (!nextUsageIds.has(usage.id)) this.removeTile(usage.id)
      if (!nextItemIds.has(usage.id)) delete this.icons[usage.id]
    }
    this.gameAssets = gameAssetsFromMetas(this.assetCatalog)
    this.map.setGameAssets(this.gameAssets)
    await this.buildItemUsageIcons()
    return saved
  }

  async deleteAsset(assetId: string): Promise<boolean> {
    const previous = this.assetCatalog.find((entry) => entry.id === assetId)
    const deleted = await deleteGameAsset(this.gameId, assetId)
    if (!deleted) return false
    this.assetCatalog = this.assetCatalog.filter((meta) => meta.id !== assetId)
    this.usageIndex = buildUsageIndex(this.assetCatalog)
    for (const usage of previous?.usages ?? []) {
      this.removeTile(usage.id)
      delete this.icons[usage.id]
    }
    this.gameAssets = gameAssetsFromMetas(this.assetCatalog)
    this.map.setGameAssets(this.gameAssets)
    await this.buildItemUsageIcons()
    return true
  }

  private removeTile(id: string): void {
    this.tiles.tiles.delete(id)
    const groundIndex = this.tiles.groundIds.indexOf(id)
    if (groundIndex >= 0) this.tiles.groundIds.splice(groundIndex, 1)
    const decorIndex = this.tiles.decorIds.indexOf(id)
    if (decorIndex >= 0) this.tiles.decorIds.splice(decorIndex, 1)
  }

  private upsertCatalogMeta(meta: CodefunTileMeta): void {
    const index = this.assetCatalog.findIndex((entry) => entry.id === meta.id)
    if (index >= 0) this.assetCatalog[index] = meta
    else this.assetCatalog.push(meta)
  }

  async saveAudio(meta: GameAudioAsset): Promise<GameAudioAsset | null> {
    const saved = await saveGameAudio(this.gameId, meta)
    if (!saved) return null
    const index = this.audio.findIndex(
      (asset) => asset.id === saved.id && asset.kind === saved.kind,
    )
    if (index >= 0) this.audio[index] = saved
    else this.audio.push(saved)
    return saved
  }

  async deleteAudio(kind: GameAudioAsset['kind'], assetId: string): Promise<boolean> {
    const deleted = await deleteGameAudio(this.gameId, kind, assetId)
    if (!deleted) return false
    this.audio = this.audio.filter(
      (asset) => !(asset.id === assetId && asset.kind === kind),
    )
    return true
  }

  async loadMeData(): Promise<Awaited<ReturnType<typeof loadMe>>> {
    return loadMe()
  }

  async saveMeData(input: Parameters<typeof saveMe>[0]): Promise<Awaited<ReturnType<typeof saveMe>>> {
    return saveMe(input)
  }

  async loadOrCreateAppearance(): Promise<NpcAppearance> {
    return loadOrCreatePlayerAppearance()
  }

  async savePlayerAppearanceData(appearance: NpcAppearance): Promise<void> {
    return savePlayerAppearance(appearance)
  }

  async loadCharSkinMetaData(
    setId: string,
    folder: string,
    file: string,
  ): Promise<Awaited<ReturnType<typeof loadCharSkinMeta>>> {
    return loadCharSkinMeta(this.gameId, setId, folder, file)
  }

  async saveCharSkinMetaData(
    setId: string,
    folder: string,
    file: string,
    meta: Parameters<typeof saveCharSkinMeta>[4],
  ): Promise<void> {
    return saveCharSkinMeta(this.gameId, setId, folder, file, meta)
  }

  async loadCharSetsData(): Promise<Awaited<ReturnType<typeof loadCharSets>>> {
    return loadCharSets(this.gameId)
  }

  invalidateCharSetsData(): void {
    invalidateCharSets(this.gameId)
  }

  async createCharLayerFileData(setId: string, folder: string, fileName: string): Promise<boolean> {
    return createCharLayerFile(this.gameId, setId, folder, fileName)
  }

  async saveCharLayerFileData(
    setId: string,
    folder: string,
    file: string,
    pngDataUrl: string,
  ): Promise<boolean> {
    const blob = await (await fetch(pngDataUrl)).blob()
    const url = withGameVersion(`/api/chars/${encodeURIComponent(setId)}/${encodeURIComponent(folder)}/${encodeURIComponent(file)}?game=${encodeURIComponent(this.gameId)}`)
    const response = await fetch(url, {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'image/png' }),
      body: blob,
    })
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null
      throw new Error(body?.error ?? 'save failed')
    }
    return true
  }

  async loadItemIconAssetsData(): Promise<Awaited<ReturnType<typeof loadItemIconAssets>>> {
    return loadItemIconAssets(this.gameId, this.effects)
  }

  async loadItemsCatalog(): Promise<ItemFile | null> {
    const file = await loadItems(this.gameId)
    if (file) this.items = file.items
    return file
  }

  async saveItem(item: ItemDef): Promise<ItemDef | null> {
    const saved = await saveItemApi(this.gameId, item)
    if (!saved) return null
    const index = this.items.findIndex((entry) => entry.id === saved.id)
    if (index >= 0) this.items[index] = saved
    else this.items.push(saved)
    return saved
  }

  async deleteItem(itemId: string): Promise<boolean> {
    const deleted = await deleteItemApi(this.gameId, itemId)
    if (!deleted) return false
    this.items = this.items.filter((entry) => entry.id !== itemId)
    return true
  }

  async saveNpc(npc: Npc): Promise<Npc | null> {
    const saved = await saveNpcApi(this.gameId, npc)
    if (!saved) return null
    if (!this.npcs) this.npcs = []
    const index = this.npcs.findIndex((entry) => entry.id === saved.id)
    if (index >= 0) this.npcs[index] = saved
    else this.npcs.push(saved)
    return saved
  }

  async deleteNpc(npcId: string): Promise<boolean> {
    const deleted = await deleteNpcApi(this.gameId, npcId)
    if (!deleted) return false
    if (this.npcs) this.npcs = this.npcs.filter((entry) => entry.id !== npcId)
    return true
  }

  async loadSaveData(saveId: string): Promise<SaveView | null> {
    return loadSave(saveId)
  }

  async patchPlayerSave(saveId: string, playervars: Record<string, unknown>, keepalive = false): Promise<boolean> {
    return patchSavePlayer(saveId, playervars as never, keepalive)
  }

  async writeSaveData(
    saveId: string,
    input: Parameters<typeof writeSave>[1],
    keepalive = false,
  ): Promise<boolean> {
    return writeSave(saveId, input, keepalive)
  }

  async loadAudioCatalog(): Promise<GameAudioAsset[] | null> {
    const audio = await loadGameAudio(this.gameId).catch(() => null)
    if (audio) this.audio = audio
    return audio
  }

  audioUrl(asset: GameAudioAsset): string {
    return gameAudioUrl(this.gameId, asset)
  }

  async uploadAudio(
    assetId: string,
    kind: GameAudioAsset['kind'],
    input: {
      name: string
      extension: string
      data: ArrayBuffer
      mime?: string
      loop?: boolean
      license?: string
    },
  ): Promise<GameAudioAsset | null> {
    const saved = await uploadGameAudio(this.gameId, kind, assetId, input)
    if (!saved) return null
    const index = this.audio.findIndex(
      (asset) => asset.id === saved.id && asset.kind === saved.kind,
    )
    if (index >= 0) this.audio[index] = saved
    else this.audio.push(saved)
    return saved
  }

  async saveEffect(meta: GameEffectAsset, pngDataUrl?: string): Promise<GameEffectAsset | null> {
    const saved = await saveGameEffect(this.gameId, meta, pngDataUrl)
    if (!saved) return null
    const index = this.effects.findIndex((effect) => effect.id === saved.id)
    if (index >= 0) this.effects[index] = saved
    else this.effects.push(saved)
    return saved
  }

  async deleteEffect(id: string): Promise<boolean> {
    const deleted = await deleteGameEffect(this.gameId, id)
    if (!deleted) return false
    this.effects = this.effects.filter((effect) => effect.id !== id)
    return true
  }
}
