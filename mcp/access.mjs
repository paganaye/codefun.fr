import { canEditGame, canPlayGame } from '../server/access.mjs'
import { playSession } from './play.mjs'

const READ_TOOLS = new Set([
  'game_open',
  'map_read',
  'map_cells_search',
  'map_script_get',
  'game_script_get',
  'npc_list',
  'item_list',
  'image_list',
  'audio_list',
  'game_manifest_get',
  'game_check',
])

const EDIT_TOOLS = new Set([
  'map_write',
  'map_cells_patch',
  'map_fill',
  'map_create',
  'map_delete',
  'map_resize',
  'map_script_set',
  'game_script_set',
  'npc_save',
  'npc_delete',
  'item_save',
  'item_delete',
  'image_create',
  'image_update',
  'image_delete',
  'charset_create',
  'charset_delete',
  'effect_create',
  'effect_update',
  'effect_delete',
  'audio_create',
  'audio_upload',
  'audio_update',
  'audio_delete',
  'game_manifest_set',
  'game_libraries_set',
])

const SESSION_TOOLS = new Set([
  'game_state',
  'game_view',
  'game_screen',
  'game_walk_to',
  'game_interact',
  'game_advance',
  'game_choose',
  'game_type',
  'game_wait',
  'game_save_get',
  'game_save_checkpoint',
  'game_save_restore',
])

async function assertGameAccess(store, player, gameId, edit) {
  const found = await store.get(gameId).catch(() => null)
  if (!found) return
  if (edit) {
    if (!canEditGame(found.game, player)) {
      throw new Error(`game not editable: ${gameId}`)
    }
    return
  }
  const publication = await store.getPublication(gameId)
  if (!canPlayGame(found.game, player, publication)) {
    throw new Error(`game not accessible: ${gameId}`)
  }
}

/**
 * Applies the REST access rules to an MCP tool call.
 * Reads need play access, writes need edit access. Local map layers belong
 * to a play session and only need play access.
 */
export async function assertToolAccess({ store, player, name, args }) {
  if (name === 'list_games' || name === 'script_guide') return

  if (SESSION_TOOLS.has(name)) {
    const active = playSession.activeGame()
    if (active) await assertGameAccess(store, player, active, false)
    if (name === 'game_save_restore') {
      const checkpoint = await playSession.checkpointGame(args?.name)
      if (checkpoint) await assertGameAccess(store, player, checkpoint, false)
    }
    return
  }

  const gameId = typeof args?.game === 'string' ? args.game : null
  if (!gameId) throw new Error(`MCP tool not authorized: ${name}`)

  if (name === 'map_write' && args?.scope === 'local') {
    await assertGameAccess(store, player, gameId, false)
    return
  }
  if (EDIT_TOOLS.has(name)) {
    await assertGameAccess(store, player, gameId, true)
    return
  }
  if (READ_TOOLS.has(name)) {
    await assertGameAccess(store, player, gameId, false)
    return
  }
  throw new Error(`MCP tool not authorized: ${name}`)
}

/** Wraps registerTool so every tool runs the access check before its handler. */
export function guardServerTools(server, { store, player, errorResult }) {
  const register = server.registerTool.bind(server)
  server.registerTool = (name, config, handler) => register(
    name,
    config,
    async (args, extra) => {
      try {
        await assertToolAccess({ store, player, name, args })
      } catch (error) {
        return errorResult(error)
      }
      return handler(args, extra)
    },
  )
}
