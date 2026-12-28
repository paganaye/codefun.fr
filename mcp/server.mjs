#!/usr/bin/env node
/**
 * Stdio bridge to the codefun.fr MCP endpoint.
 *
 * The DSH profile still starts this process over stdio, but every JSON-RPC
 * message is forwarded to https://codefun.fr/mcp. No local store is read.
 */
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const SERVER_URL = (process.env.CODEFUN_URL ?? 'https://codefun.fr').replace(/\/+$/, '')
const MCP_URL = process.env.CODEFUN_MCP_URL ?? `${SERVER_URL}/mcp`
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,120}$/

function tokenPath() {
  const root = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  return join(root, 'codefun', 'mcp-token')
}

async function readToken() {
  const fromEnv = (process.env.CODEFUN_TOKEN ?? '').trim()
  if (fromEnv) return fromEnv
  const path = tokenPath()
  try {
    return (await readFile(path, 'utf8')).trim()
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(
        `Missing player token: set CODEFUN_TOKEN to a player bearer token or write ${path}`,
      )
    }
    throw error
  }
}

const token = await readToken().catch((error) => {
  console.error(`[codefun-mcp] ${error.message}`)
  process.exit(1)
})
if (!TOKEN_PATTERN.test(token)) {
  console.error('[codefun-mcp] invalid player token')
  process.exit(1)
}

const endpoint = new URL(MCP_URL)
if (endpoint.protocol !== 'https:' && endpoint.protocol !== 'http:') {
  console.error(`[codefun-mcp] invalid MCP URL: ${MCP_URL}`)
  process.exit(1)
}

function writeMessage(text) {
  if (!text.trim()) return
  process.stdout.write(`${text.trim()}\n`)
}

async function readEventStream(response) {
  const reader = response.body?.getReader()
  if (!reader) return
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    buffer = buffer.replace(/\r\n/g, '\n')
    let boundary = buffer.indexOf('\n\n')
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      const data = block
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')
      if (data) writeMessage(data)
      boundary = buffer.indexOf('\n\n')
    }
  }
}

async function forward(payload) {
  let response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(payload),
    })
  } catch (error) {
    writeMessage(JSON.stringify({
      jsonrpc: '2.0',
      id: payload?.id ?? null,
      error: { code: -32000, message: `Cannot reach ${MCP_URL}: ${error.message}` },
    }))
    return
  }
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    const message = `codefun.fr MCP ${response.status}: ${text || response.statusText}`
    console.error(`[codefun-mcp] ${message}`)
    if (payload?.id !== undefined) {
      writeMessage(JSON.stringify({
        jsonrpc: '2.0',
        id: payload.id,
        error: { code: -32000, message },
      }))
    }
    return
  }
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('text/event-stream')) {
    await readEventStream(response)
  } else {
    writeMessage(await response.text())
  }
}

let queue = Promise.resolve()
const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
input.on('line', (line) => {
  if (!line.trim()) return
  let payload
  try {
    payload = JSON.parse(line)
  } catch (error) {
    console.error(`[codefun-mcp] invalid JSON: ${error.message}`)
    return
  }
  queue = queue.then(() => forward(payload)).catch((error) => {
    console.error(`[codefun-mcp] ${error.message}`)
  })
})
input.on('close', () => {
  void queue.finally(() => process.exit(0))
})

process.once('SIGINT', () => void queue.finally(() => process.exit(0)))
process.once('SIGTERM', () => void queue.finally(() => process.exit(0)))
