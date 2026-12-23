import { blobVariant, fenceVariant, wallVariant } from './autotile'
import type { CodefunTiles } from './codefunTiles'
import type { Cell } from './path'
import { PAINT_CLONE_NONE, type PaintCloneLayer, type PaintCloneLayers, type PaintCloneLayerState, type PaintCellEdit, type WallPaintSide, type WallSide } from './paint'
import type { MapLayer, GameMap } from './GameMap'

export interface MapEditingGame {
  setGround(x: number, y: number): void
  setSurface(x: number, y: number): void
  setDecor(x: number, y: number): void
  setRoof(x: number, y: number): void
  markWallDirty(x: number, y: number): void
}

export interface MapEditingHost {
  map: GameMap
  tiles: CodefunTiles
  game: () => MapEditingGame
  floor: () => number
  scheduleSave: () => void
}

/** Éditions de carte : sols, revêtements, clôtures et murs. */
export class MapEditing {
  constructor(private readonly host: MapEditingHost) {}

  /**
   * Hors carte = même tuile : un chemin qui touche le bord continue. Un sol nu
   * de la couleur du revêtement compte aussi comme la même tuile.
   */
  sameSurfaceAt(x: number, y: number, floor: number, id: string): boolean {
    const { map } = this.host
    if (!map.isInside(x, y)) return true
    return map.surfaceAt(x, y, floor) === id
  }

