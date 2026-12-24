import { DEBUG, DZ_STEP, FLOOR_HEIGHT, MAX_DZ, MIN_DZ, TILE, TILE_OFFSET_MAX, TILE_OFFSET_MIN } from '@/AppConsts'
import { collisionAt, collisionBoxes, edgeRects, tileBlocks, type AssetUsage, type CodefunTileMeta, type MapUsage } from './codefunPng'
import { resolveAnchor, type AssetAnchor } from './anchor'
import { isVarValue, type VarRecord } from './variables'
import { isValidId } from '../../shared/ids.mjs'
import { formatTileRef, parseTileRef } from './tileRef'
import type { ImageColors } from './imageColors'

export type ScriptTrigger = 'walk' | 'interact'

/** Rectangle en pixels du jeu. */
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/** Hauteurs des quatre coins d'une pente : NW, NE, SW, SE. */
export type DzCorners = [number, number, number, number]

/** Élévation d'une case : un nombre pour un sol plat, quatre coins pour une pente. */
export type DzValue = number | DzCorners

/** Miroir explicite d'une case, par axe. */
export type FlipMode = 'x' | 'y' | 'xy'

/**
 * Couche d'un élément dans la pile d'une case.
 * `wallExt` = mur extérieur (arête sud, la façade coupée en vue intérieure),
 * `wallInt` = mur intérieur (arête nord, visible depuis l'intérieur).
 * Le fichier garde les clés `wallS` / `wallN` : elles nomment la position.
 */
export type MapLayer = 'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor'

/** Décalage local optionnel d'une couche ; absent = zéro. */
export interface TileOffset {
  x?: number
  y?: number
  z?: number
}

/** Acteur occupant une ou plusieurs cases (runtime uniquement). */
export interface MapOccupant {
  readonly occupantKind: 'player' | 'npc' | 'remote'
  readonly occupantId: string
  readonly floor: number
  /** Rectangle courant en pixels du jeu (repère top-down). */
  readonly occupantRect: Rect
  /** Un cadavre ou un acteur intangible ne bloque ni les pas ni les chemins. */
  readonly blocksMovement: boolean
}

/** Un élément de la pile d'une case. */
export interface MapItem {
  /** Identifiant d'asset du jeu (le PNG + son JSON codefun). */
  asset: string
  /** Hauteur de la base, en unités du jeu : 0 = RDC, 96 = étage 1… */
  floor: number
  /** Variante de la tuile (0 par défaut). */
  variant?: number
  /** Miroir explicite de la case : `x`, `y` ou `xy`. */
  flip?: FlipMode
  /** Teinte multiplicative explicite de cette case, en notation CSS. */
  tint?: string
  /** Décalage x/y/z propre à cette instance de tuile. */
  offset?: TileOffset
  /** Couche ; déduite de l'asset si absente. */
  layer?: MapLayer
  /** Acteurs vivants sur cette case/floor ; runtime uniquement, jamais sérialisé. */
  occupants?: MapOccupant[] | null
}

/** Script attaché à une case, à une hauteur donnée. */
export interface MapScript {
  floor: number
  on: ScriptTrigger
  code: string
}

/** PNJ placé au démarrage sur une case. Le type référence `npcs/<id>.json`. */
export interface MapNpc {
  /** Identifiant local de l'instance pour un mob, ex. `npc4`. */
  id?: string
  /** Fiche People référencée par son id de catalogue. */
  char?: string
  /** Définition de Mob référencée par son id de catalogue. */
  npc?: string
  /** Nom propre à cette instance ; absent = nom du type, puis suffixe 2, 3... */
  name?: string
  /** PNJ hostile : compatibilité, remplacé par `action`. */
  hostile?: boolean
  /** Peut être poussé d'une case par le joueur. */
  pushable?: boolean
  /** Libellé du prompt : parler, attaquer, fouiller... */
  action?: string
  /** 0 = Espace seulement, n = déclenchement auto à n cases devant. */
  engage?: number
  /** Code exécuté quand le joueur actionne le PNJ. */
  interact?: string
  /** Code de déplacement lancé à l'apparition. */
  movement?: string
  /** Initial values for instance vars, overrides the NPC type defaults. */
  vars?: VarRecord
}

/** PNJ tel qu'écrit dans une case de `map.json`. */
export interface MapNpcData {
  id?: string
  char?: string
  npc?: string
  name?: string
  hostile?: boolean
  pushable?: boolean
  action?: string
  engage?: number
  interact?: string[] | string
  movement?: string[] | string
  /** Initial runtime vars overriding the type defaults. */
  vars?: VarRecord
  [key: string]: unknown
}

/**
 * Murs de côté d'une case : une bande de 2 px sur le bord, non dessinée.
 * Seuls `e` / `w` sont stockés : `n` / `s` sont déduits des murs `wallN` /
 * `wallS` posés sur la case (un mur intérieur bloque le nord, un extérieur
 * le sud).
 */
export interface CellSides {
  n?: boolean
  e?: boolean
  s?: boolean
  w?: boolean
}

/** Tout ce que contient une case, du bas vers le haut. */
export interface MapCell {
  stack: MapItem[]
  scripts?: MapScript[]
  /** PNJ de départ par hauteur d'étage. */
  npcs?: Record<number, MapNpc>
  /** Données de case par défaut, par hauteur d'étage. */
  data?: Record<number, Record<string, unknown>>
  /** Catégorie statique de la tile, par hauteur d'étage. */
  category?: Record<number, string>
  /** Tags statiques de la tile, par hauteur d'étage. */
  tags?: Record<number, string[]>
  /** Custom data statique de la tile, par hauteur d'étage. */
  custom?: Record<number, Record<string, unknown>>
  /** Alias de case par hauteur d'étage. */
  aliases?: Record<number, string>
  title?: string
  /** Murs de côté par hauteur floor. */
  sides?: Record<number, CellSides>
  /** Intérieur par hauteur floor : on masque les étages au-dessus. */
  indoor?: Record<number, boolean>
  /** Élévation locale par hauteur d'étage : nombre (plat) ou quatre coins (pente). */
  dzs?: Record<number, DzValue>
}

/**
 * Modèle interne : les étages ne sont pas des objets, ce sont des hauteurs `floor`.
 * Une case est `cells[y][x]` ; `null` = case vide.
 */
export interface NamedTile {
  x: number
  y: number
  floor: number
}

/** Modification propre à l'instance d'un joueur, appliquée par-dessus la carte. */
export interface TileOverride {
  ground?: string | null
  groundVariant?: number
  decor?: string | null
  decorVariant?: number
  decorTint?: string | null
  decorFlip?: FlipMode | null
  decorOffset?: TileOffset | null
  surface?: string | null
  surfaceVariant?: number
  data?: Record<string, unknown>
}

export interface MapModel {
  game: string
  id: string
  /** Version incrémentée à chaque sauvegarde de la carte. */
  version: number
  name: string
  size: { x: number; y: number }
  /** Pieds du joueur : x, y en cases, floor = index d'étage (0 = RDC). */
  spawn: { x: number; y: number; floor: number }
  /** Musique de fond de la carte, par identifiant d'asset audio. */
  music?: string
  /** Catégorie de la carte, choisie dans le schéma du jeu. */
  category?: string
  /** Tags de la carte, choisis dans le schéma du jeu. */
  tags?: string[]
  /** Custom data statique de la carte, lisible par les scripts. */
  custom?: Record<string, unknown>
  /** Variables persistantes propres à cette carte. */
  mapvars: VarRecord
  /** Déclarations et hook `on_enter_map(firstTime)`. */
  script?: string
  /** Tuiles nommées de la carte, résolues comme des variables de script. */
  namedTiles?: Record<string, NamedTile>
  cells: Array<Array<MapCell | null>>
}

/**
 * Contenu d'une case à une hauteur donnée, tel qu'écrit dans `map.json`.
 * C'est le squelette durable d'un `TileInfo` : identifiants, variantes, murs,
 * scripts - sans libellés ni aperçu.
 */
export interface CellData {
  ground?: string
  groundFlip?: FlipMode
  groundTint?: string
  groundOffset?: TileOffset
  surface?: string
  surfaceFlip?: FlipMode
  surfaceTint?: string
  surfaceOffset?: TileOffset
  /** Mur extérieur (couche `wallExt`, arête sud). */
  wallS?: string
  wallSFlip?: FlipMode
  wallSTint?: string
  wallSOffset?: TileOffset
  /** Mur intérieur (couche `wallInt`, arête nord). */
  wallN?: string
  wallNFlip?: FlipMode
  wallNTint?: string
  wallNOffset?: TileOffset
  roof?: string
  roofFlip?: FlipMode
  roofTint?: string
  roofOffset?: TileOffset
  decor?: string
  decorFlip?: FlipMode
  decorTint?: string
  decorOffset?: TileOffset
  sides?: CellSides
  /** Case intérieure : le rendu masque les étages au-dessus. */
  indoor?: boolean
  /** Plat : un nombre. Pente : `[nw, ne, sw, se]`. */
  dz?: DzValue
  /** Source découpé en lignes, sans `\n` dans le JSON. */
  scripts?: { walk?: string[]; interact?: string[] }
  /** PNJ de départ sur cette case. */
  npc?: MapNpcData
  /** Alias de case exposé comme constante de script. */
  alias?: string
  /** Valeurs par défaut de `tile.data` pour cette case et cet étage. */
  data?: Record<string, unknown>
  /** Catégorie statique de la tile. */
  category?: string
  /** Tags statiques de la tile. */
  tags?: string[]
  /** Custom data statique de la tile. */
  custom?: Record<string, unknown>
}

/**
 * Fichier d'une carte : une entrée par case et par hauteur, clé `"x,y,floor"`.
 * C'est le seul format lu et écrit.
 */
export interface MapData {
  format: 'codefun-map@5'
  game: string
  id: string
  /** Version de la carte, absente des anciens fichiers. */
  version?: number
  name: string
  /** Langue du texte source de cette carte. Hérite du jeu si absente. */
  language?: string
  size: { x: number; y: number }
  spawn: { x: number; y: number; floor: number }
  /** Musique de fond de la carte, par identifiant d'asset audio. */
  music?: string
  /** Catégorie de la carte, choisie dans le schéma du jeu. */
  category?: string
  /** Tags de la carte, choisis dans le schéma du jeu. */
  tags?: string[]
  /** Custom data statique de la carte, lisible par les scripts. */
  custom?: Record<string, unknown>
  cells: Record<string, CellData>
  /** Alias de tuiles, clé `"x,y"`. */
  tile_aliases?: Record<string, string>
  /** Variables persistantes propres à cette carte. */
  mapvars?: VarRecord
  /** Déclarations et hook `on_enter_map(firstTime)`, découpés en lignes. */
  script?: string[]
  /** Tuiles nommées de la carte, clé = identifiant de variable. */
  namedTiles?: Record<string, NamedTile>
  /** JSON d'assets copiés pour éviter les lectures unitaires en jeu. */
}

export type GameAssetKind = 'ground' | 'decor'

export interface GameAsset {
  id: string
  /** Image file that owns this usage asset. */
  imageId?: string
  name: string
  /** Tags techniques, non affichés aux joueurs. */
  tags?: string[]
  /** Catégorie choisie dans le schéma du jeu. */
  category?: string
  /** Couleurs UI dérivées du PNG : fond et bordure. */
  colors?: ImageColors
  /** Custom data statique de l'image. */
  custom?: Record<string, unknown>
  /** Usages map de cette image. */
  mapUsages?: MapUsage[]
  /** Named usages declared by this image. */
  usages?: AssetUsage[]
  /** L'image peut être utilisée comme tuile de carte. Absent = oui. */
  mapUsage?: boolean
  solid: boolean
  kind: GameAssetKind
  /** Dimensions et variantes du PNG, pour la mini-map runtime. */
  w?: number
  h?: number
  anim?: number
  variants?: number
  autotile?: string
  role?: string
}

/** Vue « éditeur » d'un script : la case porte `at`, le script porte `floor`. */
export interface MapScriptEntry {
  at: [number, number]
  on: ScriptTrigger
  code: string
  floor?: number
}

/** Script de PNJ dans la vue source de la carte. */
export interface MapNpcScriptEntry {
  at: [number, number]
  on: 'movement' | 'interact'
  code: string
  floor?: number
}

export interface TilePoint {
  x: number
  y: number
}


const MAP_LAYERS: readonly MapLayer[] = ['ground', 'surface', 'wallExt', 'wallInt', 'roof', 'decor']

function isMapLayer(value: unknown): value is MapLayer {
  return MAP_LAYERS.includes(value as MapLayer)
}

