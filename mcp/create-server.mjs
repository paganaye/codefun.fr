import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

function libraryNames(game) {
  return (game.libraries ?? [])
    .map((entry) => (typeof entry === 'string' ? entry : entry?.name))
    .filter(Boolean)
}

/** Builds an MCP server whose tools act on the given GameStore. */
export function createCodefunServer({ store }) {
  const server = new McpServer({ name: 'codefun', version: '0.1.0' })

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

  return server
}
