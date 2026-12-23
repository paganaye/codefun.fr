import { TILE, WALL_WIDTH } from '@/AppConsts'
import type { DitherMode } from '@/bitmap/quantize'
import { resolveTileCenter, type Orientation, type TileCenter } from './anchor'
import type { ImageColors } from './imageColors'

/** Rectangle de collision exprimé dans le repère de la frame : origine en bas à gauche, y vers le haut. */
export interface CollisionBox {
  x: number
  y: number
  w: number
  h: number
}

/** `false` = aucune collision ; une boîte, ou plusieurs pour une forme en L. */
export type Collision = false | CollisionBox | CollisionBox[]

/** Forme sérialisée d'une boîte de collision : deux coins en repère bas-gauche. */
export interface CollisionCorners {
  x1: number
  y1: number
  x2: number
  y2: number
}

/** Forme JSON d'une collision : coins, `false`, ou tableau de coins. */
export type CollisionJson = false | CollisionCorners | CollisionJson[]

/** Rectangle en pixels de frame, converti pour le rendu : `[x, y, largeur, hauteur]` depuis le haut-gauche. */
export type CollisionRect = [number, number, number, number]

/** Bords utilisés uniquement pour les murs de côté d'une case. */
export interface CellEdges {
  n?: boolean
  e?: boolean
  s?: boolean
  w?: boolean
}

/** Usage d'une même image sur la carte. */
export interface MapUsage {
  type: 'ground' | 'decor'
  orientation?: Orientation
  /** Image point aligned with the tile centre, in frame pixels from bottom-left. */
  tileCenter?: TileCenter
  collision?: Collision
  walkSound?: string
  role?: string
  autotile?: string
  layer?: string
  shadow?: { asset: string; w?: number; h?: number }
  shoreFoam?: string
}

/** Métadonnées d'un asset, stockées dans un fichier `.json` à côté du PNG. */
export interface CodefunTileMeta {
  format: string
  id: string
  name: string
  /** Langue du nom et des textes de l'asset. Hérite du jeu si absente. */
  language?: string
  /** Tags techniques, non affichés aux joueurs (ex. `seed`, `plant`). */
  tags?: string[]
  /** Catégorie choisie dans le schéma du jeu. */
  category?: string
  /** Couleurs UI dérivées du PNG : fond et bordure. */
  colors?: ImageColors
  /** Custom data statique de l'image, lisible par les scripts. */
  custom?: Record<string, unknown>
  /** Usages map de cette image. */
  mapUsages?: MapUsage[]
  /** Root kind used when the asset has no map usage. */
  kind?: string
  /** L'image peut être utilisée comme tuile de carte. Absent = oui. */
  mapUsage?: boolean
  /** Provenance Pipoya (assets importés seulement) : fichier et position d'origine. */
  source?: { file: string; position: string }
  /** Orientation de rendu : horizontale (au sol) ou verticale (face caméra). */
  orientation?: Orientation
  /** Exclusion au sol par défaut (origine bas-gauche, y vers le haut). */
  collision: Collision
  /** Exclusions propres aux variantes ; absent = `collision` commune. */
  variantCollisions?: Collision[]
  /** Slot d'édition prévu pour l'asset : `structure` pour les murs et toits, `surface` pour les revêtements. */
  layer?: string
  /** Autotile que l'outil de peinture doit recalculer (`blob47`). */
  autotile?: string
  /** Famille : `wall` (murs), `roof` (toits), `door` (portes), `window` (fenêtres), `wall-deco` (décorations murales) ou `fence-deco` (décorations de clôture). */
  role?: string
  /** Ombre portée : asset de type décor/effet et dimensions du quad au sol. */
  shadow?: { asset: string; w?: number; h?: number }
  /** Fichier `<id>.shadow.png` présent à côté du PNG. */
  hasShadow?: boolean
  /** Asset d'écume animé, dessiné au bord de cette surface. */
  shoreFoam?: string
  /** Cet élément bloque le passage même sans collision de décor. */
  impassable?: boolean
  /** Sol obtenu en creusant depuis cet asset. */
  digInto?: string
  /** Famille de son de pas pour un sol marchable (`dirt`, `stone`, `water`...). */
  walkSound?: string
  /** Coût de passage pour le pathfinding. Absent = 1. Plus grand = évité. */
  walkCost?: number
  /** Image point aligned with the tile centre, in frame pixels from bottom-left. */
  tileCenter?: TileCenter
  footprint: [number, number]
  w: number
  h: number
  anim: number
  variants: number
  fps?: number
  loop?: boolean
  /** Mode de rendu couleur de l'asset. */
  dither?: DitherMode
}

/** Convertit deux coins normalisés en boîte interne `x, y, w, h`. */
export function boxFromCorners(corners: CollisionCorners): CollisionBox {
  const x = Math.min(corners.x1, corners.x2)
  const y = Math.min(corners.y1, corners.y2)
  return {
    x,
    y,
    w: Math.abs(corners.x2 - corners.x1),
    h: Math.abs(corners.y2 - corners.y1),
  }
}

/** Convertit une boîte interne en deux coins pour le JSON et l'éditeur. */
export function cornersFromBox(box: CollisionBox): CollisionCorners {
  return { x1: box.x, y1: box.y, x2: box.x + box.w, y2: box.y + box.h }
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function boxFromJson(value: unknown): CollisionBox | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  if (
    finiteNumber(raw.x1) && finiteNumber(raw.y1) &&
    finiteNumber(raw.x2) && finiteNumber(raw.y2)
  ) {
    return boxFromCorners({ x1: raw.x1, y1: raw.y1, x2: raw.x2, y2: raw.y2 })
  }
  return null
}

