import type { Cell } from './path'
import type { CellSides, DzValue, FlipMode, TileOffset } from './GameMap'

export type PaintShape = 'free' | 'rect' | 'circle'

/** Couches applicables en une fois par l'outil Clone. */
/** Valeur de `tileId` utilisée par le clone pour vider une couche. */
export const PAINT_CLONE_NONE = '__none__'

export type PaintCloneLayer =
  | 'ground'
  | 'surface'
  | 'decor'
  | 'wallS'
  | 'wallN'
  | 'wallE'
  | 'wallW'
  | 'roof'
  | 'walk'
  | 'interact'
  | 'elevation'
  | 'npc'
  | 'variables'

export interface PaintCloneLayerState {
  enabled: boolean
  tileId: string
  variant: number
  /** Script appliqué par les couches `walk` et `interact`. */
  code?: string
  /** Élévation appliquée par la couche `elevation` (plat ou pente). */
  dz?: DzValue
  /** Type de PNJ appliqué par la couche `npc` ; vide = retirer. */
  npcId?: string
  /** Surcharges appliquées aux placements PNJ peints. */
  hostile?: boolean
  action?: string
  engage?: number
  interact?: string
  movement?: string
  /** Variables de case appliquées par la couche `variables`. */
  data?: Record<string, unknown>
  /** Valeur booléenne des couches `wallE` et `wallW`. */
  flag?: boolean
  /** Teinte appliquée à la couche d'asset. */
  tint?: string | null
  /** Miroir appliqué à la couche d'asset. */
  flip?: FlipMode | null
  /** Décalage appliqué à la couche d'asset. */
  offset?: TileOffset
}

export type PaintCloneLayers = Record<PaintCloneLayer, PaintCloneLayerState>

/** Côté d'un mur : extérieur (arête sud) ou intérieur (arête nord). */
export type WallSide = 'ext' | 'int'
export type WallPaintSide = WallSide | 'e' | 'w'

/** Couches peignables d'une case, telles qu'elles sont avant un trait (undo). */
export interface PaintSurface {
  groundId: string | null
  groundVariant: number
  surfaceId: string | null
  surfaceVariant: number
  decorId: string | null
  decorVariant: number
  wallId: string | null
  wallVariant: number
  wallIntId: string | null
  wallIntVariant: number
  roofId: string | null
  roofVariant: number
  indoor: boolean
  sides: CellSides
}

/** Édition d'une case : seuls les champs présents sont écrits. */
export interface PaintCellEdit {
  x: number
  y: number
  groundId?: string | null
  groundVariant?: number
  surfaceId?: string | null
  surfaceVariant?: number
  decorId?: string | null
  decorVariant?: number
  wallId?: string | null
  wallVariant?: number
  wallIntId?: string | null
  wallIntVariant?: number
  roofId?: string | null
  roofVariant?: number
  indoor?: boolean
  sides?: CellSides
}

/** Cases d'une ligne entre deux points, extrémités incluses. */
export function lineCells(start: Cell, end: Cell): Cell[] {
  const cells: Cell[] = []
  let x = start.x
  let y = start.y
  const dx = Math.abs(end.x - start.x)
  const dy = -Math.abs(end.y - start.y)
  const stepX = start.x < end.x ? 1 : -1
  const stepY = start.y < end.y ? 1 : -1
  let error = dx + dy
  for (;;) {
    cells.push({ x, y })
    if (x === end.x && y === end.y) break
    const doubled = error * 2
    if (doubled >= dy) {
      error += dy
      x += stepX
    }
    if (doubled <= dx) {
      error += dx
      y += stepY
    }
  }
  return cells
}

/**
 * Cases couvertes par un geste.
 * `free` relie le dernier point au nouveau ; `rect` et `circle` prennent les
 * deux coins du glisser. Le cercle est l'ellipse inscrite dans ce rectangle.
 */
