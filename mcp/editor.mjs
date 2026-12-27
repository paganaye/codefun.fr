import { z } from 'zod'

const SCRIPT = z.union([z.string(), z.array(z.string())])
const NAME = z.string().min(1).max(80)
const ID = z.string().min(1).max(64)
const RECORD = z.record(z.string(), z.unknown())

function scriptLines(value) {
  if (Array.isArray(value)) return value
  const lines = value.replace(/\r\n?/g, '\n').split('\n')
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

function resizeMap(map, width, height) {
  const next = structuredClone(map)
  const cells = {}
  let removedCells = 0
  for (const [key, cell] of Object.entries(next.cells ?? {})) {
    const [xs, ys] = key.split(',')
    if (Number(xs) < width && Number(ys) < height) cells[key] = cell
    else removedCells += 1
  }
  next.size = { x: width, y: height }
  next.cells = cells
  next.spawn = {
    ...(next.spawn ?? {}),
    x: Math.max(0, Math.min(Number(next.spawn?.x) || 0, width - 1)),
    y: Math.max(0, Math.min(Number(next.spawn?.y) || 0, height - 1)),
  }
  if (next.tile_aliases) {
    next.tile_aliases = Object.fromEntries(
      Object.entries(next.tile_aliases).filter(([key]) => {
        const [xs, ys] = key.split(',')
        return Number(xs) < width && Number(ys) < height
      }),
    )
  }
  if (next.namedTiles) {
    next.namedTiles = Object.fromEntries(
      Object.entries(next.namedTiles).filter(([, tile]) =>
        tile && Number(tile.x) < width && Number(tile.y) < height),
    )
  }
  return { next, removedCells }
}

/** Registers the map, script, NPC, item, image, and audio tools. */
export function registerEditorTools(server, {
  store,
  assets,
  audio,
  notifyMapUpdated,
  jsonResult,
  errorResult,
}) {
  server.registerTool(
    'map_create',
    {
      title: 'Create map',
      description: 'Create a new map in a game. Returns the created map document.',
      inputSchema: {
        game: ID,
        name: NAME,
        width: z.number().int().min(1).max(256).describe('Map width in cells.'),
        height: z.number().int().min(1).max(256).describe('Map height in cells.'),
      },
    },
    async ({ game, name, width, height }) => {
      try {
        const created = await store.createMap(game, { name, size: { x: width, y: height } })
        return jsonResult(created)
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'map_delete',
    {
      title: 'Delete map',
      description: 'Delete a map from a game. The last map of a game cannot be deleted.',
      inputSchema: { game: ID, map: ID },
    },
    async ({ game, map }) => {
      try {
        await store.deleteMap(game, map)
        return jsonResult({ game, map, deleted: true })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'map_resize',
    {
      title: 'Resize map',
      description: 'Resize a map anchored at (0,0). Shrinking drops cells outside the new bounds; expanding leaves new cells empty. The spawn is clamped, and aliases or named tiles outside the bounds are removed.',
      inputSchema: {
        game: ID,
        map: ID,
        width: z.number().int().min(1).max(256).describe('New width in cells.'),
        height: z.number().int().min(1).max(256).describe('New height in cells.'),
      },
    },
    async ({ game, map, width, height }) => {
      try {
        const found = await store.getMap(game, map)
        if (!found) return errorResult(new Error(`Map not found: ${game}/${map}`))
        const { next, removedCells } = resizeMap(found.map, width, height)
        next.version = (Number(found.map.version) || 0) + 1
        const saved = await store.saveMap(game, map, next)
        if (!saved) return errorResult(new Error(`Map not found: ${game}/${map}`))
        const version = saved.map?.version ?? next.version
        notifyMapUpdated?.({ game, map, version })
        return jsonResult({
          game,
          map,
          size: next.size,
          spawn: next.spawn,
          version,
          removedCells,
        })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'map_script_get',
    {
      title: 'Get map script',
      description: 'Read the map-level script (the script field of the map document).',
      inputSchema: { game: ID, map: ID },
      annotations: { readOnlyHint: true },
    },
    async ({ game, map }) => {
      try {
        const found = await store.getMap(game, map)
        if (!found) return errorResult(new Error(`Map not found: ${game}/${map}`))
        return jsonResult({
          game,
          map,
          version: found.map.version ?? 0,
          script: found.map.script ?? [],
        })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'map_script_set',
    {
      title: 'Set map script',
      description: 'Replace the map-level script. Accepts code as a string or an array of lines.',
      inputSchema: { game: ID, map: ID, script: SCRIPT },
    },
    async ({ game, map, script }) => {
      try {
        const found = await store.getMap(game, map)
        if (!found) return errorResult(new Error(`Map not found: ${game}/${map}`))
        const next = structuredClone(found.map)
        next.script = scriptLines(script)
        next.version = (Number(found.map.version) || 0) + 1
        const saved = await store.saveMap(game, map, next)
        if (!saved) return errorResult(new Error(`Map not found: ${game}/${map}`))
        const version = saved.map?.version ?? next.version
        notifyMapUpdated?.({ game, map, version })
        return jsonResult({ game, map, version })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_script_get',
    {
      title: 'Get game script',
      description: 'Read the game script and the game and player variable definitions.',
      inputSchema: { game: ID },
      annotations: { readOnlyHint: true },
    },
    async ({ game }) => {
      try {
        const found = await store.readGame(game)
        return jsonResult({
          game,
          version: found.version ?? 0,
          script: found.script ?? [],
          gamevars: found.gamevars ?? {},
          playervars: found.playervars ?? {},
        })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_script_set',
    {
      title: 'Set game script',
      description: 'Replace the game script and optionally the game or player variable definitions. Omitted fields keep their current value. The script accepts a string or an array of lines.',
      inputSchema: {
        game: ID,
        script: SCRIPT.optional(),
        gamevars: RECORD.optional(),
        playervars: RECORD.optional(),
      },
    },
    async ({ game, script, gamevars, playervars }) => {
      try {
        if (script === undefined && gamevars === undefined && playervars === undefined) {
          return errorResult(new Error('Nothing to update'))
        }
        const current = await store.readGame(game)
        const saved = await store.saveGameScript(game, {
          script: script === undefined ? (current.script ?? []) : scriptLines(script),
          gamevars: gamevars === undefined ? (current.gamevars ?? {}) : gamevars,
          playervars: playervars === undefined ? (current.playervars ?? {}) : playervars,
        })
        return jsonResult({
          game,
          version: saved.game?.version ?? 0,
          script: saved.game?.script ?? [],
          gamevars: saved.game?.gamevars ?? {},
          playervars: saved.game?.playervars ?? {},
        })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'npc_list',
    {
      title: 'List NPCs',
      description: 'List the assembled NPC and mob definitions of a game, including private entries from its libraries.',
      inputSchema: { game: ID },
      annotations: { readOnlyHint: true },
    },
    async ({ game }) => {
      try {
        const found = await store.getNpcs(game, { includeLibraryPrivate: true })
        if (!found) return errorResult(new Error(`Game not found: ${game}`))
        return jsonResult(found)
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'npc_save',
    {
      title: 'Save NPC',
      description: 'Create or replace an NPC or mob definition. The npc object must include its id and the fields of an NPC entry.',
      inputSchema: { game: ID, npc: RECORD },
    },
    async ({ game, npc }) => {
      try {
        const saved = await store.saveNpc(game, npc)
        if (!saved) return errorResult(new Error(`Game not found: ${game}`))
        return jsonResult({ game, npc: saved.npc })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'npc_delete',
    {
      title: 'Delete NPC',
      description: 'Delete an NPC or mob definition from a game.',
      inputSchema: { game: ID, id: ID },
    },
    async ({ game, id }) => {
      try {
        const removed = await store.deleteNpc(game, id)
        if (!removed) return errorResult(new Error(`NPC not found: ${id}`))
        return jsonResult({ game, npcId: id, deleted: true })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'item_list',
    {
      title: 'List items',
      description: 'List the item definitions of a game.',
      inputSchema: { game: ID },
      annotations: { readOnlyHint: true },
    },
    async ({ game }) => {
      try {
        const found = await store.getItems(game)
        if (!found) return errorResult(new Error(`Game not found: ${game}`))
        return jsonResult(found)
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'item_save',
    {
      title: 'Save item',
      description: 'Create or replace an item definition. The item object must include its id and the fields of an item entry.',
      inputSchema: { game: ID, item: RECORD },
    },
    async ({ game, item }) => {
      try {
        const saved = await store.saveItem(game, item)
        if (!saved) return errorResult(new Error(`Game not found: ${game}`))
        return jsonResult({ game, item: saved.item })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'item_delete',
    {
      title: 'Delete item',
      description: 'Delete an item definition from a game.',
      inputSchema: { game: ID, id: ID },
    },
    async ({ game, id }) => {
      try {
        const removed = await store.deleteItem(game, id)
        if (!removed) return errorResult(new Error(`Item not found: ${id}`))
        return jsonResult({ game, itemId: id, deleted: true })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'image_list',
    {
      title: 'List images',
      description: 'List the image resources of a game: tile and decor assets, character sets, effects, and UI icons.',
      inputSchema: { game: ID },
      annotations: { readOnlyHint: true },
    },
    async ({ game }) => {
      try {
        if (!assets) return errorResult(new Error('Asset store unavailable'))
        const [assetList, charsets, effects, icons] = await Promise.all([
          assets.list(game),
          store.listCharSets(game),
          assets.listEffects(game),
          assets.listIcons(game),
        ])
        return jsonResult({ game, assets: assetList, charsets, effects, icons })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'audio_list',
    {
      title: 'List audio',
      description: 'List the music and sound resources of a game.',
      inputSchema: { game: ID },
      annotations: { readOnlyHint: true },
    },
    async ({ game }) => {
      try {
        if (!audio) return errorResult(new Error('Audio store unavailable'))
        return jsonResult({ game, audio: await audio.list(game) })
      } catch (error) {
        return errorResult(error)
      }
    },
  )
}
