import { join } from 'node:path'
import { DeltaStore } from '../server/deltastore.ts'
import { collectTranslationOccurrences } from '../src/game/scriptLanguage.ts'
import { TILE_FORMAT } from '../shared/tileMeta.ts'

const gameId = process.argv[2] ?? 'g2'
const root = process.cwd()
const deltastoreRoot = process.env.DELTASTORE_DIR ?? join(root, 'deltastore')
const delta = new DeltaStore(join(deltastoreRoot, 'store'))
await delta.init()

const GAME_RELATIVE = `games/${gameId}`

function renderRootValue(value) {
  if (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof value.x === 'number' &&
    typeof value.y === 'number' &&
    typeof value.floor === 'number'
  ) {
    const map = value.map === undefined ? '' : `, ${JSON.stringify(value.map)}`
    return `tile(${value.x}, ${value.y}, ${value.floor}${map})`
  }
  return JSON.stringify(value)
}

function buildGameSource(gamevars, script) {
  const lines = Object.entries(gamevars ?? {}).map(([name, value]) => `var ${name} = ${renderRootValue(value)}`)
  if (lines.length && script.trim()) lines.push('')
  if (script.trim()) lines.push(script.trim())
  return lines.join('\n')
}

function languageOf(value, fallback) {
  return typeof value?.language === 'string' && value.language.trim()
    ? value.language.trim()
    : fallback
}

async function getJson(relative) {
  return (await delta.getJson(relative)).content
}

async function listEntries(relative) {
  try {
    return (await delta.listDirectory(relative)).entries
  } catch (error) {
    if (error.code === 'not_found') return []
    throw error
  }
}

const game = await getJson(`${GAME_RELATIVE}/game.json`)
const gameLanguage = languageOf(game, 'en')
const entries = new Map()

function addEntry(entry) {
  if (!entry?.key || entries.has(entry.key)) return
  entries.set(entry.key, entry)
}

function addText(key, source, context, role, sourceLanguage, translatable = true) {
  addEntry({
    key,
    source,
    sourceLanguage,
    literalType: 'string',
    role,
    context,
    translatable,
  })
}

function addScript(source, owner, context, sourceLanguage) {
  if (!source?.trim()) return
  try {
    for (const entry of collectTranslationOccurrences(source, owner, context)) {
      addEntry({ ...entry, sourceLanguage })
    }
  } catch (error) {
    console.warn(`[i18n] script ignoré (${owner}) : ${error instanceof Error ? error.message : String(error)}`)
  }
}

addText(`${gameId}/game/name`, game.name, { kind: 'game-name', game: gameId }, 'title', gameLanguage)
addScript(
  buildGameSource(game.gamevars, (game.script ?? []).join('\n')),
  `${gameId}/game`,
  { kind: 'game-script', game: gameId },
  gameLanguage,
)

for (const mapEntry of game.maps ?? []) {
  if (typeof mapEntry?.file !== 'string') continue
  let map
  try {
    map = await getJson(`${GAME_RELATIVE}/${mapEntry.file}`)
  } catch (error) {
    console.warn(`[i18n] carte ignorée (${mapEntry.file}) : ${error.message}`)
    continue
  }
  const mapLanguage = languageOf(map, gameLanguage)
  const mapId = String(map.id ?? mapEntry.id ?? '')
  if (!mapId) continue

  addText(
    `${gameId}/${mapId}/name`,
    map.name,
    { kind: 'map-name', game: gameId, map: mapId },
    'title',
    mapLanguage,
  )

  for (const [cellKey, title] of Object.entries(map.tile_aliases ?? map.titles ?? {})) {
    if (typeof title !== 'string' || !title.trim()) continue
    addText(
      `${gameId}/${mapId}/title/${cellKey}`,
      title,
      { kind: 'map-title', game: gameId, map: mapId, cell: cellKey },
      'title',
      mapLanguage,
    )
  }

  addScript(
    (map.script ?? []).join('\n').trim(),
    `${gameId}/${mapId}/map`,
    { kind: 'map-script', game: gameId, map: mapId },
    mapLanguage,
  )

  for (const [cellKey, cell] of Object.entries(map.cells ?? {})) {
    if (!cell || typeof cell !== 'object') continue
    for (const trigger of ['walk', 'interact']) {
      const lines = cell.scripts?.[trigger]
      const code = Array.isArray(lines) ? lines.join('\n').trim() : ''
      addScript(
        code,
        `${gameId}/${mapId}/cell/${cellKey}/${trigger}`,
        { kind: 'cell-script', game: gameId, map: mapId, cell: cellKey, script: trigger },
        mapLanguage,
      )
    }
    const npc = cell.npc
    if (npc && typeof npc === 'object') {
      for (const trigger of ['interact', 'movement']) {
        const lines = npc[trigger]
        const code = Array.isArray(lines) ? lines.join('\n').trim() : ''
        addScript(
          code,
          `${gameId}/${mapId}/cell/${cellKey}/${trigger}`,
          {
            kind: 'npc-script',
            game: gameId,
            map: mapId,
            cell: cellKey,
            npc: typeof npc.type === 'string' ? npc.type : typeof npc.character === 'string' ? npc.character : undefined,
            script: trigger,
          },
          mapLanguage,
        )
      }
    }
  }
}

