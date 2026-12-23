#!/usr/bin/env node
/**
 * Command line entry point for inspecting and editing the Codefun world.
 *
 * It uses the same GameStore, asset resolution and map validation as the
 * server, so a map edited here follows the editor rules and versions.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { PNG } from 'pngjs'
import { DeltaStore } from '../server/deltastore.ts'
import { GameAssetStore, GameStore, ValidationError, validateMap } from '../server/store.mjs'
import { SaveStore } from '../server/saves.mjs'
import { collectFunctions, parseScript } from '../src/game/scriptLanguage.ts'
import { parseTileRef } from '../src/game/tileRef.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TILE_SIZE = 32
const LAYER_FIELDS = ['ground', 'surface', 'wallS', 'wallN', 'roof', 'decor']
const LAYER_ALIASES = {
  ground: 'ground',
  surface: 'surface',
  decor: 'decor',
  wallS: 'wallS',
  wallN: 'wallN',
  roof: 'roof',
  wallExt: 'wallS',
  wallInt: 'wallN',
}
const SCRIPT_EVENTS = new Set(['interact', 'walk'])

const USAGE = `Usage: node tools/codefun.mjs <command> [options]

Read and edit the Codefun world through the server store.

Commands:
  games                              List games
  maps <game>                        List maps of a game
  tiles <game>                       List tile assets available to a game
  npcs <game>                        List NPC and mob entries
  show <game> <map>                  Summarize a map (layers, NPCs, scripts)
  cell <game> <map> <x> <y>          Show one cell and its resolved assets
  render <game> <map> <out.png>      Render a floor as a 1:1 top-down PNG
  check <game> [map]                 Validate assets, NPCs and script syntax
  saves                              List saves
  save <saveId>                      Summarize one save
  new-map <game> --name <name> [--size WxH] [--fill <tile>]
                                     Create a map (optional ground fill)
  set-tile <game> <map> <x> <y> <layer> <tile|->
                                     Set or clear a tile layer on a cell
  set-script <game> <map> <x> <y> <interact|walk> (--file <path> | --code <text>)
                                     Set or clear a cell script
  set-map-script <game> <map> (--file <path> | --code <text>)
                                     Set or clear a map script
  set-game-script <game> (--file <path> | --code <text>)
                                     Set the game script
  help                               Show this help

Options:
  --floor <n>   Cell floor (cell, set-*, render; default 0)
  --scale <n>   Render scale (default 1, 32 px per tile)
  --json        Print machine-readable JSON where supported
  --file <path> Read script lines from a file
  --code <text> Read script lines from a string
`

class CliError extends Error {}

function fail(message) {
  throw new CliError(message)
}

function printJson(value) {
  console.log(JSON.stringify(value, null, 2))
}

function parseInteger(value, label) {
  const text = String(value)
  if (!/^-?\d+$/.test(text)) fail(`${label} must be an integer`)
  return Number(text)
}

function parsePositiveInteger(value, label) {
  const number = parseInteger(value, label)
  if (number < 1) fail(`${label} must be positive`)
  return number
}

function parseFloor(options) {
  return options.floor === undefined ? 0 : parseInteger(options.floor, '--floor')
}

function parseSize(value) {
  const match = /^(\d+)[xX](\d+)$/.exec(String(value))
  if (!match) fail('--size expects WIDTHxHEIGHT, for example 24x18')
  return { x: Number(match[1]), y: Number(match[2]) }
}

function cellKey(x, y, floor) {
  return `${x},${y},${floor}`
}

function parseCellKey(key) {
  const [x, y, floor] = key.split(',').map(Number)
  return { x, y, floor }
}

async function openWorld() {
  const deltastoreRoot = resolve(process.env.DELTASTORE_DIR ?? resolve(ROOT, 'deltastore'))
  const storeDir = resolve(process.env.DELTASTORE_STORE_DIR ?? resolve(deltastoreRoot, 'store'))
  const snapshotsDir = resolve(
    process.env.DELTASTORE_SNAPSHOTS_DIR ?? resolve(deltastoreRoot, 'snapshots'),
  )
  const delta = new DeltaStore(storeDir, { snapshotRoot: snapshotsDir })
  await delta.init()
  const store = new GameStore(delta)
  await store.init()
  const assets = new GameAssetStore(store)
  const saves = new SaveStore(delta)
  await saves.init()
  return { delta, store, assets, saves }
}

function splitScriptLines(text) {
  const normalized = text.replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

async function scriptLinesFromOptions(options) {
  const hasFile = options.file !== undefined
  const hasCode = options.code !== undefined
  if (hasFile === hasCode) fail('provide exactly one of --file or --code')
  const text = hasFile
    ? await readFile(resolve(process.cwd(), options.file), 'utf8')
    : options.code
  return splitScriptLines(text)
}

function validateScript(lines, label) {
  if (!lines.length) return
  try {
    parseScript(lines.join('\n'))
  } catch (error) {
    fail(`${label}: ${error.message}`)
  }
}

function scriptFunctionNames(lines) {
  try {
    return { names: [...collectFunctions(parseScript(lines.join('\n'))).keys()] }
  } catch (error) {
    return { error: error.message }
  }
}

function scriptSummary(label, lines, parsed) {
  if (!lines.length) return `${label}: (empty)`
  if (parsed.error) return `${label}: ${lines.length} lines, parse error: ${parsed.error}`
  const names = parsed.names.length ? parsed.names.join(', ') : '(none)'
  return `${label}: ${lines.length} lines, functions: ${names}`
}

function scriptLineCount(code) {
  if (Array.isArray(code)) return code.length
  if (typeof code === 'string') return code ? code.split('\n').length : 0
  return 0
}

function formatRecord(record) {
  if (!record || typeof record !== 'object') return '(none)'
  const entries = Object.entries(record)
  if (!entries.length) return '(none)'
  return entries.map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(', ')
}

function assertInMap(map, x, y) {
  if (x < 0 || y < 0 || x >= map.size.x || y >= map.size.y) {
    fail(`cell ${x},${y} is outside map ${map.id} (${map.size.x}x${map.size.y})`)
  }
}

async function assetMetaMap(ctx, gameId) {
  return new Map((await ctx.assets.listFull(gameId)).map((meta) => [meta.id, meta]))
}

function readTileRefForGame(metas, value, label) {
  const ref = parseTileRef(value)
  if (!ref) fail(`${label}: invalid tile reference ${JSON.stringify(value)}`)
  const meta = metas.get(ref.asset)
  if (!meta) fail(`${label}: unknown tile asset "${ref.asset}"`)
  const variants = Math.max(1, Math.trunc(meta.variants ?? 1))
  if (ref.variant >= variants) {
    fail(`${label}: variant ${ref.variant} out of range for "${ref.asset}" (${variants})`)
  }
  return ref
}

function readTileFrameSize(meta, png) {
  const variants = Math.max(1, Math.trunc(meta.variants ?? 1))
  const w = Number.isFinite(meta.w) ? meta.w : png.width
  let h = Number.isFinite(meta.h) ? meta.h : png.height
  if (!Number.isFinite(meta.h) && variants > 1) h = png.height / variants
  return { w, h }
}

/**
 * Mirrors the sprite placement from src/game/anchor.ts. The image point
 * `tileCenter`, measured from the image bottom-left, lands on the tile centre.
 */
