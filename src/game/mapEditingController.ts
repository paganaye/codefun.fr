import { MapEditing, type MapEditingGame } from './mapEditing'
import type { CellSides, DzValue, FlipMode, GameMap, MapLayer, TileOffset } from './GameMap'
import type { CodefunTiles } from './codefunTiles'
import type { Cell } from './path'
import type { PaintCellEdit, PaintCloneLayers, WallPaintSide } from './paint'
import { parseMapSource } from './mapSource'
import { buildMapSourceView } from './mapSourceView'
import type { VarRecord } from './variables'
import type { Npc, NpcKind } from './npcs'
import {
  deleteTileOverrideKeys,
  setTileOverrideData,
  type InstanceMapPatch,
} from './instancePatch'
import { describeTile, listGameTiles, type GameTileSummary, type TileInfo } from './tiles'

type MapEditingDirty = MapEditingGame & { refresh(): void }

function npcScriptCode(value: unknown): string {
  if (Array.isArray(value)) {
    return value.filter((line): line is string => typeof line === 'string').join('\n').trim()
  }
  return typeof value === 'string' ? value.trim() : ''
}

export interface MapEditingControllerOptions {
  map: GameMap
  tiles: CodefunTiles
  floor: () => number
  dirty: () => MapEditingDirty
  scheduleSave: () => void
  movePlayerOff: (cell: Cell, floor: number) => void
  playerFollowTerrain: () => void
  commitInstance: (mapId: string, patch: InstanceMapPatch) => Promise<void>
  compileScripts: () => void
  resetMapVars: () => void
  reloadNpcs: () => Promise<void>
  clearTouchedCell: () => void
  scriptVars: () => { game: VarRecord; player: VarRecord }
  getNpcType: (id: string) => Npc | undefined
  npcVisualAt: (cell: Cell, floor: number) => {
    displayName?: string
    avatar?: string
    hostile: boolean
    engage: number
    action: string
    interact: string
    movement: string
  } | undefined
  updateNpcVisualAt: (
    cell: Cell,
    floor: number,
    update: { hostile?: boolean; engage?: number; action?: string; interact?: string; movement?: string },
  ) => void
}

/** Map cell edits and layer mutations, independent from the game runtime. */
export class MapEditingController {
  protected readonly docMap: GameMap
  private readonly editing: MapEditing
  private readonly options: MapEditingControllerOptions

  constructor(options: MapEditingControllerOptions) {
    this.options = options
    this.docMap = options.map
    this.editing = new MapEditing({
      map: options.map,
      tiles: options.tiles,
      game: () => options.dirty(),
      floor: options.floor,
      scheduleSave: options.scheduleSave,
    })
  }

  getTileInfo(cell: Cell): TileInfo {
    return describeTile(this.docMap, cell.x, cell.y, this.options.floor())
  }

  getTileScripts(cell: Cell): { walk: string; interact: string } {
    const scriptsAt = this.docMap.scriptsAt(cell.x, cell.y, this.options.floor())
    return {
      walk: scriptsAt.find((script) => script.on === 'walk')?.code ?? '',
      interact: scriptsAt.find((script) => script.on === 'interact')?.code ?? '',
    }
  }

  setTileScripts(cell: Cell, slots: { walk: string; interact: string }): void {
    const floor = this.options.floor()
    const next = this.docMap.allScripts().filter(
      (script) => !(script.at[0] === cell.x && script.at[1] === cell.y && (script.floor ?? 0) === floor),
    )
    if (slots.walk.trim()) next.push({ at: [cell.x, cell.y], on: 'walk', code: slots.walk, floor })
    if (slots.interact.trim()) next.push({ at: [cell.x, cell.y], on: 'interact', code: slots.interact, floor })
    this.docMap.replaceScripts(next)
    this.options.compileScripts()
    this.options.clearTouchedCell()
    this.options.scheduleSave()
  }

