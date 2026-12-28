import { Server } from 'socket.io'
import { isValidId } from '../shared/ids.mjs'

const FACINGS = new Set(['down', 'left', 'right', 'up'])
const CLIENT_ID = /^[A-Za-z0-9_-]{8,80}$/
const CHAR_SET = /^[a-z0-9][a-z0-9_-]{0,63}$/
const CHAR_LAYER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const CHAR_FILE = /^[A-Za-z0-9._-]{1,120}\.(png|json)$/
const CHAT_MAX = 240

const DEBUG_NETWORK =
  process.env.DEBUG_NETWORK === '1' || process.env.DEBUG_NETWORK === 'true'

function networkLog(event, details) {
  if (DEBUG_NETWORK) console.log('[debug][network]', event, details)
}

function finite(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/** Apparence raisonnablement bornée : set + un fichier par catégorie. */
function sanitizeAppearance(raw) {
  if (!raw || typeof raw !== 'object') return undefined
  if (typeof raw.set !== 'string' || !CHAR_SET.test(raw.set)) return undefined
  if (!raw.layers || typeof raw.layers !== 'object' || Array.isArray(raw.layers)) return undefined
  const layers = {}
  for (const [folder, file] of Object.entries(raw.layers).slice(0, 24)) {
    if (!CHAR_LAYER.test(folder)) continue
    if (typeof file !== 'string' || !CHAR_FILE.test(file)) continue
    layers[folder] = file
  }
  return Object.keys(layers).length ? { set: raw.set, layers } : undefined
}

function sanitizeName(raw) {
  if (typeof raw !== 'string') return undefined
  const name = raw.trim().slice(0, 40)
  return name || undefined
}

function sanitizeChat(raw) {
  if (typeof raw !== 'string') return ''
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, CHAT_MAX)
}

function sanitizeState(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  return {
    map:
      isValidId(input.map)
        ? input.map
        : 'm1',
    x: finite(input.x, 0),
    y: finite(input.y, 0),
    floor: Math.max(-20, Math.min(20, Math.round(finite(input.floor, 0)))),
    dz: finite(input.dz, 0),
    facing: FACINGS.has(input.facing) ? input.facing : 'down',
    frame: Math.max(0, Math.min(2, Math.round(finite(input.frame, 1)))),
    appearance: sanitizeAppearance(input.appearance),
    name: sanitizeName(input.name),
  }
}

/**
 * Présence temps réel : un seul jeu partagé, une seule room implicite.
 * Le serveur ne simule pas les joueurs, il relaie leur état aux autres clients.
 *
 * L'identité est un `clientId` stable fourni par le client (sessionStorage),
 * pas le `socket.id` : une reconnexion ou un socket dupliqué ne crée pas un
 * second « Joueur N » fantôme.
 */
