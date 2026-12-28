import { createReadStream } from 'node:fs'
import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { GameAssetStore, GameAudioStore, GameStore, ValidationError } from './store.mjs'
import { bearerToken, publicPlayer } from './players.mjs'
import { handleDeltaStoreApi } from './deltastore.ts'
import { parseMidiSequence } from '../shared/midi.ts'
import { handleMcpRequest } from '../mcp/http.mjs'
import { blankCharacterSheet, charsetDefinition } from './charset.mjs'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.mid': 'audio/midi',
  '.midi': 'audio/midi',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
}

const MAX_BODY = 2 * 1024 * 1024
const MAX_ASSET_BODY = 2 * 1024 * 1024
const MAX_CHAR_BODY = 512 * 1024
const MAX_AUDIO_BODY = 20 * 1024 * 1024

/** Identifiant de charset : minuscules, chiffres, _ et -. */
const CHAR_SET = /^[a-z0-9][a-z0-9_-]{0,63}$/

/** Dossiers de chars qui ne sont pas des couches de personnage. */
const CHARS_SKIPPED = new Set(['14Watermark', '15Background', 'copyright'])

function sendJson(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

function sendText(res, status, text) {
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  })
  res.end(text)
}

/** Décode le PNG (data URL) envoyé avec les métadonnées d'un asset. */
function pngFromDataUrl(value) {
  const match = typeof value === 'string' ? /^data:image\/png;base64,(.+)$/.exec(value) : null
  if (!match) throw new ValidationError('PNG data URL expected')
  return Buffer.from(match[1], 'base64')
}

async function readRawBody(req, maxSize) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxSize) {
      const error = new Error('request body too large')
      error.status = 413
      throw error
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function readBody(req, maxBytes = MAX_BODY) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > maxBytes) {
      const error = new Error('request body too large')
      error.status = 413
      throw error
    }
    chunks.push(chunk)
  }
  if (size === 0) return null
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    const error = new Error('invalid JSON')
    error.status = 400
    throw error
  }
}

function methodNotAllowed(res, allow) {
  res.writeHead(405, { allow, 'cache-control': 'no-store' })
  res.end()
}

/**
 * Gestionnaire HTTP.
 * En développement, Vite proxifie /api vers ce serveur. En production, le même
 * processus sert aussi le build de dist/.
 */
export function createApp({
  store,
  assets = null,
  audio = null,
  players = null,
  saves = null,
  deltastore = null,
  deltastoreRoot = null,
  mcpToken = null,
  distDir = null,
  notifyMapUpdated = null,
  notifyInstancePatch = null,
  notifyDeltaStoreUpdated = null,
}) {
  return async function handler(req, res) {
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('referrer-policy', 'no-referrer')

    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const pathname = url.pathname

      if (pathname.startsWith('/api/')) {
        await handleApi(
          req,
          res,
          pathname,
          store,
          assets,
          audio,
          players,
          saves,
          deltastore,
          deltastoreRoot,
          url,
          notifyMapUpdated,
          notifyInstancePatch,
          notifyDeltaStoreUpdated,
        )
        return
      }

      if (pathname === '/mcp') {
        await handleMcpRequest(req, res, {
          store,
          assets,
          audio,
          token: mcpToken,
          notifyMapUpdated,
        })
        return
      }

      await handleStatic(req, res, pathname, distDir)
    } catch (error) {
      const status = error.status ?? (error instanceof ValidationError ? 400 : 500)
      if (status >= 500) console.error('[serveur]', error)
      if (res.headersSent) {
        res.destroy()
        return
      }
      sendJson(res, status, { error: error.message || 'internal error' })
    }
  }
}

/** Droit d'écriture centralisé pour les routes HTTP du POC. */
const MAP_CELL_ASSET_KEYS = ['ground', 'surface', 'wallS', 'wallN', 'roof', 'decor']
/** Champs `custom` d'item qui référencent une tuile chargée à la demande. */
const ITEM_TILE_CUSTOM_KEYS = ['plantStage', 'plantDecor']

function canEditGame(game, player) {
  if (!player || !game) return false
  if (isAdmin(player)) return true
  const ownerUid = game.ownerUid ?? game.ownerPuid
  return !ownerUid || ownerUid === 'local' || ownerUid === player.uid
}

function isAdmin(player) {
  return player?.role === 'admin'
}

/** Owner or admin; an unowned game is backup-able by admins only. */
function canBackupGame(game, player) {
  if (!player || !game) return false
  if (isAdmin(player)) return true
  const ownerUid = game.ownerUid ?? game.ownerPuid
  return Boolean(ownerUid) && ownerUid !== 'local' && ownerUid === player.uid
}

/** True when the player owns the game record. */
function ownsGame(game, player) {
  if (!player || !game) return false
  const ownerUid = game.ownerUid ?? game.ownerPuid
  return ownerUid === player.uid
}

/** Un jeu non publié ou privé reste réservé à son propriétaire et aux gods. */
function canPlayGame(game, player, publication) {
  if (!game) return false
  if (canEditGame(game, player)) return true
  if (publication && publication.published === false) return false
  return game.visibility !== 'private'
}

/** HTTP DeltaStore endpoints are admin-only. Server code calls DeltaStore methods directly. */
function authorizeDeltaStore({ actor }) {
  if (!actor) return false
  return actor.type === 'player' && actor.role === 'admin'
}