function resolveTilePlacement(meta, w, h) {
  const orientation = meta.orientation === 'horizontal' || meta.orientation === 'vertical'
    ? meta.orientation
    : meta.kind === 'ground' || meta.role === 'roof' || meta.role === 'effect'
      ? 'horizontal'
      : 'vertical'
  let centerX = TILE_SIZE / 2
  let centerY = TILE_SIZE / 2
  const tileCenter = meta.tileCenter
  if (
    tileCenter
    && typeof tileCenter === 'object'
    && Number.isFinite(tileCenter.x)
    && Number.isFinite(tileCenter.y)
  ) {
    centerX = tileCenter.x
    centerY = tileCenter.y
  } else {
    if (meta.anchor === 'bottom-center') centerX = w / 2
    if (orientation === 'vertical' && Number.isFinite(meta.tileMiddle)) centerY = meta.tileMiddle
  }
  return { x: TILE_SIZE / 2 - centerX, y: TILE_SIZE / 2 - centerY }
}

function blendPixel(target, x, y, r, g, b, a) {
  if (a === 0) return
  const index = (y * target.width + x) * 4
  const srcAlpha = a / 255
  const dstAlpha = target.data[index + 3] / 255
  const outAlpha = srcAlpha + dstAlpha * (1 - srcAlpha)
  if (outAlpha <= 0) return
  target.data[index] = Math.round(
    (r * srcAlpha + target.data[index] * dstAlpha * (1 - srcAlpha)) / outAlpha,
  )
  target.data[index + 1] = Math.round(
    (g * srcAlpha + target.data[index + 1] * dstAlpha * (1 - srcAlpha)) / outAlpha,
  )
  target.data[index + 2] = Math.round(
    (b * srcAlpha + target.data[index + 2] * dstAlpha * (1 - srcAlpha)) / outAlpha,
  )
  target.data[index + 3] = Math.round(outAlpha * 255)
}

