#!/usr/bin/env node
/**
 * Minimal MCP server for Codefun.
 *
 * Transport: stdio. All protocol traffic uses stdout, so logs go to stderr.
 * Data is read directly from the local DeltaStore, same as tools/codefun.mjs.
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { DeltaStore } from '../server/deltastore.ts'
import { GameAssetStore, GameAudioStore, GameStore } from '../server/store.mjs'
import { createCodefunServer } from './create-server.mjs'
import { closePlaySession } from './play.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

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
  return { delta, store }
}

const world = await openWorld()

const server = createCodefunServer({
  store: world.store,
  assets: new GameAssetStore(world.store),
  audio: new GameAudioStore(world.store),
})

await server.connect(new StdioServerTransport())

let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  await closePlaySession()
  process.exit(0)
}

process.once('SIGINT', () => void shutdown())
process.once('SIGTERM', () => void shutdown())
process.stdin.once('end', () => void shutdown())