/** Couches dont les sprites portent des rectangles de blocage. */
const BLOCKING_LAYERS: ReadonlySet<MapLayer> = new Set<MapLayer>(['wallExt', 'wallInt', 'decor'])

/** Nom du champ dans `map.json` pour chaque couche interne. */
const SLOT_OF_LAYER: Record<MapLayer, 'ground' | 'surface' | 'wallS' | 'wallN' | 'roof' | 'decor'> = {
  ground: 'ground',
  surface: 'surface',
  wallExt: 'wallS',
  wallInt: 'wallN',
  roof: 'roof',
  decor: 'decor',
}

/** Seuls les côtés sans mur dessiné sont stockés : N/S viennent des murs. */
function readSides(value: unknown): CellSides | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as CellSides
  const sides: CellSides = {}
  for (const side of ['e', 'w'] as const) {
    if (raw[side] === true) sides[side] = true
  }
  return Object.keys(sides).length ? sides : null
}
/** Élévation locale normalisée : pas de 8, entre -160 et 160. */
function readDz(value: unknown): number {
  const raw = Number(value)
  if (!Number.isFinite(raw)) return 0
  return Math.max(
    MIN_DZ,
    Math.min(MAX_DZ, Math.round(raw / DZ_STEP) * DZ_STEP),
  )
}

/** Élévation normalisée : nombre plat ou quatre coins de pente. */
function readDzValue(value: unknown): DzValue | null {
  if (Array.isArray(value)) {
    if (value.length !== 4) return null
    return value.map(readDz) as DzCorners
  }
  if (typeof value === 'number') return readDz(value)
  return null
}

const LAYER_RANK: Record<MapLayer, number> = {
  ground: 0,
  surface: 1,
  wallExt: 2,
  wallInt: 3,
  decor: 4,
  roof: 5,
}

function readScriptLines(value: unknown): string {
  const lines = Array.isArray(value)
    ? value.filter((line): line is string => typeof line === 'string')
    : typeof value === 'string'
      ? [value]
      : []
  return lines.join('\n').trim()
}

/** Lit un placement de PNJ et sépare les overrides de comportement des vars. */
function readNpcData(value: unknown): MapNpc | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as MapNpcData
  const char = typeof raw.char === 'string' && raw.char.trim() ? raw.char.trim() : ''
  const mob = typeof raw.npc === 'string' && raw.npc.trim() ? raw.npc.trim() : ''
  const rawId = typeof raw.id === 'string' ? raw.id.trim() : ''
  const id = rawId && isValidId(rawId) ? rawId : undefined
  if (char && mob) return null
  if (char) {
    // A People character is referenced directly by its catalog id.
    if (id) return null
  } else if (!mob || !id) {
    return null
  }
  const vars: VarRecord = {}
  if (raw.vars && typeof raw.vars === 'object' && !Array.isArray(raw.vars)) {
    for (const [key, item] of Object.entries(raw.vars)) {
      if (isVarValue(item)) vars[key] = item
    }
  }
  for (const [key, item] of Object.entries(raw)) {
    if (['id', 'char', 'npc', 'name', 'hostile', 'pushable', 'action', 'engage', 'interact', 'movement', 'vars'].includes(key)) {
      continue
    }
    if (isVarValue(item)) vars[key] = item
  }
  const interact = readScriptLines(raw.interact)
  const movement = readScriptLines(raw.movement)
  return {
    ...(char ? { char } : {}),
    ...(mob ? { id, npc: mob } : {}),
    ...(typeof raw.name === 'string' && raw.name.trim()
      ? { name: raw.name.trim().slice(0, 40) }
      : {}),
    ...(raw.hostile === true ? { hostile: true } : {}),
    ...(raw.pushable === true ? { pushable: true } : {}),
    ...(typeof raw.action === 'string' && raw.action.trim()
      ? { action: raw.action.trim().slice(0, 40) }
      : {}),
    ...(Number.isFinite(raw.engage)
      ? { engage: Math.max(0, Math.min(20, Math.round(Number(raw.engage)))) }
      : {}),
    ...(interact ? { interact } : {}),
    ...(movement ? { movement } : {}),
    ...(Object.keys(vars).length ? { vars } : {}),
  }
}

/** Construit le modèle interne (cases + piles) depuis le fichier. */
function modelFromFile(raw: MapData): MapModel {
  if (raw?.format !== 'codefun-map@5' || !raw.cells || typeof raw.cells !== 'object') {
    throw new Error('Invalid map: expected codefun-map@5 format')
  }
  if (typeof raw.game !== 'string' || !isValidId(raw.game)) {
    throw new Error('Invalid map: game id expected')
  }
  if (typeof raw.id !== 'string' || !isValidId(raw.id)) {
    throw new Error('Invalid map: map id expected')
  }
  const w = Math.max(1, Math.floor(raw.size?.x ?? 0))
  const h = Math.max(1, Math.floor(raw.size?.y ?? 0))
  const cells: Array<Array<MapCell | null>> = Array.from({ length: h }, () =>
    Array.from({ length: w }, () => null as MapCell | null),
  )
  const ensure = (x: number, y: number): MapCell => {
    const cell = cells[y]![x]
    if (cell) return cell
    const next: MapCell = { stack: [] }
    cells[y]![x] = next
    return next
  }

  const newFormat = Number.isFinite(Number((raw.spawn as { floor?: unknown } | undefined)?.floor))
  for (const [key, entry] of Object.entries(raw.cells)) {
    if (!entry || typeof entry !== 'object') continue
    const [xs, ys, floorKey] = key.split(',')
    const x = Number(xs)
    const y = Number(ys)
    const parsed = Number(floorKey)
    const floor = Number.isFinite(parsed)
      ? newFormat
        ? Math.round(parsed)
        : Math.round(parsed / FLOOR_HEIGHT)
      : 0
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= w || y >= h) {
      continue
    }
    const cell = ensure(x, y)
    for (const layer of MAP_LAYERS) {
      const slot = SLOT_OF_LAYER[layer]
      const rawAsset = entry[slot]
      const parsedAsset = parseTileRef(rawAsset)
      if (!parsedAsset) continue
      const asset = parsedAsset.asset
      const variant = parsedAsset.variant
      const rawFlip = entry[`${slot}Flip` as keyof CellData]
      const flip = rawFlip === 'x' || rawFlip === 'y' || rawFlip === 'xy' ? rawFlip : undefined
      const rawTint = entry[`${slot}Tint` as keyof CellData]
      const tint = typeof rawTint === 'string' ? rawTint.trim() : ''
      const offset = normalizeTileOffset(entry[`${slot}Offset` as keyof CellData])
      cell.stack.push({
        asset,
        floor,
        layer,
        ...(Number.isInteger(variant) && (variant as number) > 0
          ? { variant: variant as number }
          : {}),
        ...(flip ? { flip } : {}),
        ...(tint ? { tint } : {}),
        ...(offset ? { offset } : {}),
      })
    }
    const dz = readDzValue(
      entry.dz ?? (entry as { elevation?: unknown }).elevation,
    )
    if (dz !== null) {
      cell.dzs = { ...(cell.dzs ?? {}), [floor]: dz }
    }
    const scripts = entry.scripts
    if (scripts && typeof scripts === 'object') {
      for (const trigger of ['walk', 'interact'] as const) {
        const raw = (scripts as Record<string, unknown>)[trigger]
        const lines = Array.isArray(raw)
          ? raw.filter((line) => typeof line === 'string')
          : typeof raw === 'string'
            ? [raw]
            : []
        const code = lines.join('\n').trim()
        if (code) cell.scripts = [...(cell.scripts ?? []), { floor, on: trigger, code }]
      }
    }
    const npc = readNpcData(entry.npc)
    if (npc) {
      cell.npcs = { ...(cell.npcs ?? {}), [floor]: npc }
    }
    if (typeof entry.alias === 'string' && entry.alias.trim()) {
      cell.aliases = { ...(cell.aliases ?? {}), [floor]: entry.alias.trim().slice(0, 80) }
    }
    const sides = readSides(entry.sides)
    if (sides) cell.sides = { ...(cell.sides ?? {}), [floor]: sides }
    if (entry.indoor === true) cell.indoor = { ...(cell.indoor ?? {}), [floor]: true }
    if (entry.data && typeof entry.data === 'object' && !Array.isArray(entry.data)) {
      const data = Object.fromEntries(
        Object.entries(entry.data as Record<string, unknown>).filter(
          ([name]) => name.trim().length > 0,
        ),
      )
      if (Object.keys(data).length) cell.data = { ...(cell.data ?? {}), [floor]: data }
    }
    if (typeof entry.category === 'string' && entry.category.trim()) {
      cell.category = { ...(cell.category ?? {}), [floor]: entry.category.trim().slice(0, 32) }
    }
    if (Array.isArray(entry.tags)) {
      const nextTags = entry.tags
        .filter((tag): tag is string => typeof tag === 'string')
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean)
      if (nextTags.length) cell.tags = { ...(cell.tags ?? {}), [floor]: [...new Set(nextTags)] }
    }
    if (entry.custom && typeof entry.custom === 'object' && !Array.isArray(entry.custom)) {
      const custom = Object.fromEntries(
        Object.entries(entry.custom as Record<string, unknown>).filter(
          ([name]) => name.trim().length > 0,
        ),
      )
      if (Object.keys(custom).length) cell.custom = { ...(cell.custom ?? {}), [floor]: custom }
    }
  }

  for (const [key, value] of Object.entries(raw.tile_aliases ?? {})) {
    if (typeof value !== 'string') continue
    const [xs, ys] = key.split(',')
    const x = Number(xs)
    const y = Number(ys)
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= w || y >= h) {
      continue
    }
    ensure(x, y).title = value.trim().slice(0, 80)
  }

  for (const row of cells) {
    for (let x = 0; x < w; x++) {
      const cell = row[x]
      if (cell) row[x] = normalizeCell(cell)
    }
  }

  const namedTiles: Record<string, NamedTile> = {}
  for (const [name, value] of Object.entries(raw.namedTiles ?? {})) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) continue
    if (!value || typeof value !== 'object') continue
    const x = Math.floor(Number(value.x))
    const y = Math.floor(Number(value.y))
    const floor = Math.round(Number(value.floor) || 0)
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= w || y >= h) {
      continue
    }
    namedTiles[name] = { x, y, floor }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const cell = cells[y]?.[x]
      if (!cell?.aliases) continue
      for (const [floorKey, alias] of Object.entries(cell.aliases)) {
        if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(alias)) continue
        if (namedTiles[alias]) continue
        namedTiles[alias] = { x, y, floor: Number(floorKey) || 0 }
      }
    }
  }

  return {
    game: raw.game,
    id: raw.id,
    version: Number.isInteger(raw.version) && (raw.version as number) >= 0
      ? raw.version as number
      : 0,
    name: raw.name,
    size: { x: w, y: h },
    ...(typeof raw.music === 'string' && raw.music.trim()
      ? { music: raw.music.trim() }
      : {}),
    ...(typeof raw.category === 'string' && raw.category.trim()
      ? { category: raw.category.trim().slice(0, 32) }
      : {}),
    ...(Array.isArray(raw.tags)
      ? {
          tags: raw.tags
            .filter((tag): tag is string => typeof tag === 'string')
            .map((tag) => tag.trim().toLowerCase())
            .filter(Boolean),
        }
      : {}),
    ...(raw.custom && typeof raw.custom === 'object' && !Array.isArray(raw.custom)
      ? { custom: { ...(raw.custom as Record<string, unknown>) } }
      : {}),
    mapvars: { ...(raw.mapvars ?? {}) },
    ...(() => {
      const rawScript = (raw as { script?: unknown }).script
      const script = Array.isArray(rawScript)
        ? rawScript.filter((line) => typeof line === 'string').join('\n').trim()
        : typeof rawScript === 'string'
          ? rawScript.trim()
          : ''
      return script ? { script } : {}
    })(),
    ...(Object.keys(namedTiles).length ? { namedTiles } : {}),
    spawn: {
      x: Math.floor(raw.spawn?.x ?? 0),
      y: Math.floor(raw.spawn?.y ?? 0),
      floor: newFormat
        ? Math.round(raw.spawn!.floor)
        : Math.round((Number((raw.spawn as { z?: unknown } | undefined)?.z) || 0) / FLOOR_HEIGHT),
    },
    cells,
  }
}

