import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { playSession } from './play.mjs'

function libraryNames(game) {
  return (game.libraries ?? [])
    .map((entry) => (typeof entry === 'string' ? entry : entry?.name))
    .filter(Boolean)
}

/** Builds an MCP server whose tools act on the given GameStore. */
export function createCodefunServer({ store }) {
  const server = new McpServer({ name: 'codefun', version: '0.1.0' })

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

  server.registerTool(
    'list_games',
    {
      title: 'List games',
      description: 'List the games in the local Codefun store with their maps and libraries.',
      annotations: { readOnlyHint: true },
    },
    async () => {
      const games = await store.list()
      const entries = games.map((game) => ({
        id: game.id,
        name: game.name,
        maps: (game.maps ?? []).map((entry) => entry.id),
        defaultMap: game.defaultMap ?? null,
        libraries: libraryNames(game),
      }))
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
      description: 'Walk the player to a cell on the current floor, then return the JSON game state. Fails while a dialogue or UI is open.',
      inputSchema: {
        x: z.number().int().min(0).describe('Target cell x.'),
        y: z.number().int().min(0).describe('Target cell y.'),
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

  return server
}