function drawTile(target, png, meta, variant, cellX, cellY, mapSizeY, scale) {
  const { w: frameW, h: frameH } = readTileFrameSize(meta, png)
  const srcY = variant * frameH
  if (srcY < 0 || srcY + frameH > png.height || frameW > png.width) return false
  const placement = resolveTilePlacement(meta, frameW, frameH)
  const cellSize = TILE_SIZE * scale
  const dstX = Math.round(cellX * cellSize + placement.x * scale)
  const dstY = Math.round(
    (mapSizeY - cellY) * cellSize - placement.y * scale - frameH * scale,
  )
  const dstW = Math.round(frameW * scale)
  const dstH = Math.round(frameH * scale)
  const startX = Math.max(0, dstX)
  const endX = Math.min(target.width, dstX + dstW)
  const startY = Math.max(0, dstY)
  const endY = Math.min(target.height, dstY + dstH)
  for (let y = startY; y < endY; y += 1) {
    const sy = srcY + Math.min(frameH - 1, Math.floor((y - dstY) * frameH / dstH))
    for (let x = startX; x < endX; x += 1) {
      const sx = Math.min(frameW - 1, Math.floor((x - dstX) * frameW / dstW))
      const si = (sy * png.width + sx) * 4
      blendPixel(target, x, y, png.data[si], png.data[si + 1], png.data[si + 2], png.data[si + 3])
    }
  }
  return true
}

async function loadTileFrame(ctx, gameId, metas, cache, assetId) {
  if (cache.has(assetId)) return cache.get(assetId)
  const meta = metas.get(assetId)
  if (!meta) {
    cache.set(assetId, null)
    return null
  }
  const asset = await ctx.store.readAsset(gameId, `tiles/${assetId}.png`)
  if (!asset) {
    cache.set(assetId, null)
    return null
  }
  try {
    const frame = { png: PNG.sync.read(asset.bytes), meta }
    cache.set(assetId, frame)
    return frame
  } catch {
    cache.set(assetId, null)
    return null
  }
}

async function cmdGames(ctx, args, options) {
  const games = await ctx.store.list()
  if (options.json) return printJson(games)
  if (!games.length) return console.log('no games')
  for (const game of games) {
    const libraries = (game.libraries ?? [])
      .map((entry) => (typeof entry === 'string' ? entry : entry?.name))
      .filter(Boolean)
    console.log(
      `${game.id}  "${game.name}"  maps=${game.maps?.length ?? 0}  default=${game.defaultMap ?? '-'}`
      + `${libraries.length ? `  libraries=${libraries.join(',')}` : ''}`,
    )
  }
}

async function cmdMaps(ctx, args, options) {
  const [gameId] = args
  if (!gameId) fail('game is required')
  const game = await ctx.store.readGame(gameId)
  const maps = []
  for (const entry of game.maps ?? []) {
    try {
      const { map } = await ctx.store.getMap(gameId, entry.id)
      maps.push({ ...entry, size: map.size, spawn: map.spawn })
    } catch (error) {
      maps.push({ ...entry, error: error.message })
    }
  }
  if (options.json) return printJson(maps)
  for (const map of maps) {
    if (map.error) {
      console.log(`${map.id}  "${map.name}"  (unreadable: ${map.error})`)
      continue
    }
    console.log(
      `${map.id}  "${map.name}"  ${map.size.x}x${map.size.y}  spawn=${map.spawn.x},${map.spawn.y},${map.spawn.floor}`
      + `${map.id === game.defaultMap ? '  default' : ''}`,
    )
  }
}

async function cmdTiles(ctx, args, options) {
  const [gameId] = args
  if (!gameId) fail('game is required')
  const metas = await ctx.assets.listFull(gameId)
  if (options.json) return printJson(metas)
  for (const meta of metas) {
    console.log(
      `${meta.id}  ${meta.kind ?? '?'}  ${meta.w ?? '?'}x${meta.h ?? '?'}  v${meta.variants ?? 1}  ${meta.name ?? ''}`,
    )
  }
}

