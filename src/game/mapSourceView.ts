import { floorLabel } from '@/AppConsts'
import { GameMap, type MapData } from './GameMap'
import { isTileValue } from './rootSource'

/** Construit la vue source éditable d'une carte (variables, scripts de cases et PNJ). */
export function buildMapSourceView(
  source: GameMap | MapData,
  decorNameOf?: (id: string) => string,
): string {
  const map = source instanceof GameMap ? source : new GameMap(structuredClone(source))
  const sections: string[] = []
  const namedTiles = Object.entries(map.data.namedTiles ?? {})
  if (namedTiles.length) {
    sections.push(
      namedTiles
        .map(([name, value]) => `const ${name} = tile(${value.x}, ${value.y}, ${value.floor})`)
        .join('\n'),
    )
  }
  const mapvars = Object.entries(map.data.mapvars ?? {})
  if (mapvars.length) {
    sections.push(
      mapvars
        .map(([name, value]) => `var ${name} = ${isTileValue(value)
          ? `tile(${value.x}, ${value.y}, ${value.floor}${value.map === undefined ? '' : `, ${JSON.stringify(value.map)}`})`
          : JSON.stringify(value)}`)
        .join('\n'),
    )
  }

  if (map.data.script?.trim()) sections.push(map.data.script.trim())

  const groups = new Map<
    string,
    {
      x: number
      y: number
      floor: number
      walk?: string
      interact?: string
      npc?: ReturnType<GameMap['npcAt']>
    }
  >()
  for (const script of map.allScripts()) {
    const floor = script.floor ?? 0
    const key = `${script.at[0]},${script.at[1]},${floor}`
    let group = groups.get(key)
    if (!group) {
      group = { x: script.at[0], y: script.at[1], floor }
      groups.set(key, group)
    }
    if (script.on === 'walk') group.walk = script.code
    else group.interact = script.code
  }
  map.forEachNpc((x, y, floor, npc) => {
    const key = `${x},${y},${floor}`
    let group = groups.get(key)
    if (!group) {
      group = { x, y, floor }
      groups.set(key, group)
    }
    group.npc = npc
  })

  const indent = (code: string): string =>
    code
      .split('\n')
      .map((line) => (line.trim() ? `  ${line}` : ''))
      .join('\n')

  const sorted = [...groups.values()].sort(
    (a, b) => a.floor - b.floor || a.y - b.y || a.x - b.x,
  )
  for (const group of sorted) {
    const suffix =
      group.floor === 0 ? '' : group.floor < 0 ? `_m${-group.floor}` : `_${group.floor}`
    const functions: string[] = []
    if (group.walk?.trim()) {
      functions.push(
        `function on_tile_${group.x}_${group.y}${suffix}_walk(tile) {\n${indent(group.walk.trim())}\n}`,
      )
    }
    if (group.interact?.trim()) {
      functions.push(
        `function on_tile_${group.x}_${group.y}${suffix}_interact(tile) {\n${indent(group.interact.trim())}\n}`,
      )
    }
    if (group.npc?.movement?.trim()) {
      functions.push(
        `function on_pnj_${group.x}_${group.y}${suffix}_spawn(pnj) {\n${indent(group.npc.movement.trim())}\n}`,
      )
    }
    if (group.npc?.interact?.trim()) {
      functions.push(
        `function on_pnj_${group.x}_${group.y}${suffix}_interact(pnj, auto) {\n${indent(group.npc.interact.trim())}\n}`,
      )
    }
    if (functions.length) {
      const label = map.titleAt(group.x, group.y) || floorLabel(group.floor)
      const decorId = map.decorAt(group.x, group.y, group.floor)
      const decorName = decorId ? (decorNameOf?.(decorId) ?? decorId) : ''
      const decorSuffix = decorName ? ` with ${decorName}` : ''
      const npcLine = group.npc ? `\n// PNJ ${group.npc.char ?? group.npc.npc ?? ''}` : ''
      sections.push(
        `/// Case ${group.x},${group.y} - ${label}${decorSuffix}${npcLine}\n${functions.join('\n\n')}`,
      )
    }
  }
  return sections.join('\n\n')
}