for (const entry of await listEntries(`${GAME_RELATIVE}/npcs`)) {
  if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
  let npc
  try {
    npc = await getJson(entry.path)
  } catch {
    continue
  }
  if (typeof npc?.id !== 'string') continue
  if (typeof npc.name === 'string') {
    addText(
      `${gameId}/npc/${npc.id}/name`,
      npc.name,
      { kind: 'npc-name', game: gameId, npc: npc.id },
      'title',
      languageOf(npc, gameLanguage),
    )
  }
  for (const trigger of ['interact', 'movement']) {
    const value = npc[trigger]
    const code = Array.isArray(value)
      ? value.join('\n').trim()
      : typeof value === 'string'
        ? value.trim()
        : ''
    addScript(
      code,
      `${gameId}/npc/${npc.id}/${trigger}`,
      { kind: 'npc-script', game: gameId, npc: npc.id, script: trigger },
      languageOf(npc, gameLanguage),
    )
  }
}

const libraryIds = []
for (const library of game.libraries ?? []) {
  const name = typeof library === 'string'
    ? library
    : typeof library?.name === 'string'
      ? library.name
      : ''
  if (/^[a-z0-9][a-z0-9_-]*$/i.test(name)) libraryIds.push(name)
}

const seenAssets = new Set()
for (const worldId of [gameId, ...libraryIds]) {
  const dir = `games/${worldId}/tiles`
  for (const entry of await listEntries(dir)) {
    if (entry.kind !== 'file') continue
    let meta = null
    if (entry.name.endsWith('.png') && !entry.name.endsWith('.shadow.png')) {
      try {
        meta = await getJson(`${entry.path}.json`)
      } catch {
        continue
      }
    } else if (entry.name.endsWith('.json')) {
      try {
        meta = await getJson(entry.path)
      } catch {
        continue
      }
    } else {
      continue
    }
    if (meta?.format !== TILE_FORMAT || typeof meta.id !== 'string' || seenAssets.has(meta.id)) continue
    seenAssets.add(meta.id)
    if (typeof meta.name === 'string' && meta.name.trim()) {
      addText(
        `${gameId}/asset/${meta.id}/name`,
        meta.name,
        { kind: 'asset-name', game: gameId },
        'title',
        languageOf(meta, gameLanguage),
      )
    }
  }
}

const overlays = new Map()
for (const entry of await listEntries(`${GAME_RELATIVE}/i18n`)) {
  if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
  try {
    const overlay = await getJson(entry.path)
    if (overlay && typeof overlay.strings === 'object' && overlay.strings) {
      overlays.set(String(overlay.language ?? entry.name.slice(0, -5)), overlay)
    }
  } catch (error) {
    console.warn(`[i18n] overlay ignoré (${entry.name}) : ${error.message}`)
  }
}

const sourceLanguages = new Set([gameLanguage])
for (const entry of entries.values()) {
  if (entry.sourceLanguage) sourceLanguages.add(entry.sourceLanguage)
}
for (const language of overlays.keys()) sourceLanguages.add(language)

let count = 0
for (const language of [...sourceLanguages].sort()) {
  const overlay = overlays.get(language)
  const strings = {}
  for (const entry of entries.values()) {
    const translated = overlay?.strings?.[entry.key] ?? overlay?.strings?.[entry.source]
    if (typeof translated === 'string') {
      strings[entry.key] = translated
      if (entry.translatable !== false && !(entry.source in strings)) strings[entry.source] = translated
    } else if (language === entry.sourceLanguage) {
      strings[entry.key] = entry.source
      if (entry.translatable !== false && !(entry.source in strings)) strings[entry.source] = entry.source
    }
  }
  const compiled = {
    format: 'codefun-i18n@1',
    language,
    sourceLanguage: gameLanguage,
    strings,
  }
  await delta.setJson(`i18n/${gameId}/${language}.json`, compiled)
  count++
}

console.log(`[i18n] ${entries.size} entrée(s) source, ${count} catalogue(s) -> deltastore/store/i18n/${gameId}`)