async function cmdNpcs(ctx, args, options) {
  const [gameId] = args
  if (!gameId) fail('game is required')
  const found = await ctx.store.getNpcs(gameId, { includeLibraryPrivate: true })
  if (!found) fail(`game ${gameId} not found`)
  if (options.json) return printJson(found)
  for (const npc of found.npcs) {
    console.log(
      `${npc.id}  kind=${npc.kind ?? '?'}  name=${npc.name ?? '-'}`
      + `${npc.private ? '  private' : ''}${npc.hostile ? '  hostile' : ''}`,
    )
  }
}

async function cmdShow(ctx, args, options) {
  const [gameId, mapId] = args
  if (!gameId || !mapId) fail('game and map are required')
  const { game, map } = await ctx.store.getMap(gameId, mapId)
  if (options.json) return printJson({ game, map })

  const gameScriptLines = Array.isArray(game.script) ? game.script : []
  const mapScriptLines = Array.isArray(map.script) ? map.script : []
  console.log(
    `game ${game.id} "${game.name}"  defaultMap=${game.defaultMap ?? '-'}  maps=${game.maps?.length ?? 0}`,
  )
  console.log(
    `map ${map.id} "${map.name}"  ${map.size.x}x${map.size.y}`
    + `  spawn=${map.spawn.x},${map.spawn.y},${map.spawn.floor}`
    + `  version=${map.version ?? 0}${map.music ? `  music=${map.music}` : ''}`,
  )
  console.log(scriptSummary('game script', gameScriptLines, scriptFunctionNames(gameScriptLines)))
  console.log(scriptSummary('map script', mapScriptLines, scriptFunctionNames(mapScriptLines)))

  const floors = new Map()
  const usage = new Map(LAYER_FIELDS.map((field) => [field, new Map()]))
  const npcPlacements = []
  const cellScripts = []
  const npcCatalog = await ctx.store.getNpcs(gameId, { includeLibraryPrivate: true })
  const npcNames = new Map((npcCatalog?.npcs ?? []).map((npc) => [npc.id, npc.name]))

  for (const [key, cell] of Object.entries(map.cells ?? {})) {
    if (!cell || typeof cell !== 'object') continue
    const position = parseCellKey(key)
    floors.set(position.floor, (floors.get(position.floor) ?? 0) + 1)
    for (const field of LAYER_FIELDS) {
      const value = cell[field]
      if (!value) continue
      const ref = parseTileRef(value)
      const label = ref ? ref.asset : `?${value}`
      const bucket = usage.get(field)
      bucket.set(label, (bucket.get(label) ?? 0) + 1)
    }
    if (cell.npc && typeof cell.npc === 'object') {
      const id = cell.npc.char || cell.npc.npc || null
      npcPlacements.push({
        ...position,
        id,
        name: id ? npcNames.get(id) ?? '' : '',
        interact: scriptLineCount(cell.npc.interact),
        movement: scriptLineCount(cell.npc.movement),
      })
    }
    if (cell.scripts && typeof cell.scripts === 'object') {
      for (const [event, lines] of Object.entries(cell.scripts)) {
        if (!Array.isArray(lines)) continue
        cellScripts.push({
          ...position,
          event,
          lines: lines.length,
          first: lines.find((line) => line.trim()) ?? '',
        })
      }
    }
  }

  console.log(`floors: ${[...floors.entries()].sort((a, b) => a[0] - b[0]).map(([floor, count]) => `${floor}(${count})`).join(', ') || '(none)'}`)
  console.log('layers:')
  let anyLayer = false
  for (const field of LAYER_FIELDS) {
    const bucket = usage.get(field)
    if (!bucket.size) continue
    anyLayer = true
    const entries = [...bucket.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([id, count]) => `${id}(${count})`)
    console.log(`  ${field}: ${entries.join(', ')}`)
  }
  if (!anyLayer) console.log('  (empty)')

  if (npcPlacements.length) {
    npcPlacements.sort((a, b) => a.x - b.x || a.y - b.y || a.floor - b.floor)
    console.log(`npcs (${npcPlacements.length}):`)
    for (const npc of npcPlacements) {
      console.log(
        `  ${npc.x},${npc.y},${npc.floor} ${npc.id ?? '?'}${npc.name ? ` "${npc.name}"` : ''}`
        + `  interact=${npc.interact}  movement=${npc.movement}`,
      )
    }
  }
  if (cellScripts.length) {
    cellScripts.sort((a, b) => a.x - b.x || a.y - b.y || a.floor - b.floor || a.event.localeCompare(b.event))
    console.log(`cell scripts (${cellScripts.length}):`)
    for (const script of cellScripts) {
      console.log(
        `  ${script.x},${script.y},${script.floor} ${script.event} (${script.lines} lines): ${script.first}`,
      )
    }
  }

  const aliases = map.tile_aliases ?? map.titles ?? {}
  if (Object.keys(aliases).length) console.log(`tile aliases: ${formatRecord(aliases)}`)
  const namedTiles = Object.keys(map.namedTiles ?? {}).length
  if (namedTiles) console.log(`named tiles: ${namedTiles}`)
  const mapvars = map.mapvars ?? {}
  if (Object.keys(mapvars).length) console.log(`map vars: ${formatRecord(mapvars)}`)
}

