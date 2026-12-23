import type { CellSides, DzValue, FlipMode, TileOffset, GameMap, MapScriptEntry } from './GameMap'
import type { CodefunTiles } from './codefunTiles'

export type DecorKind = 'horizontal' | 'vertical'

export interface TileGround {
  label: string
  color: string
}

export interface TileDecor {
  label: string
  kind: DecorKind
}

export interface TileInfo {
  x: number
  y: number
  /** Hauteur de l'étage lu. */
  floor: number
  /** Élévation locale du sol (moyenne des coins pour une pente). */
  dz: number
  /** Valeur brute : nombre pour un sol plat, quatre coins pour une pente. */
  dzValue: DzValue
  /** Identifiant d'asset du sol, affiché dans la fiche de case. */
  groundId: string | null
  /** Identifiant d'asset du décor effectif (source + instance), ou null. */
  decorId: string | null
  /** Décor de la carte source, sans override d'instance. */
  sourceDecorId: string | null
  /** Override de décor de l'instance ; `undefined` si aucun override. */
  runtimeDecorId: string | null | undefined
  /** Override de variante du décor d'instance ; `undefined` si aucun. */
  runtimeDecorVariant: number | undefined
  /** Identifiant d'asset du mur extérieur (ou de la porte), ou null. */
  wallExtId: string | null
  /** Identifiant d'asset du mur intérieur, ou null. */
  wallIntId: string | null
  /** Identifiant d'asset du toit, ou null. */
  roofId: string | null
  /** Identifiant d'asset du sol superposé, ou null. */
  surfaceId: string | null
  /** Variante affichée du sol, des murs, du toit et du décor. */
  groundVariant: number
  /** Teinte et miroir explicites de la case. */
  groundTint: string
  surfaceTint: string
  decorTint: string
  wallExtTint: string
  wallIntTint: string
  roofTint: string
  groundFlip: FlipMode | null
  surfaceFlip: FlipMode | null
  decorFlip: FlipMode | null
  wallExtFlip: FlipMode | null
  wallIntFlip: FlipMode | null
  roofFlip: FlipMode | null
  groundOffset: TileOffset
  surfaceOffset: TileOffset
  decorOffset: TileOffset
  wallExtOffset: TileOffset
  wallIntOffset: TileOffset
  roofOffset: TileOffset
  decorVariant: number
  wallExtVariant: number
  wallIntVariant: number
  roofVariant: number
  surfaceVariant: number
  /** Murs de côté posés sur la case (non dessinés). */
  sides: CellSides
  /** Case intérieure : le rendu masque les étages au-dessus. */
  indoor: boolean
  /** Propriétés relues depuis les assets du jeu. */
  ground: TileGround
  decor: TileDecor | null
  wallExt: TileDecor | null
  wallInt: TileDecor | null
  roof: TileDecor | null
  /** Aperçu PNG réel (sol + décor), fourni par le jeu. */
  preview?: string
  scripts: MapScriptEntry[]
  /** Valeurs source de `tile.data.*`, publiées avec la carte. */
  startVars: Record<string, unknown>
  /** Valeurs effectives de `tile.data.*` : source + override d'instance. */
  vars: Record<string, unknown>
  /** Catégorie statique de la tile. */
  category?: string
  /** Tags statiques de la tile. */
  tags: string[]
  /** Custom data statique de la tile. */
  custom: Record<string, unknown>
}

const UNKNOWN: TileGround = { label: 'Unknown', color: '#4a4a5a' }

/** Repli quand les métadonnées de l'asset ne sont pas disponibles. */
export interface GameTileSummary {
  id: string
  kind: 'ground' | 'decor' | 'wall' | 'roof'
  label: string
  /** Nombre de cases du jeu qui utilisent cette tuile. */
  count: number
}

/** Liste les tuiles Codefun du jeu avec leur nombre de cases. */
export function listGameTiles(map: GameMap, tiles: CodefunTiles): GameTileSummary[] {
  return [...tiles.tiles.values()].map((tile) => {
    const id = tile.meta.id
    const kind: GameTileSummary['kind'] =
      tile.kind === 'ground'
        ? 'ground'
        : tile.meta.role === 'roof'
          ? 'roof'
          : tile.meta.layer === 'structure'
            ? 'wall'
            : 'decor'
    return {
      id,
      kind,
      label: tile.meta.name,
      count:
        kind === 'ground'
          ? map.countGround(id)
          : kind === 'wall'
            ? map.countWall(id)
            : kind === 'roof'
              ? map.countRoof(id)
              : map.countDecor(id),
    }
  })
}