/** Case interne normée : pile triée, scripts et murs de côté validés. */
function normalizeCell(raw: MapCell): MapCell {
  const stack: MapItem[] = []
  for (const item of Array.isArray(raw.stack) ? raw.stack : []) {
    if (!item || typeof item !== 'object') continue
    if (typeof item.asset !== 'string' || !isValidId(item.asset)) continue
    const floor = Number.isFinite(item.floor) ? Math.round(item.floor) : 0
    const variant = Number.isInteger(item.variant) && item.variant! >= 0 ? item.variant : undefined
    const layer = isMapLayer(item.layer) ? item.layer : undefined
    const offset = normalizeTileOffset((item as { offset?: unknown }).offset)
    stack.push({
      asset: item.asset,
      floor,
      ...(variant ? { variant } : {}),
      ...(layer ? { layer } : {}),
      ...(item.flip === 'x' || item.flip === 'y' || item.flip === 'xy' ? { flip: item.flip } : {}),
      ...(typeof item.tint === 'string' && item.tint.trim() ? { tint: item.tint.trim() } : {}),
      ...(offset ? { offset } : {}),
    })
  }
  stack.sort((a, b) => a.floor - b.floor || LAYER_RANK[a.layer ?? 'decor'] - LAYER_RANK[b.layer ?? 'decor'])

  const scripts: MapScript[] = []
  for (const script of Array.isArray(raw.scripts) ? raw.scripts : []) {
    if (!script || typeof script.code !== 'string') continue
    const floor = Number.isFinite(script.floor) ? Math.round(script.floor) : 0
    const on: ScriptTrigger = script.on === 'interact' ? 'interact' : 'walk'
    scripts.push({ floor, on, code: script.code })
  }

  const npcs: Record<number, MapNpc> = {}
  if (raw.npcs && typeof raw.npcs === 'object') {
    for (const [key, value] of Object.entries(raw.npcs)) {
      const floor = Number(key)
      if (!Number.isFinite(floor)) continue
      const npc = readNpcData(value)
      if (npc) npcs[Math.round(floor)] = npc
    }
  }

  const aliases: Record<number, string> = {}
  if (raw.aliases && typeof raw.aliases === 'object') {
    for (const [key, value] of Object.entries(raw.aliases)) {
      const floor = Number(key)
      if (!Number.isFinite(floor) || typeof value !== 'string' || !value.trim()) continue
      aliases[Math.round(floor)] = value.trim().slice(0, 80)
    }
  }

  const title =
    typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim().slice(0, 80)
      : undefined

  const sides: Record<number, CellSides> = {}
  if (raw.sides && typeof raw.sides === 'object') {
    for (const [key, value] of Object.entries(raw.sides)) {
      const floor = Number(key)
      if (!Number.isFinite(floor)) continue
      const clean = readSides(value)
      if (clean) sides[Math.round(floor)] = clean
    }
  }

  const dzs: Record<number, DzValue> = {}
  if (raw.dzs && typeof raw.dzs === 'object') {
    for (const [key, value] of Object.entries(raw.dzs)) {
      const floor = Number(key)
      if (!Number.isFinite(floor)) continue
      const dz = readDzValue(value)
      if (dz !== null) dzs[Math.round(floor)] = dz
    }
  }

  const indoor: Record<number, boolean> = {}
  if (raw.indoor && typeof raw.indoor === 'object') {
    for (const [key, value] of Object.entries(raw.indoor)) {
      const floor = Number(key)
      if (Number.isFinite(floor) && value === true) indoor[Math.round(floor)] = true
    }
  }

  const data: Record<number, Record<string, unknown>> = {}
  if (raw.data && typeof raw.data === 'object') {
    for (const [key, value] of Object.entries(raw.data)) {
      const floor = Number(key)
      if (!Number.isFinite(floor) || !value || typeof value !== 'object' || Array.isArray(value)) continue
      const entries = Object.entries(value as Record<string, unknown>)
      if (entries.length) data[Math.round(floor)] = Object.fromEntries(entries)
    }
  }

  const category: Record<number, string> = {}
  if (raw.category && typeof raw.category === 'object') {
    for (const [key, value] of Object.entries(raw.category)) {
      const floor = Number(key)
      if (!Number.isFinite(floor) || typeof value !== 'string' || !value.trim()) continue
      category[Math.round(floor)] = value.trim().slice(0, 32)
    }
  }

  const tags: Record<number, string[]> = {}
  if (raw.tags && typeof raw.tags === 'object') {
    for (const [key, value] of Object.entries(raw.tags)) {
      const floor = Number(key)
      if (!Number.isFinite(floor) || !Array.isArray(value)) continue
      const next = value
        .filter((tag): tag is string => typeof tag === 'string')
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean)
      if (next.length) tags[Math.round(floor)] = [...new Set(next)]
    }
  }

  const custom: Record<number, Record<string, unknown>> = {}
  if (raw.custom && typeof raw.custom === 'object') {
    for (const [key, value] of Object.entries(raw.custom)) {
      const floor = Number(key)
      if (!Number.isFinite(floor) || !value || typeof value !== 'object' || Array.isArray(value)) continue
      if (Object.keys(value as Record<string, unknown>).length) {
        custom[Math.round(floor)] = { ...(value as Record<string, unknown>) }
      }
    }
  }

  return {
    stack,
    ...(scripts.length ? { scripts } : {}),
    ...(Object.keys(npcs).length ? { npcs } : {}),
    ...(Object.keys(aliases).length ? { aliases } : {}),
    ...(title ? { title } : {}),
    ...(Object.keys(sides).length ? { sides } : {}),
    ...(Object.keys(indoor).length ? { indoor } : {}),
    ...(Object.keys(dzs).length ? { dzs } : {}),
    ...(Object.keys(data).length ? { data } : {}),
    ...(Object.keys(category).length ? { category } : {}),
    ...(Object.keys(tags).length ? { tags } : {}),
    ...(Object.keys(custom).length ? { custom } : {}),
  }
}

export class GameMap {
  width: number
  height: number
  gameW: number
  gameH: number
  spawnPx: TilePoint
  spawnFloor: number
  data: MapModel

  private cells: Array<Array<MapCell | null>>
  private readonly assets = new Map<string, GameAsset>()
  private tileMetas = new Map<string, CodefunTileMeta>()
  /** Placement dérivé de chaque asset, calculé une fois avec ses métadonnées. */
  private tileAnchors = new Map<string, AssetAnchor>()
  private scriptsIndex: MapScriptEntry[] = []
  private instanceOverrides = new Map<string, TileOverride>()
  private instanceVisible = true
  /** Cases couvertes par chaque acteur, pour retirer proprement ses occupants. */
  private occupantCells = new WeakMap<MapOccupant, Set<string>>()

  constructor(raw: MapData) {
    const data = modelFromFile(raw)
    this.data = data
    this.width = Math.max(1, Math.floor(data.size?.x ?? 0))
    this.height = Math.max(1, Math.floor(data.size?.y ?? 0))
    this.gameW = this.width * TILE
    this.gameH = this.height * TILE

    if (!Array.isArray(data.cells) || data.cells.length !== this.height) {
      throw new Error(`Invalid map: ${data.cells?.length ?? 0} rows instead of ${this.height}`)
    }
    for (let y = 0; y < this.height; y++) {
      const row = data.cells[y]
      if (!Array.isArray(row) || row.length !== this.width) {
        throw new Error(`Invalid map ${y}: ${row?.length ?? 0} columns instead of ${this.width}`)
      }
    }
    this.cells = data.cells

    const spawn = data.spawn ?? { x: 0, y: 0, floor: 0 }
    const sx = Math.floor(spawn.x)
    const sy = Math.floor(spawn.y)
    const spawnFloor = Number.isFinite(spawn.floor) ? Math.round(spawn.floor) : 0
    // Le spawn de la carte est une donnée éditable, pas une condition de
    // chargement. La reprise de partie vérifie sa validité avant de démarrer.
    this.data.spawn = { x: sx, y: sy, floor: spawnFloor }
    this.spawnPx = { x: (sx + 0.5) * TILE, y: this.standY(sx, sy, spawnFloor) }
    this.spawnFloor = spawnFloor

    this.rebuildScripts()
  }

  /**
   * Remplace le contenu de la carte par une version serveur, sans recréer
   * l'instance : les closures, le renderer et les contrôles restent valides.
   */
  replaceFrom(raw: MapData): void {
    const next = modelFromFile(raw)
    this.data = next
    this.width = Math.max(1, Math.floor(next.size.x))
    this.height = Math.max(1, Math.floor(next.size.y))
    this.gameW = this.width * TILE
    this.gameH = this.height * TILE
    this.cells = next.cells
    this.spawnPx = {
      x: (next.spawn.x + 0.5) * TILE,
      y: this.standY(next.spawn.x, next.spawn.y, next.spawn.floor),
    }
    this.spawnFloor = next.spawn.floor
    this.clearOccupantIndex()
    this.rebuildScripts()
  }

  /** Remplace les métadonnées de tuiles (rôles, ancres, hauteurs). */
  /**
   * Fixe les métadonnées des tuiles et répare les murs rangés en décor : sans
   * métadonnées, un asset de structure ne peut pas être reconnu.
   * Renvoie le nombre de décors corrigés.
   */
  setTileMetas(metas: Map<string, CodefunTileMeta>): number {
    this.tileMetas = metas
    this.tileAnchors = new Map([...metas].map(([id, meta]) => [id, resolveAnchor(meta)]))
    return this.repairStructureDecor()
  }

  // ─── Assets du jeu ────────────────────────────────────────────────────

  setGameAssets(assets: GameAsset[]): void {
    this.assets.clear()
    for (const asset of assets) {
      const normalized = normalizeGameAsset(asset)
      if (normalized) this.assets.set(normalized.id, normalized)
    }
  }

  getGameAssets(): GameAsset[] {
    return [...this.assets.values()].map((asset) => ({ ...asset }))
  }

  /** Nom lisible d'une tuile, fourni par les métadonnées chargées. */
  tileLabel(id: string): string {
    return this.tileMetas.get(id)?.name ?? id
  }

  getGameAsset(id: string): GameAsset | null {
    const asset = this.assets.get(id)
    return asset ? { ...asset } : null
  }

  nextAssetId(kind: GameAssetKind, existing: Iterable<string> = []): string {
    const taken = new Set([...this.assets.keys(), ...existing, ...this.tileMetas.keys()])
    let index = 1
    // Les identifiants d'assets sont aussi des identifiants de script :
    // lettres, chiffres et `_` uniquement (pas de tiret).
    while (taken.has(`${kind}_${index}`)) index++
    return `${kind}_${index}`
  }

  addGameAsset(input: {
    id: string
    name?: string
    tags?: string[]
    solid?: boolean
    kind?: GameAssetKind
    colors?: ImageColors
  }): GameAsset {
    const kind = input.kind ?? 'decor'
    const count = [...this.assets.values()].filter((asset) => asset.kind === kind).length
    const asset = normalizeGameAsset({
      id: input.id,
      name: (input.name?.trim() || `${kind === 'ground' ? 'Ground' : 'Decor'} ${count + 1}`).slice(0, 40),
      tags: input.tags,
      colors: input.colors,
      solid: kind === 'ground' ? false : (input.solid ?? false),
      kind,
    })
    if (!asset) throw new Error('Invalid asset')
    this.assets.set(asset.id, asset)
    return { ...asset }
  }

  updateGameAsset(
    id: string,
    input: { name?: string; tags?: string[]; solid?: boolean; colors?: ImageColors },
  ): GameAsset | null {
    const current = this.assets.get(id)
    if (!current) return null
    const next = normalizeGameAsset({
      ...current,
      name: (input.name?.trim() || current.name).slice(0, 40),
      tags: input.tags ?? current.tags,
      colors: input.colors ?? current.colors,
      solid: current.kind === 'ground' ? false : (input.solid ?? current.solid),
    })
    if (!next) throw new Error('Invalid asset')
    this.assets.set(id, next)
    return { ...next }
  }

  removeGameAsset(id: string): void {
    this.assets.delete(id)
  }

  // ─── Couches / classification ───────────────────────────────────────────

  private layerOf(item: MapItem): MapLayer {
    return item.layer ?? this.deriveLayer(item.asset)
  }

  private deriveLayer(id: string): MapLayer {
    const meta = this.tileMetas.get(id)
    if (meta) {
      if (meta.kind === 'ground') return meta.layer === 'surface' ? 'surface' : 'ground'
      if (meta.role === 'wall') return 'wallExt'
      if (meta.role === 'roof') return 'roof'
      return 'decor'
    }
    const asset = this.assets.get(id)
    if (asset?.kind === 'ground') return 'ground'
    return 'decor'
  }

  /** Un sol sans transparence peut être posé comme sol de base. */
  isBaseGround(id: string): boolean {
    return this.deriveLayer(id) === 'ground'
  }