async function handleApi(
  req,
  res,
  pathname,
  store,
  assets,
  audio,
  players,
  saves,
  deltastore,
  deltastoreRoot,
  url,
  notifyMapUpdated = null,
  notifyInstancePatch = null,
  notifyDeltaStoreUpdated = null,
) {
  const token = bearerToken(req)
  const requestedUid = req.headers['x-codefun-user']
  const player =
    players && token
      ? await players.login(typeof requestedUid === 'string' ? requestedUid : null, token)
      : null

  // Une lecture peut cibler une version publiée. Les écritures restent sur dev.
  if (req.method === 'GET' || req.method === 'HEAD') {
    const requestedVersion = parseRequestedVersion(url.searchParams.get('version'))
    if (requestedVersion !== null) {
      const targetGameId = gameIdForVersionedRead(pathname, url)
      if (targetGameId) {
        const game = await store.readGame(targetGameId).catch(() => null)
        if (!game) return sendJson(res, 404, { error: 'game not found' })
        const publication = await store.getPublication(targetGameId)
        if (!canPlayGame(game, player, publication)) {
          return sendJson(res, 403, { error: 'game not published' })
        }
        const view = await store.createPublishedView(targetGameId, requestedVersion)
        if (!view) {
          return sendJson(res, 404, { error: `published version not found: ${requestedVersion}` })
        }
        store = new GameStore(view)
        assets = new GameAssetStore(store)
        audio = new GameAudioStore(store)
      }
    }
  }

  if (deltastore && pathname.startsWith('/api/deltastore/')) {
    if (!player) {
      return sendJson(res, 401, { error: 'token required' })
    }
    const actor = {
      type: 'player',
      id: `p${player.uid}`,
      name: player.name,
      role: player.role,
    }
    await handleDeltaStoreApi(
      req,
      res,
      url,
      deltastore,
      notifyDeltaStoreUpdated,
      actor,
      authorizeDeltaStore,
    )
    return
  }

  if (pathname === '/api/me') {
    if (!player) return sendJson(res, 401, { error: 'token required' })
    if (req.method === 'GET') return sendJson(res, 200, { player: publicPlayer(player) })
    if (req.method === 'PUT') {
      const body = await readBody(req)
      const updated = await players.update(player.uid, body)
      if (!updated) return sendJson(res, 404, { error: 'user not found' })
      return sendJson(res, 200, { player: publicPlayer(updated) })
    }
    return methodNotAllowed(res, 'GET, PUT')
  }

  if (players && pathname === '/api/me/share') {
    if (!player) return sendJson(res, 401, { error: 'token required' })
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
    const share = await players.createShareCode(player.uid)
    if (!share) return sendJson(res, 404, { error: 'user not found' })
    return sendJson(res, 200, share)
  }

  const shareMatch = players ? pathname.match(/^\/api\/share\/([^/]+)$/) : null
  if (shareMatch) {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
    const redeemed = await players.redeemShareCode(decodeURIComponent(shareMatch[1]))
    if (!redeemed) return sendJson(res, 404, { error: 'share not found' })
    return sendJson(res, 200, {
      token: redeemed.token,
      player: publicPlayer(redeemed.player),
    })
  }

  if (players && pathname === '/api/admin/users') {
    if (!player) return sendJson(res, 401, { error: 'token required' })
    if (!isAdmin(player)) return sendJson(res, 403, { error: 'admin required' })
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    return sendJson(res, 200, { users: await players.list() })
  }

  const adminUserMatch = players ? pathname.match(/^\/api\/admin\/users\/([^/]+)$/) : null
  if (adminUserMatch) {
    if (!player) return sendJson(res, 401, { error: 'token required' })
    if (!isAdmin(player)) return sendJson(res, 403, { error: 'admin required' })
    const uid = decodeURIComponent(adminUserMatch[1])
    if (req.method === 'PATCH') {
      const body = await readBody(req)
      if (body?.role !== 'player' && body?.role !== 'admin') {
        return sendJson(res, 400, { error: 'invalid role' })
      }
      const updated = await players.setRole(uid, body.role)
      if (!updated) return sendJson(res, 404, { error: 'user not found' })
      return sendJson(res, 200, { user: publicPlayer(updated) })
    }
    if (req.method === 'DELETE') {
      const existing = await players.readPlayer(uid)
      if (!existing) return sendJson(res, 404, { error: 'user not found' })
      const releasedGames = await store.releaseOwner(uid)
      const deletedSaves = saves ? await saves.deleteForPlayer(uid) : 0
      const removed = await players.remove(uid)
      if (!removed) return sendJson(res, 404, { error: 'user not found' })
      return sendJson(res, 200, { ok: true, games: releasedGames, saves: deletedSaves })
    }
    return methodNotAllowed(res, 'PATCH, DELETE')
  }

  if (saves && pathname === '/api/saves') {
    if (!player) return sendJson(res, 401, { error: 'token required' })
    if (req.method === 'GET') {
      return sendJson(res, 200, { saves: await saves.listForPlayer(player.uid) })
    }
    if (req.method === 'POST') {
      const body = await readBody(req)
      const gameId = typeof body?.game === 'string' ? body.game : 'g2'
      const game = await store.readGame(gameId).catch(() => null)
      if (game) {
        const publication = await store.getPublication(gameId)
        if (!canPlayGame(game, player, publication)) {
          return sendJson(res, 403, { error: 'game not published' })
        }
      }
      const created = await saves.create(gameId, player.uid)
      return sendJson(res, 201, { save: await saves.view(created.id, player.uid) })
    }
    return methodNotAllowed(res, 'GET, POST')
  }

  const saveSectionMatch = pathname.match(/^\/api\/saves\/([^/]+)\/player$/)
  if (saves && saveSectionMatch) {
    if (!player) return sendJson(res, 401, { error: 'token required' })
    if (req.method !== 'PATCH') return methodNotAllowed(res, 'PATCH')
    const saveId = decodeURIComponent(saveSectionMatch[1])
    const body = await readBody(req)
    const saved = await saves.patchPlayer(saveId, player.uid, body?.playervars)
    if (!saved) return sendJson(res, 404, { error: 'save not found' })
    return sendJson(res, 200, {
      ok: true,
      revision: saved.revision,
      updatedAt: saved.updatedAt,
      saved: saved.saved,
    })
  }

  const instanceMatch = pathname.match(/^\/api\/saves\/([^/]+)\/instance$/)
  if (saves && instanceMatch) {
    if (!player) return sendJson(res, 401, { error: 'token required' })
    if (req.method !== 'PATCH') return methodNotAllowed(res, 'PATCH')
    const saveId = decodeURIComponent(instanceMatch[1])
    const body = await readBody(req)
    const batchId = typeof body?.batchId === 'string' ? body.batchId : ''
    if (!batchId) return sendJson(res, 400, { error: 'batchId required' })
    const saved = await saves.applyInstancePatch(saveId, player.uid, body?.patch)
    if (!saved) return sendJson(res, 404, { error: 'save not found' })
    notifyInstancePatch?.({
      saveId,
      game: saved.game,
      revision: saved.revision,
      batchId,
      patch: saved.patch,
    })
    return sendJson(res, 200, {
      ok: true,
      revision: saved.revision,
      batchId,
      patch: saved.patch,
      updatedAt: saved.updatedAt,
      saved: saved.saved,
    })
  }

  const saveMatch = pathname.match(/^\/api\/saves\/([^/]+)$/)
  if (saves && saveMatch) {
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const saveId = decodeURIComponent(saveMatch[1])
    if (req.method === 'GET') {
      await saves.join(saveId, player.uid)
      const view = await saves.view(saveId, player.uid)
      if (!view) return sendJson(res, 404, { error: 'save not found' })
      return sendJson(res, 200, { save: view })
    }
    if (req.method === 'DELETE') {
      const data = await saves.get(saveId)
      if (!data) return sendJson(res, 404, { error: 'save not found' })
      if (data.owner !== `p${player.uid}` && !isAdmin(player)) {
        return sendJson(res, 403, { error: 'save not deletable' })
      }
      const deleted = await saves.delete(saveId, player.uid, isAdmin(player))
      if (!deleted) return sendJson(res, 404, { error: 'save not found' })
      return sendJson(res, 200, { ok: true })
    }
    if (req.method === 'PUT') {
      const body = await readBody(req)
      const saved = await saves.save(saveId, player.uid, body)
      if (!saved) return sendJson(res, 404, { error: 'save not found' })
      if (saved.replace) {
        notifyInstancePatch?.({
          saveId,
          game: saved.game,
          revision: saved.instanceRevision,
          batchId: `full-${Date.now()}`,
          patch: { replace: saved.replace },
        })
      }
      return sendJson(res, 200, {
        ok: true,
        revision: saved.revision,
        updatedAt: saved.updatedAt,
        saved: saved.saved,
      })
    }
    return methodNotAllowed(res, 'GET, PUT, DELETE')
  }

  if (pathname === '/api/health') {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    const games = await store.list()
    return sendJson(res, 200, {
      ok: true,
      games: games.length,
      startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    })
  }

  // Bibliothèque de personnages : jeu courant puis ses librairies.
  if (pathname === '/api/chars') {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    const gameId = decodeGameId(url.searchParams.get('game') ?? 'g2')
    return sendJson(res, 200, { sets: await store.listCharSets(gameId) })
  }

  const charsetsMatch = pathname.match(/^\/api\/games\/([^/]+)\/charsets$/)
  if (charsetsMatch) {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const gameId = decodeGameId(charsetsMatch[1])
    const found = await store.get(gameId)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    const body = await readBody(req)
    const charsetId = typeof body?.id === 'string' ? body.id.trim() : ''
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : ''
    const frameWidth = Number(body?.frameWidth)
    const frameHeight = Number(body?.frameHeight)
    const animationFrames = body?.animationFrames === undefined ? 3 : Number(body.animationFrames)
    if (!CHAR_SET.test(charsetId)) {
      return sendJson(res, 400, { error: 'invalid charset id' })
    }
    if (!name) return sendJson(res, 400, { error: 'charset name required' })
    if (!Number.isInteger(frameWidth) || !Number.isInteger(frameHeight) ||
      frameWidth < 8 || frameWidth > 128 || frameHeight < 8 || frameHeight > 128) {
      return sendJson(res, 400, { error: 'invalid charset dimensions' })
    }
    if (!Number.isInteger(animationFrames) || animationFrames < 1 || animationFrames > 8) {
      return sendJson(res, 400, { error: 'invalid frame count' })
    }
    const delta = store.deltaStore
    for (const worldId of await store.gameChain(gameId)) {
      if (await delta.exists(`games/${worldId}/chars/${charsetId}`)) {
        return sendJson(res, 409, { error: 'charset already exists' })
      }
    }
    const ownerUid = found.game.ownerUid ?? found.game.ownerPuid
    if (!ownerUid || ownerUid === 'local') await store.setOwner(gameId, player.uid)
    const charset = charsetDefinition({
      id: charsetId,
      name,
      frameWidth,
      frameHeight,
      animationFrames,
    })
    await delta.setJson(`games/${gameId}/chars/${charsetId}/charset.json`, charset)
    await delta.putFile(
      `games/${gameId}/chars/${charsetId}/00Skin/base.png`,
      blankCharacterSheet(frameWidth, frameHeight, animationFrames),
    )
    return sendJson(res, 201, {
      charset: { id: charsetId, name, frameWidth, frameHeight },
    })
  }

  const charsetDeleteMatch = pathname.match(/^\/api\/games\/([^/]+)\/charsets\/([^/]+)$/)
  if (charsetDeleteMatch) {
    if (req.method !== 'DELETE') return methodNotAllowed(res, 'DELETE')
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const gameId = decodeGameId(charsetDeleteMatch[1])
    let charsetId
    try {
      charsetId = decodeURIComponent(charsetDeleteMatch[2])
    } catch {
      return sendJson(res, 400, { error: 'invalid charset id' })
    }
    if (!CHAR_SET.test(charsetId)) {
      return sendJson(res, 400, { error: 'invalid charset id' })
    }
    const found = await store.get(gameId)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    try {
      await store.deltaStore.removeTree(`games/${gameId}/chars/${charsetId}`)
    } catch (error) {
      if (error.code === 'not_found') return sendJson(res, 404, { error: 'charset not found' })
      throw error
    }
    return sendJson(res, 200, { ok: true, id: charsetId })
  }

  const charFileMatch = pathname.match(/^\/api\/chars\/(.+)$/)
  if (charFileMatch) {
    let relative
    try {
      relative = decodeURIComponent(charFileMatch[1])
    } catch {
      throw new ValidationError('invalid character path')
    }
    const segments = relative.split('/')
    const valid =
      segments.length === 3 &&
      segments.every((segment) => segment && segment !== '.' && segment !== '..') &&
      !segments[1].endsWith('$') &&
      !CHARS_SKIPPED.has(segments[1]) &&
      (relative.endsWith('.png') || relative.endsWith('.json')) &&
      !relative.includes('\0')
    if (!valid) return sendJson(res, 404, { error: 'file not found' })

    const gameId = decodeGameId(url.searchParams.get('game') ?? 'g2')
    const delta = store.deltaStore
    const targetPath = `games/${gameId}/chars/${relative}`

    if (req.method === 'GET' || req.method === 'HEAD') {
      const asset = await store.readCharAsset(gameId, relative)
      if (!asset) {
        if (relative.endsWith('.meta.json')) {
          res.writeHead(204, { 'cache-control': 'no-store' })
          res.end()
          return
        }
        return sendJson(res, 404, { error: 'file not found' })
      }
      res.writeHead(200, {
        'content-type': MIME[extname(relative).toLowerCase()] ?? 'application/octet-stream',
        'content-length': asset.bytes.length,
        'cache-control': 'no-store',
        etag: `"${asset.revision}"`,
      })
      if (req.method === 'HEAD') res.end()
      else res.end(asset.bytes)
      return
    }

    if (req.method !== 'PUT') return methodNotAllowed(res, 'GET, HEAD, PUT')
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const found = await store.get(gameId)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    const ownerUid = found.game.ownerUid ?? found.game.ownerPuid
    if (ownerUid !== player.uid && !isAdmin(player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }

    if (relative.endsWith('.meta.json')) {
      const body = await readPngBody(req)
      let parsed
      try {
        parsed = JSON.parse(body.toString('utf8'))
      } catch {
        throw new ValidationError('invalid skin metadata')
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new ValidationError('invalid skin metadata')
      }
      if (parsed.format !== 'codefun-char-skin@1') {
        throw new ValidationError('invalid skin metadata format')
      }
      const clean = { format: 'codefun-char-skin@1' }
      if (parsed.exclusionZone === null) {
        clean.exclusionZone = null
      } else if (parsed.exclusionZone && typeof parsed.exclusionZone === 'object') {
        const zone = parsed.exclusionZone
        if (
          Number.isFinite(zone.x1) && Number.isFinite(zone.y1) &&
          Number.isFinite(zone.x2) && Number.isFinite(zone.y2)
        ) {
          const x1 = Math.min(zone.x1, zone.x2)
          const y1 = Math.min(zone.y1, zone.y2)
          const x2 = Math.max(zone.x1, zone.x2)
          const y2 = Math.max(zone.y1, zone.y2)
          clean.exclusionZone = { x1, y1, x2, y2 }
        } else {
          throw new ValidationError('invalid exclusion zone')
        }
      }
      if (parsed.tileCenter === null) {
        clean.tileCenter = null
      } else if (
        parsed.tileCenter && typeof parsed.tileCenter === 'object' &&
        Number.isFinite(parsed.tileCenter.x) && Number.isFinite(parsed.tileCenter.y)
      ) {
        clean.tileCenter = { x: parsed.tileCenter.x, y: parsed.tileCenter.y }
      }
      await delta.setJson(targetPath, clean)
      return sendJson(res, 200, { ok: true })
    }

    if (relative.endsWith('.json')) {
      const body = await readPngBody(req)
      let parsed
      try {
        parsed = JSON.parse(body.toString('utf8'))
      } catch {
        throw new ValidationError('invalid character JSON')
      }
      await delta.setJson(targetPath, parsed)
      try {
        await store.updateCharLayerColors(gameId, segments[0], segments[1], segments[2])
      } catch (error) {
        console.warn('[chars] couleurs du calque non mises à jour', error)
      }
      return sendJson(res, 200, { ok: true })
    }

    const body = await readPngBody(req)
    const dimensions = pngBufferSize(body)
    if (!dimensions) throw new ValidationError('invalid PNG')
    if (url.searchParams.get('create') === '1') {
      let setFound = false
      for (const worldId of await store.gameChain(gameId)) {
        if (await delta.exists(`games/${worldId}/chars/${segments[0]}`)) {
          setFound = true
          break
        }
      }
      if (!setFound) return sendJson(res, 404, { error: 'character set not found' })
      if (dimensions.width !== 96 || dimensions.height !== 128) {
        throw new ValidationError(`dimensions ${dimensions.width}×${dimensions.height} != 96×128`)
      }
    } else {
      const existing = await store.readCharAsset(gameId, relative)
      if (!existing) return sendJson(res, 404, { error: 'layer not found' })
      const expected = pngBufferSize(existing.bytes)
      if (!expected) return sendJson(res, 404, { error: 'layer not found' })
      if (dimensions.width !== expected.width || dimensions.height !== expected.height) {
        throw new ValidationError(
          `dimensions ${dimensions.width}×${dimensions.height} != ${expected.width}×${expected.height}`,
        )
      }
    }
    await delta.putFile(targetPath, body)
    try {
      await store.updateCharLayerColors(gameId, segments[0], segments[1], segments[2])
    } catch (error) {
      console.warn('[chars] couleurs du calque non mises à jour', error)
    }
    return sendJson(res, 200, { ok: true })
  }

  if (pathname === '/api/games') {
    if (req.method === 'GET') {
      const mine = url.searchParams.get('mine') === '1'
      const savedGames = mine && player && saves
        ? new Set((await saves.listForPlayer(player.uid)).map((save) => save.game))
        : new Set()
      const games = []
      for (const game of await store.list()) {
        if (mine) {
          if (ownsGame(game, player) || savedGames.has(game.id)) games.push(game)
          continue
        }
        const publication = await store.getPublication(game.id)
        if (canPlayGame(game, player, publication)) games.push(game)
      }
      return sendJson(res, 200, { games })
    }
    if (req.method === 'POST') {
      if (!player) return sendJson(res, 401, { error: 'token required' })
      const body = await readBody(req)
      const game = await store.createGame(body, player.uid)
      return sendJson(res, 201, { game })
    }
    return methodNotAllowed(res, 'GET, POST')
  }

  const engineI18nMatch = pathname.match(/^\/api\/i18n\/engine\/([a-z]{2}(?:-[a-z]{2})?)$/i)
  if (engineI18nMatch) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    const file = await store.getEngineI18n(engineI18nMatch[1])
    if (!file) return sendJson(res, 404, { error: 'engine translation not found' })
    return sendJson(res, 200, file)
  }

  const i18nMatch = pathname.match(/^\/api\/games\/([^/]+)\/i18n\/([a-z]{2}(?:-[a-z]{2})?)$/i)
  if (i18nMatch) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    const id = decodeGameId(i18nMatch[1])
    const file = await store.getI18n(id, i18nMatch[2])
    if (!file) return sendJson(res, 404, { error: 'translation not found' })
    return sendJson(res, 200, file)
  }

  const librariesMatch = pathname.match(/^\/api\/games\/([^/]+)\/libraries$/)
  if (librariesMatch) {
    if (req.method !== 'PUT') return methodNotAllowed(res, 'PUT')
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const id = decodeGameId(librariesMatch[1])
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    const ownerUid = found.game.ownerUid ?? found.game.ownerPuid
    if (!ownerUid || ownerUid === 'local') await store.setOwner(id, player.uid)
    const body = await readBody(req)
    const game = await store.saveLibraries(id, body?.libraries)
    return sendJson(res, 200, { game })
  }

  const scriptMatch = pathname.match(/^\/api\/games\/([^/]+)\/script$/)
  if (scriptMatch) {
    if (req.method !== 'PUT') return methodNotAllowed(res, 'PUT')
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const id = decodeGameId(scriptMatch[1])
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    const ownerUid = found.game.ownerUid ?? found.game.ownerPuid
    if (!ownerUid || ownerUid === 'local') await store.setOwner(id, player.uid)
    const body = await readBody(req)
    return sendJson(res, 200, await store.saveGameScript(id, body))
  }

  const mapsMatch = pathname.match(/^\/api\/games\/([^/]+)\/maps$/)
  if (mapsMatch) {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const id = decodeGameId(mapsMatch[1])
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    const ownerUid = found.game.ownerUid ?? found.game.ownerPuid
    if (!ownerUid || ownerUid === 'local') await store.setOwner(id, player.uid)
    const body = await readBody(req)
    return sendJson(res, 201, await store.createMap(id, body))
  }

  const thumbMatch = pathname.match(/^\/api\/games\/([^/]+)\/maps\/([^/]+)\/thumbnail$/)
  if (thumbMatch) {
    const id = decodeGameId(thumbMatch[1])
    let map
    try {
      map = decodeURIComponent(thumbMatch[2])
    } catch {
      throw new ValidationError('invalid map id')
    }
    if (req.method === 'GET') {
      const thumbnail = await store.getMapThumbnail(id, map)
      if (!thumbnail) return sendJson(res, 404, { error: 'thumbnail not found' })
      res.writeHead(200, {
        'content-type': 'image/png',
        'content-length': thumbnail.bytes.length,
        'cache-control': 'no-store',
        etag: `"${thumbnail.revision}"`,
      })
      res.end(thumbnail.bytes)
      return
    }
    if (req.method === 'PUT') {
      if (!player) return sendJson(res, 401, { error: 'token required' })
      const found = await store.getMap(id, map)
      if (!found) return sendJson(res, 404, { error: 'map not found' })
      if (!canEditGame(found.game, player)) {
        return sendJson(res, 403, { error: 'game not editable' })
      }
      const body = await readBody(req)
      const png = pngFromDataUrl(body?.png)
      await store.saveMapThumbnail(id, map, png)
      return sendJson(res, 200, { ok: true })
    }
    return methodNotAllowed(res, 'GET, PUT')
  }

  const mapMatch = pathname.match(/^\/api\/games\/([^/]+)\/maps\/([^/]+)$/)
  if (mapMatch) {
    const id = decodeGameId(mapMatch[1])
    let map
    try {
      map = decodeURIComponent(mapMatch[2])
    } catch {
      throw new ValidationError('invalid map id')
    }
    if (req.method === 'GET') {
      const found = await store.getMap(id, map)
      if (!found) return sendJson(res, 404, { error: 'map not found' })
      return sendJson(res, 200, {
        ...found,
        canEdit: canEditGame(found.game, player),
      })
    }
    if (req.method === 'PUT' || req.method === 'DELETE') {
      if (!player) return sendJson(res, 401, { error: 'token required' })
      const found = await store.getMap(id, map)
      if (!found) return sendJson(res, 404, { error: 'map not found' })
      if (!canEditGame(found.game, player)) {
        return sendJson(res, 403, { error: 'game not editable' })
      }
      const ownerUid = found.game.ownerUid ?? found.game.ownerPuid
      if (!ownerUid || ownerUid === 'local') {
        await store.setOwner(id, player.uid)
      }
      if (req.method === 'DELETE') {
        return sendJson(res, 200, await store.deleteMap(id, map))
      }
      const body = await readBody(req)
      const saved = await store.saveMap(id, map, body)
      if (!saved) return sendJson(res, 404, { error: 'map not found' })
      const rawClientId = req.headers['x-presence-client-id']
      const excludeClientId = typeof rawClientId === 'string' ? rawClientId : undefined
      notifyMapUpdated?.(
        { game: id, map, version: saved.map.version ?? 0 },
        { excludeClientId },
      )
      return sendJson(res, 200, saved)
    }
    return methodNotAllowed(res, 'GET, PUT, DELETE')
  }

  const npcsListMatch = pathname.match(/^\/api\/games\/([^/]+)\/npcs$/)
  if (npcsListMatch) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    const id = decodeGameId(npcsListMatch[1])
    const found = await store.getNpcs(id, { includeLibraryPrivate: false })
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    return sendJson(res, 200, found)
  }

  const npcElementMatch = pathname.match(/^\/api\/games\/([^/]+)\/npcs\/([A-Za-z_][A-Za-z0-9_]*)$/)
  if (npcElementMatch) {
    if (req.method !== 'PUT' && req.method !== 'DELETE') {
      return methodNotAllowed(res, 'PUT, DELETE')
    }
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const id = decodeGameId(npcElementMatch[1])
    const npcId = npcElementMatch[2]
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    if (req.method === 'DELETE') {
      const removed = await store.deleteNpc(id, npcId)
      if (!removed) return sendJson(res, 404, { error: 'NPC not found' })
      return sendJson(res, 200, removed)
    }
    const body = await readBody(req)
    if (body?.id !== npcId) return sendJson(res, 400, { error: 'inconsistent id' })
    const saved = await store.saveNpc(id, body)
    if (!saved) return sendJson(res, 404, { error: 'game not found' })
    return sendJson(res, 200, saved)
  }

  const itemsListMatch = pathname.match(/^\/api\/games\/([^/]+)\/items$/)
  if (itemsListMatch) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    const id = decodeGameId(itemsListMatch[1])
    const found = await store.getItems(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    return sendJson(res, 200, found)
  }

  const itemElementMatch = pathname.match(/^\/api\/games\/([^/]+)\/items\/([A-Za-z_][A-Za-z0-9_]*)$/)
  if (itemElementMatch) {
    if (req.method !== 'PUT' && req.method !== 'DELETE') {
      return methodNotAllowed(res, 'PUT, DELETE')
    }
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const id = decodeGameId(itemElementMatch[1])
    const itemId = itemElementMatch[2]
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    if (req.method === 'DELETE') {
      const removed = await store.deleteItem(id, itemId)
      if (!removed) return sendJson(res, 404, { error: 'item not found' })
      return sendJson(res, 200, removed)
    }
    const body = await readBody(req)
    if (body?.id !== itemId) return sendJson(res, 400, { error: 'inconsistent id' })
    const saved = await store.saveItem(id, body)
    if (!saved) return sendJson(res, 404, { error: 'game not found' })
    return sendJson(res, 200, saved)
  }

  const audioListMatch = pathname.match(/^\/api\/games\/([^/]+)\/audio$/)
  if (audioListMatch) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    if (!audio) return sendJson(res, 503, { error: 'game audio unavailable' })
    const id = decodeGameId(audioListMatch[1])
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    return sendJson(res, 200, { audio: await audio.list(id) })
  }

  const audioUploadMatch = pathname.match(/^\/api\/games\/([^/]+)\/audio\/(music|sound)\/([A-Za-z_][A-Za-z0-9_]*)\/file$/)
  if (audioUploadMatch) {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
    if (!audio) return sendJson(res, 503, { error: 'game audio unavailable' })
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const id = decodeGameId(audioUploadMatch[1])
    const kind = audioUploadMatch[2]
    const assetId = audioUploadMatch[3]
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    const ext = (url.searchParams.get('ext') ?? '').toLowerCase()
    if (!['mp3', 'ogg', 'wav', 'm4a', 'mid', 'midi'].includes(ext)) {
      return sendJson(res, 400, { error: 'invalid audio format' })
    }
    const isMidi = ext === 'mid' || ext === 'midi'
    if (isMidi && kind !== 'music') {
      return sendJson(res, 400, { error: 'invalid audio format' })
    }
    const fileName = `${assetId}.${ext}`
    const name = (url.searchParams.get('name') ?? '').trim().slice(0, 80) || assetId
    const loop = url.searchParams.get('loop') === '1'
    const license = (url.searchParams.get('license') ?? '').trim().slice(0, 80) || 'Uploaded'
    const bytes = await readRawBody(req, MAX_AUDIO_BODY)
    if (!bytes.length) return sendJson(res, 400, { error: 'empty audio file' })
    if (isMidi) {
      try {
        parseMidiSequence(bytes)
      } catch (error) {
        return sendJson(res, 400, { error: error.message })
      }
    }
    const meta = {
      format: 'codefun-audio@1',
      id: assetId,
      name,
      kind,
      source: isMidi ? { type: 'midi', file: fileName } : { type: 'file', file: fileName },
      volume: 1,
      loop,
      license,
    }
    const saved = await audio.writeFile(id, kind, assetId, meta, fileName, bytes)
    return sendJson(res, 200, { audio: saved })
  }

  const audioFileMatch = pathname.match(/^\/api\/games\/([^/]+)\/audio\/(music|sound)\/([A-Za-z_][A-Za-z0-9_]*)$/)
  if (audioFileMatch) {
    if (!audio) return sendJson(res, 503, { error: 'game audio unavailable' })
    const id = decodeGameId(audioFileMatch[1])
    const kind = audioFileMatch[2]
    const assetId = audioFileMatch[3]
    if (req.method === 'PUT' || req.method === 'DELETE') {
      if (!player) return sendJson(res, 401, { error: 'token required' })
      const found = await store.get(id)
      if (!found) return sendJson(res, 404, { error: 'game not found' })
      if (!canEditGame(found.game, player)) {
        return sendJson(res, 403, { error: 'game not editable' })
      }
      if (req.method === 'PUT') {
        const body = await readBody(req)
        const saved = await audio.write(id, kind, assetId, body?.meta)
        return sendJson(res, 200, { audio: saved })
      }
      const removed = await audio.remove(id, kind, assetId)
      if (!removed) return sendJson(res, 404, { error: 'audio not found' })
      return sendJson(res, 200, { removed: true })
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res, 'GET, HEAD, PUT, DELETE')
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    const resolved = await audio.resolve(id, kind, assetId)
    if (!resolved) return sendJson(res, 404, { error: 'audio not found' })
    res.writeHead(200, {
      'content-type': MIME[extname(resolved.meta.source.file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': resolved.bytes.length,
      'cache-control': 'no-store',
      etag: `"${resolved.revision}"`,
    })
    if (req.method === 'HEAD') res.end()
    else res.end(resolved.bytes)
    return
  }

  const effectListMatch = pathname.match(/^\/api\/games\/([^/]+)\/effects$/)
  if (effectListMatch) {
    if (req.method !== 'GET' && req.method !== 'POST') return methodNotAllowed(res, 'GET, POST')
    if (!assets) return sendJson(res, 503, { error: 'game assets unavailable' })
    const id = decodeGameId(effectListMatch[1])
    if (req.method === 'GET') {
      const found = await store.get(id)
      if (!found) return sendJson(res, 404, { error: 'game not found' })
      return sendJson(res, 200, { effects: await assets.listEffects(id) })
    }
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    const body = await readBody(req)
    const meta = body?.meta
    const png = meta?.kind === 'image' ? pngFromDataUrl(body?.png) : null
    if (png && png.length > MAX_BODY) {
      return sendJson(res, 413, { error: 'PNG too large' })
    }
    const saved = await assets.writeEffect(id, meta?.id, meta, png)
    return sendJson(res, 200, { effect: saved })
  }

  const effectElementMatch = pathname.match(/^\/api\/games\/([^/]+)\/effects\/([A-Za-z_][A-Za-z0-9_]*)$/)
  if (effectElementMatch) {
    if (req.method !== 'DELETE') return methodNotAllowed(res, 'DELETE')
    if (!player) return sendJson(res, 401, { error: 'token required' })
    if (!assets) return sendJson(res, 503, { error: 'game assets unavailable' })
    const id = decodeGameId(effectElementMatch[1])
    const effectId = effectElementMatch[2]
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    const removed = await assets.deleteEffect(id, effectId)
    if (!removed) return sendJson(res, 404, { error: 'effect not found' })
    return sendJson(res, 200, { effectId })
  }

  const assetSyncMatch = pathname.match(/^\/api\/games\/([^/]+)\/assets\/sync$/)
  if (assetSyncMatch) {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
    const id = decodeGameId(assetSyncMatch[1])
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    const body = await readBody(req)
    const requested = Array.isArray(body?.files) ? body.files.slice(0, 2000) : []
    const files = []
    for (const entry of requested) {
      const path = typeof entry?.path === 'string' ? entry.path : ''
      const safe =
        path.length > 0 &&
        path.length <= 400 &&
        !path.includes('\0') &&
        !path.startsWith('/') &&
        !path.split(/[\\/]/).includes('..')
      if (!safe) {
        files.push({ path, state: 'missing' })
        continue
      }
      let asset = null
      try {
        asset = await store.readAsset(id, path)
      } catch {
        asset = null
      }
      if (!asset) {
        files.push({ path, state: 'missing' })
        continue
      }
      const revision = asset.revision
      const known = Number(entry?.mtimeMs)
      if (Number.isFinite(known) && Math.abs(known - revision) < 0.001) {
        files.push({ path, state: 'unchanged', mtimeMs: revision })
        continue
      }
      files.push({
        path,
        state: 'changed',
        mtimeMs: revision,
        mime: MIME[extname(path).toLowerCase()] ?? 'application/octet-stream',
        content: asset.bytes.toString('base64'),
      })
    }
    return sendJson(res, 200, { files })
  }

  const assetListMatch = pathname.match(/^\/api\/games\/([^/]+)\/assets$/)
  if (assetListMatch) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    if (!assets) return sendJson(res, 503, { error: 'game assets unavailable' })
    const id = decodeGameId(assetListMatch[1])
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    return sendJson(res, 200, { assets: await assets.list(id) })
  }

  const assetCatalogMatch = pathname.match(/^\/api\/games\/([^/]+)\/assets\/catalog$/)
  if (assetCatalogMatch) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    if (!assets) return sendJson(res, 503, { error: 'game assets unavailable' })
    const id = decodeGameId(assetCatalogMatch[1])
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    return sendJson(res, 200, { assets: await assets.listFull(id) })
  }

  const assetWriteMatch = pathname.match(/^\/api\/games\/([^/]+)\/assets\/tiles\/([A-Za-z_][A-Za-z0-9_]*)$/)
  if (assetWriteMatch) {
    if (req.method !== 'PUT' && req.method !== 'DELETE') {
      return methodNotAllowed(res, 'PUT, DELETE')
    }
    if (!player) return sendJson(res, 401, { error: 'token required' })
    if (!assets) return sendJson(res, 503, { error: 'game assets unavailable' })
    const id = decodeGameId(assetWriteMatch[1])
    const assetId = assetWriteMatch[2]
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    if (req.method === 'DELETE') {
      const removed = await assets.remove(id, assetId)
      if (!removed) {
        return sendJson(res, 404, { error: 'game asset not found' })
      }
      return sendJson(res, 200, { removed: true })
    }
    const body = await readBody(req, MAX_ASSET_BODY * 2)
    const png = pngFromDataUrl(body?.png)
    if (png.length > MAX_ASSET_BODY) {
      const error = new Error('PNG too large')
      error.status = 413
      throw error
    }
    const asset = await assets.write(id, assetId, body?.meta, png)
    return sendJson(res, 200, { asset })
  }

  const assetMatch = pathname.match(/^\/api\/games\/([^/]+)\/assets\/(.+)$/)
  if (assetMatch) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(res, 'GET, HEAD')
    const id = decodeGameId(assetMatch[1])
    let relative
    try {
      relative = decodeURIComponent(assetMatch[2])
    } catch {
      throw new ValidationError('invalid asset path')
    }
    let asset = null
    try {
      asset = await store.readAsset(id, relative)
    } catch {
      asset = null
    }
    if (!asset) return sendJson(res, 404, { error: 'asset not found' })
    res.writeHead(200, {
      'content-type': MIME[extname(relative).toLowerCase()] ?? 'application/octet-stream',
      'content-length': asset.bytes.length,
      'cache-control': 'no-store',
      etag: `"${asset.revision}"`,
    })
    if (req.method === 'HEAD') res.end()
    else res.end(asset.bytes)
    return
  }

  const versionsMatch = pathname.match(/^\/api\/games\/([^/]+)\/versions$/)
  if (versionsMatch) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    const id = decodeGameId(versionsMatch[1])
    return sendJson(res, 200, {
      versions: await store.listPublishedVersions(id),
      publication: await store.getPublication(id),
    })
  }

  const publicationMatch = pathname.match(/^\/api\/games\/([^/]+)\/publication$/)
  if (publicationMatch) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    const id = decodeGameId(publicationMatch[1])
    return sendJson(res, 200, { publication: await store.getPublication(id) })
  }

  const unpublishMatch = pathname.match(/^\/api\/games\/([^/]+)\/unpublish$/)
  if (unpublishMatch) {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const id = decodeGameId(unpublishMatch[1])
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    const publication = await store.unpublish(id)
    return sendJson(res, 200, { publication })
  }

  const publishMatch = pathname.match(/^\/api\/games\/([^/]+)\/publish$/)
  if (publishMatch) {
    if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const id = decodeGameId(publishMatch[1])
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canEditGame(found.game, player)) {
      return sendJson(res, 403, { error: 'game not editable' })
    }
    const body = await readBody(req)
    const snapshot = await store.publish(id, { pegi: body?.pegi })
    return sendJson(res, 201, {
      version: snapshot.version,
      scope: snapshot.scope,
      createdAt: snapshot.createdAt,
      changedCount: snapshot.changed?.length ?? 0,
      unchangedCount: snapshot.unchanged?.length ?? 0,
      deletedCount: snapshot.deleted?.length ?? 0,
      noChanges: snapshot.noChanges === true,
      pegiChanged: snapshot.pegiChanged === true,
      republished: snapshot.republished === true,
    })
  }

  const programMatch = pathname.match(/^\/api\/games\/([^/]+)\/program$/)
  if (programMatch) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    const id = decodeGameId(programMatch[1])
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    return sendJson(res, 200, await store.getScriptWorlds(id))
  }

  const backupMatch = pathname.match(/^\/api\/games\/([^/]+)\/backup$/)
  if (backupMatch) {
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    if (!player) return sendJson(res, 401, { error: 'token required' })
    const id = decodeGameId(backupMatch[1])
    const found = await store.get(id)
    if (!found) return sendJson(res, 404, { error: 'game not found' })
    if (!canBackupGame(found.game, player)) {
      return sendJson(res, 403, { error: 'backup not allowed' })
    }
    if (!deltastoreRoot) return sendJson(res, 500, { error: 'deltastore root unavailable' })
    const paths = [`store/games/${id}`]
    for (const relative of [
      `store/i18n/${id}`,
      `store/publication/${id}.json`,
      `snapshots/${id}`,
    ]) {
      try {
        await stat(join(deltastoreRoot, relative))
        paths.push(relative)
      } catch {
        // Optional data for this game.
      }
    }
    if (saves) {
      for (const savePath of await saves.pathsForGame(id)) {
        paths.push(`store/${savePath}`)
      }
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const filename = `codefun-${id}-backup-${stamp}.tar.gz`
    res.writeHead(200, {
      'content-type': 'application/gzip',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'no-store',
    })
    const archive = spawn('tar', ['-czf', '-', '-C', deltastoreRoot, ...paths], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stderr = ''
    archive.stderr.on('data', (chunk) => {
      if (stderr.length < 2000) stderr += chunk.toString()
    })
    archive.on('error', (error) => {
      console.error('[backup] tar failed to start', error)
      res.destroy()
    })
    archive.on('close', (code) => {
      if (code !== 0) {
        console.error('[backup] tar failed', code, stderr.trim())
        res.destroy()
      } else if (!res.writableEnded) {
        res.end()
      }
    })
    archive.stdout.pipe(res)
    res.on('close', () => {
      if (!res.writableEnded) archive.kill('SIGTERM')
    })
    return
  }

  const gameMatch = pathname.match(/^\/api\/games\/([^/]+)$/)
  if (gameMatch) {
    const id = decodeGameId(gameMatch[1])
    if (req.method === 'GET') {
      const found = await store.get(id)
      if (!found) return sendJson(res, 404, { error: 'game not found' })
      const publication = await store.getPublication(id)
      if (!canPlayGame(found.game, player, publication)) {
        return sendJson(res, 403, { error: 'game not published' })
      }
      return sendJson(res, 200, {
        ...found,
        canEdit: canEditGame(found.game, player),
      })
    }
    if (req.method === 'PUT') {
      if (!player) return sendJson(res, 401, { error: 'token required' })
      const found = await store.get(id)
      if (!found) return sendJson(res, 404, { error: 'game not found' })
      if (!canEditGame(found.game, player)) {
        return sendJson(res, 403, { error: 'game not editable' })
      }
      const ownerUid = found.game.ownerUid ?? found.game.ownerPuid
      if (!ownerUid || ownerUid === 'local') await store.setOwner(id, player.uid)
      const body = await readBody(req)
      return sendJson(res, 200, { game: await store.saveGame(id, body) })
    }
    if (req.method === 'DELETE') {
      if (!player) return sendJson(res, 401, { error: 'token required' })
      const found = await store.get(id)
      if (!found) return sendJson(res, 404, { error: 'game not found' })
      if (!canEditGame(found.game, player)) {
        return sendJson(res, 403, { error: 'game not editable' })
      }
      if (saves) await saves.deleteForGame(id)
      await store.deleteGame(id)
      return sendJson(res, 200, { ok: true })
    }
    return methodNotAllowed(res, 'GET, PUT, DELETE')
  }

  return sendJson(res, 404, { error: 'unknown route' })
}


function parseRequestedVersion(raw) {
  if (raw === null || raw === '') return null
  if (!/^\d+$/.test(raw)) throw new ValidationError('invalid published version')
  const version = Number(raw)
  if (!Number.isInteger(version) || version < 1) {
    throw new ValidationError('invalid published version')
  }
  return version
}

function gameIdForVersionedRead(pathname, url) {
  const match = /^\/api\/games\/([^/]+)(?:\/|$)/.exec(pathname)
  if (match) return decodeGameId(match[1])
  if (pathname === '/api/chars' || pathname.startsWith('/api/chars/')) {
    return decodeGameId(url.searchParams.get('game') ?? 'g2')
  }
  return null
}

function decodeGameId(raw) {
  try {
    return decodeURIComponent(raw)
  } catch {
    throw new ValidationError('invalid game id')
  }
}

/** Dimensions lues dans l'en-tête IHDR d'un PNG en mémoire. */
function pngBufferSize(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 24 || bytes.toString('latin1', 1, 4) !== 'PNG') {
    return null
  }
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}