  paintScripts(entries: Array<{ x: number; y: number; walk?: string; interact?: string }>): void {
    if (!entries.length) return
    const floor = this.options.floor()
    const byCell = new Map<string, { x: number; y: number; walk?: string; interact?: string }>()
    for (const entry of entries) byCell.set(`${entry.x},${entry.y}`, entry)
    const next = this.docMap.allScripts().filter((script) => {
      if ((script.floor ?? 0) !== floor) return true
      const entry = byCell.get(`${script.at[0]},${script.at[1]}`)
      if (!entry) return true
      if (script.on === 'walk' && entry.walk !== undefined) return false
      if (script.on === 'interact' && entry.interact !== undefined) return false
      return true
    })
    for (const entry of byCell.values()) {
      if (entry.walk?.trim()) next.push({ at: [entry.x, entry.y], on: 'walk', code: entry.walk, floor })
      if (entry.interact?.trim()) next.push({ at: [entry.x, entry.y], on: 'interact', code: entry.interact, floor })
    }
    this.docMap.replaceScripts(next)
    this.options.compileScripts()
    this.options.clearTouchedCell()
    this.options.scheduleSave()
  }

  getMapStartup(): string {
    return this.docMap.data.script ?? ''
  }

  setMapStartup(code: string): void {
    if (code.trim()) this.docMap.data.script = code
    else delete this.docMap.data.script
    this.options.compileScripts()
    this.options.scheduleSave()
  }

  getMapSource(): string {
    return buildMapSourceView(this.docMap, (id) => this.options.tiles.get(id)?.meta.name ?? id)
  }

  validateMapSource(source: string): string | null {
    return parseMapSource(source, this.docMap.width, this.docMap.height).error ?? null
  }

  applyMapSource(source: string): string | null {
    const parsed = parseMapSource(source, this.docMap.width, this.docMap.height, this.options.scriptVars())
    if (parsed.error) return parsed.error
    if (!parsed.value) return 'Source de carte invalide'
    if (
      this.docMap.allScripts().length > 0 &&
      parsed.value.scripts.length === 0 &&
      parsed.value.npcs.length === 0 &&
      source.trim()
    ) {
      return 'Aucune fonction de case détectée : les scripts existants sont conservés.'
    }
    for (const script of parsed.value.npcs) {
      const floor = script.floor ?? 0
      if (!this.docMap.npcAt(script.at[0], script.at[1], floor)) {
        return `PNJ absent sur la case ${script.at[0]},${script.at[1]} à l'étage ${floor}`
      }
    }
    if (parsed.value.script) this.docMap.data.script = parsed.value.script
    else delete this.docMap.data.script
    this.docMap.data.mapvars = parsed.value.mapvars
    this.docMap.setNamedTiles(parsed.value.namedTiles)
    this.options.resetMapVars()
    this.docMap.replaceScripts(parsed.value.scripts)
    this.docMap.replaceNpcScripts(parsed.value.npcs)
    this.options.compileScripts()
    this.options.reloadNpcs()
    this.options.clearTouchedCell()
    this.options.scheduleSave()
    return null
  }

  getTitleTiles(): Array<{ x: number; y: number }> {
    const tiles: Array<{ x: number; y: number }> = []
    for (let y = 0; y < this.docMap.height; y++) {
      for (let x = 0; x < this.docMap.width; x++) {
        if (this.docMap.titleAt(x, y)) tiles.push({ x, y })
      }
    }
    return tiles
  }

  getScriptTiles(): Array<{ x: number; y: number; label: string }> {
    const keys = new Set<string>()
    for (const script of this.docMap.allScripts()) keys.add(`${script.at[0]},${script.at[1]}`)
    this.docMap.forEachNpc((x, y) => keys.add(`${x},${y}`))
    for (let y = 0; y < this.docMap.height; y++) {
      for (let x = 0; x < this.docMap.width; x++) {
        if (this.docMap.titleAt(x, y)) keys.add(`${x},${y}`)
      }
    }
    const tiles = [...keys].map((key) => {
      const [x, y] = key.split(',').map((part) => Number.parseInt(part, 10))
      const info = describeTile(this.docMap, x!, y!)
      return {
        x: x!,
        y: y!,
        label: this.docMap.titleAt(x!, y!) || info.decor?.label || info.ground.label,
      }
    })
    return tiles.sort((a, b) => a.y - b.y || a.x - b.x)
  }