  /** Un sol avec transparence (autotile) se pose en superposition. */
  isSurfaceGround(id: string): boolean {
    const layer = this.deriveLayer(id)
    return layer === 'ground' || layer === 'surface'
  }

  /**
   * Un asset de structure (mur, toit) ne se pose pas en décor : les deux
   * couches sont distinctes et un mur rangé en décor n'a plus de rôle de mur.
   */
  private isStructureAsset(id: string): boolean {
    return this.tileMetas.get(id)?.layer === 'structure'
  }

  /**
   * Bord où replacer un mur perdu en décor : le côté de collision donne
   * l'arête, sinon on imite le même mur à un autre étage, sinon sud.
   */
  private structureTargetLayer(x: number, y: number, floor: number, cell: MapCell): MapLayer {
    const sides = this.sidesAt(x, y, floor)
    if (sides?.n && !sides.s) return 'wallInt'
    if (sides?.s && !sides.n) return 'wallExt'
    const mirrored = cell.stack.find((other) => {
      if (other.floor === floor) return false
      const layer = this.layerOf(other)
      return layer === 'wallExt' || layer === 'wallInt'
    })
    return mirrored && this.layerOf(mirrored) === 'wallInt' ? 'wallInt' : 'wallExt'
  }

  /** Replace en mur tout décor dont l'asset est un mur ; renvoie le nombre corrigé. */
  private repairStructureDecor(): number {
    let repaired = 0
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const cell = this.cells[y]?.[x]
        if (!cell) continue
        let changed = false
        for (const item of [...cell.stack]) {
          if (this.layerOf(item) !== 'decor' || !this.isStructureAsset(item.asset)) continue
          const layer = this.structureTargetLayer(x, y, item.floor, cell)
          const occupied = cell.stack.some(
            (other) => other !== item && other.floor === item.floor && this.layerOf(other) === layer,
          )
          if (occupied) cell.stack = cell.stack.filter((other) => other !== item)
          else item.layer = layer
          repaired++
          changed = true
        }
        if (changed) {
          cell.stack.sort(
            (a, b) =>
              a.floor - b.floor ||
              LAYER_RANK[this.layerOf(a)] - LAYER_RANK[this.layerOf(b)],
          )
        }
      }
    }
    return repaired
  }

  private isSolid(id: string): boolean {
    const asset = this.assets.get(id)
    if (asset) return asset.solid
    const meta = this.tileMetas.get(id)
    return meta ? tileBlocks(meta) : false
  }

  // ─── Accès aux cases ────────────────────────────────────────────────────

  private cellDataAt(x: number, y: number): MapCell | null {
    if (!this.isInside(x, y)) return null
    return this.cells[y]?.[x] ?? null
  }

  private ensureCell(x: number, y: number): MapCell {
    let cell = this.cells[y]![x]
    if (!cell) {
      cell = { stack: [] }
      this.cells[y]![x] = cell
    }
    return cell
  }

  private cleanup(x: number, y: number): void {
    const cell = this.cells[y]?.[x]
    if (
      cell &&
      !cell.stack.length &&
      !cell.scripts?.length &&
      !Object.keys(cell.npcs ?? {}).length &&
      !cell.title &&
      !Object.keys(cell.sides ?? {}).length &&
      !Object.keys(cell.indoor ?? {}).length &&
      !Object.keys(cell.dzs ?? {}).length
    ) {
      this.cells[y]![x] = null
    }
  }

  private findItem(x: number, y: number, floor: number, layer: MapLayer): MapItem | undefined {
    const cell = this.cellDataAt(x, y)
    return cell?.stack.find((item) => item.floor === floor && this.layerOf(item) === layer)
  }

  private putItem(x: number, y: number, floor: number, layer: MapLayer, asset: string): void {
    const cell = this.ensureCell(x, y)
    const occupants = cell.stack.find((item) => item.floor === floor)?.occupants ?? null
    cell.stack = cell.stack.filter(
      (item) => !(item.floor === floor && this.layerOf(item) === layer),
    )
    const item: MapItem = { asset, floor, layer }
    const rank = LAYER_RANK[layer]
    const index = cell.stack.findIndex(
      (other) =>
        other.floor > floor || (other.floor === floor && LAYER_RANK[this.layerOf(other)] > rank),
    )
    if (index < 0) cell.stack.push(item)
    else cell.stack.splice(index, 0, item)
    if (occupants) {
      const carrier = cell.stack.find((entry) => entry.floor === floor)
      if (carrier) carrier.occupants = occupants
    }
  }

  /** Items ajoutés uniquement par l'instance, quand la couche n'existe pas dans la carte source. */
  private syntheticItemsAt(x: number, y: number, floor: number): MapItem[] {
    const override = this.overrideAt(x, y, floor)
    if (!override) return []
    const items: MapItem[] = []
    if (typeof override.ground === 'string' && !this.findItem(x, y, floor, 'ground')) {
      items.push({ asset: override.ground, floor, layer: 'ground', variant: override.groundVariant })
    }
    if (typeof override.surface === 'string' && !this.findItem(x, y, floor, 'surface')) {
      items.push({ asset: override.surface, floor, layer: 'surface', variant: override.surfaceVariant })
    }
    if (typeof override.decor === 'string' && !this.findItem(x, y, floor, 'decor')) {
      items.push({ asset: override.decor, floor, layer: 'decor', variant: override.decorVariant })
    }
    return items
  }

  /** Couches effectives d'une case à un étage, y compris celles créées par l'instance. */
  private itemsAt(x: number, y: number, floor: number): MapItem[] {
    const cell = this.cells[y]?.[x]
    const items = (cell?.stack ?? [])
      .filter((item) => item.floor === floor)
      .map((item) => this.effectiveItem(x, y, item))
      .filter((item) => item.asset)
    return [...items, ...this.syntheticItemsAt(x, y, floor)]
  }

  private removeItem(x: number, y: number, floor: number, layer: MapLayer): void {
    const cell = this.cellDataAt(x, y)
    if (!cell) return
    const occupants = cell.stack.find(
      (item) => item.floor === floor && this.layerOf(item) === layer,
    )?.occupants ?? null
    cell.stack = cell.stack.filter(
      (item) => !(item.floor === floor && this.layerOf(item) === layer),
    )
    if (occupants) {
      const carrier = cell.stack.find((entry) => entry.floor === floor)
      if (carrier) carrier.occupants = occupants
    }
    this.cleanup(x, y)
  }

  /**
   * Murs de côté d'une case à une hauteur donnée. E/O sont stockés ; N/S
   * découlent des murs posés : `wallN` bloque le nord, `wallS` le sud.
   */
  sidesAt(x: number, y: number, floor = 0): CellSides | undefined {
    const stored = this.cells[y]?.[x]?.sides?.[floor]
    const n = this.wallIntAt(x, y, floor) !== null
    const s = this.wallExtAt(x, y, floor) !== null
    if (!stored && !n && !s) return undefined
    return {
      ...(stored ?? {}),
      ...(n ? { n: true } : {}),
      ...(s ? { s: true } : {}),
    }
  }

  /**
   * Pose ou retire les murs de côté E/O d'une case à une hauteur donnée.
   * N et S sont ignorés : ils suivent les murs `wallN` / `wallS`.
   */
  setSides(x: number, y: number, floor: number, sides: CellSides): void {
    if (!this.isInside(x, y)) return
    const cell = this.ensureCell(x, y)
    const clean = readSides(sides)
    const current = { ...(cell.sides ?? {}) }
    if (clean) current[floor] = clean
    else delete current[floor]
    if (Object.keys(current).length) cell.sides = current
    else delete cell.sides
    this.cleanup(x, y)
  }

  /** Vrai si la case est marquée intérieure à cette hauteur. */
  indoorAt(x: number, y: number, floor = 0): boolean {
    return this.cells[y]?.[x]?.indoor?.[floor] === true
  }

  /** Marque ou démarque une case comme intérieure à une hauteur donnée. */
  setIndoor(x: number, y: number, floor: number, indoor: boolean): void {
    if (!this.isInside(x, y)) return
    const cell = this.ensureCell(x, y)
    const current = { ...(cell.indoor ?? {}) }
    if (indoor) current[floor] = true
    else delete current[floor]
    if (Object.keys(current).length) cell.indoor = current
    else delete cell.indoor
    this.cleanup(x, y)
  }

  /** Hauteurs NW, NE, SW, SE du sol d'une case. */
  cornersAt(x: number, y: number, floor = 0): DzCorners {
    const value = this.cells[y]?.[x]?.dzs?.[floor]
    if (Array.isArray(value)) return [...value] as DzCorners
    if (typeof value === 'number') return [value, value, value, value]
    return [0, 0, 0, 0]
  }

  /** Valeur d'élévation brute : nombre plat, quatre coins de pente, ou null. */
  dzValueAt(x: number, y: number, floor = 0): DzValue | null {
    return this.cells[y]?.[x]?.dzs?.[floor] ?? null
  }

  /** Élévation moyenne (centre) du sol d'une case. */
  dzAt(x: number, y: number, floor = 0): number {
    const [nw, ne, sw, se] = this.cornersAt(x, y, floor)
    return (nw + ne + sw + se) / 4
  }

  /** Élévation interpolée sous un point du jeu, pour le joueur. */
  dzAtPoint(px: number, py: number, floor = 0): number {
    const x = Math.floor(px / TILE)
    const y = this.height - 1 - Math.floor((py - 1) / TILE)
    if (!this.isInside(x, y)) return 0
    const [nw, ne, sw, se] = this.cornersAt(x, y, floor)
    const fx = Math.max(0, Math.min(1, (px - x * TILE) / TILE))
    const fy = Math.max(0, Math.min(1, (py - this.tileTop(y)) / TILE))
    const north = nw + (ne - nw) * fx
    const south = sw + (se - sw) * fx
    return north + (south - north) * fy
  }

  /** Change l'élévation : nombre (plat), quatre coins (pente), ou null. */
  setDz(x: number, y: number, floor: number, dz: DzValue | null): void {
    if (!this.isInside(x, y)) return
    const cell = this.ensureCell(x, y)
    const value = dz === null ? null : readDzValue(dz)
    const current = { ...(cell.dzs ?? {}) }
    if (value === null) delete current[floor]
    else current[floor] = value
    if (Object.keys(current).length) cell.dzs = current
    else delete cell.dzs
    this.cleanup(x, y)
  }

  /** Vrai si le joueur peut monter de `from` vers `to` à cette hauteur. */
  canClimb(from: TilePoint, to: TilePoint, floor = 0): boolean {
    return this.dzAt(to.x, to.y, floor) - this.dzAt(from.x, from.y, floor) <= DZ_STEP
  }

  /** Identifiant d'asset du sol de la case, à la hauteur demandée. */
  groundAt(x: number, y: number, floor = 0): string {
    return this.groundIdAt(x, y, floor) ?? ''
  }

  /** Sol réellement posé, ou `null` si la case est vide à cette hauteur. */
  groundIdAt(x: number, y: number, floor = 0): string | null {
    const override = this.overrideAt(x, y, floor)
    if (override?.ground !== undefined) return override.ground
    return this.findItem(x, y, floor, 'ground')?.asset ?? null
  }

  decorAt(x: number, y: number, floor = 0): string | null {
    const override = this.overrideAt(x, y, floor)
    if (override?.decor !== undefined) return override.decor
    return this.findItem(x, y, floor, 'decor')?.asset ?? null
  }

  /** Vrai si une porte de cette case est ouverte (variante > 0). */
  openDoorAt(x: number, y: number, floor = 0): boolean {
    return this.itemsAt(x, y, floor).some((item) => {
      if (this.layerOf(item) !== 'decor') return false
      const meta = this.tileMetas.get(item.asset)
      return meta?.role === 'door' && (item.variant ?? 0) > 0
    })
  }

  /** Vrai si la case porte un décor de porte, ouverte ou fermée. */
  doorAt(x: number, y: number, floor = 0): boolean {
    return this.itemsAt(x, y, floor).some((item) => {
      if (this.layerOf(item) !== 'decor') return false
      return this.tileMetas.get(item.asset)?.role === 'door'
    })
  }

  /** Vrai si la case porte une porte encore fermée (variante 0). */
  closedDoorAt(x: number, y: number, floor = 0): boolean {
    return this.itemsAt(x, y, floor).some((item) => {
      if (this.layerOf(item) !== 'decor') return false
      const meta = this.tileMetas.get(item.asset)
      return meta?.role === 'door' && (item.variant ?? 0) === 0
    })
  }

  /**
   * Vrai si ce pas fait partie d'une sortie par une porte depuis l'intérieur :
   * la case de départ ou d'arrivée porte une porte. Un pas venant de
   * l'extérieur n'est jamais considéré comme une sortie.
   */
  isExitDoorStep(from: TilePoint, to: TilePoint, floor = 0): boolean {
    if (!this.isInside(from.x, from.y) || !this.isInside(to.x, to.y)) return false
    if (!this.indoorAt(from.x, from.y, floor)) return false
    return this.doorAt(from.x, from.y, floor) || this.doorAt(to.x, to.y, floor)
  }

  /** Porte fermée concernée par une sortie, ou null. */
  closedDoorOnExitStep(from: TilePoint, to: TilePoint, floor = 0): TilePoint | null {
    if (!this.isExitDoorStep(from, to, floor)) return null
    if (this.closedDoorAt(to.x, to.y, floor)) return { x: to.x, y: to.y }
    if (this.closedDoorAt(from.x, from.y, floor)) return { x: from.x, y: from.y }
    return null
  }

  /** Décor de la carte source, sans override d'instance. */
  sourceDecorAt(x: number, y: number, floor = 0): string | null {
    return this.findItem(x, y, floor, 'decor')?.asset ?? null
  }

  /** Override de décor de l'instance, même quand l'affichage des overrides est masqué. */
  instanceDecorAt(x: number, y: number, floor = 0): string | null | undefined {
    const override = this.instanceOverrides.get(`${x},${y},${floor}`)
    return override && 'decor' in override ? override.decor ?? null : undefined
  }

  /** Override de variante du décor de l'instance. */
  instanceDecorVariantAt(x: number, y: number, floor = 0): number | undefined {
    return this.instanceOverrides.get(`${x},${y},${floor}`)?.decorVariant
  }

  /** Retire tous les overrides de décor de l'instance, sans toucher au décor source. */
  removeInstanceDecor(x: number, y: number, floor = 0): void {
    const key = `${x},${y},${floor}`
    const current = this.instanceOverrides.get(key)
    if (!current || (!('decor' in current) && !('decorVariant' in current))) return
    const next = { ...current }
    delete next.decor
    delete next.decorVariant
    if (Object.keys(next).length) this.instanceOverrides.set(key, next)
    else this.instanceOverrides.delete(key)
  }

  /** Mur extérieur (arête sud) de la case, à la hauteur demandée. */
  wallExtAt(x: number, y: number, floor = 0): string | null {
    return this.findItem(x, y, floor, 'wallExt')?.asset ?? null
  }

  /** Mur intérieur (arête nord) de la case, à la hauteur demandée. */
  wallIntAt(x: number, y: number, floor = 0): string | null {
    return this.findItem(x, y, floor, 'wallInt')?.asset ?? null
  }

  roofAt(x: number, y: number, floor = 0): string | null {
    return this.findItem(x, y, floor, 'roof')?.asset ?? null
  }

  surfaceAt(x: number, y: number, floor = 0): string | null {
    const override = this.overrideAt(x, y, floor)
    if (override?.surface !== undefined) return override.surface
    return this.findItem(x, y, floor, 'surface')?.asset ?? null
  }

  groundVariantAt(x: number, y: number, floor = 0): number {
    const override = this.overrideAt(x, y, floor)
    if (override?.groundVariant !== undefined) return override.groundVariant
    return this.findItem(x, y, floor, 'ground')?.variant ?? 0
  }

  decorVariantAt(x: number, y: number, floor = 0): number {
    const overrideVariant = this.instanceDecorVariantAt(x, y, floor)
    if (overrideVariant !== undefined) return overrideVariant
    return this.findItem(x, y, floor, 'decor')?.variant ?? 0
  }

  wallExtVariantAt(x: number, y: number, floor = 0): number {
    return this.findItem(x, y, floor, 'wallExt')?.variant ?? 0
  }

  wallIntVariantAt(x: number, y: number, floor = 0): number {
    return this.findItem(x, y, floor, 'wallInt')?.variant ?? 0
  }

  roofVariantAt(x: number, y: number, floor = 0): number {
    return this.findItem(x, y, floor, 'roof')?.variant ?? 0
  }

  surfaceVariantAt(x: number, y: number, floor = 0): number {
    const override = this.overrideAt(x, y, floor)
    if (override?.surfaceVariant !== undefined) return override.surfaceVariant
    return this.findItem(x, y, floor, 'surface')?.variant ?? 0
  }

  /** Teinte explicite d'une couche de case, ou chaîne vide. */
  tintAt(x: number, y: number, floor: number, layer: MapLayer): string {
    return this.findItem(x, y, floor, layer)?.tint ?? ''
  }

  /** Miroir explicite d'une couche de case. */
  flipAt(x: number, y: number, floor: number, layer: MapLayer): FlipMode | null {
    return this.findItem(x, y, floor, layer)?.flip ?? null
  }

  setItemTint(x: number, y: number, floor: number, layer: MapLayer, tint: string | null): void {
    const item = this.findItem(x, y, floor, layer)
    if (!item) return
    if (tint) item.tint = tint
    else delete item.tint
  }

  setItemFlip(x: number, y: number, floor: number, layer: MapLayer, flip: FlipMode | null): void {
    const item = this.findItem(x, y, floor, layer)
    if (!item) return
    if (flip) item.flip = flip
    else delete item.flip
  }

  /** Offset propre à une couche ; `null` retire le décalage. */
  offsetAt(x: number, y: number, floor: number, layer: MapLayer): TileOffset {
    return { ...(this.findItem(x, y, floor, layer)?.offset ?? {}) }
  }

  setItemOffset(x: number, y: number, floor: number, layer: MapLayer, offset: TileOffset | null): void {
    const item = this.findItem(x, y, floor, layer)
    if (!item) return
    const clean = normalizeTileOffset(offset)
    if (clean) item.offset = clean
    else delete item.offset
  }

  setDecorTint(x: number, y: number, floor: number, tint: string | null): void {
    this.setItemTint(x, y, floor, 'decor', tint)
  }

  setDecorFlip(x: number, y: number, floor: number, flip: FlipMode | null): void {
    this.setItemFlip(x, y, floor, 'decor', flip)
  }

  /** Change la variante d'une couche quelconque. */
  setLayerVariant(x: number, y: number, floor: number, layer: MapLayer, variant: number): void {
    this.setItemVariant(x, y, floor, layer, variant)
  }

  /** Retire une couche quelconque d'une case. */
  removeLayer(x: number, y: number, floor: number, layer: MapLayer): void {
    this.removeItem(x, y, floor, layer)
  }

  // ─── Écriture ───────────────────────────────────────────────────────────

  setGround(x: number, y: number, id: string | null, floor = 0): void {
    if (!this.isInside(x, y)) return
    if (id === null) {
      this.removeItem(x, y, floor, 'ground')
      return
    }
    if (!isValidId(id)) return
    this.putItem(x, y, floor, 'ground', id)
  }

  setSurface(x: number, y: number, id: string | null, floor = 0): void {
    if (!this.isInside(x, y)) return
    if (id === null) {
      this.removeItem(x, y, floor, 'surface')
      return
    }
    if (!this.isSurfaceGround(id)) return
    this.putItem(x, y, floor, 'surface', id)
  }

  setDecor(x: number, y: number, id: string | null, floor = 0): void {
    if (!this.isInside(x, y)) return
    if (id === null) {
      this.removeItem(x, y, floor, 'decor')
      return
    }
    if (!isValidId(id)) return
    if (this.isStructureAsset(id)) {
      console.warn(`[carte] ${id} est un asset de structure : il se pose en mur, pas en décor`)
      return
    }
    if (
      this.isSolid(id) &&
      this.data.spawn.x === x &&
      this.data.spawn.y === y &&
      this.data.spawn.floor === floor
    ) {
      return
    }
    this.putItem(x, y, floor, 'decor', id)
  }

  setWallExt(x: number, y: number, id: string | null, floor = 0): void {
    if (!this.isInside(x, y)) return
    if (id === null) {
      this.removeItem(x, y, floor, 'wallExt')
      return
    }
    if (!isValidId(id)) return
    if (
      this.isSolid(id) &&
      this.data.spawn.x === x &&
      this.data.spawn.y === y &&
      this.data.spawn.floor === floor
    ) {
      return
    }
    this.putItem(x, y, floor, 'wallExt', id)
  }

  setWallInt(x: number, y: number, id: string | null, floor = 0): void {
    if (!this.isInside(x, y)) return
    if (id === null) {
      this.removeItem(x, y, floor, 'wallInt')
      return
    }
    if (!isValidId(id)) return
    this.putItem(x, y, floor, 'wallInt', id)
  }

  setRoof(x: number, y: number, id: string | null, floor = 0): void {
    if (!this.isInside(x, y)) return
    if (id === null) {
      this.removeItem(x, y, floor, 'roof')
      return
    }
    if (!isValidId(id)) return
    this.putItem(x, y, floor, 'roof', id)
  }

  private setItemVariant(
    x: number,
    y: number,
    floor: number,
    layer: MapLayer,
    variant: number,
  ): void {
    if (!this.isInside(x, y) || !Number.isInteger(variant) || variant < 0) return
    const item = this.findItem(x, y, floor, layer)
    if (!item) return
    if (variant > 0) item.variant = variant
    else delete item.variant
  }

  setGroundVariant(x: number, y: number, variant: number, floor = 0): void {
    this.setItemVariant(x, y, floor, 'ground', variant)
  }

  setDecorVariant(x: number, y: number, variant: number, floor = 0): void {
    this.setItemVariant(x, y, floor, 'decor', variant)
  }

  setWallExtVariant(x: number, y: number, variant: number, floor = 0): void {
    this.setItemVariant(x, y, floor, 'wallExt', variant)
  }

  setWallIntVariant(x: number, y: number, variant: number, floor = 0): void {
    this.setItemVariant(x, y, floor, 'wallInt', variant)
  }

  setRoofVariant(x: number, y: number, variant: number, floor = 0): void {
    this.setItemVariant(x, y, floor, 'roof', variant)
  }

  setSurfaceVariant(x: number, y: number, variant: number, floor = 0): void {
    this.setItemVariant(x, y, floor, 'surface', variant)
  }

  setTitle(x: number, y: number, title: string): void {
    if (!this.isInside(x, y)) return
    const value = title.trim().slice(0, 80)
    if (value) {
      this.ensureCell(x, y).title = value
      return
    }
    const cell = this.cellDataAt(x, y)
    if (!cell) return
    delete cell.title
    this.cleanup(x, y)
  }

  titleAt(x: number, y: number): string {
    return this.cellDataAt(x, y)?.title ?? ''
  }

  namedTile(name: string): NamedTile | undefined {
    return this.data.namedTiles?.[name]
  }

  setNamedTile(name: string, x: number, y: number, floor: number): void {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) return
    if (!this.isInside(x, y)) return
    this.data.namedTiles = {
      ...(this.data.namedTiles ?? {}),
      [name]: { x, y, floor: Math.round(floor) },
    }
  }

  removeNamedTile(name: string): void {
    if (!this.data.namedTiles || !(name in this.data.namedTiles)) return
    const next = { ...this.data.namedTiles }
    delete next[name]
    if (Object.keys(next).length) this.data.namedTiles = next
    else delete this.data.namedTiles
  }

  setNamedTiles(namedTiles: Record<string, NamedTile>): void {
    if (Object.keys(namedTiles).length) this.data.namedTiles = { ...namedTiles }
    else delete this.data.namedTiles
  }

  // ─── Scripts ────────────────────────────────────────────────────────────

  private rebuildScripts(): void {
    const index: MapScriptEntry[] = []
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const cell = this.cells[y]?.[x]
        if (!cell?.scripts?.length) continue
        for (const script of cell.scripts) {
          index.push({ at: [x, y], on: script.on, code: script.code, floor: script.floor })
        }
      }
    }
    this.scriptsIndex = index
  }

  /** Remplace tous les scripts (reconstruit l'index par case). */
  replaceScripts(scripts: MapScriptEntry[]): void {
    for (const row of this.cells) {
      for (const cell of row) {
        if (cell) delete cell.scripts
      }
    }
    for (const script of scripts) {
      const [x, y] = script.at
      if (!this.isInside(x, y)) continue
      const cell = this.ensureCell(x, y)
      const floor = Number.isFinite(script.floor) ? script.floor! : 0
      const list = cell.scripts ?? []
      list.push({ floor, on: script.on, code: script.code })
      cell.scripts = list
    }
    this.rebuildScripts()
  }

  allScripts(): MapScriptEntry[] {
    return this.scriptsIndex
  }

  scriptsAt(x: number, y: number, floor = 0): MapScriptEntry[] {
    return this.scriptsIndex.filter(
      (script) => script.at[0] === x && script.at[1] === y && (script.floor ?? 0) === floor,
    )
  }

  // ─── PNJ de départ ──────────────────────────────────────────────────────

  npcAt(x: number, y: number, floor = 0): MapNpc | null {
    return this.cellDataAt(x, y)?.npcs?.[floor] ?? null
  }

  setNpc(x: number, y: number, floor: number, kind: 'char' | 'npc', typeId: string): void {
    if (!this.isInside(x, y) || !typeId.trim()) return
    const cell = this.ensureCell(x, y)
    const previous = cell.npcs?.[floor]
    const shared = {
      ...(previous?.name ? { name: previous.name } : {}),
      ...(previous?.hostile ? { hostile: true } : {}),
      ...(previous?.pushable ? { pushable: true } : {}),
      ...(previous?.action ? { action: previous.action } : {}),
      ...(previous?.engage !== undefined ? { engage: previous.engage } : {}),
      ...(previous?.interact ? { interact: previous.interact } : {}),
      ...(previous?.movement ? { movement: previous.movement } : {}),
      ...(previous?.vars ? { vars: { ...previous.vars } } : {}),
    }
    if (kind === 'char') {
      cell.npcs = {
        ...(cell.npcs ?? {}),
        [floor]: { char: typeId.trim(), ...shared },
      }
      return
    }
    const id = previous?.npc && previous.id ? previous.id : this.nextNpcInstanceId()
    cell.npcs = {
      ...(cell.npcs ?? {}),
      [floor]: { id, npc: typeId.trim(), ...shared },
    }
  }

  /** Prochain id local d'instance de mob dans cette carte. */
  private nextNpcInstanceId(): string {
    let max = 0
    this.forEachNpc((_x, _y, _floor, npc) => {
      if (!npc.npc || !npc.id) return
      const match = /^npc(\d+)$/.exec(npc.id)
      if (match) max = Math.max(max, Number(match[1]))
    })
    return `npc${max + 1}`
  }

  setNpcScripts(x: number, y: number, floor: number, scripts: { interact: string; movement: string }): void {
    const cell = this.cellDataAt(x, y)
    const npc = cell?.npcs?.[floor]
    if (!cell || !npc) return
    const next: MapNpc = { ...npc }
    if (scripts.interact.trim()) next.interact = scripts.interact
    else delete next.interact
    if (scripts.movement.trim()) next.movement = scripts.movement
    else delete next.movement
    cell.npcs = { ...(cell.npcs ?? {}), [floor]: next }
  }

  setNpcHostile(x: number, y: number, floor: number, hostile: boolean): void {
    const cell = this.cellDataAt(x, y)
    const npc = cell?.npcs?.[floor]
    if (!cell || !npc) return
    const next: MapNpc = { ...npc }
    if (hostile) next.hostile = true
    else delete next.hostile
    cell.npcs = { ...(cell.npcs ?? {}), [floor]: next }
  }

  setNpcEngagement(x: number, y: number, floor: number, engage: number, action: string): void {
    const cell = this.cellDataAt(x, y)
    const npc = cell?.npcs?.[floor]
    if (!cell || !npc) return
    const next: MapNpc = { ...npc }
    const cleanEngage = Math.max(0, Math.min(20, Math.round(engage)))
    const cleanAction = action.trim().slice(0, 40)
    if (cleanEngage > 0) next.engage = cleanEngage
    else delete next.engage
    if (cleanAction) next.action = cleanAction
    else delete next.action
    cell.npcs = { ...(cell.npcs ?? {}), [floor]: next }
  }

  /** Remplace uniquement les scripts des PNJ existants, sans toucher aux placements. */
  replaceNpcScripts(scripts: MapNpcScriptEntry[]): void {
    for (const row of this.cells) {
      for (const cell of row) {
        if (!cell?.npcs) continue
        for (const [key, npc] of Object.entries(cell.npcs)) {
          const floor = Number(key)
          const next: MapNpc = { ...npc }
          delete next.interact
          delete next.movement
          cell.npcs[floor] = next
        }
      }
    }
    for (const script of scripts) {
      const [x, y] = script.at
      if (!this.isInside(x, y)) continue
      const floor = Number.isFinite(script.floor) ? Math.round(script.floor!) : 0
      const cell = this.cellDataAt(x, y)
      const npc = cell?.npcs?.[floor]
      if (!npc) continue
      if (script.on === 'movement') npc.movement = script.code
      else npc.interact = script.code
    }
  }

  removeNpc(x: number, y: number, floor = 0): void {
    const cell = this.cellDataAt(x, y)
    if (!cell?.npcs?.[floor]) return
    const next = { ...cell.npcs }
    delete next[floor]
    if (Object.keys(next).length) cell.npcs = next
    else delete cell.npcs
    this.cleanup(x, y)
  }

  forEachNpc(callback: (x: number, y: number, floor: number, npc: MapNpc) => void): void {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const cell = this.cells[y]?.[x]
        if (!cell?.npcs) continue
        for (const [key, npc] of Object.entries(cell.npcs)) {
          const floor = Number(key)
          if (Number.isFinite(floor)) callback(x, y, Math.round(floor), npc)
        }
      }
    }
  }

  // ─── Instance joueur ────────────────────────────────────────────────────

  getSourceData(x: number, y: number, floor: number): Record<string, unknown> {
    return { ...(this.cells[y]?.[x]?.data?.[floor] ?? {}) }
  }

  getTileCategory(x: number, y: number, floor: number): string | undefined {
    return this.cells[y]?.[x]?.category?.[floor]
  }

  setTileCategory(x: number, y: number, floor: number, value: string | undefined): void {
    const cell = this.cells[y]?.[x]
    if (!cell) return
    const next = { ...(cell.category ?? {}) }
    const clean = value?.trim()
    if (clean) next[floor] = clean.slice(0, 32)
    else delete next[floor]
    if (Object.keys(next).length) cell.category = next
    else delete cell.category
  }

  getTileTags(x: number, y: number, floor: number): string[] {
    return [...(this.cells[y]?.[x]?.tags?.[floor] ?? [])]
  }

  setTileTags(x: number, y: number, floor: number, values: string[]): void {
    const cell = this.cells[y]?.[x]
    if (!cell) return
    const next = { ...(cell.tags ?? {}) }
    const clean = [...new Set(values.map((tag) => tag.trim().toLowerCase()).filter(Boolean))]
    if (clean.length) next[floor] = clean
    else delete next[floor]
    if (Object.keys(next).length) cell.tags = next
    else delete cell.tags
  }

  getTileCustom(x: number, y: number, floor: number): Record<string, unknown> {
    return { ...(this.cells[y]?.[x]?.custom?.[floor] ?? {}) }
  }

  setTileCustom(x: number, y: number, floor: number, value: Record<string, unknown> | undefined): void {
    const cell = this.cells[y]?.[x]
    if (!cell) return
    const next = { ...(cell.custom ?? {}) }
    if (value && Object.keys(value).length) next[floor] = { ...value }
    else delete next[floor]
    if (Object.keys(next).length) cell.custom = next
    else delete cell.custom
  }

  setSourceData(x: number, y: number, floor: number, key: string, value: unknown): void {
    if (value === null) {
      this.removeSourceData(x, y, floor, key)
      return
    }
    const cell = this.cells[y]?.[x]
    if (!cell) return
    const data = { ...(cell.data?.[floor] ?? {}), [key]: value }
    cell.data = { ...(cell.data ?? {}), [floor]: data }
  }

  removeSourceData(x: number, y: number, floor: number, key: string): void {
    const cell = this.cells[y]?.[x]
    if (!cell?.data?.[floor] || !(key in cell.data[floor])) return
    const data = { ...cell.data[floor] }
    delete data[key]
    if (Object.keys(data).length) {
      cell.data = { ...cell.data, [floor]: data }
    } else {
      const next = { ...cell.data }
      delete next[floor]
      if (Object.keys(next).length) cell.data = next
      else delete cell.data
    }
  }

  setInstanceOverrides(overrides: Record<string, TileOverride>): void {
    this.instanceOverrides.clear()
    for (const [key, value] of Object.entries(overrides)) {
      if (!value || typeof value !== 'object') continue
      const next = { ...value }
      if (next.data) {
        const data = Object.fromEntries(
          Object.entries(next.data).filter(([, entry]) => entry !== null),
        )
        if (Object.keys(data).length) next.data = data
        else delete next.data
      }
      if (next.decorOffset !== undefined) {
        next.decorOffset = normalizeTileOffset(next.decorOffset) ?? null
      }
      if (Object.keys(next).length) this.instanceOverrides.set(key, next)
    }
  }

  getInstanceOverrides(): Record<string, TileOverride> {
    return Object.fromEntries(
      [...this.instanceOverrides]
        .map(([key, value]) => [key, { ...value }])
        .filter(([, value]) => Object.keys(value as TileOverride).length > 0),
    )
  }

  setInstanceVisible(visible: boolean): void {
    this.instanceVisible = visible
  }

  getInstanceData(x: number, y: number, floor: number, key: string): unknown {
    const data = this.instanceOverrides.get(`${x},${y},${floor}`)?.data
    if (data && key in data) return data[key]
    return this.cells[y]?.[x]?.data?.[floor]?.[key]
  }

  setInstanceData(x: number, y: number, floor: number, key: string, value: unknown): void {
    if (value === null) {
      this.removeInstanceData(x, y, floor, key)
      return
    }
    const tileKey = `${x},${y},${floor}`
    const next = { ...(this.instanceOverrides.get(tileKey) ?? {}) }
    next.data = { ...(next.data ?? {}), [key]: value }
    this.instanceOverrides.set(tileKey, next)
  }

  removeInstanceData(x: number, y: number, floor: number, key: string): void {
    const tileKey = `${x},${y},${floor}`
    const current = this.instanceOverrides.get(tileKey)
    if (!current?.data || !(key in current.data)) return
    const data = { ...current.data }
    delete data[key]
    const next = { ...current }
    if (Object.keys(data).length) next.data = data
    else delete next.data
    if (Object.keys(next).length) this.instanceOverrides.set(tileKey, next)
    else this.instanceOverrides.delete(tileKey)
  }

  clearInstanceOverride(x: number, y: number, floor: number): void {
    this.instanceOverrides.delete(`${x},${y},${floor}`)
  }

  allTileRefs(): Array<{ x: number; y: number; floor: number }> {
    const refs = new Map<string, { x: number; y: number; floor: number }>()
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        for (const item of this.cells[y]?.[x]?.stack ?? []) {
          refs.set(`${x},${y},${item.floor}`, { x, y, floor: item.floor })
        }
      }
    }
    return [...refs.values()]
  }

  setInstanceProperty(
    x: number,
    y: number,
    floor: number,
    property: 'variant' | 'decor' | 'ground' | 'surface',
    value: string | number | null,
  ): void {
    const key = `${x},${y},${floor}`
    const next = { ...(this.instanceOverrides.get(key) ?? {}) }
    if (property === 'variant') next.decorVariant = Number(value)
    else if (property === 'decor') next.decor = value === null ? null : String(value)
    else if (property === 'ground') next.ground = String(value)
    else next.surface = String(value)
    this.instanceOverrides.set(key, next)
  }

  setInstanceDecorTint(x: number, y: number, floor: number, tint: string | null): void {
    const key = `${x},${y},${floor}`
    const next = { ...(this.instanceOverrides.get(key) ?? {}) }
    next.decorTint = tint
    this.instanceOverrides.set(key, next)
  }

  setInstanceDecorFlip(x: number, y: number, floor: number, flip: FlipMode | null): void {
    const key = `${x},${y},${floor}`
    const next = { ...(this.instanceOverrides.get(key) ?? {}) }
    next.decorFlip = flip
    this.instanceOverrides.set(key, next)
  }

  setInstanceDecorOffset(x: number, y: number, floor: number, offset: TileOffset | null): void {
    const key = `${x},${y},${floor}`
    const next = { ...(this.instanceOverrides.get(key) ?? {}) }
    next.decorOffset = normalizeTileOffset(offset) ?? null
    this.instanceOverrides.set(key, next)
  }

  /** Effective decor tint for the instance, including overrides. */
  decorTintAt(x: number, y: number, floor = 0): string {
    const override = this.overrideAt(x, y, floor)
    if (override && 'decorTint' in override) return override.decorTint ?? ''
    return this.findItem(x, y, floor, 'decor')?.tint ?? ''
  }

  /** Effective decor flip for the instance, including overrides. */
  decorFlipAt(x: number, y: number, floor = 0): FlipMode | null {
    const override = this.overrideAt(x, y, floor)
    if (override && 'decorFlip' in override) return override.decorFlip ?? null
    return this.findItem(x, y, floor, 'decor')?.flip ?? null
  }

  /** Effective decor visual offset for the instance, including overrides. */
  decorOffsetAt(x: number, y: number, floor = 0): TileOffset {
    const override = this.overrideAt(x, y, floor)
    if (override && 'decorOffset' in override) return { ...(override.decorOffset ?? {}) }
    return { ...(this.findItem(x, y, floor, 'decor')?.offset ?? {}) }
  }

  private overrideAt(x: number, y: number, floor: number): TileOverride | undefined {
    if (!this.instanceVisible) return undefined
    return this.instanceOverrides.get(`${x},${y},${floor}`)
  }

  private effectiveItem(x: number, y: number, item: MapItem): MapItem {
    const layer = this.layerOf(item)
    const override = this.overrideAt(x, y, item.floor)
    if (!override) return item
    if (layer === 'decor') {
      const next: MapItem = {
        ...item,
        ...(override.decor !== undefined ? { asset: override.decor ?? '' } : {}),
        ...(override.decorVariant !== undefined ? { variant: override.decorVariant } : {}),
      }
      if ('decorTint' in override) {
        if (override.decorTint) next.tint = override.decorTint
        else delete next.tint
      }
      if ('decorFlip' in override) {
        if (override.decorFlip) next.flip = override.decorFlip
        else delete next.flip
      }
      if ('decorOffset' in override) {
        if (override.decorOffset) next.offset = { ...override.decorOffset }
        else delete next.offset
      }
      return next
    }
    if (layer === 'ground') {
      return {
        ...item,
        ...(override.ground !== undefined ? { asset: override.ground ?? item.asset } : {}),
        ...(override.groundVariant !== undefined ? { variant: override.groundVariant } : {}),
      }
    }
    if (layer === 'surface') {
      return {
        ...item,
        ...(override.surface !== undefined ? { asset: override.surface ?? item.asset } : {}),
        ...(override.surfaceVariant !== undefined ? { variant: override.surfaceVariant } : {}),
      }
    }
    return item
  }

  // ─── Requêtes ───────────────────────────────────────────────────────────

  isInside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height
  }

  /** Position de case valide pour y placer le joueur. */
  isWalkableTile(x: number, y: number, floor = 0): boolean {
    return this.isInside(x, y) && !this.blocked(x, y, floor)
  }

  /**
   * Case foulable : un sol, ou un revêtement qui en tient lieu (chemin posé
   * sans sol). L'eau bloque toujours, même par-dessus un sol praticable.
   */
  private impassableGround(x: number, y: number, floor: number): boolean {
    if (!this.isInside(x, y)) return true
    let covered = false
    for (const item of this.itemsAt(x, y, floor)) {
      const layer = this.layerOf(item)
      if (this.tileMetas.get(item.asset)?.impassable === true) return true
      if (layer === 'ground' || layer === 'surface') covered = true
    }
    return !covered
  }

  /** Bord haut d'une case y-up, dans le repère pixel top-down du jeu. */
  private tileTop(y: number): number {
    return (this.height - 1 - y) * TILE
  }

  /** Bord bas d'une case y-up, dans le repère pixel top-down du jeu. */
  private tileBottom(y: number): number {
    return (this.height - y) * TILE
  }

  /** Rectangles de blocage posés sur une case, en pixels du jeu. */
  private solidRectsAt(x: number, y: number, floor: number): Rect[] {
    const rects: Rect[] = []
    const openDoor = this.openDoorAt(x, y, floor)
    for (const item of this.itemsAt(x, y, floor)) {
      const layer = this.layerOf(item)
      if (!BLOCKING_LAYERS.has(layer)) continue
      // Une porte ouverte libère le mur extérieur qu'elle recouvre.
      if (openDoor && layer === 'wallExt') continue
      const meta = this.tileMetas.get(item.asset)
      if (!meta) {
        if (this.assets.get(item.asset)?.solid) {
          rects.push({ x: x * TILE, y: this.tileTop(y), w: TILE, h: TILE })
        }
        continue
      }
      // Une porte ouverte (variante > 0) ne bloque plus le passage.
      if (meta.role === 'door' && (item.variant ?? 0) > 0) continue
      const anchor = this.tileAnchors.get(item.asset) ?? resolveAnchor(meta)
      const offsetX = item.offset?.x ?? 0
      const offsetY = item.offset?.y ?? 0
      for (const collision of collisionBoxes(collisionAt(meta, item.variant ?? 0))) {
        if (collision.w <= 0 || collision.h <= 0) continue
        // L'exclusion image est convertie en coordonnées de tile via l'anchor,
        // puis remise dans le repère de collision du jeu (y inversé).
        const localX = anchor.x + collision.x + offsetX
        const localY = anchor.y + collision.y + offsetY
        rects.push({
          x: x * TILE + localX,
          y: this.tileBottom(y) - localY - collision.h,
          w: collision.w,
          h: collision.h,
        })
      }
    }
    const sides = this.sidesAt(x, y, floor)
    if (sides) {
      const collisionSides = { ...sides }
      if (openDoor) delete collisionSides.s
      for (const [cx, cy, cw, ch] of edgeRects(collisionSides, TILE, TILE)) {
        rects.push({ x: x * TILE + cx, y: this.tileTop(y) + cy, w: cw, h: ch })
      }
    }
    // Les occupants sont stockés sur l'item du floor ; le joueur ne bloque
    // pas sa propre collision. Les PNJ restent des obstacles mobiles.
    for (const occupant of this.occupantsAt(x, y, floor)) {
      if (!occupant.blocksMovement || occupant.occupantKind === 'player') continue
      const rect = occupant.occupantRect
      if (rect.w > 0 && rect.h > 0) rects.push({ ...rect })
    }
    return rects
  }

  /** Item porteur de l'occupation pour une case et un étage. */
  private occupancyItem(x: number, y: number, floor: number): MapItem | null {
    const cell = this.cellDataAt(x, y)
    if (!cell) return null
    return cell.stack.find((item) => item.floor === floor) ?? null
  }

  /** Acteurs dont le rectangle chevauche cette case à cet étage. */
  occupantsAt(x: number, y: number, floor = 0): MapOccupant[] {
    if (!this.isInside(x, y)) return []
    return this.occupancyItem(x, y, floor)?.occupants ?? []
  }

  /** Cases couvertes par un rectangle d'acteur (repère top-down). */
  private occupantKeysForRect(rect: Rect, floor: number): Set<string> {
    const keys = new Set<string>()
    if (rect.w <= 0 || rect.h <= 0) return keys
    this.forEachRectCell(rect, 0, (x, y) => {
      if (this.isInside(x, y)) keys.add(`${x},${y},${floor}`)
    })
    return keys
  }

  private updateOccupantCell(key: string, occupant: MapOccupant, present: boolean): void {
    const [x, y, floor] = key.split(',').map(Number) as [number, number, number]
    const item = this.occupancyItem(x, y, floor)
    if (!item) return
    const current = item.occupants ?? []
    if (present) {
      if (!current.includes(occupant)) item.occupants = [...current, occupant]
      return
    }
    if (!current.length) return
    const next = current.filter((entry) => entry !== occupant)
    item.occupants = next.length ? next : null
  }

  /**
   * Met à jour l'occupation d'un acteur. À n'appeler que lorsqu'il bouge,
   * change d'étage, apparaît ou disparaît.
   */
  syncOccupant(occupant: MapOccupant): void {
    const nextKeys = this.occupantKeysForRect(occupant.occupantRect, occupant.floor)
    const previous = this.occupantCells.get(occupant)
    if (previous) {
      for (const key of previous) {
        if (!nextKeys.has(key)) this.updateOccupantCell(key, occupant, false)
      }
    }
    for (const key of nextKeys) {
      if (!previous?.has(key)) this.updateOccupantCell(key, occupant, true)
    }
    this.occupantCells.set(occupant, nextKeys)
  }

  removeOccupant(occupant: MapOccupant): void {
    const previous = this.occupantCells.get(occupant)
    if (previous) {
      for (const key of previous) this.updateOccupantCell(key, occupant, false)
    }
    this.occupantCells.delete(occupant)
  }

  /** À appeler quand les cellules de la carte sont remplacées. */
  clearOccupantIndex(): void {
    this.occupantCells = new WeakMap()
  }

  /**
   * Rectangles de blocage autour d'une carte, voisins compris : une frame plus
   * large ou plus haute qu'une case déborde de sa case d'ancrage.
   */
  private solidRectsNear(rect: Rect, floor: number, margin = 2): Rect[] {
    const rects: Rect[] = []
    this.forEachRectCell(rect, margin, (x, y) => {
      if (!this.isInside(x, y)) return
      for (const solid of this.solidRectsAt(x, y, floor)) rects.push(solid)
    })
    return rects
  }

  /** Visite les cases couvertes par un rectangle, marge autour comprise. */
  private forEachRectCell(rect: Rect, margin: number, visit: (x: number, y: number) => void): void {
    const left = Math.floor(rect.x / TILE) - margin
    const right = Math.floor((rect.x + rect.w - 0.01) / TILE) + margin
    const top = Math.floor(rect.y / TILE) - margin
    const bottom = Math.floor((rect.y + rect.h - 0.01) / TILE) + margin
    for (let row = top; row <= bottom; row++) {
      const y = this.height - 1 - row
      for (let x = left; x <= right; x++) visit(x, y)
    }
  }

  /**
   * Case où le joueur peut se tenir : sol ou revêtement praticable, et centre
   * de la case hors d'un blocage plein. Les bandes de bord, fines, ne bloquent
   * pas la case elle-même - elles bloquent le passage (voir `blockedStep`).
   */
  blocked(x: number, y: number, floor = 0): boolean {
    if (this.impassableGround(x, y, floor)) return true
    const px = x * TILE + TILE / 2
    const py = this.tileTop(y) + TILE / 2
    return this.solidRectsNear({ x: px, y: py, w: 1, h: 1 }, floor).some(
      (rect) => px >= rect.x && px < rect.x + rect.w && py >= rect.y && py < rect.y + rect.h,
    )
  }

  /**
   * Franchissement de la frontière entre deux cases voisines, bloqué par une
   * bande posée sur cette frontière. Une bande parallèle au déplacement bloque,
   * une bande perpendiculaire (sur un côté) non.
   */
  blockedStep(
    from: TilePoint,
    to: TilePoint,
    floor = 0,
    allowExitDoors = false,
  ): boolean {
    if (DEBUG.COLLISION) {
      console.log('[debug][collision] blockedStep', { from, to, floor })
    }
    const exitDoor = allowExitDoors && this.isExitDoorStep(from, to, floor)
    if (this.impassableGround(to.x, to.y, floor)) return true
    // Une porte fermée reste un obstacle pour le déplacement, mais le
    // pathfinding la considère ouvrable lorsque le pas sort de l'intérieur.
    if (!(exitDoor && this.doorAt(to.x, to.y, floor)) && this.blocked(to.x, to.y, floor)) {
      return true
    }
    if (exitDoor) return false
    const horizontal = from.y === to.y
    const boundary = horizontal
      ? Math.max(from.x, to.x) * TILE
      : this.gameH - Math.max(from.y, to.y) * TILE
    const near = this.solidRectsNear(
      horizontal
        ? { x: boundary - 1, y: this.tileTop(to.y), w: 2, h: TILE }
        : { x: to.x * TILE, y: boundary - 1, w: TILE, h: 2 },
      floor,
      1,
    )
    for (const rect of near) {
      if (horizontal) {
        // Seule une bande verticale (bord est/ouest) longe cette frontière.
        if (rect.w >= rect.h) continue
        const flush =
          Math.abs(rect.x + rect.w - boundary) < 0.5 || Math.abs(rect.x - boundary) < 0.5
        if (!flush) continue
        if (rect.y + rect.h <= this.tileTop(to.y) || rect.y >= this.tileBottom(to.y)) continue
        return true
      }
      // Seule une bande horizontale (bord nord/sud) longe cette frontière.
      if (rect.h >= rect.w) continue
      const flush =
        Math.abs(rect.y + rect.h - boundary) < 0.5 || Math.abs(rect.y - boundary) < 0.5
      if (!flush) continue
      if (rect.x + rect.w <= to.x * TILE || rect.x >= (to.x + 1) * TILE) continue
      return true
    }
    return false
  }

  /**
   * Hauteur des pieds quand le joueur se tient dans la case : le bord bas,
   * remonté au-dessus d'une bande sud pour ne pas se tenir dans le mur.
   */
  standY(x: number, y: number, floor = 0): number {
    const bottom = this.tileBottom(y)
    let feet = bottom
    const near = this.solidRectsNear(
      { x: x * TILE, y: bottom - 1, w: TILE, h: 2 },
      floor,
      1,
    )
    for (const rect of near) {
      if (rect.w <= rect.h) continue
      if (Math.abs(rect.y + rect.h - bottom) > 0.5) continue
      if (rect.x + rect.w <= x * TILE || rect.x >= (x + 1) * TILE) continue
      feet = Math.min(feet, rect.y)
    }
    return feet
  }

  /** Une hitbox (pieds, en pixels) touche-t-elle une case impraticable ou un blocage ? */
  collidesRect(rect: Rect, floor = 0): boolean {
    let blocked = false
    this.forEachRectCell(rect, 0, (x, y) => {
      if (this.impassableGround(x, y, floor)) blocked = true
    })
    if (blocked) return true
    return this.solidRectsNear(rect, floor).some((solid) => overlaps(solid, rect))
  }

  /**
   * Déplacement d'une hitbox : on ignore les blocages déjà présents dans la
   * position de départ. Permet de sortir d'un arbre ou d'un PNJ après un
   * téléportement, sans autoriser le passage dans un nouveau mur.
   */
  collidesRectFrom(from: Rect, to: Rect, floor = 0): boolean {
    if (DEBUG.COLLISION) {
      console.log('[debug][collision] collidesRectFrom', { from, to, floor })
    }
    const covered = (rect: Rect): Set<string> => {
      const tiles = new Set<string>()
      this.forEachRectCell(rect, 0, (x, y) => tiles.add(`${x},${y}`))
      return tiles
    }
    const currentTiles = covered(from)
    for (const key of covered(to)) {
      if (currentTiles.has(key)) continue
      const [x, y] = key.split(',').map(Number) as [number, number]
      if (this.impassableGround(x, y, floor)) return true
    }
    const currentSolids = this.solidRectsNear(from, floor).filter((solid) => overlaps(solid, from))
    const same = (a: Rect, b: Rect): boolean =>
      a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h
    return this.solidRectsNear(to, floor)
      .filter((solid) => overlaps(solid, to))
      .some((solid) => !currentSolids.some((current) => same(current, solid)))
  }

  /** Coordonnées de cellule à partir d'un point en pixels. */
  cellAt(px: number, py: number): TilePoint {
    return {
      x: Math.floor(px / TILE),
      y: this.height - 1 - Math.floor(py / TILE),
    }
  }

  /** Nombre de cases utilisant cet asset sur une couche. */
  private countLayer(layer: MapLayer, id: string): number {
    let count = 0
    for (const row of this.cells) {
      for (const cell of row) {
        if (!cell) continue
        for (const item of cell.stack) {
          if (item.asset === id && this.layerOf(item) === layer) count++
        }
      }
    }
    return count
  }

  countGround(id: string): number {
    return this.countLayer('ground', id)
  }

  countSurface(id: string): number {
    return this.countLayer('surface', id)
  }

  countDecor(id: string): number {
    return this.countLayer('decor', id)
  }

  countWall(id: string): number {
    return this.countLayer('wallExt', id) + this.countLayer('wallInt', id)
  }

  countRoof(id: string): number {
    return this.countLayer('roof', id)
  }

  /** Identifiants de tous les assets utilisés par la carte. */
  collectTileIds(): { grounds: Set<string>; decors: Set<string> } {
    const grounds = new Set<string>()
    const decors = new Set<string>()
    for (const row of this.cells) {
      for (const cell of row) {
        if (!cell) continue
        for (const item of cell.stack) {
          const layer = this.layerOf(item)
          if (layer === 'ground' || layer === 'surface') grounds.add(item.asset)
          else decors.add(item.asset)
        }
      }
    }
    return { grounds, decors }
  }

  /** Parcourt tous les éléments de toutes les piles, du plus bas au plus haut. */
  forEachItem(
    callback: (x: number, y: number, item: MapItem, layer: MapLayer) => void,
  ): void {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const cell = this.cells[y]?.[x]
        if (!cell) continue
        for (const item of cell.stack) callback(x, y, this.effectiveItem(x, y, item), this.layerOf(item))
      }
    }
    if (!this.instanceVisible) return
    for (const [key, override] of this.instanceOverrides) {
      const [x, y, floor] = key.split(',').map(Number) as [number, number, number]
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(floor)) continue
      if (!this.isInside(x, y)) continue
      if (typeof override.ground === 'string' && !this.findItem(x, y, floor, 'ground')) {
        callback(x, y, { asset: override.ground, floor, layer: 'ground', variant: override.groundVariant }, 'ground')
      }
      if (typeof override.surface === 'string' && !this.findItem(x, y, floor, 'surface')) {
        callback(x, y, { asset: override.surface, floor, layer: 'surface', variant: override.surfaceVariant }, 'surface')
      }
      if (typeof override.decor === 'string' && !this.findItem(x, y, floor, 'decor')) {
        callback(
          x,
          y,
          {
            asset: override.decor,
            floor,
            layer: 'decor',
            variant: override.decorVariant,
            ...(override.decorTint ? { tint: override.decorTint } : {}),
            ...(override.decorFlip ? { flip: override.decorFlip } : {}),
            ...(override.decorOffset ? { offset: { ...override.decorOffset } } : {}),
          },
          'decor',
        )
      }
    }
  }

  /** Copie sérialisable, à envoyer à l'API. */
  toData(): MapData {
    const cells: Record<string, CellData> = {}
    const tileAliases: Record<string, string> = {}
    const at = (x: number, y: number, floor: number): CellData => {
      const key = `${x},${y},${floor}`
      return (cells[key] ??= {})
    }

    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const cell = this.cells[y]?.[x]
        if (!cell) continue
        if (cell.title) tileAliases[`${x},${y}`] = cell.title
        for (const item of cell.stack) {
          const entry = at(x, y, item.floor)
          const layer = this.layerOf(item)
          writeSlot(
            entry,
            layer === 'decor' && this.isStructureAsset(item.asset)
              ? this.structureTargetLayer(x, y, item.floor, cell)
              : layer,
            item.asset,
            item.variant,
            item.flip,
            item.tint,
            item.offset,
          )
        }
        for (const script of cell.scripts ?? []) {
          const entry = at(x, y, script.floor)
          entry.scripts = { ...(entry.scripts ?? {}), [script.on]: script.code.split('\n') }
        }
        for (const [key, npc] of Object.entries(cell.npcs ?? {})) {
          at(x, y, Number(key)).npc = {
            ...(npc.id ? { id: npc.id } : {}),
            ...(npc.char ? { char: npc.char } : {}),
            ...(npc.npc ? { npc: npc.npc } : {}),
            ...(npc.name ? { name: npc.name } : {}),
            ...(npc.hostile ? { hostile: true } : {}),
            ...(npc.pushable ? { pushable: true } : {}),
            ...(npc.action ? { action: npc.action } : {}),
            ...(npc.engage !== undefined ? { engage: npc.engage } : {}),
            ...(npc.interact ? { interact: npc.interact.split('\n') } : {}),
            ...(npc.movement ? { movement: npc.movement.split('\n') } : {}),
            ...(npc.vars && Object.keys(npc.vars).length ? { vars: { ...npc.vars } } : {}),
          }
        }
        for (const [key, alias] of Object.entries(cell.aliases ?? {})) {
          at(x, y, Number(key)).alias = alias
        }
        for (const [key, sides] of Object.entries(cell.sides ?? {})) {
          at(x, y, Number(key)).sides = { ...sides }
        }
        for (const [key, indoor] of Object.entries(cell.indoor ?? {})) {
          if (indoor) at(x, y, Number(key)).indoor = true
        }
        for (const [key, dz] of Object.entries(cell.dzs ?? {})) {
          at(x, y, Number(key)).dz = Array.isArray(dz)
            ? ([...dz] as DzCorners)
            : dz
        }
        for (const [key, data] of Object.entries(cell.data ?? {})) {
          if (Object.keys(data).length) at(x, y, Number(key)).data = { ...data }
        }
        for (const [key, category] of Object.entries(cell.category ?? {})) {
          if (category) at(x, y, Number(key)).category = category
        }
        for (const [key, tags] of Object.entries(cell.tags ?? {})) {
          if (tags.length) at(x, y, Number(key)).tags = [...tags]
        }
        for (const [key, custom] of Object.entries(cell.custom ?? {})) {
          if (Object.keys(custom).length) at(x, y, Number(key)).custom = { ...custom }
        }
      }
    }

    const aliasBacked = new Set<string>()
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const cell = this.cells[y]?.[x]
        for (const [floorKey, alias] of Object.entries(cell?.aliases ?? {})) {
          const named = this.data.namedTiles?.[alias]
          if (named && named.x === x && named.y === y && named.floor === Number(floorKey)) {
            aliasBacked.add(alias)
          }
        }
      }
    }
    const namedTiles = Object.fromEntries(
      Object.entries(this.data.namedTiles ?? {}).filter(([name]) => !aliasBacked.has(name)),
    )
    return {
      format: 'codefun-map@5',
      game: this.data.game,
      id: this.data.id,
      version: this.data.version,
      name: this.data.name,
      size: { x: this.width, y: this.height },
      spawn: { ...this.data.spawn },
      ...(this.data.music ? { music: this.data.music } : {}),
      ...(this.data.category ? { category: this.data.category } : {}),
      ...(this.data.tags?.length ? { tags: [...this.data.tags] } : {}),
      ...(this.data.custom && Object.keys(this.data.custom).length
        ? { custom: { ...this.data.custom } }
        : {}),
      cells,
      ...(Object.keys(tileAliases).length ? { tile_aliases: tileAliases } : {}),
      mapvars: { ...this.data.mapvars },
      ...(this.data.script ? { script: this.data.script.split('\n') } : {}),
      ...(Object.keys(namedTiles).length ? { namedTiles } : {}),
    }
  }
}

