import { timingSafeEqual } from 'node:crypto'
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

function sameToken(left, right) {
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Stateless Streamable HTTP endpoint. Each POST gets a fresh server and
 * transport; no session id is issued, so any request can hit any instance.
 */
export async function handleMcpRequest(req, res, {
  store,
  assets = null,
  audio = null,
  token,
  notifyMapUpdated = null,
}) {
  if (!token) {
    return sendJson(
      res,
      503,
      {},
      { error: 'MCP endpoint disabled: CODEFUN_MCP_TOKEN is not set' },
    )
  }

  const provided = bearerToken(req)
  if (!provided || !sameToken(provided, token)) {
    return sendJson(res, 401, { 'www-authenticate': 'Bearer realm="codefun-mcp"' }, {
      error: 'MCP token required',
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
  const server = createCodefunServer({ store, assets, audio, notifyMapUpdated })
  await server.connect(transport)
  res.on('close', () => {
    transport.close()
    server.close()
  })
  await transport.handleRequest(req, res)
}