async function cmdCell(ctx, args, options) {
  const [gameId, mapId, xs, ys] = args
  if (!gameId || !mapId || xs === undefined || ys === undefined) {
    fail('game, map, x and y are required')
  }
  const x = parseInteger(xs, 'x')
  const y = parseInteger(ys, 'y')
  const floor = parseFloor(options)
  const { map } = await ctx.store.getMap(gameId, mapId)
  assertInMap(map, x, y)
  const key = cellKey(x, y, floor)
  const cell = map.cells?.[key] ?? null
  const metas = await assetMetaMap(ctx, gameId)
  const tiles = []
  if (cell) {
    for (const field of LAYER_FIELDS) {
      const value = cell[field]
      if (!value) continue
      const ref = parseTileRef(value)
      const meta = ref ? metas.get(ref.asset) : null
      tiles.push({
        field,
        value,
        ref,
        meta: meta
          ? { kind: meta.kind, w: meta.w, h: meta.h, variants: meta.variants ?? 1 }
          : null,
      })
    }
  }
  if (options.json) return printJson({ key, cell, tiles })
  console.log(`cell ${key}:`)
  console.log(JSON.stringify(cell, null, 2))
  for (const tile of tiles) {
    const meta = tile.meta
      ? `${tile.meta.kind ?? '?'} ${tile.meta.w ?? '?'}x${tile.meta.h ?? '?'} v${tile.meta.variants}`
      : 'missing'
    console.log(`  ${tile.field}: ${tile.value} -> ${tile.ref?.asset ?? '?'} [${meta}]`)
  }
}

async function cmdRender(ctx, args, options) {
  const [gameId, mapId, output] = args
  if (!gameId || !mapId || !output) fail('game, map and output path are required')
  const floor = parseFloor(options)
  const scale = options.scale === undefined ? 1 : parsePositiveInteger(options.scale, '--scale')
  const { map } = await ctx.store.getMap(gameId, mapId)
  const metas = await assetMetaMap(ctx, gameId)
  const cache = new Map()
  const warnings = new Set()
  const cellSize = TILE_SIZE * scale
  const target = new PNG({
    width: map.size.x * cellSize,
    height: map.size.y * cellSize,
  })
  for (let index = 0; index < target.data.length; index += 4) {
    target.data[index] = 11
    target.data[index + 1] = 16
    target.data[index + 2] = 38
    target.data[index + 3] = 255
  }

  for (let y = map.size.y - 1; y >= 0; y -= 1) {
    for (let x = 0; x < map.size.x; x += 1) {
      const fallbackKey = floor === 0 ? `${x},${y}` : null
      const cell = map.cells?.[cellKey(x, y, floor)]
        ?? (fallbackKey ? map.cells?.[fallbackKey] : undefined)
      if (!cell) continue
      for (const field of LAYER_FIELDS) {
        const value = cell[field]
        if (!value) continue
        const ref = parseTileRef(value)
        if (!ref) {
          warnings.add(`invalid tile reference ${field}=${JSON.stringify(value)} at ${x},${y},${floor}`)
          continue
        }
        const frame = await loadTileFrame(ctx, gameId, metas, cache, ref.asset)
        if (!frame) {
          warnings.add(`missing tile asset "${ref.asset}" at ${x},${y},${floor}`)
          continue
        }
        const variants = Math.max(1, Math.trunc(frame.meta.variants ?? 1))
        if (ref.variant >= variants) {
          warnings.add(`variant ${ref.variant} out of range for "${ref.asset}" at ${x},${y},${floor}`)
          continue
        }
        if (!drawTile(target, frame.png, frame.meta, ref.variant, x, y, map.size.y, scale)) {
          warnings.add(`cannot draw "${value}" at ${x},${y},${floor}`)
        }
      }
    }
  }

  await writeFile(resolve(process.cwd(), output), PNG.sync.write(target))
  console.log(`wrote ${output} (${target.width}x${target.height})`)
  if (warnings.size) {
    console.error(`warnings:\n  ${[...warnings].join('\n  ')}`)
  }
}

