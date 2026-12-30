import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'
import { playSession } from './play.mjs'
import { registerEditorTools } from './editor.mjs'
import { checkMapCells } from './check.mjs'
import { canPlayGame } from '../server/access.mjs'
import { guardServerTools } from './access.mjs'
import { SCRIPT_GUIDE } from './scriptGuide.mjs'

function libraryNames(game) {
  return (game.libraries ?? [])
    .map((entry) => (typeof entry === 'string' ? entry : entry?.name))
    .filter(Boolean)
}

/** JSON Merge Patch: plain objects merge, arrays replace, null removes a key. */
function mergePatch(target, patch) {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) {
    return structuredClone(patch)
  }
  const result =
    target && typeof target === 'object' && !Array.isArray(target)
      ? structuredClone(target)
      : {}
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete result[key]
    else result[key] = mergePatch(result[key], value)
  }
  return result
}

/** Builds an MCP server whose tools act on the given GameStore. */
export function createCodefunServer({
  store,
  assets = null,
  audio = null,
  player = null,
  notifyMapUpdated = null,
}) {
  const server = new McpServer({
    name: 'codefun',
    version: '0.1.0',
    instructions: [
      'Codefun MCP tools use regular prefixes: game_* (manifests, checks, runtime, saves), map_* and map_cells_* (maps, cells, scripts), npc_* and item_* (catalogs), image_*, charset_*, effect_* and audio_* (assets), map_script_* and game_script_* (scripts).',
      'Map coordinates use the south-west origin: x grows east, y grows north (north = y+1, south = y-1). Tile refs are "asset" or "asset@variant" (0-based variant, not rotation).',
      'Codefun scripts use a small JavaScript-like interpreted language, not JavaScript. Call script_guide before reading or editing scripts for the language rules, callbacks, variable scopes and built-in functions.',
    ].join(' '),
  })

  const errorResult = (error) => ({
    isError: true,
    content: [{
      type: 'text',
      text: error instanceof Error ? error.message : String(error),
    }],
  })
  const jsonResult = (value) => ({
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  })

  guardServerTools(server, { store, player, errorResult })

  server.registerTool(
    'script_guide',
    {
      title: 'Script guide',
      description: 'Read the Codefun script language reference: where scripts live, hooks, variables, syntax, common built-in functions and the editing workflow.',
      annotations: { readOnlyHint: true },
    },
    async () => ({
      content: [{ type: 'text', text: SCRIPT_GUIDE }],
    }),
  )

  server.registerTool(
    'list_games',
    {
      title: 'List games',
      description: 'List the games in the local Codefun store with their maps and libraries.',
      annotations: { readOnlyHint: true },
    },
    async () => {
      const games = await store.list()
      const entries = []
      for (const game of games) {
        const publication = await store.getPublication(game.id)
        if (!canPlayGame(game, player, publication)) continue
        entries.push({
          id: game.id,
          name: game.name,
          maps: (game.maps ?? []).map((entry) => entry.id),
          defaultMap: game.defaultMap ?? null,
          libraries: libraryNames(game),
        })
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(entries, null, 2) }],
      }
    },
  )

  server.registerTool(
    'game_open',
    {
      title: 'Open game',
      description: 'Open or resume the agent dedicated save for a game in a real browser and return its JSON state. Use list_games first for a game id.',
      inputSchema: {
        game: z.string().min(1).describe('Game id from list_games, for example g2.'),
      },
    },
    async ({ game }) => {
      try {
        const record = await store.readGame(game).catch(() => null)
        if (!record) return errorResult(new Error(`Unknown game: ${game}`))
        return jsonResult(await playSession.open(game))
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_state',
    {
      title: 'Game state',
      description: 'Read the current game state as JSON: map, player cell, facing, inventory, variables, movement, dialogue, and open UI.',
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        return jsonResult(await playSession.state())
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_view',
    {
      title: 'Game view',
      description: 'Read a square window around the player on the same floor as JSON: effective map layers, walkability, and current NPC positions. Scripts are not included. Rows are ordered from north (max y) to south; cells include absolute x and y.',
      inputSchema: {
        size: z
          .number()
          .int()
          .min(1)
          .max(32)
          .optional()
          .describe('Window width and height; defaults to 8.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ size }) => {
      try {
        return jsonResult(await playSession.view(size ?? 8))
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_screen',
    {
      title: 'Game screen',
      description: 'Capture the current game viewport as a PNG image.',
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const data = await playSession.screenshot()
        return { content: [{ type: 'image', data, mimeType: 'image/png' }] }
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_walk_to',
    {
      title: 'Walk to cell',
      description: 'Walk the player to a cell on the current floor, then return the JSON game state. Fails while a dialogue or UI is open. Coordinates use the south-west origin: x grows east, y grows north (north = y+1, south = y-1).',
      inputSchema: {
        x: z.number().int().min(0).describe('Target cell x; x grows east.'),
        y: z.number().int().min(0).describe('Target cell y; y grows north (north = y+1, south = y-1).'),
        floor: z.number().int().min(0).optional().describe('Current floor; omit to use the player floor.'),
      },
    },
    async ({ x, y, floor }) => {
      try {
        return jsonResult(await playSession.walkTo({ x, y, floor }))
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_interact',
    {
      title: 'Interact',
      description: 'Press the game interaction key on the cell ahead of the player, then return the JSON game state. Fails while a dialogue or UI is open.',
    },
    async () => {
      try {
        return jsonResult(await playSession.interact())
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_advance',
    {
      title: 'Advance dialogue',
      description: 'Advance a plain dialogue message with Enter, then return the JSON game state. Use game_choose for choices and game_type for a text prompt.',
    },
    async () => {
      try {
        return jsonResult(await playSession.advance())
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_choose',
    {
      title: 'Choose dialogue option',
      description: 'Select an option in the open dialogue. The index is zero-based and matches game_state.dialogue.choices.',
      inputSchema: {
        index: z.number().int().min(0).describe('Zero-based choice index.'),
      },
    },
    async ({ index }) => {
      try {
        return jsonResult(await playSession.choose(index))
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_type',
    {
      title: 'Type prompt text',
      description: 'Type text into the open text prompt and submit it, then return the JSON game state.',
      inputSchema: {
        text: z.string().min(1).max(40).describe('Text to submit, up to 40 characters.'),
      },
    },
    async ({ text }) => {
      try {
        return jsonResult(await playSession.typeText(text))
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_wait',
    {
      title: 'Wait',
      description: 'Let the game run for a number of milliseconds, then return the JSON game state.',
      inputSchema: {
        ms: z.number().int().min(0).max(10000).describe('Wait duration in milliseconds.'),
      },
    },
    async ({ ms }) => {
      try {
        return jsonResult(await playSession.wait(ms))
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  const checkpointName = z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
    .describe('Checkpoint name: 1-64 letters, digits, underscores or hyphens.')

  server.registerTool(
    'game_save_get',
    {
      title: 'Get full save',
      description: 'Read the current agent save as JSON: shared instance state plus the live player state.',
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        return jsonResult(await playSession.getSave())
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_save_checkpoint',
    {
      title: 'Save checkpoint',
      description: 'Store the current agent save (instance and player) as a named checkpoint on the MCP server.',
      inputSchema: { name: checkpointName },
    },
    async ({ name }) => {
      try {
        return jsonResult(await playSession.captureCheckpoint(name))
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_save_restore',
    {
      title: 'Restore checkpoint',
      description: 'Restore a named checkpoint into the agent save and reopen the game. Scope "both" restores instance and player; "instance" or "player" restores only that part.',
      inputSchema: {
        name: checkpointName,
        scope: z
          .enum(['both', 'instance', 'player'])
          .optional()
          .describe('What to restore; defaults to both.'),
      },
    },
    async ({ name, scope }) => {
      try {
        return jsonResult(await playSession.restoreCheckpoint(name, scope))
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  const MAP_COORDINATES = 'Coordinates use the south-west origin: x grows east, y grows north (north = y+1, south = y-1).'
  const MAP_CELL_FIELDS = `Cell fields match map_read: ground, surface, wallS, wallN, roof and decor are tile refs. "asset" means variant 0; "asset@N" selects the 0-based variant N (a different drawn variant, not a rotation). npc is a placement such as { "char": "gardener", "interact": ["say('Hello')"] }; scripts is { "walk"?: string[], "interact"?: string[] }; indoor, category, tags and custom are metadata. Invalid tile refs, variants, NPC ids or scripts are refused before writing, with the cell and field in the error.`
  const MAP_CELLS_PATCH_EXAMPLE = `Example: cells: [{ "x": 12, "y": 7, "floor": 0, "patch": { "ground": "grass_01", "decor": "fence_01@0" } }, { "x": 12, "y": 8, "floor": 0, "patch": { "npc": { "char": "gardener", "interact": ["say('Hello')"] } } }]. The second cell is north of the first.`
  const MAP_FILL_EXAMPLE = 'Example: x1=10, y1=4, x2=14, y2=6, patch: { "ground": "grass_01" } paints a 5x3 rectangle. Bounds are inclusive; reversed corners are normalized.'
  const LOCAL_MAP_SHAPE = `Scope "local" is the agent save's delta, not the shared source map: { "vars": { name: value }, "tiles": { "x,y,floor": { ground?, groundVariant?, surface?, surfaceVariant?, decor?, decorVariant?, decorTint?, decorFlip?, decorOffset?, data? } }, "npcs": { [key]: { ...vars } } }. Tile overrides sit over the source map, and ground/surface/decor may be null to remove a tile. NPC keys are the People character id for kind "char", or the mob runtime key (placement id, or "npc:<mapId>:<x>,<y>,<floor>"). map_cells_patch and map_fill edit only the shared source map.`

  function normalizedRange(min, max) {
    const lower = min ?? -Infinity
    const upper = max ?? Infinity
    return lower <= upper ? [lower, upper] : [upper, lower]
  }

  function cellKeyParts(key) {
    const [x, y, floor] = key.split(',').map(Number)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(floor)) return null
    return { x, y, floor }
  }

  function scriptLinesOf(value) {
    if (Array.isArray(value)) return value
    if (typeof value === 'string') return value.split('\n')
    return null
  }

  function cellHasScript(cell) {
    if (!cell || typeof cell !== 'object') return false
    if (
      cell.scripts &&
      typeof cell.scripts === 'object' &&
      Object.values(cell.scripts).some(
        (lines) => Array.isArray(lines) && lines.some((line) => typeof line === 'string' && line.length > 0),
      )
    ) return true
    if (cell.npc && typeof cell.npc === 'object') {
      for (const field of ['interact', 'movement']) {
        const lines = scriptLinesOf(cell.npc[field])
        if (lines?.some((line) => typeof line === 'string' && line.length > 0)) return true
      }
    }
    return false
  }

  function cellScriptMatches(cell, needle) {
    if (!cell || typeof cell !== 'object') return []
    const matches = []
    if (cell.scripts && typeof cell.scripts === 'object') {
      for (const [event, lines] of Object.entries(cell.scripts)) {
        if (!Array.isArray(lines)) continue
        lines.forEach((line, index) => {
          if (typeof line === 'string' && line.toLowerCase().includes(needle)) {
            matches.push({ field: `scripts.${event}`, line: index + 1, text: line })
          }
        })
      }
    }
    if (cell.npc && typeof cell.npc === 'object') {
      for (const field of ['interact', 'movement']) {
        const lines = scriptLinesOf(cell.npc[field])
        if (!lines) continue
        lines.forEach((line, index) => {
          if (typeof line === 'string' && line.toLowerCase().includes(needle)) {
            matches.push({ field: `npc.${field}`, line: index + 1, text: line })
          }
        })
      }
    }
    return matches
  }

  server.registerTool(
    'map_read',
    {
      title: 'Read map',
      description: `Read a map. Scope "static" returns the shared game map document. Cell keys are x,y,floor; ${MAP_COORDINATES} ${LOCAL_MAP_SHAPE}`,
      inputSchema: {
        game: z.string().min(1).describe('Game id.'),
        map: z.string().min(1).describe('Map id.'),
        scope: z.enum(['static', 'local']).describe('Which map layer to read.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ game, map, scope }) => {
      try {
        const found = await store.getMap(game, map).catch(() => null)
        if (!found) return errorResult(new Error(`Map not found: ${game}/${map}`))
        if (scope === 'static') {
          return jsonResult({ scope: 'static', game, map, data: found.map })
        }
        return jsonResult(await playSession.readLocalMap(game, map))
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'map_cells_search',
    {
      title: 'Search map cells',
      description: `Search map cells without returning the whole map. scope="static" (default) searches the shared map; scope="local" searches only the agent save's tile overrides and requires game_open. Bounds and floors are inclusive with reversed corners normalized. hasNpc/hasScript: true requires presence, false requires absence; hasScript counts cell and NPC scripts. text matches case-insensitively cell.scripts and npc.interact/npc.movement and returns the matching lines. hasNpc, hasScript and text are static-only. limit defaults to 100 (max 1000); total and truncated describe the full result. Local entry shape: see map_read. ${MAP_COORDINATES}`,
      inputSchema: {
        game: z.string().min(1).describe('Game id.'),
        map: z.string().min(1).describe('Map id.'),
        scope: z.enum(['static', 'local']).optional().describe('Which map layer to search; defaults to static.'),
        xmin: z.number().int().nonnegative().optional().describe('Minimum x, inclusive.'),
        xmax: z.number().int().nonnegative().optional().describe('Maximum x, inclusive.'),
        ymin: z.number().int().nonnegative().optional().describe('Minimum y, inclusive.'),
        ymax: z.number().int().nonnegative().optional().describe('Maximum y, inclusive.'),
        floormin: z.number().int().optional().describe('Minimum floor, inclusive.'),
        floormax: z.number().int().optional().describe('Maximum floor, inclusive.'),
        hasNpc: z.boolean().optional().describe('Require an NPC (true) or require no NPC (false).'),
        hasScript: z.boolean().optional().describe('Require a cell or NPC script (true) or require none (false).'),
        text: z.string().min(1).optional().describe('Case-insensitive text searched in cell and NPC scripts.'),
        limit: z.number().int().min(1).max(1000).optional().describe('Maximum cells to return; defaults to 100.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ game, map, scope = 'static', xmin, xmax, ymin, ymax, floormin, floormax, hasNpc, hasScript, text, limit = 100 }) => {
      try {
        const [xlo, xhi] = normalizedRange(xmin, xmax)
        const [ylo, yhi] = normalizedRange(ymin, ymax)
        const [flo, fhi] = normalizedRange(floormin, floormax)
        if (scope === 'local') {
          if (hasNpc !== undefined || hasScript !== undefined || text !== undefined) {
            return errorResult(new Error('hasNpc, hasScript and text are only supported with scope "static"'))
          }
          const local = await playSession.readLocalMap(game, map)
          const entries = []
          for (const [key, override] of Object.entries(local.data?.tiles ?? {})) {
            const position = cellKeyParts(key)
            if (!position) continue
            if (
              position.x < xlo || position.x > xhi ||
              position.y < ylo || position.y > yhi ||
              position.floor < flo || position.floor > fhi
            ) continue
            entries.push({ key, ...position, data: override })
          }
          entries.sort((a, b) => a.floor - b.floor || a.y - b.y || a.x - b.x)
          const selected = entries.slice(0, limit)
          return jsonResult({
            scope: 'local',
            game,
            map,
            saveId: local.saveId,
            total: entries.length,
            returned: selected.length,
            truncated: entries.length > selected.length,
            cells: Object.fromEntries(selected.map((entry) => [entry.key, entry.data])),
          })
        }

        const found = await store.getMap(game, map).catch(() => null)
        if (!found) return errorResult(new Error(`Map not found: ${game}/${map}`))
        const needle = text?.toLowerCase()
        const entries = []
        for (const [key, cell] of Object.entries(found.map.cells ?? {})) {
          const position = cellKeyParts(key)
          if (!position) continue
          if (
            position.x < xlo || position.x > xhi ||
            position.y < ylo || position.y > yhi ||
            position.floor < flo || position.floor > fhi
          ) continue
          const npcPresent = Boolean(cell?.npc && typeof cell.npc === 'object')
          if (hasNpc !== undefined && npcPresent !== hasNpc) continue
          if (hasScript !== undefined && cellHasScript(cell) !== hasScript) continue
          let matches
          if (needle !== undefined) {
            matches = cellScriptMatches(cell, needle)
            if (!matches.length) continue
          }
          entries.push({ key, ...position, cell, matches })
        }
        entries.sort((a, b) => a.floor - b.floor || a.y - b.y || a.x - b.x)
        const selected = entries.slice(0, limit)
        const result = {
          scope: 'static',
          game,
          map,
          version: found.map.version ?? 0,
          total: entries.length,
          returned: selected.length,
          truncated: entries.length > selected.length,
          cells: Object.fromEntries(selected.map((entry) => [entry.key, entry.cell])),
        }
        if (needle !== undefined) {
          result.matches = selected.flatMap((entry) =>
            (entry.matches ?? []).map((match) => ({ cell: entry.key, ...match })))
        }
        return jsonResult(result)
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'map_write',
    {
      title: 'Write map',
      description: `Write a map. With scope "static", data is the full game map document. Set data.version to the current version to let the write increment it; the write fails with a version error and changes nothing when data.version is present and is neither the current version nor current+1. With scope "local", data is the complete local map entry whose shape is documented in map_read; the whole entry is replaced. ${MAP_COORDINATES} For partial edits prefer map_cells_patch.`,
      inputSchema: {
        game: z.string().min(1).describe('Game id.'),
        map: z.string().min(1).describe('Map id.'),
        scope: z.enum(['static', 'local']).describe('Which map layer to write.'),
        data: z.record(z.string(), z.unknown()).describe('Map document for static, instance entry for local.'),
      },
    },
    async ({ game, map, scope, data }) => {
      try {
        const found = await store.getMap(game, map).catch(() => null)
        if (!found) return errorResult(new Error(`Map not found: ${game}/${map}`))
        if (scope === 'local') {
          return jsonResult(await playSession.writeLocalMap(game, map, data))
        }
        const currentVersion = Number(found.map.version) || 0
        const next = structuredClone(data)
        if (next.version === undefined || next.version === currentVersion) {
          next.version = currentVersion + 1
        } else if (next.version !== currentVersion + 1) {
          return errorResult(
            new Error(`Expected map version ${currentVersion + 1}, got ${String(next.version)}`),
          )
        }
        const saved = await store.saveMap(game, map, next)
        if (!saved) return errorResult(new Error(`Map not found: ${game}/${map}`))
        const version = saved.map?.version ?? next.version
        notifyMapUpdated?.({ game, map, version })
        return jsonResult({ scope: 'static', game, map, version })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  async function updateMapCell(game, map, edit, extra = {}, keys = null) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const found = await store.getMap(game, map).catch(() => null)
      if (!found) throw new Error(`Map not found: ${game}/${map}`)
      const currentVersion = Number(found.map.version) || 0
      const next = structuredClone(found.map)
      const changed = edit(next)
      if (!changed) {
        return { scope: 'static', game, map, version: currentVersion, changed: false, ...extra }
      }
      const beforeContent = structuredClone(found.map)
      delete beforeContent.version
      const afterContent = structuredClone(next)
      delete afterContent.version
      if (isDeepStrictEqual(beforeContent, afterContent)) {
        return { scope: 'static', game, map, version: currentVersion, changed: false, ...extra }
      }
      if (keys?.length) {
        const checked = await checkMapCells({ store, assets, gameId: game, map: next, keys })
        if (!checked.ok) {
          const details = checked.errors
            .map((error) => `${error.location}: ${error.message}`)
            .join('; ')
          throw new Error(`Invalid map cell write: ${details}`)
        }
      }
      next.version = currentVersion + 1
      try {
        const saved = await store.saveMap(game, map, next)
        if (!saved) throw new Error(`Map not found: ${game}/${map}`)
        const nextVersion = saved.map?.version ?? next.version
        notifyMapUpdated?.({ game, map, version: nextVersion })
        return { scope: 'static', game, map, version: nextVersion, changed: true, ...extra }
      } catch (error) {
        if (error && error.status === 409 && attempt < 2) continue
        throw error
      }
    }
    throw new Error(`Map changed concurrently: ${game}/${map}. Try again.`)
  }

  function patchCell(next, key, patch) {
    next.cells = next.cells ?? {}
    const current = next.cells[key]
    const before = current && typeof current === 'object' && !Array.isArray(current)
      ? current
      : {}
    const merged = mergePatch(before, patch)
    const empty =
      merged && typeof merged === 'object' && !Array.isArray(merged)
        ? Object.keys(merged).length === 0
        : false
    if (empty) {
      if (!(key in next.cells)) return false
      delete next.cells[key]
      return true
    }
    if (isDeepStrictEqual(current, merged)) return false
    next.cells[key] = merged
    return true
  }

  server.registerTool(
    'map_cells_patch',
    {
      title: 'Patch map cells',
      description: `Use this tool to set, patch or delete one or several cells in one atomic read-modify-write. Objects merge, arrays replace, and null removes a field. A patch of null deletes the cell; an empty resulting cell is deleted. Duplicate x,y,floor entries are applied in list order and the last one wins. The map version is read and incremented automatically; no version parameter is needed. ${MAP_COORDINATES} ${MAP_CELL_FIELDS} ${MAP_CELLS_PATCH_EXAMPLE}`,
      inputSchema: {
        game: z.string().min(1).describe('Game id.'),
        map: z.string().min(1).describe('Map id.'),
        cells: z.array(z.object({
          x: z.number().int().nonnegative().describe('Cell x; x grows east.'),
          y: z.number().int().nonnegative().describe('Cell y; y grows north (north = y+1, south = y-1).'),
          floor: z.number().int().optional().describe('Cell floor; defaults to 0.'),
          patch: z.union([z.record(z.string(), z.unknown()), z.null()]).describe('JSON Merge Patch for the cell; null deletes the cell.'),
        })).min(1),
      },
    },
    async ({ game, map, cells }) => {
      try {
        const targets = cells.map((entry) => ({
          x: entry.x,
          y: entry.y,
          floor: entry.floor ?? 0,
          key: `${entry.x},${entry.y},${entry.floor ?? 0}`,
          patch: entry.patch,
        }))
        const result = await updateMapCell(game, map, (next) => {
          next.cells = next.cells ?? {}
          let changed = false
          for (const target of targets) {
            if (target.patch === null) {
              if (target.key in next.cells) {
                delete next.cells[target.key]
                changed = true
              }
              continue
            }
            if (patchCell(next, target.key, target.patch)) changed = true
          }
          return changed
        }, {
          cells: targets.map(({ x, y, floor }) => ({ x, y, floor })),
        }, targets.map((target) => target.key))
        return jsonResult(result)
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'map_fill',
    {
      title: 'Fill map rectangle',
      description: `Apply the same JSON Merge Patch to every cell in an inclusive rectangle on one floor. Same cell format, merge rules and validation as map_cells_patch; an empty cell is removed. The map version is read and incremented automatically; no version parameter is needed. ${MAP_COORDINATES} ${MAP_FILL_EXAMPLE}`,
      inputSchema: {
        game: z.string().min(1).describe('Game id.'),
        map: z.string().min(1).describe('Map id.'),
        x1: z.number().int().nonnegative().describe('First corner x; x grows east.'),
        y1: z.number().int().nonnegative().describe('First corner y; y grows north (north = y+1, south = y-1).'),
        x2: z.number().int().nonnegative().describe('Second corner x; x grows east.'),
        y2: z.number().int().nonnegative().describe('Second corner y; y grows north (north = y+1, south = y-1).'),
        floor: z.number().int().optional().describe('Cell floor; defaults to 0.'),
        patch: z.record(z.string(), z.unknown()).describe('JSON Merge Patch applied to every cell; example and fields are in the tool description.'),
      },
    },
    async ({ game, map, x1, y1, x2, y2, floor = 0, patch }) => {
      try {
        const box = {
          x1: Math.min(x1, x2),
          y1: Math.min(y1, y2),
          x2: Math.max(x1, x2),
          y2: Math.max(y1, y2),
          floor,
        }
        const keys = []
        for (let y = box.y1; y <= box.y2; y += 1) {
          for (let x = box.x1; x <= box.x2; x += 1) {
            keys.push(`${x},${y},${floor}`)
          }
        }
        const result = await updateMapCell(game, map, (next) => {
          let changed = false
          for (const key of keys) {
            if (patchCell(next, key, patch)) changed = true
          }
          return changed
        }, { bounds: box, cellCount: keys.length }, keys)
        return jsonResult(result)
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  registerEditorTools(server, {
    store,
    assets,
    audio,
    notifyMapUpdated,
    jsonResult,
    errorResult,
  })

  return server
}