export function shapeCells(shape: PaintShape, start: Cell, end: Cell): Cell[] {
  if (shape === 'free') return lineCells(start, end)

  const minX = Math.min(start.x, end.x)
  const maxX = Math.max(start.x, end.x)
  const minY = Math.min(start.y, end.y)
  const maxY = Math.max(start.y, end.y)
  const cells: Cell[] = []

  if (shape === 'rect') {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) cells.push({ x, y })
    }
    return cells
  }

  const centerX = (minX + maxX + 1) / 2
  const centerY = (minY + maxY + 1) / 2
  const radiusX = (maxX - minX + 1) / 2
  const radiusY = (maxY - minY + 1) / 2
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const nx = (x + 0.5 - centerX) / radiusX
      const ny = (y + 0.5 - centerY) / radiusY
      if (nx * nx + ny * ny <= 1) cells.push({ x, y })
    }
  }
  return cells
}

export type RoofType = 'gable' | 'side'

export interface StampCell {
  x: number
  y: number
  variant: number
}

/** Pièces du pignon par colonne, dans l'ordre de la planche : haut, remplissage, bas. */
const GABLE_LEFT = { top: 0, fill: 1, bottom: 2 }
const GABLE_CENTER = { top: 3, fill: 4, bottom: 5 }
const GABLE_RIGHT = { top: 6, fill: 7, bottom: 8 }

/** Variantes de toit de côté, dans l'ordre de la planche (base 0). */
const ROOF_SIDE_BACK = 9
const ROOF_SIDE_TOP = 10
const ROOF_SIDE_FRONT_MIDDLE = 11
const ROOF_SIDE_FRONT_BOTTOM = 12

/**
 * Répartition verticale d'un toit de côté, du plus grand y au plus petit y.
 * Une colonne de 1 utilisera le haut, une de 2 le haut et le bas, puis les
 * rangées intermédiaires se partagent entre arrière et avant centre.
 */
export function sideRoofVariants(length: number): number[] {
  const count = Math.max(0, Math.round(length))
  if (count === 0) return []
  if (count === 1) return [ROOF_SIDE_TOP]
  if (count === 2) return [ROOF_SIDE_TOP, ROOF_SIDE_FRONT_BOTTOM]
  const fill = count - 2
  const back = Math.floor(fill / 2)
  const frontMiddle = fill - back
  return [
    ...Array.from({ length: back }, () => ROOF_SIDE_BACK),
    ROOF_SIDE_TOP,
    ...Array.from({ length: frontMiddle }, () => ROOF_SIDE_FRONT_MIDDLE),
    ROOF_SIDE_FRONT_BOTTOM,
  ]
}

/**
 * Cases d'un toit posé au clic. `centerX`/`baseY` = centre de la base.
 * Le pignon est un chevron : `largeur` colonnes (paire → +1) de `profondeur`
 * cases, chaque colonne s'éloignant du centre descendant d'une case. Les
 * pièces de remplissage (2/5/8) s'empilent entre le haut et le bas.
 * Le côté est une bande `largeur × hauteur`, une variante par rangée (10-13).
 */
export function roofStampCells(
  type: RoofType,
  centerX: number,
  baseY: number,
  width: number,
  height: number,
): StampCell[] {
  if (type === 'gable') {
    const requested = Math.max(1, Math.round(width))
    const columns = requested % 2 === 0 ? requested + 1 : requested
    const depth = Math.max(2, Math.round(height))
    const half = (columns - 1) / 2
    // Repère sud-ouest : le sommet est vers le nord (y plus grand).
    const ridgeY = baseY + depth + half - 1
    const cells: StampCell[] = []
    for (let offset = -half; offset <= half; offset++) {
      const parts =
        offset === 0 ? GABLE_CENTER : offset < 0 ? GABLE_LEFT : GABLE_RIGHT
      const columnTop = ridgeY - Math.abs(offset)
      for (let row = 0; row < depth; row++) {
        const variant =
          row === 0 ? parts.top : row === depth - 1 ? parts.bottom : parts.fill
        cells.push({ x: centerX + offset, y: columnTop - row, variant })
      }
    }
    return cells
  }

  const cells: StampCell[] = []
  const rows = sideRoofVariants(Math.max(1, Math.round(height)))
  const columns = Math.max(1, Math.round(width))
  const left = centerX - Math.floor((columns - 1) / 2)
  for (let row = 0; row < rows.length; row++) {
    // La première rangée est le haut du toit, la dernière sa base au sud.
    const y = baseY + rows.length - 1 - row
    const variant = rows[row]!
    for (let i = 0; i < columns; i++) cells.push({ x: left + i, y, variant })
  }
  return cells
}