/** Lit le PNG envoyé par l'éditeur bitmap, avec une limite dédiée. */
async function readPngBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_CHAR_BODY) {
      const error = new Error('PNG too large')
      error.status = 413
      throw error
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function handleStatic(req, res, pathname, distDir) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return methodNotAllowed(res, 'GET, HEAD')
  }

  if (!distDir) {
    sendText(res, 503, 'Build missing: run "pnpm build", then "pnpm start".\n')
    return
  }

  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return sendText(res, 400, 'invalid path\n')
  }
  if (decoded.includes('\0')) return sendText(res, 400, 'invalid path\n')

  const relative = decoded === '/' ? 'index.html' : decoded.slice(1)
  const withIndex = relative.endsWith('/') ? `${relative}index.html` : relative
  const root = resolve(distDir)
  let file = resolve(root, withIndex)

  if (file !== root && !file.startsWith(root + sep)) {
    return sendText(res, 403, 'forbidden\n')
  }

  let info
  try {
    info = await stat(file)
    if (info.isDirectory()) {
      file = resolve(file, 'index.html')
      info = await stat(file)
    }
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error
    // Repli SPA : une route inconnue sans extension rend l'application.
    if (!extname(decoded) && (req.headers.accept ?? '').includes('text/html')) {
      file = resolve(root, 'index.html')
      try {
        info = await stat(file)
      } catch {
        return sendText(res, 404, 'build not found\n')
      }
    } else {
      return sendText(res, 404, 'not found\n')
    }
  }

  const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'
  const immutable = file.startsWith(resolve(root, 'assets') + sep)
  res.writeHead(200, {
    'content-type': type,
    'content-length': info.size,
    'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  createReadStream(file).pipe(res)
}
