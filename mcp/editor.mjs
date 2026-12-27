import { z } from 'zod'
import {
  FILTER_EFFECT_DEFAULT_OPS,
  JS_EFFECT_DEFAULT,
  createImageAsset,
  decodeBase64,
  defaultZzfxSource,
  nextAudioId,
  nextEffectId,
  normalizeZzfxParams,
  updateImageAsset,
} from './assetOps.mjs'
import { checkGameState, checkMapDocument } from './check.mjs'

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

function charsetSlug(value) {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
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

  server.registerTool(
    'image_create',
    {
      title: 'Create image',
      description: 'Create a tile or decor image like the editor New Ground/New Decor actions. The id is generated automatically. Without base64 the image starts blank; with base64 it uses the given PNG sheet (width x height*variants).',
      inputSchema: {
        game: ID,
        name: NAME,
        kind: z.enum(['ground', 'decor']),
        base64: z.string().min(1).optional().describe('Optional PNG as base64 or data URL.'),
        width: z.number().int().min(1).max(1024).optional().describe('Cell width in pixels; defaults to 32 or the PNG width.'),
        height: z.number().int().min(1).max(1024).optional().describe('Cell height in pixels; defaults to 32 or the PNG height divided by variants.'),
        variants: z.number().int().min(1).max(64).optional(),
        collision: z.unknown().optional().describe('Collision box, list or false; ignored for ground.'),
        variantCollisions: z.array(z.unknown()).optional(),
        orientation: z.enum(['horizontal', 'vertical']).optional(),
        tileCenter: z.object({ x: z.number(), y: z.number() }).optional(),
        layer: z.string().optional(),
        role: z.string().optional(),
        autotile: z.string().optional(),
        tags: z.array(z.string()).optional(),
        category: z.string().optional(),
        custom: RECORD.optional(),
        fps: z.number().positive().optional(),
        loop: z.boolean().optional(),
        walkSound: z.string().optional(),
        walkCost: z.number().int().min(1).max(1000).optional(),
      },
    },
    async (input) => {
      try {
        if (!assets) return errorResult(new Error('Asset store unavailable'))
        const { game, ...fields } = input
        const asset = await createImageAsset(store, assets, game, fields)
        return jsonResult({ game, asset })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'image_update',
    {
      title: 'Update image',
      description: 'Update an image name, size, variants, PNG sheet or usage metadata. Without base64 the current pixels are kept. The PNG sheet must be width x height*variants. Usage fields apply to every usage of the image.',
      inputSchema: {
        game: ID,
        id: ID,
        name: NAME.optional(),
        base64: z.string().min(1).optional().describe('Optional replacement PNG as base64 or data URL.'),
        width: z.number().int().min(1).max(1024).optional(),
        height: z.number().int().min(1).max(1024).optional(),
        variants: z.number().int().min(1).max(64).optional(),
        custom: z.union([RECORD, z.null()]).optional(),
        fps: z.number().positive().optional(),
        loop: z.boolean().optional(),
        collision: z.unknown().optional(),
        variantCollisions: z.array(z.unknown()).optional(),
        orientation: z.enum(['horizontal', 'vertical']).optional(),
        tileCenter: z.object({ x: z.number(), y: z.number() }).optional(),
        layer: z.string().optional(),
        role: z.string().optional(),
        autotile: z.string().optional(),
        tags: z.array(z.string()).optional(),
        category: z.string().optional(),
        walkSound: z.string().optional(),
        walkCost: z.number().int().min(1).max(1000).optional(),
      },
    },
    async (input) => {
      try {
        if (!assets) return errorResult(new Error('Asset store unavailable'))
        const { game, id, ...fields } = input
        const asset = await updateImageAsset(store, assets, game, id, fields)
        return jsonResult({ game, asset })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'image_delete',
    {
      title: 'Delete image',
      description: 'Delete a tile or decor image from the game. Images provided only by a library cannot be deleted this way.',
      inputSchema: { game: ID, id: ID },
    },
    async ({ game, id }) => {
      try {
        if (!assets) return errorResult(new Error('Asset store unavailable'))
        const removed = await assets.remove(game, id)
        if (!removed) return errorResult(new Error(`Image not found or protected by a library: ${id}`))
        return jsonResult({ game, id, deleted: true })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'charset_create',
    {
      title: 'Create charset',
      description: 'Create a blank character charset like the editor New charset action. The id is generated from the name; frameWidth and frameHeight are the size of one frame.',
      inputSchema: {
        game: ID,
        name: NAME,
        frameWidth: z.number().int().min(8).max(128),
        frameHeight: z.number().int().min(8).max(128),
        animationFrames: z.number().int().min(1).max(8).optional(),
      },
    },
    async ({ game, name, frameWidth, frameHeight, animationFrames }) => {
      try {
        const charset = await store.createCharset(game, {
          id: charsetSlug(name),
          name,
          frameWidth,
          frameHeight,
          animationFrames: animationFrames ?? 3,
        })
        return jsonResult({ game, charset })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'charset_delete',
    {
      title: 'Delete charset',
      description: 'Delete a charset and all of its layers from the game.',
      inputSchema: { game: ID, id: ID },
    },
    async ({ game, id }) => {
      try {
        const removed = await store.deleteCharset(game, id)
        if (!removed) return errorResult(new Error(`Charset not found: ${id}`))
        return jsonResult({ game, id, deleted: true })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'effect_create',
    {
      title: 'Create effect',
      description: 'Create a filter or visual (JS) effect like the editor New image filter and New visual effect actions. The id is generated automatically and defaults come from the first visual effect template.',
      inputSchema: {
        game: ID,
        name: NAME,
        kind: z.enum(['filter', 'js']),
      },
    },
    async ({ game, name, kind }) => {
      try {
        if (!assets) return errorResult(new Error('Asset store unavailable'))
        const id = await nextEffectId(assets, game, kind)
        const meta = kind === 'filter'
          ? {
              format: 'codefun-effect@1',
              id,
              name: name.trim().slice(0, 80) || id,
              kind,
              duration: 0,
              ops: structuredClone(FILTER_EFFECT_DEFAULT_OPS),
            }
          : {
              format: 'codefun-effect@1',
              id,
              name: name.trim().slice(0, 80) || id,
              kind,
              duration: JS_EFFECT_DEFAULT.duration,
              preset: JS_EFFECT_DEFAULT.preset,
              params: { ...JS_EFFECT_DEFAULT.params },
            }
        const saved = await assets.writeEffect(game, id, meta)
        return jsonResult({ game, effect: saved })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'effect_update',
    {
      title: 'Update effect',
      description: 'Update a filter or visual (JS) effect. Filters accept ops; visual effects accept preset, duration and params. Image effects stay edited in the editor.',
      inputSchema: {
        game: ID,
        id: ID,
        name: NAME.optional(),
        preset: z.string().min(1).optional(),
        duration: z.number().positive().optional(),
        params: RECORD.optional(),
        ops: z.array(RECORD).optional(),
      },
    },
    async ({ game, id, name, preset, duration, params, ops }) => {
      try {
        if (!assets) return errorResult(new Error('Asset store unavailable'))
        const current = (await assets.listEffects(game)).find((effect) => effect.id === id)
        if (!current) return errorResult(new Error(`Effect not found: ${id}`))
        if (current.kind === 'image') {
          return errorResult(new Error('Image effects are edited from their source image in the editor.'))
        }
        const next = structuredClone(current)
        if (name !== undefined) next.name = name.trim().slice(0, 80) || id
        if (current.kind === 'filter') {
          if (ops !== undefined) next.ops = ops
        } else {
          if (preset !== undefined) next.preset = preset
          if (duration !== undefined) next.duration = duration
          if (params !== undefined) next.params = params
        }
        const saved = await assets.writeEffect(game, id, next)
        return jsonResult({ game, effect: saved })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'effect_delete',
    {
      title: 'Delete effect',
      description: 'Delete an effect from the game.',
      inputSchema: { game: ID, id: ID },
    },
    async ({ game, id }) => {
      try {
        if (!assets) return errorResult(new Error('Asset store unavailable'))
        const removed = await assets.deleteEffect(game, id)
        if (!removed) return errorResult(new Error(`Effect not found: ${id}`))
        return jsonResult({ game, id, deleted: true })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'audio_create',
    {
      title: 'Create sound',
      description: 'Create a new ZzFX sound like the editor New sound action. The id is generated automatically; parameters default to the editor defaults.',
      inputSchema: {
        game: ID,
        name: NAME,
        params: z.array(z.number()).optional().describe('Optional ZzFX parameters; omitted values use the editor defaults.'),
        volume: z.number().min(0).max(1).optional(),
        loop: z.boolean().optional(),
        license: z.string().min(1).optional(),
        category: z.string().optional(),
        tags: z.array(z.string()).optional(),
        custom: RECORD.optional(),
      },
    },
    async ({ game, name, params, volume, loop, license, category, tags, custom }) => {
      try {
        if (!audio) return errorResult(new Error('Audio store unavailable'))
        const id = await nextAudioId(audio, game, 'sound')
        const meta = {
          format: 'codefun-audio@1',
          id,
          name: name.trim().slice(0, 80) || id,
          kind: 'sound',
          source: params === undefined
            ? defaultZzfxSource()
            : { type: 'zzfx', params: normalizeZzfxParams(params) },
          volume: volume ?? 1,
          loop: loop ?? false,
          license: license?.trim() || 'ZzFX',
          ...(category ? { category: category.trim() } : {}),
          ...(tags?.length ? { tags: [...new Set(tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean))] } : {}),
          ...(custom && Object.keys(custom).length ? { custom } : {}),
        }
        const saved = await audio.write(game, 'sound', id, meta)
        return jsonResult({ game, audio: saved })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'audio_upload',
    {
      title: 'Upload audio file',
      description: 'Import a music or sound file like the editor upload dialog. The id and file name are generated automatically; pass the file content as base64.',
      inputSchema: {
        game: ID,
        name: NAME,
        kind: z.enum(['music', 'sound']),
        format: z.enum(['mp3', 'ogg', 'wav', 'm4a', 'mid', 'midi']),
        base64: z.string().min(1).describe('Audio file content as base64 or data URL.'),
        volume: z.number().min(0).max(1).optional(),
        loop: z.boolean().optional(),
        license: z.string().min(1).optional(),
        category: z.string().optional(),
        tags: z.array(z.string()).optional(),
        custom: RECORD.optional(),
      },
    },
    async ({ game, name, kind, format, base64, volume, loop, license, category, tags, custom }) => {
      try {
        if (!audio) return errorResult(new Error('Audio store unavailable'))
        if (kind === 'sound' && (format === 'mid' || format === 'midi')) {
          return errorResult(new Error('Sound effects accept mp3, ogg, wav or m4a.'))
        }
        const id = await nextAudioId(audio, game, kind)
        const fileName = `${id}.${format}`
        const data = decodeBase64(base64, 'audio')
        if (data.length > 20 * 1024 * 1024) {
          return errorResult(new Error('Audio file is too large.'))
        }
        const meta = {
          format: 'codefun-audio@1',
          id,
          name: name.trim().slice(0, 80) || id,
          kind,
          source: format === 'mid' || format === 'midi'
            ? { type: 'midi', file: fileName }
            : { type: 'file', file: fileName },
          volume: volume ?? 1,
          loop: loop ?? false,
          license: license?.trim() || 'Uploaded',
          ...(category ? { category: category.trim() } : {}),
          ...(tags?.length ? { tags: [...new Set(tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean))] } : {}),
          ...(custom && Object.keys(custom).length ? { custom } : {}),
        }
        const saved = await audio.writeFile(game, kind, id, meta, fileName, data)
        return jsonResult({ game, audio: saved })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'audio_update',
    {
      title: 'Update sound',
      description: 'Update a ZzFX sound or sequence: name, parameters, volume, loop, license, category, tags or custom fields. File audio stays edited in the editor.',
      inputSchema: {
        game: ID,
        id: ID,
        kind: z.enum(['music', 'sound']).optional(),
        name: NAME.optional(),
        params: z.array(z.number()).optional(),
        parts: z.array(z.array(z.number())).optional(),
        volume: z.number().min(0).max(1).optional(),
        loop: z.boolean().optional(),
        license: z.string().min(1).optional(),
        category: z.string().optional(),
        tags: z.array(z.string()).optional(),
        custom: z.union([RECORD, z.null()]).optional(),
      },
    },
    async ({ game, id, kind, name, params, parts, volume, loop, license, category, tags, custom }) => {
      try {
        if (!audio) return errorResult(new Error('Audio store unavailable'))
        const current = (await audio.list(game)).find((asset) => asset.id === id)
        if (!current) return errorResult(new Error(`Audio not found: ${id}`))
        if (kind !== undefined && kind !== current.kind) {
          return errorResult(new Error(`Audio kind mismatch: ${id} is ${current.kind}`))
        }
        if (current.source.type !== 'zzfx' && current.source.type !== 'zzfx-sequence') {
          return errorResult(new Error('Only ZzFX sounds can be updated through MCP.'))
        }
        if (params !== undefined && parts !== undefined) {
          return errorResult(new Error('Provide either params or parts, not both.'))
        }
        const next = structuredClone(current)
        if (name !== undefined) next.name = name.trim().slice(0, 80) || id
        if (params !== undefined) {
          next.source = { type: 'zzfx', params: normalizeZzfxParams(params) }
        } else if (parts !== undefined) {
          if (!parts.length || parts.length > 32) {
            return errorResult(new Error('audio: expected 1 to 32 parts'))
          }
          next.source = {
            type: 'zzfx-sequence',
            parts: parts.map((part) => normalizeZzfxParams(part)),
          }
        }
        if (volume !== undefined) next.volume = volume
        if (loop !== undefined) next.loop = loop
        if (license !== undefined) next.license = license.trim() || 'ZzFX'
        if (category !== undefined) next.category = category.trim() || undefined
        if (tags !== undefined) next.tags = [...new Set(tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean))]
        if (custom !== undefined) {
          if (custom === null) delete next.custom
          else next.custom = custom
        }
        const saved = await audio.write(game, current.kind, id, next)
        return jsonResult({ game, audio: saved })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'audio_delete',
    {
      title: 'Delete audio',
      description: 'Delete a music or sound asset from the game.',
      inputSchema: {
        game: ID,
        kind: z.enum(['music', 'sound']),
        id: ID,
      },
    },
    async ({ game, kind, id }) => {
      try {
        if (!audio) return errorResult(new Error('Audio store unavailable'))
        const removed = await audio.remove(game, kind, id)
        if (!removed) return errorResult(new Error(`Audio not found: ${id}`))
        return jsonResult({ game, kind, id, deleted: true })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_manifest_get',
    {
      title: 'Get game manifest',
      description: 'Read the full game manifest, its direct libraries and the resolved library chain.',
      inputSchema: { game: ID },
      annotations: { readOnlyHint: true },
    },
    async ({ game }) => {
      try {
        const manifest = await store.readGame(game)
        return jsonResult({ game, manifest, chain: await store.gameChain(game) })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_manifest_set',
    {
      title: 'Set game manifest',
      description: 'Update game-level settings: name, description, author, visibility, map sharing, default map, language or custom variables. Omitted fields stay unchanged.',
      inputSchema: {
        game: ID,
        name: NAME.optional(),
        description: z.string().max(2000).optional(),
        author: z.string().max(80).optional(),
        visibility: z.enum(['public', 'private']).optional(),
        mapChanges: z.enum(['personal', 'shared']).optional(),
        defaultMap: ID.optional(),
        language: z.string().max(16).optional(),
        customVars: RECORD.optional(),
      },
    },
    async (input) => {
      try {
        const { game, ...fields } = input
        if (!Object.values(fields).some((value) => value !== undefined)) {
          return errorResult(new Error('Nothing to update'))
        }
        const manifest = await store.saveGame(game, fields)
        return jsonResult({ game, manifest, chain: await store.gameChain(game) })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_libraries_set',
    {
      title: 'Set game libraries',
      description: 'Replace the ordered list of libraries imported by a game. Each entry needs the canonical name and the local alias. The store rejects cycles, duplicates and missing libraries.',
      inputSchema: {
        game: ID,
        libraries: z.array(z.object({
          name: z.string().min(1).max(64),
          as: z.string().min(1).max(64),
        })),
      },
    },
    async ({ game, libraries }) => {
      try {
        const manifest = await store.saveLibraries(game, libraries)
        return jsonResult({ game, manifest, chain: await store.gameChain(game) })
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'game_check',
    {
      title: 'Check game',
      description: 'Validate the current state of a game without writing: map schema, script syntax for game/map/cell/NPC scripts, tile references and variants, NPC references. Optionally restrict to one map.',
      inputSchema: {
        game: ID,
        map: ID.optional(),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ game, map }) => {
      try {
        if (!assets) return errorResult(new Error('Asset store unavailable'))
        return jsonResult(await checkGameState({ store, assets, gameId: game, onlyMap: map }))
      } catch (error) {
        return errorResult(error)
      }
    },
  )

  server.registerTool(
    'map_check',
    {
      title: 'Check map document',
      description: 'Validate a candidate map document without writing it: schema, script syntax, tile references and variants, NPC references. Use before map_write.',
      inputSchema: {
        game: ID,
        map: ID,
        data: RECORD.describe('Candidate map document.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ game, map, data }) => {
      try {
        if (!assets) return errorResult(new Error('Asset store unavailable'))
        return jsonResult(await checkMapDocument({ store, assets, gameId: game, mapId: map, data }))
      } catch (error) {
        return errorResult(error)
      }
    },
  )
}
