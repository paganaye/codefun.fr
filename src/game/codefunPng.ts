import { TILE, WALL_WIDTH } from '@/AppConsts'
import { resolveTileCenter, type Orientation, type TileCenter } from './anchor'
import type { ImageColors } from './imageColors'
import type { FilterOp } from './imageFilters'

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

/** A usage entry references either a saved filter preset or inline operations. */
export type UsageFilter =
  | { preset: string }
  | { ops: FilterOp[] }

/** Rendering mode available to one usage. */
export type UsageDitherMode = 'bayer2' | 'bayer3' | 'bayer4' | 'nearest' | 'truecolor'

/** Named rendering of an image, optionally usable on the map and/or as an item. */
export interface AssetUsage {
  id: string
  name: string
  /** Map use type of this usage. At most one map type per usage. */
  map?: 'ground' | 'decor'
  /** True when this usage is linked to the bag item in `itemId`. */
  item?: boolean
  itemId?: string
  filters?: UsageFilter[]
  category?: string
  tags?: string[]
  dither?: UsageDitherMode
  /** Map settings, only meaningful when `map` is defined. */
  orientation?: Orientation
  /** Image point aligned with the tile centre, in frame pixels from bottom-left. */
  tileCenter?: TileCenter
  collision?: Collision
  variantCollisions?: Collision[]
  walkSound?: string
  walkCost?: number
  role?: string
  autotile?: string
  layer?: string
  shadow?: { asset: string; w?: number; h?: number }
  shoreFoam?: string
  impassable?: boolean
  digInto?: string
}

/** @deprecated Use AssetUsage. */
export type MapUsage = AssetUsage

/** A usage projected into the runtime tile shape. */
export interface UsageTileSource {
  image: CodefunTileMeta
  usage: AssetUsage
  filters: FilterOp[]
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
  /** Named usages of this image. */
  usages?: AssetUsage[]
  /** Root kind used when the asset has no map usage. */
  kind?: string
  /** L'image peut être utilisée comme tuile de carte. Absent = oui. */
  mapUsage?: boolean
  /** Provenance Pipoya (assets importés seulement) : fichier et position d'origine. */
  source?: { file: string; position: string }
  /** Orientation de rendu : horizontale (au sol) ou verticale (face caméra). */
  orientation?: Orientation
  /** Exclusion au sol par défaut (origine bas-gauche, y vers le haut). */
  collision?: Collision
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
  dither?: UsageDitherMode
  /** Resolved filter operations for a projected usage tile. Runtime only. */
  renderOps?: FilterOp[]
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

function normalizeUsageFilter(value: unknown): UsageFilter | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const entry = value as Record<string, unknown>
  if (typeof entry.preset === 'string' && entry.preset.trim()) {
    return { preset: entry.preset.trim() }
  }
  if (Array.isArray(entry.ops)) {
    return { ops: entry.ops as FilterOp[] }
  }
  return null
}

function normalizeUsage(
  value: unknown,
  image: { id: string; name?: string; w?: number; h?: number },
): AssetUsage | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (!id) return null
  const map =
    raw.map === 'ground' || raw.map === 'decor' ? raw.map : undefined
  const item = raw.item === true
  if (!map && !item) return null
  const orientation =
    raw.orientation === 'horizontal' || raw.orientation === 'vertical'
      ? raw.orientation
      : undefined
  const tileCenter = resolveTileCenter({
    orientation,
    tileCenter: finitePoint(raw.tileCenter) ? raw.tileCenter : undefined,
    kind: map,
    role: typeof raw.role === 'string' ? raw.role : undefined,
  })
  const variantCollisions = Array.isArray(raw.variantCollisions)
    ? raw.variantCollisions.map(collisionFromJson)
    : undefined
  const filters = Array.isArray(raw.filters)
    ? raw.filters
        .map(normalizeUsageFilter)
        .filter((entry): entry is UsageFilter => entry !== null)
    : []
  const tags = Array.isArray(raw.tags)
    ? [...new Set(raw.tags
        .filter((tag): tag is string => typeof tag === 'string')
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean))]
    : []
  const name =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim().slice(0, 60)
      : typeof image.name === 'string' && image.name.trim()
        ? image.name.trim().slice(0, 60)
        : id
  return {
    id,
    name,
    ...(map ? { map } : {}),
    ...(item ? { item: true } : {}),
    ...(typeof raw.itemId === 'string' && raw.itemId.trim()
      ? { itemId: raw.itemId.trim() }
      : {}),
    ...(filters.length ? { filters } : {}),
    ...(typeof raw.category === 'string' && raw.category.trim()
      ? { category: raw.category.trim().slice(0, 32) }
      : {}),
    ...(tags.length ? { tags } : {}),
    ...(raw.dither === 'bayer2' || raw.dither === 'bayer3' ||
    raw.dither === 'bayer4' || raw.dither === 'nearest' || raw.dither === 'truecolor'
      ? { dither: raw.dither }
      : {}),
    ...(map
      ? {
          orientation,
          tileCenter,
          collision: collisionFromJson(raw.collision),
          ...(variantCollisions ? { variantCollisions } : {}),
          ...(typeof raw.walkSound === 'string' && raw.walkSound.trim()
            ? { walkSound: raw.walkSound.trim() }
            : {}),
          ...(finiteNumber(raw.walkCost)
            ? { walkCost: Math.min(1000, Math.max(1, Math.round(raw.walkCost))) }
            : {}),
          ...(typeof raw.role === 'string' && raw.role.trim()
            ? { role: raw.role.trim() }
            : {}),
          ...(typeof raw.autotile === 'string' && raw.autotile.trim()
            ? { autotile: raw.autotile.trim() }
            : {}),
          ...(typeof raw.layer === 'string' && raw.layer.trim()
            ? { layer: raw.layer.trim() }
            : {}),
          ...(raw.shadow && typeof raw.shadow === 'object' &&
          !Array.isArray(raw.shadow) &&
          typeof (raw.shadow as { asset?: unknown }).asset === 'string'
            ? {
                shadow: {
                  ...(raw.shadow as { asset: string; w?: number; h?: number }),
                },
              }
            : {}),
          ...(typeof raw.shoreFoam === 'string' && raw.shoreFoam.trim()
            ? { shoreFoam: raw.shoreFoam.trim() }
            : {}),
          ...(raw.impassable === true ? { impassable: true } : {}),
          ...(typeof raw.digInto === 'string' && raw.digInto.trim()
            ? { digInto: raw.digInto.trim() }
            : {}),
        }
      : {}),
  }
}

