import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { bearerToken } from '../server/players.mjs'
import { createCodefunServer } from './create-server.mjs'

function sendJson(res, status, headers, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    ...headers,
  })
  res.end(body)
}

/**
 * Stateless Streamable HTTP endpoint. Each POST gets a fresh server and
 * transport; no session id is issued, so any request can hit any instance.
 */
export async function handleMcpRequest(req, res, {
  store,
  assets = null,
  audio = null,
  players = null,
  notifyMapUpdated = null,
}) {
  if (!players) {
    return sendJson(
      res,
      503,
      {},
      { error: 'MCP endpoint disabled: player authentication unavailable' },
    )
  }

  const token = bearerToken(req)
  const player = token ? await players.authenticate(null, token) : null
  if (!player) {
    return sendJson(res, 401, { 'www-authenticate': 'Bearer realm="codefun-mcp"' }, {
      error: 'token required',
    })
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { allow: 'POST' }, {
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed.' },
      id: null,
    })
  }

  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
  const server = createCodefunServer({ store, assets, audio, player, notifyMapUpdated })
  await server.connect(transport)
  res.on('close', () => {
    transport.close()
    server.close()
  })
  await transport.handleRequest(req, res)
}
