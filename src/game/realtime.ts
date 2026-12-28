import { io, type Socket } from 'socket.io-client'
import type { Facing } from './pipoya'
import type { NpcAppearance } from './npcs'
import { activeIdentity } from './identity'
import { DEBUG } from '@/AppConsts'
import type { InstancePatchPayload } from './instancePatch'

export interface PlayerState {
  map: string
  x: number
  y: number
  floor: number
  dz: number
  facing: Facing
  frame: number
  appearance?: NpcAppearance
  name?: string
}

export interface RemotePlayer extends PlayerState {
  id: string
  name: string
}

export interface MapUpdatedPayload {
  game: string
  map: string
  version: number
}

export interface ChatMessage {
  id: string
  name: string
  kind: 'message' | 'me' | 'private' | 'system'
  text: string
}

export interface SavedPosition {
  map: string
  x: number
  y: number
  floor: number
  facing?: Facing
}

interface PresenceHandlers {
  onWelcome(
    me: { id: string; name: string; position?: SavedPosition | null },
    players: RemotePlayer[],
    instanceRevision?: number,
  ): void
  onJoin(player: RemotePlayer): void
  onState(player: RemotePlayer): void
  onLeave(id: string): void
  onMapUpdated?(payload: MapUpdatedPayload): void
  onInstancePatch?(payload: InstancePatchPayload): void
  onChat?(message: ChatMessage): void
  /** Une autre fenêtre du même utilisateur a pris la main. */
  onSessionReplaced?(active: { id: string; name?: string }): void
}

export interface Presence {
  send(state: PlayerState): void
  sendChat(text: string): void
  close(): void
}

export interface PresenceOptions {
  saveId?: string
}

function summarizePresencePayload(payload: unknown): unknown {
  if (!payload || typeof payload !== 'object') return payload
  const raw = payload as Record<string, unknown>
  const players = Array.isArray(raw.players) ? raw.players.length : undefined
  return {
    id: raw.id,
    name: raw.name,
    map: raw.map,
    floor: raw.floor,
    x: raw.x,
    y: raw.y,
    dz: raw.dz,
    facing: raw.facing,
    frame: raw.frame,
    kind: raw.kind,
    text: raw.text,
    version: raw.version,
    players,
  }
}

/**
 * Identifiant stable de l'onglet : conservé dans `sessionStorage`, donc
 * identique après un refresh mais distinct entre deux onglets.
 */
export function presenceClientId(): string {
  const key = 'codefun.presence.clientId'
  try {
    const saved = sessionStorage.getItem(key)
    if (saved && /^[A-Za-z0-9_-]{8,80}$/.test(saved)) return saved
  } catch {
    // sessionStorage indisponible : on retombe sur le stockage mémoire.
  }
  const generated =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `client-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  try {
    sessionStorage.setItem(key, generated)
  } catch {
    // pas de persistance possible, l'onglet gardera cet identifiant en mémoire.
  }
  return generated
}

/**
 * Présence temps réel : un seul jeu partagé. Le serveur relaie les états,
 * le client ne fait aucune simulation des autres joueurs.
 */
export function connectPresence(handlers: PresenceHandlers, options: PresenceOptions = {}): Presence {
  const identity = activeIdentity()
  const socket: Socket = io({
    path: '/api/socket.io',
    // WebSocket en priorité. Si un reverse proxy de dev ne relaie pas
    // l'upgrade, on retombe sur le polling Socket.io. Comme le client
    // n'envoie que les changements d'état, le polling reste silencieux
    // quand le joueur ne bouge pas.
    transports: ['websocket', 'polling'],
    tryAllTransports: true,
    auth: {
      clientId: presenceClientId(),
      token: identity?.token,
      uid: identity?.uid,
      ...(options.saveId ? { saveId: options.saveId } : {}),
    },
  })

  /** Dernier état connu : renvoyé dès que le socket est connecté/reconnecté. */
  let latestState: PlayerState | null = null
  socket.on('connect', () => {
    if (DEBUG.NETWORK) console.log('[debug][network] socket connect', socket.id)
    if (latestState) {
      if (DEBUG.NETWORK) {
        console.log('[debug][network] emit player-state on connect', summarizePresencePayload(latestState))
      }
      socket.emit('player-state', latestState)
    }
  })
  socket.on('disconnect', (reason) => {
    if (DEBUG.NETWORK) console.log('[debug][network] socket disconnect', { reason })
  })
  socket.on('connect_error', (error) => {
    if (DEBUG.NETWORK) console.log('[debug][network] socket connect_error', error.message)
  })
  socket.on(
    'welcome',
    (payload: {
      id: string
      name: string
      position?: SavedPosition | null
      players?: RemotePlayer[]
      instanceRevision?: number
    }) => {
      if (DEBUG.NETWORK) {
        console.log('[debug][network] recv welcome', summarizePresencePayload(payload))
      }
      handlers.onWelcome(
        { id: payload.id, name: payload.name, position: payload.position },
        payload.players ?? [],
        payload.instanceRevision,
      )
    },
  )
  socket.on('player-join', (player: RemotePlayer) => {
    if (DEBUG.NETWORK) {
      console.log('[debug][network] recv player-join', summarizePresencePayload(player))
    }
    handlers.onJoin(player)
  })
  socket.on('player-state', (player: RemotePlayer) => {
    if (DEBUG.NETWORK) {
      console.log('[debug][network] recv player-state', summarizePresencePayload(player))
    }
    handlers.onState(player)
  })
  socket.on('player-leave', (payload: { id: string }) => {
    if (DEBUG.NETWORK) console.log('[debug][network] recv player-leave', payload)
    handlers.onLeave(payload.id)
  })
  socket.on('map-updated', (payload: MapUpdatedPayload) => {
    if (DEBUG.NETWORK) console.log('[debug][network] recv map-updated', payload)
    handlers.onMapUpdated?.(payload)
  })
  socket.on('instance-patch', (payload: InstancePatchPayload) => {
    if (DEBUG.NETWORK) console.log('[debug][network] recv instance-patch', payload)
    handlers.onInstancePatch?.(payload)
  })
  socket.on('chat-message', (payload: ChatMessage) => {
    if (DEBUG.NETWORK) console.log('[debug][network] recv chat-message', payload)
    handlers.onChat?.(payload)
  })
  socket.on('session-replaced', (payload: { id: string; name?: string }) => {
    if (DEBUG.NETWORK) console.log('[debug][network] recv session-replaced', payload)
    // On reste connecté en spectateur pour recevoir les déplacements de la
    // nouvelle session active.
    handlers.onSessionReplaced?.(payload)
  })
  // Un refresh doit retirer le joueur immédiatement au lieu de laisser le
  // serveur attendre le timeout de heartbeat.
  const onPageHide = (): void => {
    socket.disconnect()
  }
  window.addEventListener('pagehide', onPageHide)

  return {
    send(state): void {
      latestState = state
      if (socket.connected) {
        if (DEBUG.NETWORK) {
          console.log('[debug][network] emit player-state', summarizePresencePayload(state))
        }
        socket.emit('player-state', state)
      } else if (DEBUG.NETWORK) {
        console.log('[debug][network] skip emit player-state: disconnected')
      }
    },
    sendChat(text): void {
      if (socket.connected) {
        if (DEBUG.NETWORK) console.log('[debug][network] emit chat-send', { text })
        socket.emit('chat-send', { text })
      } else if (DEBUG.NETWORK) {
        console.log('[debug][network] skip emit chat-send: disconnected')
      }
    },
    close(): void {
      window.removeEventListener('pagehide', onPageHide)
      socket.disconnect()
    },
  }
}