  getSourceTiles(): Array<{
    x: number
    y: number
    floor: number
    label: string
    walk: boolean
    interact: boolean
  }> {
    const byTile = new Map<
      string,
      { x: number; y: number; floor: number; label: string; walk: boolean; interact: boolean }
    >()
    for (const script of this.docMap.allScripts()) {
      const floor = script.floor ?? 0
      const key = `${script.at[0]},${script.at[1]},${floor}`
      let entry = byTile.get(key)
      if (!entry) {
        const info = describeTile(this.docMap, script.at[0], script.at[1], floor)
        entry = {
          x: script.at[0],
          y: script.at[1],
          floor,
          label: this.docMap.titleAt(script.at[0], script.at[1]) || info.decor?.label || info.ground.label,
          walk: false,
          interact: false,
        }
        byTile.set(key, entry)
      }
      if (script.on === 'walk') entry.walk = true
      else entry.interact = true
    }
    return [...byTile.values()].sort(
      (a, b) => a.floor - b.floor || a.y - b.y || a.x - b.x,
    )
  }

  getGameTiles(): GameTileSummary[] {
    return listGameTiles(this.docMap, this.options.tiles)
  }

  refreshSurfaceVariants(): number {
    return this.editing.refreshSurfaceVariants()
  }

  refreshSurfaceVariantsAround(x: number, y: number, floor: number): void {
    this.editing.refreshSurfaceVariantsAround(x, y, floor)
  }

  paintCells(cells: PaintCellEdit[]): void {
    this.editing.paintCells(cells)
  }

  paintClone(cells: Cell[], layers: PaintCloneLayers): void {
    this.editing.paintClone(cells, layers)
  }

  paintSurface(cells: Cell[], id: string | null): void {
    this.editing.paintSurface(cells, id)
  }

  paintFence(cells: Cell[], id: string | null): void {
    this.editing.paintFence(cells, id)
  }

  paintWall(cells: Cell[], id: string | null, side: WallPaintSide): void {
    this.editing.paintWall(cells, id, side)
  }

  getTileTitle(cell: Cell): string {
    return this.docMap.titleAt(cell.x, cell.y)
  }

  setTileSides(cell: Cell, sides: CellSides): void {
    this.docMap.setSides(cell.x, cell.y, this.options.floor(), sides)
    this.options.dirty().markWallDirty(cell.x, cell.y)
    this.options.scheduleSave()
  }

  setTileIndoor(cell: Cell, indoor: boolean): void {
    this.docMap.setIndoor(cell.x, cell.y, this.options.floor(), indoor)
    this.options.scheduleSave()
  }

  setTileTitle(cell: Cell, title: string): void {
    const previous = this.docMap.titleAt(cell.x, cell.y)
    const next = title.trim().slice(0, 80)
    this.docMap.setTitle(cell.x, cell.y, next)
    if (previous !== next) {
      const identifier = /^[a-zA-Z_][a-zA-Z0-9_]*$/
      if (identifier.test(previous)) {
        const named = this.docMap.namedTile(previous)
        if (named && named.x === cell.x && named.y === cell.y) {
          this.docMap.removeNamedTile(previous)
        }
      }
      if (identifier.test(next)) {
        this.docMap.setNamedTile(next, cell.x, cell.y, this.options.floor())
      }
    }
    this.options.scheduleSave()
  }

  setTileStartData(cell: Cell, key: string, value: unknown): void {
    const clean = key.trim()
    if (!clean) return
    this.docMap.setSourceData(cell.x, cell.y, this.options.floor(), clean, value)
    this.options.scheduleSave()
  }

  setTileCategory(cell: Cell, category: string | undefined): void {
    this.docMap.setTileCategory(cell.x, cell.y, this.options.floor(), category)
    this.options.scheduleSave()
  }

  setTileTags(cell: Cell, tags: string[]): void {
    this.docMap.setTileTags(cell.x, cell.y, this.options.floor(), tags)
    this.options.scheduleSave()
  }

  setTileCustom(cell: Cell, custom: Record<string, unknown> | undefined): void {
    this.docMap.setTileCustom(cell.x, cell.y, this.options.floor(), custom)
    this.options.scheduleSave()
  }