async function cmdCheck(ctx, args) {
  const [gameId, onlyMap] = args
  if (!gameId) fail('game is required')
  const game = await ctx.store.readGame(gameId)
  const assetsById = await assetMetaMap(ctx, gameId)
  const npcCatalog = await ctx.store.getNpcs(gameId, { includeLibraryPrivate: true })
  const npcIds = new Set((npcCatalog?.npcs ?? []).map((npc) => npc.id))
  let errors = 0
  const report = (label, message) => {
    errors += 1
    console.log(`  error ${label}: ${message}`)
  }
  const checkScript = (label, lines) => {
    if (!Array.isArray(lines) || !lines.length) return
    try {
      parseScript(lines.join('\n'))
    } catch (error) {
      report(label, error.message)
    }
  }

  console.log(`game ${game.id} "${game.name}"`)
  checkScript('game script', game.script)

  const entries = (game.maps ?? []).filter((entry) => !onlyMap || entry.id === onlyMap)
  if (onlyMap && entries.length === 0) fail(`map ${onlyMap} not found in game ${gameId}`)
  for (const entry of entries) {
    let map
    try {
      map = (await ctx.store.getMap(gameId, entry.id)).map
    } catch (error) {
      report(entry.id, error.message)
      continue
    }
    const before = errors
    try {
      validateMap(map)
    } catch (error) {
      report(`${entry.id} map`, error.message)
    }
    checkScript(`${entry.id} map script`, map.script)
    for (const [key, cell] of Object.entries(map.cells ?? {})) {
      if (!cell || typeof cell !== 'object') continue
      for (const field of LAYER_FIELDS) {
        const value = cell[field]
        if (!value) continue
        const ref = parseTileRef(value)
        if (!ref) {
          report(`${entry.id} cell ${key} ${field}`, `invalid tile reference ${JSON.stringify(value)}`)
          continue
        }
        const meta = assetsById.get(ref.asset)
        if (!meta) {
          report(`${entry.id} cell ${key} ${field}`, `unknown tile asset "${ref.asset}"`)
          continue
        }
        const variants = Math.max(1, Math.trunc(meta.variants ?? 1))
        if (ref.variant >= variants) {
          report(
            `${entry.id} cell ${key} ${field}`,
            `variant ${ref.variant} out of range for "${ref.asset}" (${variants})`,
          )
        }
      }
      if (cell.scripts && typeof cell.scripts === 'object') {
        for (const [event, lines] of Object.entries(cell.scripts)) {
          if (!Array.isArray(lines)) {
            report(`${entry.id} cell ${key} ${event}`, 'script lines must be an array')
            continue
          }
          checkScript(`${entry.id} cell ${key} ${event}`, lines)
        }
      }
      if (cell.npc && typeof cell.npc === 'object') {
        const id = cell.npc.char || cell.npc.npc
        if (!id) {
          report(`${entry.id} cell ${key} npc`, 'missing char or npc id')
        } else if (!npcIds.has(id)) {
          report(`${entry.id} cell ${key} npc`, `unknown npc "${id}"`)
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
            report(`${entry.id} cell ${key} npc.${field}`, 'expected string or string[]')
            continue
          }
          checkScript(`${entry.id} cell ${key} npc.${field}`, lines)
        }
      }
    }
    if (errors === before) console.log(`  ${entry.id}: ok`)
    else console.log(`  ${entry.id}: ${errors - before} error(s)`)
  }
  console.log(errors ? `result: ${errors} error(s)` : 'result: ok')
  return errors ? 1 : 0
}

async function listSaves(ctx) {
  let listing
  try {
    listing = await ctx.delta.listDirectory('saves')
  } catch (error) {
    if (error.code === 'not_found') return []
    throw error
  }
  const saves = []
  for (const entry of listing.entries) {
    if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
    const id = entry.name.slice(0, -'.json'.length)
    const save = await ctx.saves.get(id)
    if (save) saves.push(save)
  }
  return saves.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
}

