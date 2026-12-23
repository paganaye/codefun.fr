import { editorFloor } from './editorFloor'
import type { GameMap, MapData } from './GameMap'
import type { CodefunTiles } from './codefunTiles'
import type { Npc } from './npcs'
import type { Cell } from './path'
import type { PaintSurface } from './paint'
import { MapEditingController, type MapEditingControllerOptions } from './mapEditingController'
import type { VarRecord } from './variables'
import type { InstanceMapPatch } from './instancePatch'

type ScriptVars = { game: VarRecord; player: VarRecord }

export interface MapDocumentOptions {
  map: GameMap
  tiles: CodefunTiles
  getNpcType: (id: string) => Npc | undefined
  save: (data: MapData) => Promise<MapData | null>
  commitInstance: (mapId: string, patch: InstanceMapPatch) => Promise<void>
  onChange?: () => void
  floor?: () => number
  scriptVars?: () => ScriptVars
}

function makeDirty(mark: () => void): ReturnType<MapEditingControllerOptions['dirty']> {
  return {
    setGround: mark,
    setSurface: mark,
    setDecor: mark,
    setRoof: mark,
    markWallDirty: mark,
    refresh: mark,
  }
}

/** Editable document for one map, independent from the game runtime. */
export class MapDocument extends MapEditingController {
  readonly id: string
  readonly map: GameMap
  readonly tiles: CodefunTiles
  private readonly documentOptions: MapDocumentOptions
  private lastSaved: string
  private revision = 0
  private readonly listeners = new Set<() => void>()
  private scriptVarsProvider: (() => ScriptVars) | undefined
  private scriptCompiler: (() => void) | undefined
  private autoSaveTimer: ReturnType<typeof setTimeout> | undefined
  private savingPromise: Promise<boolean> | null = null

  constructor(options: MapDocumentOptions) {
    let self: MapDocument | null = null
    const mark = (): void => {
      self?.notifyChange()
      self?.scheduleAutoSave()
    }
    const floor = options.floor ?? (() => editorFloor.value)
    super({
      map: options.map,
      tiles: options.tiles,
      floor,
      dirty: () => makeDirty(mark),
      scheduleSave: mark,
      movePlayerOff: () => {},
      playerFollowTerrain: () => {},
      commitInstance: options.commitInstance,
      compileScripts: () => self?.scriptCompiler?.(),
      resetMapVars: () => {},
      reloadNpcs: async () => {},
      clearTouchedCell: () => {},
      scriptVars: () => self?.getScriptVars() ?? { game: {}, player: {} },
      getNpcType: options.getNpcType,
      npcVisualAt: () => undefined,
      updateNpcVisualAt: () => {},
    })
    this.documentOptions = options
    this.map = options.map
    this.tiles = options.tiles
    this.id = options.map.data.id
    this.lastSaved = JSON.stringify(options.map.toData())
    this.scriptVarsProvider = options.scriptVars
    self = this
  }

  private getScriptVars(): ScriptVars {
    return this.scriptVarsProvider?.() ?? { game: {}, player: {} }
  }

  setScriptVarsProvider(provider: (() => ScriptVars) | undefined): void {
    this.scriptVarsProvider = provider
  }

  setScriptCompiler(compiler: (() => void) | undefined): void {
    this.scriptCompiler = compiler
  }

  getRevision(): number {
    return this.revision
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notifyChange(): void {
    this.revision += 1
    for (const listener of this.listeners) listener()
    this.documentOptions.onChange?.()
  }

  /** Called when the runtime mutates the shared map outside the editor controller. */
  notifyExternalChange(): void {
    this.notifyChange()
    this.scheduleAutoSave()
  }

  /** Instance overrides changed elsewhere: refresh views without saving map source. */
  notifyInstanceChange(): void {
    this.notifyChange()
  }

  private scheduleAutoSave(): void {
    if (this.autoSaveTimer) clearTimeout(this.autoSaveTimer)
    this.autoSaveTimer = setTimeout(() => {
      this.autoSaveTimer = undefined
      void this.saveMapNow().then((saved) => {
        if (!saved) console.error(`[autosave] map "${this.id}" failed`)
      })
    }, 450)
  }

  getCurrentMap(): string {
    return this.id
  }

  getGameSize(): { width: number; height: number } {
    return { width: this.map.width, height: this.map.height }
  }

  getMapSize(): { width: number; height: number } {
    return this.getGameSize()
  }

  getMapSpawn(): { x: number; y: number; floor: number } {
    return { ...this.map.data.spawn }
  }

  getSurface(cell: Cell): PaintSurface {
    const floor = editorFloor.value
    return {
      groundId: this.map.groundIdAt(cell.x, cell.y, floor),
      groundVariant: this.map.groundVariantAt(cell.x, cell.y, floor),
      surfaceId: this.map.surfaceAt(cell.x, cell.y, floor),
      surfaceVariant: this.map.surfaceVariantAt(cell.x, cell.y, floor),
      decorId: this.map.decorAt(cell.x, cell.y, floor),
      decorVariant: this.map.decorVariantAt(cell.x, cell.y, floor),
      wallId: this.map.wallExtAt(cell.x, cell.y, floor),
      wallVariant: this.map.wallExtVariantAt(cell.x, cell.y, floor),
      wallIntId: this.map.wallIntAt(cell.x, cell.y, floor),
      wallIntVariant: this.map.wallIntVariantAt(cell.x, cell.y, floor),
      roofId: this.map.roofAt(cell.x, cell.y, floor),
      roofVariant: this.map.roofVariantAt(cell.x, cell.y, floor),
      indoor: this.map.indoorAt(cell.x, cell.y, floor),
      sides: this.map.sidesAt(cell.x, cell.y, floor) ?? {},
    }
  }

  hasUnsavedMapChanges(): boolean {
    return JSON.stringify(this.map.toData()) !== this.lastSaved
  }

  markSaved(version?: number): void {
    if (version !== undefined) this.map.data.version = version
    this.lastSaved = JSON.stringify(this.map.toData())
  }

  reloadFromServer(data: MapData): void {
    this.map.replaceFrom(data)
    this.lastSaved = JSON.stringify(this.map.toData())
    this.notifyChange()
  }

  async saveMapNow(): Promise<boolean> {
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer)
      this.autoSaveTimer = undefined
    }
    if (this.savingPromise) return this.savingPromise
    const task = (async () => {
      try {
        const saved = await this.documentOptions.save(this.map.toData())
        if (!saved) return false
        this.markSaved(saved.version)
        return true
      } finally {
        this.savingPromise = null
      }
    })()
    this.savingPromise = task
    return task
  }

  discardMapChanges(): void {
    this.map.replaceFrom(JSON.parse(this.lastSaved) as MapData)
    this.notifyChange()
  }
}