function serializeUsageFilter(filter: UsageFilter): Record<string, unknown> {
  return 'preset' in filter ? { preset: filter.preset } : { ops: filter.ops }
}

function serializeUsage(usage: AssetUsage): Record<string, unknown> {
  return {
    ...usage,
    ...(usage.collision !== undefined ? { collision: collisionToJson(usage.collision) } : {}),
    ...(usage.variantCollisions
      ? { variantCollisions: usage.variantCollisions.map(collisionToJson) }
      : {}),
    ...(usage.tileCenter ? { tileCenter: { ...usage.tileCenter } } : {}),
    ...(usage.filters ? { filters: usage.filters.map(serializeUsageFilter) } : {}),
  }
}

/** Projects a named usage into the runtime tile shape. */
export function usageTileMeta(image: CodefunTileMeta, usage: AssetUsage): CodefunTileMeta {
  const orientation =
    usage.orientation ?? (usage.map === 'ground' ? 'horizontal' : 'vertical')
  return {
    ...image,
    id: usage.id,
    name: usage.name,
    kind: usage.map ?? 'decor',
    mapUsage: usage.map !== undefined,
    tags: usage.tags,
    category: usage.category,
    custom: image.custom,
    usages: undefined,
    collision: usage.collision ?? false,
    ...(usage.variantCollisions ? { variantCollisions: usage.variantCollisions } : {}),
    orientation,
    ...(usage.tileCenter ? { tileCenter: usage.tileCenter } : {}),
    ...(usage.layer ? { layer: usage.layer } : {}),
    ...(usage.role ? { role: usage.role } : {}),
    ...(usage.autotile ? { autotile: usage.autotile } : {}),
    ...(usage.walkSound ? { walkSound: usage.walkSound } : {}),
    ...(usage.walkCost !== undefined ? { walkCost: usage.walkCost } : {}),
    ...(usage.shadow ? { shadow: usage.shadow } : {}),
    ...(usage.shoreFoam ? { shoreFoam: usage.shoreFoam } : {}),
    ...(usage.impassable ? { impassable: true } : {}),
    ...(usage.digInto ? { digInto: usage.digInto } : {}),
    ...(usage.dither ? { dither: usage.dither } : {}),
  }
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
  const usages = Array.isArray(source.usages)
    ? source.usages
        .map((entry) => normalizeUsage(entry, {
          id: typeof source.id === 'string' ? source.id : '',
          name: typeof source.name === 'string' ? source.name : undefined,
        }))
        .filter((entry): entry is AssetUsage => entry !== null)
    : undefined
  if (usages?.length) {
    return {
      ...source,
      ...(usages ? { usages } : {}),
    } as unknown as CodefunTileMeta
  }
  return {
    ...source,
    collision,
    ...(variantCollisions ? { variantCollisions } : {}),
    tileCenter,
  } as unknown as CodefunTileMeta
}

/** Sérialise les métadonnées internes vers le JSON à coins + tileCenter. */
export function serializeTileMeta(meta: CodefunTileMeta): Record<string, unknown> {
  const {
    hasShadow: _hasShadow,
    usages,
    renderOps: _renderOps,
    kind: _kind,
    mapUsage: _mapUsage,
    tags: _tags,
    category: _category,
    orientation: _orientation,
    collision: _collision,
    variantCollisions: _variantCollisions,
    layer: _layer,
    autotile: _autotile,
    role: _role,
    shadow: _shadow,
    shoreFoam: _shoreFoam,
    impassable: _impassable,
    digInto: _digInto,
    walkSound: _walkSound,
    walkCost: _walkCost,
    tileCenter: _tileCenter,
    dither: _dither,
    ...rest
  } = meta as CodefunTileMeta & {
    hasShadow?: unknown
  }
  return {
    ...rest,
    ...(usages
      ? { usages: usages.map(serializeUsage) }
      : {}),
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