  paintTileData(cells: Cell[], data: Record<string, unknown> | null): void {
    const floor = this.options.floor()
    const next = data ?? {}
    for (const cell of cells) {
      const existing = this.docMap.getSourceData(cell.x, cell.y, floor)
      for (const key of Object.keys(existing)) {
        if (!(key in next)) this.docMap.removeSourceData(cell.x, cell.y, floor, key)
      }
      for (const [key, value] of Object.entries(next)) {
        if (value === null) this.docMap.removeSourceData(cell.x, cell.y, floor, key)
        else this.docMap.setSourceData(cell.x, cell.y, floor, key, value)
      }
    }
    this.options.scheduleSave()
  }

  removeTileStartData(cell: Cell, key: string): void {
    this.docMap.removeSourceData(cell.x, cell.y, this.options.floor(), key)
    this.options.scheduleSave()
  }

  async setTileData(cell: Cell, key: string, value: unknown): Promise<void> {
    const clean = key.trim()
    if (!clean) return
    const floor = this.options.floor()
    const tileKey = `${cell.x},${cell.y},${floor}`
    const next = setTileOverrideData(
      this.docMap.getInstanceOverrides()[tileKey],
      clean,
      value,
    )
    await this.options.commitInstance(this.docMap.data.id, {
      ...(next ? { tiles: { [tileKey]: next } } : {}),
      ...(next ? {} : { deleteTiles: [tileKey] }),
    })
  }

  async removeTileData(cell: Cell, key: string): Promise<void> {
    const floor = this.options.floor()
    const tileKey = `${cell.x},${cell.y},${floor}`
    const next = setTileOverrideData(
      this.docMap.getInstanceOverrides()[tileKey],
      key,
      null,
    )
    await this.options.commitInstance(this.docMap.data.id, {
      ...(next ? { tiles: { [tileKey]: next } } : {}),
      ...(next ? {} : { deleteTiles: [tileKey] }),
    })
  }

  async removeRuntimeDecor(cell: Cell): Promise<void> {
    const floor = this.options.floor()
    const tileKey = `${cell.x},${cell.y},${floor}`
    const current = this.docMap.getInstanceOverrides()[tileKey]
    if (!current || (!('decor' in current) && !('decorVariant' in current))) return
    const next = deleteTileOverrideKeys(current, ['decor', 'decorVariant'])
    await this.options.commitInstance(this.docMap.data.id, {
      ...(next ? { tiles: { [tileKey]: next } } : {}),
      ...(next ? {} : { deleteTiles: [tileKey] }),
    })
  }

  setDz(cell: Cell, dz: DzValue | null): void {
    this.docMap.setDz(cell.x, cell.y, this.options.floor(), dz)
    this.options.playerFollowTerrain()
    this.options.dirty().setGround(cell.x, cell.y)
    this.options.scheduleSave()
  }

  paintDz(cells: Cell[], dz: DzValue | null): void {
    const floor = this.options.floor()
    for (const cell of cells) {
      this.docMap.setDz(cell.x, cell.y, floor, dz)
      this.options.dirty().setGround(cell.x, cell.y)
    }
    this.options.playerFollowTerrain()
    this.options.scheduleSave()
  }

  setGround(cell: Cell, ground: string): void {
    this.docMap.setGround(cell.x, cell.y, ground, this.options.floor())
    this.options.dirty().setGround(cell.x, cell.y)
    this.editing.refreshSurfaceVariantsAround(cell.x, cell.y, this.options.floor())
    this.options.scheduleSave()
  }

  setDecor(cell: Cell, decor: string | null): void {
    const asset = decor ? this.docMap.getGameAsset(decor) : null
    this.docMap.setDecor(cell.x, cell.y, decor, this.options.floor())
    this.options.dirty().setDecor(cell.x, cell.y)
    if (asset?.solid) this.options.movePlayerOff(cell, this.options.floor())
    this.options.scheduleSave()
  }

  setWallExt(cell: Cell, wall: string | null): void {
    const asset = wall ? this.docMap.getGameAsset(wall) : null
    this.docMap.setWallExt(cell.x, cell.y, wall, this.options.floor())
    this.options.dirty().markWallDirty(cell.x, cell.y)
    if (asset?.solid) this.options.movePlayerOff(cell, this.options.floor())
    this.options.scheduleSave()
  }

