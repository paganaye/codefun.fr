import { editorFloor } from './editorFloor'
import { createEditorGameProxy } from './editorGameProxy'
import type { GameHandle, ScriptVariableOption } from './game'
import { GameData } from './gameData'
import type { MapDocument } from './mapDocument'
import type { MapData } from './GameMap'
import type { MapSettingsRequest } from './mapSettings'
import { resizeMapData } from './mapResize'
import {
  buildGameSource,
  buildUserSource,
  parseGameSource,
  parseUserSource,
} from './gameSource'

/**
 * Editor-only handle for the IDE. Map edits delegate to the current
 * MapDocument, while store operations use GameData directly.
 */
export interface EditorOnlyGameOptions {
  openDocument?: (mapId: string) => Promise<MapDocument | null>
}

export function createEditorOnlyGame(
  store: GameData,
  getDocument: () => MapDocument | null,
  options: EditorOnlyGameOptions = {},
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
  let gameSource = store.manifest?.scriptDraft?.length
    ? store.manifest.scriptDraft.join('\n')
    : buildGameSource(
        store.manifest?.gamevars ?? {},
        store.manifest?.script?.join('\n') ?? '',
      )
  let userSource = buildUserSource(store.manifest?.playervars ?? {})
  const sortedNames = (record: Record<string, unknown>): string[] =>
    Object.keys(record).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
  const valuePreview = (value: unknown): string => {
    const type = value === null
      ? 'null'
      : Array.isArray(value)
        ? 'list'
        : typeof value === 'number'
          ? 'number'
          : typeof value === 'string'
            ? 'string'
            : typeof value === 'boolean'
              ? 'boolean'
              : 'object'
    let rendered: string
    try {
      rendered = JSON.stringify(value) ?? String(value)
    } catch {
      rendered = String(value)
    }
    if (rendered.length > 64) rendered = `${rendered.slice(0, 61)}...`
    return `${type} ${rendered}`
  }
  const readScriptVariables = (): ScriptVariableOption[] => {
    const variables: ScriptVariableOption[] = []
    const add = (
      group: string,
      value: string,
      label = value,
      description?: string,
      currentValue?: string,
    ): void => {
      variables.push({ group, value, label, description, currentValue })
    }
    const gameVars = store.manifest?.gamevars ?? {}
    const playerVars = store.manifest?.playervars ?? {}
    const mapData = getDocument()?.map.data
    const mapVars = mapData?.mapvars ?? {}
    for (const name of sortedNames(gameVars)) {
      if (name === 'savedSlots') continue
      const current = valuePreview(gameVars[name])
      add('Game', `game.${name}`, name, `Game variable\nCurrent value: ${current}`, current)
    }
    for (const name of sortedNames(playerVars)) {
      if (name === 'player') continue
      const current = valuePreview(playerVars[name])
      add('Player', `player.${name}`, name, `Player variable\nCurrent value: ${current}`, current)
    }
    for (const name of sortedNames(mapVars)) {
      const current = valuePreview(mapVars[name])
      add('Map', `map.${name}`, name, `Map variable\nCurrent value: ${current}`, current)
    }
    const gameConsts = { ...(store.manifest?.gameConsts ?? {}) }
    for (const name of sortedNames(gameConsts)) {
      const current = valuePreview(gameConsts[name])
      add('Constants', `gameConsts.${name}`, name, `Game constant\nValue: ${current}`, current)
    }
    for (const [name, tile] of Object.entries(mapData?.namedTiles ?? {}).sort(([a], [b]) =>
      a.localeCompare(b, 'en', { sensitivity: 'base' }),
    )) {
      add(
        'Constants',
        name,
        name,
        `Named tile\nPosition: (${tile.x}, ${tile.y}), floor ${tile.floor}`,
      )
    }
    for (const npc of [...(store.npcs ?? [])].sort((a, b) =>
      (a.name || a.id).localeCompare(b.name || b.id, 'en', { sensitivity: 'base' }),
    )) {
      if (!npc.id) continue
      const kind = npc.kind === 'char' ? 'Unique character' : 'Monster / NPC'
      add(
        'Characters',
        npc.id,
        npc.name || npc.id,
        `${kind} "${npc.name || npc.id}"\nId: ${npc.id}`,
      )
    }
    for (const item of [...store.items].sort((a, b) =>
      (a.name || a.id).localeCompare(b.name || b.id, 'en', { sensitivity: 'base' }),
    )) {
      const label = item.name || item.id
      add('Items', `bag.${item.id}`, label, `bag.${item.id} (Item: ${item.desc || label})`)
    }
    const program = store.program
    const rootWorld = program?.worlds[store.map.data.game]
    for (const ref of rootWorld?.libraries ?? []) {
      const world = program?.worlds[ref.name]
      if (!world) continue
      for (const name of sortedNames(world.gamevars ?? {})) {
        const current = valuePreview(world.gamevars[name])
        add(
          `Library ${ref.as}`,
          `${ref.as}.${name}`,
          name,
          `Library variable\nCurrent value: ${current}`,
          current,
        )
      }
    }
    return variables
  }
  const saveGameScript = async (code: string): Promise<boolean> => {
    const parsed = parseGameSource(code, {
      player: store.manifest?.playervars ?? {},
      map: {},
    })
    if (parsed.error || !parsed.value) {
      const saved = await store.saveGameScriptDraft(code)
      if (!saved) return false
      gameSource = code
      return true
    }
    const payload = {
      script: parsed.value.script ? parsed.value.script.split('\n') : [],
      gamevars: parsed.value.gamevars,
      playervars: store.manifest?.playervars ?? {},
    }
    const saved = await GameData.saveGameScriptFor(store.map.data.game, payload)
    if (!saved) return false
    if (store.manifest) {
      store.manifest.gamevars = parsed.value.gamevars
      store.manifest.script = payload.script
      delete store.manifest.scriptDraft
    }
    gameSource = buildGameSource(parsed.value.gamevars, payload.script.join('\n'))
    return true
  }
  const saveUserSource = async (code: string): Promise<boolean> => {
    const parsed = parseUserSource(code, {
      game: store.manifest?.gamevars ?? {},
      map: {},
    })
    if (parsed.error || !parsed.value) return false
    const payload = {
      script: store.manifest?.script ?? [],
      gamevars: store.manifest?.gamevars ?? {},
      playervars: parsed.value.playervars,
    }
    const saved = await GameData.saveGameScriptFor(store.map.data.game, payload)
    if (!saved) return false
    if (store.manifest) store.manifest.playervars = parsed.value.playervars
    userSource = buildUserSource(parsed.value.playervars)
    return true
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
      if (mapId !== currentMapId()) return store.deleteMapRecord(mapId)
      const next = store.maps.find((entry) => entry.id !== mapId)
      if (!next) return false
      if (!(await store.switchMap(next.id))) return false
      await options.openDocument?.(next.id)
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
    getAudioAssets() {
      return []
    },
    getGameScript(): string {
      return gameSource
    },
    getUserSource(): string {
      return userSource
    },
    setGameScript(code: string): void {
      gameSource = code
    },
    validateGameSource(code: string): string | null {
      return parseGameSource(code, {
        player: store.manifest?.playervars ?? {},
        map: {},
      }).error ?? null
    },
    validateUserSource(code: string): string | null {
      return parseUserSource(code, {
        game: store.manifest?.gamevars ?? {},
        map: {},
      }).error ?? null
    },
    saveGameScript,
    saveUserSource,
    getScriptItems() {
      return store.items.map((item) => ({
        id: item.id,
        name: item.name,
        desc: item.desc,
        category: item.category,
      }))
    },
    getScriptVariables: readScriptVariables,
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