async function cmdSaves(ctx, args, options) {
  const saves = await listSaves(ctx)
  if (options.json) return printJson(saves)
  for (const save of saves) {
    console.log(
      `${save.id}  game=${save.game}  owner=${save.owner}  players=${Object.keys(save.players ?? {}).join(',')}`
      + `  revision=${save.revision ?? 0}  updatedAt=${save.updatedAt ?? '-'}`,
    )
  }
}

async function cmdSave(ctx, args, options) {
  const [id] = args
  if (!id) fail('save id is required')
  const save = await ctx.saves.get(id)
  if (!save) fail(`save ${id} not found`)
  if (options.json) return printJson(save)
  console.log(
    `save ${save.id}  game=${save.game}  owner=${save.owner}`
    + `  revision=${save.revision ?? 0}  updatedAt=${save.updatedAt ?? '-'}`,
  )
  for (const [pid, player] of Object.entries(save.players ?? {})) {
    console.log(`player ${pid} playervars: ${formatRecord(player.playervars)}`)
  }
  console.log(`shared.gamevars: ${formatRecord(save.shared?.gamevars)}`)
  const maps = save.shared?.maps ?? {}
  const mapSummary = Object.entries(maps).map(([mapId, entry]) =>
    `${mapId}(tiles=${Object.keys(entry.tiles ?? {}).length},vars=${Object.keys(entry.vars ?? {}).length})`,
  )
  console.log(`shared.maps: ${mapSummary.join(' ') || '(none)'}`)
  console.log(`shared.npcs: ${Object.keys(save.shared?.npcs ?? {}).length}`)
}

async function cmdNewMap(ctx, args, options) {
  const [gameId] = args
  if (!gameId) fail('game is required')
  if (!options.name) fail('--name is required')
  const size = options.size === undefined ? undefined : parseSize(options.size)
  if (options.fill !== undefined) {
    const metas = await assetMetaMap(ctx, gameId)
    readTileRefForGame(metas, options.fill, '--fill')
  }
  const created = await ctx.store.createMap(gameId, { name: options.name, size })
  let map = created.map
  if (options.fill !== undefined) {
    map = {
      ...map,
      cells: {},
      version: (map.version ?? 0) + 1,
    }
    for (let y = 0; y < map.size.y; y += 1) {
      for (let x = 0; x < map.size.x; x += 1) {
        map.cells[cellKey(x, y, 0)] = { ground: options.fill }
      }
    }
    await ctx.store.saveMap(gameId, map.id, map)
  }
  console.log(
    `created map ${map.id} "${map.name}" ${map.size.x}x${map.size.y}`
    + `${options.fill ? ` filled with ${options.fill}` : ''}`,
  )
}

async function cmdSetTile(ctx, args, options) {
  const [gameId, mapId, xs, ys, layerName, value] = args
  if (!gameId || !mapId || xs === undefined || ys === undefined || !layerName || value === undefined) {
    fail('game, map, x, y, layer and value are required (use - to clear)')
  }
  const field = LAYER_ALIASES[layerName]
  if (!field) {
    fail(`unknown layer "${layerName}" (use ${Object.keys(LAYER_ALIASES).join(', ')})`)
  }
  const x = parseInteger(xs, 'x')
  const y = parseInteger(ys, 'y')
  const floor = parseFloor(options)
  const { map } = await ctx.store.getMap(gameId, mapId)
  assertInMap(map, x, y)
  const clearing = value === '-'
  if (!clearing) {
    const metas = await assetMetaMap(ctx, gameId)
    readTileRefForGame(metas, value, 'tile')
  }
  const key = cellKey(x, y, floor)
  const next = { ...map, cells: { ...map.cells } }
  const cell = { ...(next.cells[key] ?? {}) }
  if (clearing) delete cell[field]
  else cell[field] = value
  if (Object.keys(cell).length) next.cells[key] = cell
  else delete next.cells[key]
  next.version = (map.version ?? 0) + 1
  await ctx.store.saveMap(gameId, mapId, next)
  console.log(`updated ${mapId} ${key} ${field}=${clearing ? '(cleared)' : value}`)
}

