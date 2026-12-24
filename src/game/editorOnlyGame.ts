import { editorFloor } from './editorFloor'
import { createEditorGameProxy } from './editorGameProxy'
import type { GameHandle } from './game'
import type { GameData } from './gameData'
import type { MapDocument } from './mapDocument'
import type { MapData } from './GameMap'
import type { MapSettingsRequest } from './mapSettings'
import { resizeMapData } from './mapResize'

/**
 * Editor-only handle for the IDE. Map edits delegate to the current
 * MapDocument, while store operations use GameData directly.
 */
export function createEditorOnlyGame(
  store: GameData,
  getDocument: () => MapDocument | null,
): GameHandle {
  const currentMapId = (): string => getDocument()?.id ?? store.map.data.id
  const currentSpawn = (): { x: number; y: number; floor: number } => {
    const document = getDocument()
    return document ? document.getMapSpawn() : { ...store.map.data.spawn }
  }
  const duplicateMapOption = async (mapId: string, rawName: string): Promise<string | null> => {
    if (!store.canEdit) return null
    const name = rawName.trim().slice(0, 80)
    if (!name) return null
    const document = getDocument()
    const source = document?.id === mapId
      ? document.map.toData()
      : await store.loadMapData(mapId)
    if (!source) return null
    const newId = await store.createMapRecord({
      name,
      size: { x: source.size.x, y: source.size.y },
    })
    if (!newId) return null
    const copy = structuredClone(source)
    copy.game = store.map.data.game
    copy.id = newId
    copy.name = name
    copy.version = store.getMapData(newId)?.version ?? 0
    const saved = await store.saveMapData(copy)
    return saved ? newId : null
  }
  const updateMapOption = async (input: MapSettingsRequest): Promise<boolean> => {
    if (!store.canEdit) return false
    const name = input.name.trim()
    if (!name || name.length > 80) return false
    if (
      !Number.isInteger(input.width) || !Number.isInteger(input.height) ||
      input.width < 1 || input.width > 256 ||
      input.height < 1 || input.height > 256
    ) return false
    const apply = (source: MapData): MapData => {
      const base =
        input.width === source.size.x && input.height === source.size.y
          ? structuredClone(source)
          : resizeMapData(source, input.width, input.height, input.anchor).map
      base.name = name
      const music = input.music.trim()
      if (music) base.music = music
      else delete base.music
      if ('category' in input) {
        const category = input.category?.trim()
        if (category) base.category = category
        else delete base.category
      }
      if ('tags' in input) {
        const tags = (input.tags ?? []).map((tag) => tag.trim().toLowerCase()).filter(Boolean)
        if (tags.length) base.tags = [...new Set(tags)]
        else delete base.tags
      }
      if ('custom' in input) {
        if (input.custom && Object.keys(input.custom).length) base.custom = structuredClone(input.custom)
        else delete base.custom
      }
      return base
    }
    const document = getDocument()
    if (input.mapId === currentMapId()) {
      const source = document ? document.map.toData() : store.map.toData()
      return Boolean(await store.saveMapData(apply(source)))
    }
    const remoteMap = await store.loadMapData(input.mapId, { fresh: true })
    if (!remoteMap) return false
    return Boolean(await store.saveMapData(apply(remoteMap)))
  }
  const base: Partial<GameHandle> = {
    getPlayerCell(): { x: number; y: number } {
      const spawn = currentSpawn()
      return { x: spawn.x, y: spawn.y }
    },
    getPlayerPlacement(): { x: number; y: number; floor: number; map: string } {
      const spawn = currentSpawn()
      return { x: spawn.x, y: spawn.y, floor: spawn.floor, map: currentMapId() }
    },
    getNpcPlacements(): Array<{ x: number; y: number; floor: number; map: string }> {
      return []
    },
    getCurrentMap(): string {
      return currentMapId()
    },
    getGameSize(): { width: number; height: number } {
      const document = getDocument()
      const map = document?.map ?? store.map
      return { width: map.width, height: map.height }
    },
    getMapSpawn(): { x: number; y: number; floor: number } {
      return currentSpawn()
    },
    getMaps(): Array<{ id: string; name: string }> {
      return store.maps.map((entry) => ({ id: entry.id, name: entry.name }))
    },
    async createMapOption(input): Promise<string | null> {
      return store.createMapRecord(input)
    },
    async deleteMapOption(mapId: string): Promise<boolean> {
      if (mapId === currentMapId()) return false
      return store.deleteMapRecord(mapId)
    },
    duplicateMapOption,
    updateMapOption,
    getTileCatalog() {
      return store.getTileCatalog()
    },
    getGameAssets() {
      return store.gameAssets
    },
    getEffectAssets() {
      return []
    },
    getScriptItems() {
      return []
    },
    getScriptVariables() {
      return []
    },
    getAudioAssets() {
      return []
    },
    getGameScript(): string {
      return (store.manifest?.script ?? []).join('\n')
    },
    getUserSource(): string {
      return ''
    },
    async loadGameCatalog(): Promise<boolean> {
      return store.loadAssetCatalog()
    },
    hasAssetCatalog(): boolean {
      return store.assetManager.complete
    },
    async ensureGameTilesLoaded(ids): Promise<void> {
      await store.ensureTilesLoaded(ids)
    },
    nextImageId(kind): string {
      return store.nextImageId(kind)
    },
    async createGameAsset(input) {
      const result = await store.createImage(input)
      return result?.asset ?? null
    },
    async updateGameAsset(id, input) {
      const result = await store.updateImage(id, input)
      return result?.asset ?? null
    },
    async deleteGameAsset(id) {
      return store.deleteAsset(id)
    },
    setPaintFloor(floor: number): void {
      editorFloor.value = Math.trunc(floor)
    },
  }
  const target = new Proxy(base, {
    get(targetValue, property, receiver) {
      if (Reflect.has(targetValue, property)) {
        return Reflect.get(targetValue, property, receiver)
      }
      if (typeof property === 'string' && property !== 'then') {
        return () => undefined
      }
      return undefined
    },
  })
  return createEditorGameProxy(target as GameHandle, getDocument)
}