/** Lit une collision JSON à coins `{x1,y1,x2,y2}`. */
export function collisionFromJson(value: unknown): Collision {
  if (value === false || value === null || value === undefined) return false
  if (Array.isArray(value)) {
    const boxes = value.map(boxFromJson).filter((box): box is CollisionBox => box !== null)
    return boxes.length ? boxes : false
  }
  return boxFromJson(value) ?? false
}

/** Sérialise une collision interne vers le format JSON à coins. */
export function collisionToJson(collision: Collision): CollisionJson {
  if (collision === false) return false
  if (Array.isArray(collision)) return collision.map(cornersFromBox)
  return cornersFromBox(collision)
}

function finitePoint(value: unknown): value is TileCenter {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const point = value as Record<string, unknown>
  return finiteNumber(point.x) && finiteNumber(point.y)
}

/** Normalise les métadonnées lues du disque ou d'un bundle. */
export function normalizeTileMeta(raw: unknown): CodefunTileMeta {
  const source = { ...(raw as Record<string, unknown>) }
  const orientation = source.orientation === 'horizontal' || source.orientation === 'vertical'
    ? source.orientation
    : undefined
  const tileCenter = resolveTileCenter({
    orientation,
    tileCenter: finitePoint(source.tileCenter) ? source.tileCenter : undefined,
    kind: typeof source.kind === 'string' ? source.kind : undefined,
    role: typeof source.role === 'string' ? source.role : undefined,
  })
  const collision = collisionFromJson(source.collision)
  const variantCollisions = Array.isArray(source.variantCollisions)
    ? source.variantCollisions.map(collisionFromJson)
    : undefined
  const mapUsages = Array.isArray(source.mapUsages)
    ? source.mapUsages.map((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return entry
        const usage = { ...(entry as Record<string, unknown>) }
        if ('collision' in usage) usage.collision = collisionFromJson(usage.collision)
        usage.tileCenter = resolveTileCenter({
          orientation: usage.orientation === 'horizontal' || usage.orientation === 'vertical'
            ? usage.orientation
            : orientation,
          tileCenter: finitePoint(usage.tileCenter) ? usage.tileCenter : undefined,
        })
        return usage
      })
    : undefined
  return {
    ...source,
    collision,
    ...(variantCollisions ? { variantCollisions } : {}),
    ...(mapUsages ? { mapUsages } : {}),
    tileCenter,
  } as unknown as CodefunTileMeta
}

/** Sérialise les métadonnées internes vers le JSON à coins + tileCenter. */
export function serializeTileMeta(meta: CodefunTileMeta): Record<string, unknown> {
  const {
    hasShadow: _hasShadow,
    ...rest
  } = meta as CodefunTileMeta & {
    hasShadow?: unknown
  }
  const tileCenter = resolveTileCenter(meta)
  const mapUsages = meta.mapUsages?.map((usage) => ({
    ...usage,
    ...(usage.collision !== undefined ? { collision: collisionToJson(usage.collision) } : {}),
    ...(usage.tileCenter ? { tileCenter: { ...usage.tileCenter } } : {}),
  }))
  return {
    ...rest,
    collision: collisionToJson(meta.collision),
    ...(meta.variantCollisions
      ? { variantCollisions: meta.variantCollisions.map(collisionToJson) }
      : {}),
    ...(mapUsages ? { mapUsages } : {}),
    tileCenter: { ...tileCenter },
  }
}

/** Collision effective de l'asset pour une variante donnée. */
export function collisionAt(meta: CodefunTileMeta, variant = 0): Collision {
  const index = Math.max(0, Math.trunc(variant))
  return meta.variantCollisions?.[index] ?? meta.collision ?? false
}

/** Boîtes composant une collision, dans l'ordre de déclaration. */
export function collisionBoxes(collision: Collision): CollisionBox[] {
  if (collision === false) return []
  return Array.isArray(collision) ? collision : [collision]
}

/** Vrai si cette collision bloque quelque part. */
export function collisionBlocks(collision: Collision): boolean {
  return collisionBoxes(collision).some((box) => box.w > 0 && box.h > 0)
}

/** Vrai si l'asset bloque le passage. */
export function tileBlocks(meta: CodefunTileMeta, variant?: number): boolean {
  if (variant !== undefined) return collisionBlocks(collisionAt(meta, variant))
  const count = Math.max(1, meta.variants)
  for (let index = 0; index < count; index++) {
    if (collisionBlocks(collisionAt(meta, index))) return true
  }
  return false
}

/** Rectangles des murs latéraux d'une case. */
export function edgeRects(edges: CellEdges, width = TILE, height = TILE): CollisionRect[] {
  const rects: CollisionRect[] = []
  if (edges.n) rects.push([0, 0, width, WALL_WIDTH])
  if (edges.s) rects.push([0, height - WALL_WIDTH, width, WALL_WIDTH])
  if (edges.w) rects.push([0, 0, WALL_WIDTH, height])
  if (edges.e) rects.push([width - WALL_WIDTH, 0, WALL_WIDTH, height])
  return rects
}
