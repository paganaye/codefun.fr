import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { GameAssetStore, GameAudioStore, GameStore } from './store.mjs'
import { createApp } from './app.mjs'
import { attachRealtime } from './realtime.mjs'
import { PlayerStore } from './players.mjs'
import { SaveStore } from './saves.mjs'
import { DeltaStore } from './deltastore.ts'
import { attachDeltaStoreWatch } from './deltastore-watch.ts'
import { closePlaySession } from '../mcp/play.mjs'
import { LOCAL_DEV_OWNER } from './config.mjs'
import { formatDevOwnerToken, loadOrCreateDevOwnerToken } from './devOwnerToken.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const PORT = Number.parseInt(process.env.PORT ?? '3001', 10)
const HOST = process.env.HOST ?? '127.0.0.1'
const DIST_DIR = resolve(process.env.DIST_DIR ?? resolve(ROOT, 'dist'))
const DELTASTORE_ROOT = resolve(process.env.DELTASTORE_DIR ?? resolve(ROOT, 'deltastore'))
const DELTASTORE_STORE_DIR = resolve(
  process.env.DELTASTORE_STORE_DIR ?? resolve(DELTASTORE_ROOT, 'store'),
)
const DELTASTORE_SNAPSHOTS_DIR = resolve(
  process.env.DELTASTORE_SNAPSHOTS_DIR ?? resolve(DELTASTORE_ROOT, 'snapshots'),
)

const deltastore = new DeltaStore(DELTASTORE_STORE_DIR, {
  snapshotRoot: DELTASTORE_SNAPSHOTS_DIR,
})
await deltastore.init()

const store = new GameStore(deltastore)
await store.init()

const assets = new GameAssetStore(store)
const audio = new GameAudioStore(store)
const players = new PlayerStore(deltastore)
await players.init()
let devOwner = null
if (LOCAL_DEV_OWNER) {
  devOwner = await loadOrCreateDevOwnerToken()
  players.setDevOwnerToken(devOwner.token)
  await players.ensureDevOwner()
}
const saves = new SaveStore(deltastore)
await saves.init()

const LOOPBACK = HOST === 'localhost' || HOST === '127.0.0.1' || HOST === '::1'

let realtime = null
let deltaWatch = null
const notifyDeltaStoreUpdated = (payload) => {
  realtime?.notifyDeltaStoreUpdated(payload)
  deltaWatch?.notify(payload)
}
const server = createServer(createApp({
  store,
  assets,
  audio,
  players,
  saves,
  deltastore,
  mcpToken: process.env.CODEFUN_MCP_TOKEN ?? null,
  distDir: DIST_DIR,
  notifyMapUpdated: (payload, options) => realtime?.notifyMapUpdated(payload, options),
  notifyInstancePatch: (payload) => realtime?.notifyInstancePatch(payload),
  notifyDeltaStoreUpdated,
}))
realtime = attachRealtime(server, players, saves)
deltaWatch = attachDeltaStoreWatch(realtime.io, deltastore, {
  devWatch: LOOPBACK,
  onExternalChange: (change) => {
    const match = /^games\/([^/]+)\/maps\/([^/]+)\.json$/.exec(change.path)
    if (match) {
      realtime?.notifyMapUpdated({ game: match[1], map: match[2], version: 0 })
    }
  },
})

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[serveur] port ${PORT} déjà utilisé (PORT=… pour changer)`)
  } else {
    console.error('[serveur]', error)
  }
  process.exit(1)
})

server.listen(PORT, HOST, () => {
  const build = existsSync(DIST_DIR) ? DIST_DIR : `${DIST_DIR} (absent)`
  console.info(`[serveur] API      http://${HOST}:${PORT}/api/health`)
  console.info(`[serveur] store      ${DELTASTORE_STORE_DIR}`)
  console.info(`[serveur] snapshots  ${DELTASTORE_SNAPSHOTS_DIR}`)
  console.info(`[serveur] build    ${build}`)
  if (devOwner) {
    console.info(`[dev] player 1 token: ${formatDevOwnerToken(devOwner.token)}`)
    console.info(`[dev] token file:    ${devOwner.path}`)
  }
  if (HOST !== '127.0.0.1' && HOST !== 'localhost') {
    console.warn('[serveur] écoute non locale : auth implicite par token local, utiliser HTTPS')
  }
  store
    .list()
    .then((list) => console.info(`[serveur] ${list.length} jeu(s)`))
    .catch((error) => console.warn('[serveur] lecture des jeux :', error.message))
})

function shutdown(signal) {
  console.info(`[serveur] ${signal}, arrêt`)
  void closePlaySession().finally(() => server.close(() => process.exit(0)))
  setTimeout(() => process.exit(0), 3000).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