  setWallInt(cell: Cell, wall: string | null): void {
    const asset = wall ? this.docMap.getGameAsset(wall) : null
    this.docMap.setWallInt(cell.x, cell.y, wall, this.options.floor())
    this.options.dirty().markWallDirty(cell.x, cell.y)
    if (asset?.solid) this.options.movePlayerOff(cell, this.options.floor())
    this.options.scheduleSave()
  }

  setRoof(cell: Cell, roof: string | null): void {
    this.docMap.setRoof(cell.x, cell.y, roof, this.options.floor())
    this.options.dirty().setRoof(cell.x, cell.y)
    this.options.scheduleSave()
  }

  setSurface(cell: Cell, surface: string | null): void {
    this.docMap.setSurface(cell.x, cell.y, surface, this.options.floor())
    this.options.dirty().setSurface(cell.x, cell.y)
    this.options.scheduleSave()
  }

  setSurfaceVariant(cell: Cell, variant: number): void {
    this.docMap.setSurfaceVariant(cell.x, cell.y, variant, this.options.floor())
    this.options.dirty().setSurface(cell.x, cell.y)
    this.options.scheduleSave()
  }

  setGroundVariant(cell: Cell, variant: number): void {
    this.docMap.setGroundVariant(cell.x, cell.y, variant, this.options.floor())
    this.options.dirty().setGround(cell.x, cell.y)
    this.options.scheduleSave()
  }

  setDecorVariant(cell: Cell, variant: number): void {
    this.docMap.setDecorVariant(cell.x, cell.y, variant, this.options.floor())
    this.options.dirty().setDecor(cell.x, cell.y)
    this.options.scheduleSave()
  }

  setDecorTint(cell: Cell, tint: string | null): void {
    this.docMap.setDecorTint(cell.x, cell.y, this.options.floor(), tint)
    this.options.dirty().setDecor(cell.x, cell.y)
    this.options.scheduleSave()
  }

  setDecorFlip(cell: Cell, flip: FlipMode | null): void {
    this.docMap.setDecorFlip(cell.x, cell.y, this.options.floor(), flip)
    this.options.dirty().setDecor(cell.x, cell.y)
    this.options.scheduleSave()
  }

  setLayerTint(cell: Cell, layer: MapLayer, tint: string | null): void {
    this.docMap.setItemTint(cell.x, cell.y, this.options.floor(), layer, tint)
    this.options.dirty().refresh()
    this.options.scheduleSave()
  }

  setLayerFlip(cell: Cell, layer: MapLayer, flip: FlipMode | null): void {
    this.docMap.setItemFlip(cell.x, cell.y, this.options.floor(), layer, flip)
    this.options.dirty().refresh()
    this.options.scheduleSave()
  }

  setLayerOffset(cell: Cell, layer: MapLayer, offset: TileOffset | null): void {
    this.docMap.setItemOffset(cell.x, cell.y, this.options.floor(), layer, offset)
    this.options.dirty().refresh()
    this.options.scheduleSave()
  }

  setLayerVariant(cell: Cell, layer: MapLayer, variant: number): void {
    this.docMap.setLayerVariant(cell.x, cell.y, this.options.floor(), layer, variant)
    this.options.dirty().refresh()
    this.options.scheduleSave()
  }

  removeLayer(cell: Cell, layer: MapLayer): void {
    this.docMap.removeLayer(cell.x, cell.y, this.options.floor(), layer)
    this.options.dirty().refresh()
    this.options.scheduleSave()
  }

  setWallExtVariant(cell: Cell, variant: number): void {
    this.docMap.setWallExtVariant(cell.x, cell.y, variant, this.options.floor())
    this.options.dirty().markWallDirty(cell.x, cell.y)
    this.options.scheduleSave()
  }

  setWallIntVariant(cell: Cell, variant: number): void {
    this.docMap.setWallIntVariant(cell.x, cell.y, variant, this.options.floor())
    this.options.dirty().markWallDirty(cell.x, cell.y)
    this.options.scheduleSave()
  }

  setRoofVariant(cell: Cell, variant: number): void {
    this.docMap.setRoofVariant(cell.x, cell.y, variant, this.options.floor())
    this.options.dirty().setRoof(cell.x, cell.y)
    this.options.scheduleSave()
  }