function writeSlot(
  entry: CellData,
  layer: MapLayer,
  asset: string,
  variant?: number,
  flip?: FlipMode,
  tint?: string,
  offset?: TileOffset,
): void {
  const slot = SLOT_OF_LAYER[layer]
  const target = entry as Record<string, unknown>
  target[slot] = formatTileRef(asset, variant ?? 0)
  if (flip) target[`${slot}Flip`] = flip
  if (tint) target[`${slot}Tint`] = tint
  const cleanOffset = normalizeTileOffset(offset)
  if (cleanOffset) target[`${slot}Offset`] = cleanOffset
}

function clampTileOffset(value: unknown): number {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.min(TILE_OFFSET_MAX, Math.max(TILE_OFFSET_MIN, Math.round(number)))
}

/** Lit et borne un offset ; `undefined` si les trois axes sont à zéro. */
function normalizeTileOffset(value: unknown): TileOffset | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  const x = clampTileOffset(raw.x)
  const y = clampTileOffset(raw.y)
  const z = clampTileOffset(raw.z)
  if (!x && !y && !z) return undefined
  return {
    ...(x ? { x } : {}),
    ...(y ? { y } : {}),
    ...(z ? { z } : {}),
  }
}

function normalizeImageColors(value: unknown): ImageColors | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Partial<ImageColors>
  if (typeof raw.background !== 'string' || typeof raw.border !== 'string') return undefined
  return { background: raw.background, border: raw.border }
}

function normalizeGameAsset(value: unknown): GameAsset | null {
  if (!value || typeof value !== 'object') return null
  const asset = value as Partial<GameAsset>
  const kind: GameAssetKind = asset.kind === 'ground' ? 'ground' : 'decor'
  if (
    typeof asset.id !== 'string' ||
    !isValidId(asset.id) ||
    typeof asset.name !== 'string' ||
    asset.name.trim().length < 1 ||
    asset.name.trim().length > 40 ||
    typeof asset.solid !== 'boolean'
  ) {
    return null
  }
  return {
    id: asset.id,
    name: asset.name.trim(),
    ...(normalizeTags(asset.tags).length ? { tags: normalizeTags(asset.tags) } : {}),
    ...(normalizeImageColors(asset.colors) ? { colors: normalizeImageColors(asset.colors) } : {}),
    ...(asset.mapUsage === false ? { mapUsage: false } : {}),
    solid: kind === 'ground' ? false : asset.solid,
    kind,
  }
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return [...new Set(
    value
      .filter((tag): tag is string => typeof tag === 'string')
      .map((tag) => tag.trim().toLowerCase())
      .filter(Boolean),
  )]
}