/** Fiche d'une case : sol, décor, mur, toit, variantes et scripts. */
export function describeTile(map: GameMap, x: number, y: number, floor = 0): TileInfo {
  const groundId = map.groundIdAt(x, y, floor)
  const decorId = map.decorAt(x, y, floor)
  const sourceDecorId = map.sourceDecorAt(x, y, floor)
  const runtimeDecorId = map.instanceDecorAt(x, y, floor)
  const runtimeDecorVariant = map.instanceDecorVariantAt(x, y, floor)
  const startVars = Object.fromEntries(
    Object.entries(map.getSourceData(x, y, floor)).filter(([, value]) => value !== null),
  )
  const vars = Object.fromEntries(
    Object.entries({
      ...startVars,
      ...(map.getInstanceOverrides()[`${x},${y},${floor}`]?.data ?? {}),
    }).filter(([, value]) => value !== null),
  )
  const wallExtId = map.wallExtAt(x, y, floor)
  const wallIntId = map.wallIntAt(x, y, floor)
  const roofId = map.roofAt(x, y, floor)
  const surfaceId = map.surfaceAt(x, y, floor)
  return {
    x,
    y,
    floor,
    dz: map.dzAt(x, y, floor),
    dzValue: map.dzValueAt(x, y, floor) ?? 0,
    groundId,
    decorId,
    sourceDecorId,
    runtimeDecorId,
    runtimeDecorVariant,
    wallExtId,
    wallIntId,
    roofId,
    surfaceId,
    groundVariant: map.groundVariantAt(x, y, floor),
    groundTint: map.tintAt(x, y, floor, 'ground'),
    surfaceTint: map.tintAt(x, y, floor, 'surface'),
    decorTint: map.tintAt(x, y, floor, 'decor'),
    wallExtTint: map.tintAt(x, y, floor, 'wallExt'),
    wallIntTint: map.tintAt(x, y, floor, 'wallInt'),
    roofTint: map.tintAt(x, y, floor, 'roof'),
    groundFlip: map.flipAt(x, y, floor, 'ground'),
    surfaceFlip: map.flipAt(x, y, floor, 'surface'),
    decorFlip: map.flipAt(x, y, floor, 'decor'),
    wallExtFlip: map.flipAt(x, y, floor, 'wallExt'),
    wallIntFlip: map.flipAt(x, y, floor, 'wallInt'),
    roofFlip: map.flipAt(x, y, floor, 'roof'),
    groundOffset: map.offsetAt(x, y, floor, 'ground'),
    surfaceOffset: map.offsetAt(x, y, floor, 'surface'),
    decorOffset: map.offsetAt(x, y, floor, 'decor'),
    wallExtOffset: map.offsetAt(x, y, floor, 'wallExt'),
    wallIntOffset: map.offsetAt(x, y, floor, 'wallInt'),
    roofOffset: map.offsetAt(x, y, floor, 'roof'),
    decorVariant: map.decorVariantAt(x, y, floor),
    wallExtVariant: map.wallExtVariantAt(x, y, floor),
    wallIntVariant: map.wallIntVariantAt(x, y, floor),
    roofVariant: map.roofVariantAt(x, y, floor),
    surfaceVariant: map.surfaceVariantAt(x, y, floor),
    sides: map.sidesAt(x, y, floor) ?? {},
    indoor: map.indoorAt(x, y, floor),
    ground: {
      label: groundId ? map.tileLabel(groundId) : 'None',
      color: UNKNOWN.color,
    },
    decor: decorId ? { label: map.tileLabel(decorId), kind: 'vertical' } : null,
    wallExt: wallExtId ? { label: map.tileLabel(wallExtId), kind: 'vertical' } : null,
    wallInt: wallIntId ? { label: map.tileLabel(wallIntId), kind: 'vertical' } : null,
    roof: roofId ? { label: map.tileLabel(roofId), kind: 'vertical' } : null,
    scripts: map.scriptsAt(x, y, floor),
    startVars,
    vars,
    category: map.getTileCategory(x, y, floor),
    tags: map.getTileTags(x, y, floor),
    custom: map.getTileCustom(x, y, floor),
  }
}