  getTileNpcs(cell: Cell): Array<{
    characterId: string
    name: string
    avatar?: string
    interact: string
    movement: string
    hostile: boolean
    action: string
    engage: number
  }> {
    const floor = this.options.floor()
    const placement = this.docMap.npcAt(cell.x, cell.y, floor)
    if (!placement) return []
    const visual = this.options.npcVisualAt(cell, floor)
    const typeId = placement.char ?? placement.npc ?? ''
    const type = this.options.getNpcType(typeId)
    const hostile = placement.hostile === true
    return [{
      characterId: typeId,
      name: visual?.displayName ?? type?.name ?? typeId,
      avatar: visual?.avatar,
      interact: npcScriptCode(placement.interact),
      movement: npcScriptCode(placement.movement),
      hostile,
      action: placement.action ?? (hostile ? 'attaquer' : 'parler'),
      engage: Number.isFinite(placement.engage)
        ? Math.max(0, Math.round(Number(placement.engage)))
        : 0,
    }]
  }

  setTileNpcHostile(cell: Cell, hostile: boolean): void {
    const floor = this.options.floor()
    this.docMap.setNpcHostile(cell.x, cell.y, floor, hostile)
    this.options.updateNpcVisualAt(cell, floor, { hostile })
    this.options.scheduleSave()
    void this.options.reloadNpcs()
  }

  setTileNpcEngagement(cell: Cell, engage: number, action: string): void {
    const floor = this.options.floor()
    this.docMap.setNpcEngagement(cell.x, cell.y, floor, engage, action)
    this.options.updateNpcVisualAt(cell, floor, { engage: Math.max(0, Math.round(engage)), action: action.trim() || undefined })
    this.options.scheduleSave()
  }

  setTileNpc(cell: Cell, characterId: string): void {
    const type = this.options.getNpcType(characterId)
    const kind: NpcKind = type?.kind ?? (characterId.startsWith('char') ? 'char' : 'npc')
    this.docMap.setNpc(cell.x, cell.y, this.options.floor(), kind, characterId)
    this.options.clearTouchedCell()
    this.options.scheduleSave()
  }

  paintNpcs(cells: Cell[], characterId: string | null, options: {
    hostile?: boolean
    action?: string
    engage?: number
    interact?: string
    movement?: string
  } = {}): void {
    const floor = this.options.floor()
    const type = characterId ? this.options.getNpcType(characterId) : undefined
    const kind: NpcKind = type?.kind ?? (characterId?.startsWith('char') ? 'char' : 'npc')
    for (const cell of cells) {
      if (!characterId) {
        this.docMap.removeNpc(cell.x, cell.y, floor)
        continue
      }
      this.docMap.setNpc(cell.x, cell.y, floor, kind, characterId)
      const placement = this.docMap.npcAt(cell.x, cell.y, floor)
      if (options.hostile !== undefined) this.docMap.setNpcHostile(cell.x, cell.y, floor, options.hostile)
      if (options.action !== undefined || options.engage !== undefined) {
        this.docMap.setNpcEngagement(
          cell.x, cell.y, floor,
          options.engage ?? placement?.engage ?? 0,
          options.action ?? placement?.action ?? '',
        )
      }
      if (options.interact !== undefined || options.movement !== undefined) {
        this.docMap.setNpcScripts(cell.x, cell.y, floor, {
          interact: options.interact ?? placement?.interact ?? '',
          movement: options.movement ?? placement?.movement ?? '',
        })
      }
    }
    this.options.clearTouchedCell()
    this.options.scheduleSave()
  }

  removeTileNpc(cell: Cell): void {
    this.docMap.removeNpc(cell.x, cell.y, this.options.floor())
    this.options.clearTouchedCell()
    this.options.scheduleSave()
  }

  setTileNpcScripts(cell: Cell, slots: { interact: string; movement: string }): void {
    const floor = this.options.floor()
    this.docMap.setNpcScripts(cell.x, cell.y, floor, slots)
    this.options.updateNpcVisualAt(cell, floor, { ...slots })
    this.options.clearTouchedCell()
    this.options.scheduleSave()
  }

  refreshNpcs(): Promise<void> {
    return this.options.reloadNpcs()
  }
}
