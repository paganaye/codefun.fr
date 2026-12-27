import { validateMap } from '../server/store.mjs'
import { parseScript } from '../src/game/scriptLanguage.ts'
import { parseTileRef } from '../src/game/tileRef.ts'

const LAYER_FIELDS = ['ground', 'surface', 'wallS', 'wallN', 'roof', 'decor']

function checkScript(lines, label, report) {
  if (!Array.isArray(lines) || !lines.length) return
  try {
    parseScript(lines.join('\n'))
  } catch (error) {
    report(label, error instanceof Error ? error.message : String(error))
  }
}

async function catalogs(store, assets, gameId) {
  const [metaList, npcCatalog] = await Promise.all([
    assets.list(gameId),
    store.getNpcs(gameId, { includeLibraryPrivate: true }),
  ])
  return {
    metas: new Map(metaList.map((meta) => [meta.id, meta])),
    npcIds: new Set((npcCatalog?.npcs ?? []).map((npc) => npc.id)),
  }
}

function checkCellContent(cell, key, catalog, report, label) {
  if (!cell || typeof cell !== 'object' || Array.isArray(cell)) return
  for (const field of LAYER_FIELDS) {
    const value = cell[field]
    if (!value) continue
    const ref = parseTileRef(value)
    if (!ref) {
      report(label(`cell ${key} ${field}`), `invalid tile reference ${JSON.stringify(value)}`)
      continue
    }
    const meta = catalog.metas.get(ref.asset)
    if (!meta) {
      report(label(`cell ${key} ${field}`), `unknown tile asset "${ref.asset}"`)
      continue
    }
    const variants = Math.max(1, Math.trunc(meta.variants ?? 1))
    if (ref.variant >= variants) {
      report(
        label(`cell ${key} ${field}`),
        `variant ${ref.variant} out of range for "${ref.asset}" (${variants})`,
      )
    }
  }
  if (cell.scripts && typeof cell.scripts === 'object') {
    for (const [event, lines] of Object.entries(cell.scripts)) {
      if (!Array.isArray(lines)) {
        report(label(`cell ${key} ${event}`), 'script lines must be an array')
        continue
      }
      checkScript(lines, label(`cell ${key} ${event}`), report)
    }
  }
  if (cell.npc && typeof cell.npc === 'object') {
    const id = cell.npc.char || cell.npc.npc
    if (!id) {
      report(label(`cell ${key} npc`), 'missing char or npc id')
    } else if (!catalog.npcIds.has(id)) {
      report(label(`cell ${key} npc`), `unknown npc "${id}"`)
    }
    for (const field of ['interact', 'movement']) {
      const code = cell.npc[field]
      if (code === undefined || code === null) continue
      const lines = Array.isArray(code)
        ? code
        : typeof code === 'string'
          ? code.split('\n')
          : null
      if (!lines) {
        report(label(`cell ${key} npc.${field}`), 'expected string or string[]')
        continue
      }
      checkScript(lines, label(`cell ${key} npc.${field}`), report)
    }
  }
}

function checkMapContent(map, catalog, report, prefix = '') {
  const label = (suffix) => `${prefix}${suffix}`
  checkScript(map.script, label('map script'), report)
  for (const [key, cell] of Object.entries(map.cells ?? {})) {
    checkCellContent(cell, key, catalog, report, label)
  }
}

/** Validates only the given cells of a candidate map. */
export async function checkMapCells({ store, assets, gameId, map, keys }) {
  const catalog = await catalogs(store, assets, gameId)
  const errors = []
  const report = (location, message) => errors.push({ location, message })
  const label = (suffix) => suffix
  for (const key of new Set(keys)) {
    const cell = map.cells?.[key]
    if (cell) checkCellContent(cell, key, catalog, report, label)
  }
  return { ok: errors.length === 0, errors }
}

/** Validates every map (or one map) of a game without writing anything. */
export async function checkGameState({ store, assets, gameId, onlyMap }) {
  const game = await store.readGame(gameId)
  const catalog = await catalogs(store, assets, gameId)
  const errors = []
  const report = (location, message) => errors.push({ location, message })
  checkScript(game.script, 'game script', report)

  const entries = (game.maps ?? []).filter((entry) => !onlyMap || entry.id === onlyMap)
  if (onlyMap && entries.length === 0) {
    report(onlyMap, 'map not found in game')
  }
  const maps = []
  for (const entry of entries) {
    let map
    try {
      const found = await store.getMap(gameId, entry.id)
      if (!found) throw new Error('map file not found')
      map = found.map
    } catch (error) {
      report(entry.id, error instanceof Error ? error.message : String(error))
      maps.push({ id: entry.id, ok: false })
      continue
    }
    const before = errors.length
    try {
      validateMap(map)
    } catch (error) {
      report(`${entry.id} map`, error instanceof Error ? error.message : String(error))
    }
    checkMapContent(map, catalog, report, `${entry.id} `)
    maps.push({ id: entry.id, ok: errors.length === before })
  }
  return { ok: errors.length === 0, game: gameId, maps, errors }
}

/** Validates a candidate map document without writing it. */
export async function checkMapDocument({ store, assets, gameId, mapId, data }) {
  const errors = []
  const report = (location, message) => errors.push({ location, message })
  let map
  try {
    map = validateMap(data)
  } catch (error) {
    report(mapId, error instanceof Error ? error.message : String(error))
    return { ok: false, game: gameId, map: mapId, errors }
  }
  if (map.game !== gameId) {
    report(mapId, `map game is "${map.game}", expected "${gameId}"`)
  }
  if (map.id !== mapId) {
    report(mapId, `map id is "${map.id}", expected "${mapId}"`)
  }
  const catalog = await catalogs(store, assets, gameId)
  checkMapContent(map, catalog, report, `${mapId} `)
  return { ok: errors.length === 0, game: gameId, map: mapId, errors }
}