export function attachRealtime(server, playerStore = null, saveStore = null) {
  const io = new Server(server, {
    path: '/api/socket.io',
  })
  /** Clé d'identité (utilisateur authentifié, sinon clientId) -> joueur. */
  const players = new Map()
  /** clientId -> nom attribué, conservé pendant la vie du serveur. */
  const names = new Map()
  /** Dernière notification par carte, pour dédupliquer route et watcher. */
  const recentMapUpdates = new Map()

  function isLoopbackAddress(address) {
    return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
  }

  function isLocalDevSocket(socket) {
    const host = String(socket.handshake.headers?.host ?? '').split(':')[0]
    const localHost = host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
    return localHost && isLoopbackAddress(socket.handshake.address)
  }
  let nextPlayerNumber = 1

  function sendSystem(socket, text) {
    socket.emit('chat-message', { id: 'system', name: 'System', kind: 'system', text })
  }

  function onlineNames() {
    return [...io.sockets.sockets.values()]
      .filter(
        (item) =>
          item.connected &&
          item.data.replaced !== true &&
          typeof item.data.name === 'string',
      )
      .map((item) => item.data.name)
  }

  /** Commandes de chat façon IRC : elles ne produisent pas de bulle sauf /me et /msg. */
  function handleChatCommand(socket, clientId, name, text) {
    const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text)
    const command = (match?.[1] ?? '').toLowerCase()
    const rest = (match?.[2] ?? '').trim()

    if (command === 'help') {
      sendSystem(
        socket,
        'Commands: /help, /who, /me <action>, /msg <player> <message>, /clear',
      )
      return
    }
    if (command === 'clear') {
      sendSystem(socket, 'History cleared on the client.')
      return
    }
    if (command === 'who') {
      const online = onlineNames()
      sendSystem(socket, `${online.length} player(s) online: ${online.join(', ')}`)
      return
    }
    if (command === 'me') {
      if (!rest) {
        sendSystem(socket, 'Usage: /me <action>')
        return
      }
      networkLog('server->all chat-message', { from: clientId, kind: 'me' })
      io.emit('chat-message', { id: clientId, name, kind: 'me', text: rest })
      return
    }
    if (command === 'msg' || command === 'tell' || command === 'w') {
      const space = rest.indexOf(' ')
      const targetName = space < 0 ? rest : rest.slice(0, space)
      const message = space < 0 ? '' : rest.slice(space + 1).trim()
      if (!targetName || !message) {
        sendSystem(socket, 'Usage: /msg <player> <message>')
        return
      }
      const target = [...io.sockets.sockets.values()].find(
        (item) =>
          item.connected &&
          typeof item.data.name === 'string' &&
          item.data.name.toLowerCase() === targetName.toLowerCase(),
      )
      if (!target) {
        sendSystem(socket, `Player not found: ${targetName}`)
        return
      }
      const payload = { id: clientId, name, kind: 'private', text: message }
      networkLog('server->client chat-message private', { from: clientId, to: target.data.name })
      target.emit('chat-message', payload)
      if (target.id !== socket.id) socket.emit('chat-message', payload)
      return
    }
    sendSystem(socket, `Unknown command: /${command || '?'}`)
  }

  io.on('connection', async (socket) => {
    const requestedId = socket.handshake.auth?.clientId
    const clientId = typeof requestedId === 'string' && CLIENT_ID.test(requestedId)
      ? requestedId
      : socket.id
    socket.data.clientId = clientId

    // Identité authentifiée si un token est fourni : deux fenêtres du même
    // utilisateur partagent alors la même clé et ne peuvent pas cohabiter.
    let player = null
    if (playerStore) {
      const token = socket.handshake.auth?.token
      const requestedUid = socket.handshake.auth?.uid
      if (typeof token === 'string') {
        try {
          player = await playerStore.login(
            typeof requestedUid === 'string' ? requestedUid : null,
            token,
            { allowDevOwner: isLocalDevSocket(socket) },
          )
        } catch (error) {
          console.warn('[présence] authentification impossible', error.message)
        }
      }
    }
    const identityKey = player ? `player:${player.uid}` : `client:${clientId}`
    socket.data.identityKey = identityKey
    socket.data.uid = player?.uid ?? null
    const requestedSaveId = socket.handshake.auth?.saveId
    let instanceRevision
    if (player && saveStore && isValidId(requestedSaveId)) {
      try {
        const save = await saveStore.get(requestedSaveId)
        if (save?.players?.[`p${player.uid}`]) {
          socket.data.saveId = requestedSaveId
          instanceRevision = Number(save.instanceRevision) || 0
        }
      } catch {
        // Une partie inaccessible ne donne accès à aucune room d'instance.
      }
    }
    networkLog('client connected', { socketId: socket.id, clientId, identityKey })

    let name = names.get(clientId)
    if (!name) {
      name = player?.name || `Player ${nextPlayerNumber++}`
      names.set(clientId, name)
    }
    socket.data.name = name

    // Même utilisateur (ou même client) : la nouvelle fenêtre prend la main.
    // L'ancienne est déconnectée explicitement et ne doit pas se reconnecter.
    const previous = players.get(identityKey)
    if (previous && previous.socketId !== socket.id) {
      const oldSocket = io.sockets.sockets.get(previous.socketId)
      if (oldSocket) {
        // L'ancienne fenêtre reste connectée en spectateur : elle reçoit les
        // états de la nouvelle session mais ne peut plus publier les siens.
        oldSocket.data.replaced = true
        networkLog('server->client session-replaced', { to: previous.clientId, by: clientId })
        oldSocket.emit('session-replaced', { id: clientId, name })
        networkLog('server->all player-leave', { id: previous.clientId })
        io.emit('player-leave', { id: previous.clientId })
      }
    }
    // Une entrée sans état peut exister : on la retire pour que le welcome
    // n'annonce pas l'ancienne fenêtre.
    players.delete(identityKey)

    const welcomePlayers = [...players.values()]
      .filter((player) => player.socketId !== socket.id)
      .map((player) => ({ id: player.clientId, name: player.name, ...player.state }))
    networkLog('server->client welcome', {
      to: clientId,
      name,
      players: welcomePlayers.length,
    })
    socket.emit('welcome', {
      id: clientId,
      name,
      players: welcomePlayers,
      ...(instanceRevision === undefined ? {} : { instanceRevision }),
    })

    socket.on('player-state', (raw) => {
      if (socket.data.replaced) {
        networkLog('client->server player-state ignored: replaced', { clientId })
        return
      }
      const previous = players.get(identityKey)
      const wasKnown = Boolean(previous)
      const incoming = sanitizeState(raw)
      networkLog('client->server player-state', {
        clientId,
        map: incoming.map,
        floor: incoming.floor,
        x: incoming.x,
        y: incoming.y,
        facing: incoming.facing,
        frame: incoming.frame,
        known: wasKnown,
      })
      const appearance = incoming.appearance ?? previous?.state.appearance
      const nameChanged = Boolean(incoming.name && incoming.name !== name)
      if (incoming.name) {
        name = incoming.name
        names.set(clientId, name)
        socket.data.name = name
      }
      socket.data.currentMap = incoming.map
      const { name: _incomingName, ...state } = { ...incoming, appearance }
      const appearanceChanged =
        incoming.appearance !== undefined &&
        JSON.stringify(incoming.appearance) !== JSON.stringify(previous?.state.appearance)
      players.set(identityKey, { socketId: socket.id, clientId, name, state })
      const payload = { id: clientId, name, ...state }
      if (!wasKnown || appearanceChanged || nameChanged) {
        // L'apparence n'est envoyée qu'à l'arrivée (ou si elle change).
        networkLog('server->others player-join', { from: clientId, appearanceChanged, nameChanged })
        socket.broadcast.emit('player-join', payload)
      } else {
        const { appearance: _appearance, ...movement } = payload
        networkLog('server->others player-state', { from: clientId, map: movement.map, x: movement.x, y: movement.y })
        socket.broadcast.emit('player-state', movement)
      }
    })

    socket.on('chat-send', (raw) => {
      const text = sanitizeChat(raw?.text)
      if (!text) return
      networkLog('client->server chat-send', { clientId, text })
      if (text.startsWith('/')) {
        handleChatCommand(socket, clientId, name, text)
        return
      }
      networkLog('server->all chat-message', { from: clientId, kind: 'message' })
      io.emit('chat-message', { id: clientId, name, kind: 'message', text })
    })

    socket.on('disconnect', (reason) => {
      networkLog('client disconnected', { clientId, reason, replaced: socket.data.replaced === true })
      if (socket.data.replaced) return
      const current = players.get(identityKey)
      if (!current || current.socketId !== socket.id) return
      players.delete(identityKey)
      networkLog('server->others player-leave', { id: current.clientId })
      socket.broadcast.emit('player-leave', { id: current.clientId })
    })
  })

  function notifyMapUpdated(payload, options = {}) {
    const game = typeof payload?.game === 'string' ? payload.game : ''
    const map = typeof payload?.map === 'string' ? payload.map : ''
    if (!isValidId(game) || !isValidId(map)) return
    const version = Math.max(0, Math.round(finite(payload?.version, 0)))
    const key = `${game}:${map}`
    const now = Date.now()
    const previous = recentMapUpdates.get(key)
    if (previous && previous.version === version && now - previous.at < 1000) return
    recentMapUpdates.set(key, { version, at: now })
    if (recentMapUpdates.size > 500) {
      const oldest = recentMapUpdates.keys().next().value
      if (oldest !== undefined) recentMapUpdates.delete(oldest)
    }
    networkLog('server->map-updated', { game, map, version })
    for (const client of io.sockets.sockets.values()) {
      if (!client.connected) continue
      if (options.excludeClientId && client.data.clientId === options.excludeClientId) continue
      // Les clients qui n'ont pas encore annoncé leur carte sont notifiés ;
      // les autres ne le sont que s'ils ont cette carte ouverte.
      if (client.data.currentMap !== undefined && client.data.currentMap !== map) continue
      client.emit('map-updated', { game, map, version })
    }
  }

  function notifyInstancePatch(payload) {
    const saveId = typeof payload?.saveId === 'string' ? payload.saveId : ''
    const game = typeof payload?.game === 'string' ? payload.game : ''
    const patch = payload?.patch
    const batchId = typeof payload?.batchId === 'string' ? payload.batchId : ''
    if (!isValidId(saveId) || !isValidId(game) || !batchId || !patch) return
    const empty = !(
      Object.keys(patch.maps ?? {}).length ||
      Object.keys(patch.gamevars ?? {}).length ||
      patch.deleteGamevars?.length ||
      Object.keys(patch.npcs ?? {}).length ||
      patch.deleteNpcs?.length ||
      Object.keys(patch.libraries ?? {}).length ||
      Object.keys(patch.replace ?? {}).length
    )
    if (empty) return
    const revision = Math.max(0, Math.round(finite(payload?.revision, 0)))
    for (const client of io.sockets.sockets.values()) {
      if (!client.connected) continue
      if (client.data.saveId !== saveId) continue
      client.emit('instance-patch', { saveId, game, revision, batchId, patch })
    }
  }

  function notifyDeltaStoreUpdated(payload) {
    if (!payload || typeof payload !== 'object') return
    const path = typeof payload.path === 'string' ? payload.path : ''
    if (!path) return
    const event = {
      resource: payload.resource === 'file' ? 'file' : 'json',
      method: typeof payload.method === 'string' ? payload.method : '',
      path,
      revision: Number.isInteger(payload.revision) ? payload.revision : null,
      ...(payload.change && typeof payload.change === 'object' ? { change: payload.change } : {}),
      ...(payload.actor !== undefined ? { actor: payload.actor } : {}),
      ...(typeof payload.applied === 'boolean' ? { applied: payload.applied } : {}),
      ...(typeof payload.created === 'boolean' ? { created: payload.created } : {}),
      ...(Number.isFinite(payload.size) ? { size: payload.size } : {}),
      at: new Date().toISOString(),
    }
    networkLog('server->all deltastore-updated', event)
    io.emit('deltastore-updated', event)
  }

  return { io, notifyMapUpdated, notifyInstancePatch, notifyDeltaStoreUpdated }
}