async function cmdSetScript(ctx, args, options) {
  const [gameId, mapId, xs, ys, event] = args
  if (!gameId || !mapId || xs === undefined || ys === undefined || !event) {
    fail('game, map, x, y and event are required')
  }
  if (!SCRIPT_EVENTS.has(event)) fail(`event must be one of ${[...SCRIPT_EVENTS].join(', ')}`)
  const x = parseInteger(xs, 'x')
  const y = parseInteger(ys, 'y')
  const floor = parseFloor(options)
  const lines = await scriptLinesFromOptions(options)
  const { map } = await ctx.store.getMap(gameId, mapId)
  assertInMap(map, x, y)
  const key = cellKey(x, y, floor)
  validateScript(lines, `${mapId} ${key} ${event}`)
  const next = { ...map, cells: { ...map.cells } }
  const cell = { ...(next.cells[key] ?? {}) }
  const scripts = { ...(cell.scripts ?? {}) }
  if (lines.length) scripts[event] = lines
  else delete scripts[event]
  if (Object.keys(scripts).length) cell.scripts = scripts
  else delete cell.scripts
  if (Object.keys(cell).length) next.cells[key] = cell
  else delete next.cells[key]
  next.version = (map.version ?? 0) + 1
  await ctx.store.saveMap(gameId, mapId, next)
  console.log(`updated ${mapId} ${key} ${event} (${lines.length} lines)`)
}

async function cmdSetMapScript(ctx, args, options) {
  const [gameId, mapId] = args
  if (!gameId || !mapId) fail('game and map are required')
  const lines = await scriptLinesFromOptions(options)
  validateScript(lines, `${mapId} map script`)
  const { map } = await ctx.store.getMap(gameId, mapId)
  const next = { ...map, script: lines, version: (map.version ?? 0) + 1 }
  await ctx.store.saveMap(gameId, mapId, next)
  console.log(`updated ${mapId} map script (${lines.length} lines)`)
}

async function cmdSetGameScript(ctx, args, options) {
  const [gameId] = args
  if (!gameId) fail('game is required')
  const lines = await scriptLinesFromOptions(options)
  validateScript(lines, `${gameId} game script`)
  const game = await ctx.store.readGame(gameId)
  await ctx.store.saveGameScript(gameId, {
    script: lines,
    gamevars: game.gamevars ?? {},
    playervars: game.playervars ?? {},
  })
  console.log(`updated ${gameId} game script (${lines.length} lines)`)
}

async function run(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      name: { type: 'string' },
      size: { type: 'string' },
      fill: { type: 'string' },
      floor: { type: 'string' },
      scale: { type: 'string' },
      file: { type: 'string' },
      code: { type: 'string' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  const [command, ...args] = positionals
  if (!command) {
    console.log(USAGE)
    return 1
  }
  if (command === 'help' || values.help) {
    console.log(USAGE)
    return 0
  }
  const commands = new Set([
    'games', 'maps', 'tiles', 'npcs', 'show', 'cell', 'render', 'check',
    'saves', 'save', 'new-map', 'set-tile', 'set-script', 'set-map-script',
    'set-game-script',
  ])
  if (!commands.has(command)) fail(`unknown command "${command}" (use help)`)
  const ctx = await openWorld()
  switch (command) {
    case 'games': return cmdGames(ctx, args, values)
    case 'maps': return cmdMaps(ctx, args, values)
    case 'tiles': return cmdTiles(ctx, args, values)
    case 'npcs': return cmdNpcs(ctx, args, values)
    case 'show': return cmdShow(ctx, args, values)
    case 'cell': return cmdCell(ctx, args, values)
    case 'render': return cmdRender(ctx, args, values)
    case 'check': return cmdCheck(ctx, args, values)
    case 'saves': return cmdSaves(ctx, args, values)
    case 'save': return cmdSave(ctx, args, values)
    case 'new-map': return cmdNewMap(ctx, args, values)
    case 'set-tile': return cmdSetTile(ctx, args, values)
    case 'set-script': return cmdSetScript(ctx, args, values)
    case 'set-map-script': return cmdSetMapScript(ctx, args, values)
    case 'set-game-script': return cmdSetGameScript(ctx, args, values)
    default: return fail(`unknown command "${command}"`)
  }
}

try {
  const exitCode = await run(process.argv.slice(2))
  if (exitCode) process.exitCode = exitCode
} catch (error) {
  if (error instanceof CliError || error instanceof ValidationError) {
    console.error(`error: ${error.message}`)
  } else if (typeof error?.code === 'string' && error.code.startsWith('ERR_PARSE_ARGS')) {
    console.error(`error: ${error.message}`)
  } else if (['ENOENT', 'not_found', 'invalid_json', 'invalid_json_envelope'].includes(error?.code)) {
    console.error(`error: ${error.message}`)
  } else {
    console.error(error?.stack ?? String(error))
  }
  process.exitCode = 1
}