  /** Le sol d'une case change : recalcule les revêtements qui la bordent. */
  refreshSurfaceVariantsAround(x: number, y: number, floor: number): void {
    const { map, tiles, game } = this.host
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx
        const ny = y + dy
        if (!map.isInside(nx, ny)) continue
        const surface = map.surfaceAt(nx, ny, floor)
        if (!surface || tiles.get(surface)?.meta.autotile !== 'blob47') continue
        map.setSurfaceVariant(
          nx,
          ny,
          blobVariant((ddx, ddy) => this.sameSurfaceAt(nx + ddx, ny + ddy, floor, surface)),
          floor,
        )
        game().setSurface(nx, ny)
      }
    }
  }

  /**
   * Recalcule les variantes des revêtements autotile (blob47) au bord de la
   * carte : seules ces cases voient leur règle changer. Renvoie le nombre de
   * variantes modifiées.
   */
  refreshSurfaceVariants(): number {
    const { map, tiles } = this.host
    let changed = 0
    for (let y = 0; y < map.height; y++) {
      for (let x = 0; x < map.width; x++) {
        if (x > 0 && y > 0 && x < map.width - 1 && y < map.height - 1) continue
        const cell = map.data.cells[y]?.[x]
        if (!cell) continue
        for (const item of cell.stack) {
          if (item.layer !== 'surface') continue
          if (tiles.get(item.asset)?.meta.autotile !== 'blob47') continue
          const variant = blobVariant((dx, dy) =>
            this.sameSurfaceAt(x + dx, y + dy, item.floor, item.asset),
          )
          if (variant === (item.variant ?? 0)) continue
          map.setSurfaceVariant(x, y, variant, item.floor)
          changed++
        }
      }
    }
    return changed
  }

  paintCells(cells: PaintCellEdit[]): void {
    const { map, game, floor } = this.host
    const editFloor = floor()
    let changed = false
    for (const cell of cells) {
      if (!map.isInside(cell.x, cell.y)) continue
      if (cell.groundId !== undefined) {
        map.setGround(cell.x, cell.y, cell.groundId, editFloor)
        if (cell.groundVariant !== undefined) {
          map.setGroundVariant(cell.x, cell.y, cell.groundVariant, editFloor)
        }
        game().setGround(cell.x, cell.y)
        changed = true
      }
      if (cell.surfaceId !== undefined) {
        map.setSurface(cell.x, cell.y, cell.surfaceId, editFloor)
        if (cell.surfaceVariant !== undefined) {
          map.setSurfaceVariant(cell.x, cell.y, cell.surfaceVariant, editFloor)
        }
        game().setSurface(cell.x, cell.y)
        changed = true
      }
      if (cell.decorId !== undefined) {
        map.setDecor(cell.x, cell.y, cell.decorId, editFloor)
        if (cell.decorVariant !== undefined) {
          map.setDecorVariant(cell.x, cell.y, cell.decorVariant, editFloor)
        }
        game().setDecor(cell.x, cell.y)
        changed = true
      }
      if (cell.wallId !== undefined) {
        map.setWallExt(cell.x, cell.y, cell.wallId, editFloor)
        if (cell.wallVariant !== undefined) {
          map.setWallExtVariant(cell.x, cell.y, cell.wallVariant, editFloor)
        }
        game().markWallDirty(cell.x, cell.y)
        changed = true
      }
      if (cell.wallIntId !== undefined) {
        map.setWallInt(cell.x, cell.y, cell.wallIntId, editFloor)
        if (cell.wallIntVariant !== undefined) {
          map.setWallIntVariant(cell.x, cell.y, cell.wallIntVariant, editFloor)
        }
        game().markWallDirty(cell.x, cell.y)
        changed = true
      }
      if (cell.roofId !== undefined) {
        map.setRoof(cell.x, cell.y, cell.roofId, editFloor)
        if (cell.roofVariant !== undefined) {
          map.setRoofVariant(cell.x, cell.y, cell.roofVariant, editFloor)
        }
        game().setRoof(cell.x, cell.y)
        changed = true
      }
      if (cell.sides !== undefined) {
        map.setSides(cell.x, cell.y, editFloor, cell.sides)
        game().markWallDirty(cell.x, cell.y)
        changed = true
      }
      if (cell.indoor !== undefined) {
        map.setIndoor(cell.x, cell.y, editFloor, cell.indoor)
        changed = true
      }
    }
    if (changed) this.host.scheduleSave()
  }

  /** Peint en une passe les couches actives du clone, puis recalcule les raccords. */
  paintClone(cells: Cell[], layers: PaintCloneLayers): void {
    const { map, tiles, game, floor } = this.host
    const editFloor = floor()
    const targets: Cell[] = []
    const seen = new Set<string>()
    for (const cell of cells) {
      if (!map.isInside(cell.x, cell.y)) continue
      const key = `${cell.x},${cell.y}`
      if (seen.has(key)) continue
      seen.add(key)
      targets.push({ x: cell.x, y: cell.y })
    }
    if (!targets.length) return

    const pick = (layer: PaintCloneLayer) => {
      const state = layers[layer]
      if (!state.enabled) return null
      if (state.tileId === PAINT_CLONE_NONE) {
        return { tileId: null, variant: 0, clear: true }
      }
      if (!state.tileId) return null
      return { tileId: state.tileId, variant: state.variant, clear: false }
    }
    const ground = pick('ground')
    const surface = pick('surface')
    const decor = pick('decor')
    const wallS = pick('wallS')
    const wallN = pick('wallN')
    const wallE = layers.wallE.enabled ? (layers.wallE.flag ?? true) : null
    const wallW = layers.wallW.enabled ? (layers.wallW.flag ?? true) : null
    const roof = pick('roof')
    if (
      !ground && !surface && !decor && !wallS && !wallN &&
      wallE === null && wallW === null && !roof
    ) {
      return
    }

    const applyOptions = (x: number, y: number, layer: MapLayer, state: PaintCloneLayerState): void => {
      if (state.tint !== undefined) map.setItemTint(x, y, editFloor, layer, state.tint)
      if (state.flip !== undefined) map.setItemFlip(x, y, editFloor, layer, state.flip)
      if (state.offset !== undefined) map.setItemOffset(x, y, editFloor, layer, state.offset)
    }

    for (const cell of targets) {
      if (ground) {
        map.setGround(cell.x, cell.y, ground.tileId, editFloor)
        if (ground.tileId) {
          map.setGroundVariant(cell.x, cell.y, ground.variant, editFloor)
          applyOptions(cell.x, cell.y, 'ground', layers.ground)
        }
        game().setGround(cell.x, cell.y)
      }
      if (surface) {
        map.setSurface(cell.x, cell.y, surface.tileId, editFloor)
        if (surface.tileId) {
          map.setSurfaceVariant(cell.x, cell.y, surface.variant, editFloor)
          applyOptions(cell.x, cell.y, 'surface', layers.surface)
        }
        game().setSurface(cell.x, cell.y)
      }
      if (decor) {
        map.setDecor(cell.x, cell.y, decor.tileId, editFloor)
        if (decor.tileId) {
          map.setDecorVariant(cell.x, cell.y, decor.variant, editFloor)
          applyOptions(cell.x, cell.y, 'decor', layers.decor)
        }
        game().setDecor(cell.x, cell.y)
      }
      if (wallS) {
        map.setWallExt(cell.x, cell.y, wallS.tileId, editFloor)
        if (wallS.tileId) {
          map.setWallExtVariant(cell.x, cell.y, wallS.variant, editFloor)
          applyOptions(cell.x, cell.y, 'wallExt', layers.wallS)
        }
        game().markWallDirty(cell.x, cell.y)
      }
      if (wallN) {
        map.setWallInt(cell.x, cell.y, wallN.tileId, editFloor)
        if (wallN.tileId) {
          map.setWallIntVariant(cell.x, cell.y, wallN.variant, editFloor)
          applyOptions(cell.x, cell.y, 'wallInt', layers.wallN)
        }
        game().markWallDirty(cell.x, cell.y)
      }
      if (wallE !== null || wallW !== null) {
        const sides = { ...(map.sidesAt(cell.x, cell.y, editFloor) ?? {}) }
        if (wallE === true) sides.e = true
        else if (wallE === false) delete sides.e
        if (wallW === true) sides.w = true
        else if (wallW === false) delete sides.w
        map.setSides(cell.x, cell.y, editFloor, sides)
        game().markWallDirty(cell.x, cell.y)
      }
      if (roof) {
        map.setRoof(cell.x, cell.y, roof.tileId, editFloor)
        if (roof.tileId) {
          map.setRoofVariant(cell.x, cell.y, roof.variant, editFloor)
          applyOptions(cell.x, cell.y, 'roof', layers.roof)
        }
        game().setRoof(cell.x, cell.y)
      }
    }

    // Un changement de sol ou de revêtement déplace les raccords autour.
    if (ground || surface) {
      for (const cell of targets) this.refreshSurfaceVariantsAround(cell.x, cell.y, editFloor)
    }

    // Les clôtures sont des décors autotile : recalcule leurs raccords.
    if (decor) {
      const affected = new Set<string>()
      for (const cell of targets) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const x = cell.x + dx
            const y = cell.y + dy
            if (map.isInside(x, y)) affected.add(`${x},${y}`)
          }
        }
      }
      for (const key of affected) {
        const [x, y] = key.split(',').map((part) => Number.parseInt(part, 10)) as [number, number]
        const decorId = map.decorAt(x, y, editFloor)
        if (decorId && tiles.get(decorId)?.meta.autotile === 'fence16') {
          map.setDecorVariant(
            x,
            y,
            fenceVariant((dx, dy) => map.decorAt(x + dx, y + dy, editFloor) === decorId),
            editFloor,
          )
          game().setDecor(x, y)
        }
      }
    }

    // Les murs choisissent leur variante gauche/milieu/droite selon les voisins.
    const wallSides: Array<{ side: WallSide; enabled: boolean }> = [
      { side: 'ext', enabled: Boolean(wallS) },
      { side: 'int', enabled: Boolean(wallN) },
    ]
    for (const { side, enabled } of wallSides) {
      if (!enabled) continue
      const affected = new Set<string>()
      for (const cell of targets) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = cell.x + dx
          if (map.isInside(x, cell.y)) affected.add(`${x},${cell.y}`)
        }
      }
      for (const key of affected) {
        const [x, y] = key.split(',').map((part) => Number.parseInt(part, 10)) as [number, number]
        this.refreshWallVariant(x, y, side)
        game().markWallDirty(x, y)
      }
    }

    this.host.scheduleSave()
  }

  paintSurface(cells: Cell[], id: string | null): void {
    const { map, tiles, game, floor } = this.host
    const editFloor = floor()
    if (!cells.length) return
    const affected = new Set<string>()
    for (const cell of cells) {
      if (!map.isInside(cell.x, cell.y)) continue
      map.setSurface(cell.x, cell.y, id, editFloor)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = cell.x + dx
          const y = cell.y + dy
          if (map.isInside(x, y)) affected.add(`${x},${y}`)
        }
      }
    }
    for (const key of affected) {
      const [x, y] = key.split(',').map((part) => Number.parseInt(part, 10)) as [number, number]
      const surface = map.surfaceAt(x, y, editFloor)
      if (surface && tiles.get(surface)?.meta.autotile === 'blob47') {
        map.setSurfaceVariant(
          x,
          y,
          blobVariant((dx, dy) => this.sameSurfaceAt(x + dx, y + dy, editFloor, surface)),
          editFloor,
        )
      }
      game().setSurface(x, y)
    }
    this.host.scheduleSave()
  }

  paintFence(cells: Cell[], id: string | null): void {
    const { map, tiles, game, floor } = this.host
    const editFloor = floor()
    if (!cells.length) return
    const affected = new Set<string>()
    for (const cell of cells) {
      if (!map.isInside(cell.x, cell.y)) continue
      map.setDecor(cell.x, cell.y, id, editFloor)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = cell.x + dx
          const y = cell.y + dy
          if (map.isInside(x, y)) affected.add(`${x},${y}`)
        }
      }
    }
    for (const key of affected) {
      const [x, y] = key.split(',').map((part) => Number.parseInt(part, 10)) as [number, number]
      const decor = map.decorAt(x, y, editFloor)
      if (decor && tiles.get(decor)?.meta.autotile === 'fence16') {
        map.setDecorVariant(
          x,
          y,
          fenceVariant((dx, dy) => map.decorAt(x + dx, y + dy, editFloor) === decor),
          editFloor,
        )
      }
      game().setDecor(x, y)
    }
    this.host.scheduleSave()
  }

  private wallAtSide(x: number, y: number, side: WallSide): string | null {
    const { map, floor } = this.host
    return side === 'ext'
      ? map.wallExtAt(x, y, floor())
      : map.wallIntAt(x, y, floor())
  }

  private hasWallAt(x: number, y: number, side: WallSide): boolean {
    const wall = this.wallAtSide(x, y, side)
    return wall !== null && this.host.tiles.get(wall)?.meta.role === 'wall'
  }

  private refreshWallVariant(x: number, y: number, side: WallSide): void {
    const { map, tiles, floor } = this.host
    const editFloor = floor()
    const wall = this.wallAtSide(x, y, side)
    if (!wall || tiles.get(wall)?.meta.role !== 'wall') return
    const variant = wallVariant(this.hasWallAt(x - 1, y, side), this.hasWallAt(x + 1, y, side))
    if (side === 'ext') map.setWallExtVariant(x, y, variant, editFloor)
    else map.setWallIntVariant(x, y, variant, editFloor)
  }

  paintWall(cells: Cell[], id: string | null, side: WallPaintSide): void {
    const { map, game, floor } = this.host
    const editFloor = floor()
    if (!cells.length) return
    if (side === 'e' || side === 'w') {
      for (const cell of cells) {
        if (!map.isInside(cell.x, cell.y)) continue
        const sides = { ...(map.sidesAt(cell.x, cell.y, editFloor) ?? {}) }
        if (id) sides[side] = true
        else delete sides[side]
        map.setSides(cell.x, cell.y, editFloor, sides)
        game().markWallDirty(cell.x, cell.y)
      }
      this.host.scheduleSave()
      return
    }
    const other: WallSide = side === 'ext' ? 'int' : 'ext'
    const affected = new Set<string>()
    for (const cell of cells) {
      if (!map.isInside(cell.x, cell.y)) continue
      if (side === 'ext') map.setWallExt(cell.x, cell.y, id, editFloor)
      else map.setWallInt(cell.x, cell.y, id, editFloor)
      if (id) {
        if (other === 'ext') map.setWallExt(cell.x, cell.y, null, editFloor)
        else map.setWallInt(cell.x, cell.y, null, editFloor)
      }
      for (let dx = -1; dx <= 1; dx++) {
        const x = cell.x + dx
        if (map.isInside(x, cell.y)) affected.add(`${x},${cell.y}`)
      }
    }
    for (const key of affected) {
      const [x, y] = key.split(',').map((part) => Number.parseInt(part, 10)) as [number, number]
      this.refreshWallVariant(x, y, side)
      if (id) this.refreshWallVariant(x, y, other)
      game().markWallDirty(x, y)
    }
    this.host.scheduleSave()
  }
}
