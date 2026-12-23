import { DEBUG } from '@/AppConsts'
import type { InstanceData } from './api'
import type { GameMap } from './GameMap'
import { DEFAULT_APPEARANCE } from './npcs'
import type { Player } from './player'
import { PresenceSession } from './presenceSession'
import type { ChatMessage, RemotePlayer } from './realtime'
import type { InstancePatchPayload } from './instancePatch'
import { loadPlayerFrames } from './render/three/player3d'
import type { Game3D } from './render/three/game3d'
import type { Chat } from './ui/chat'
import type { Nameplates } from './ui/nameplates'

export interface PresenceRuntimeHost {
  map: GameMap
  game3d: Game3D
  saveId?: string
  getPlayer: () => Player
  getNameplates: () => Nameplates | null
  getChat: () => Chat | null
  getLocalPlayerName: () => string
  instanceData: InstanceData
  knownRemotePlayers: Set<string>
  remoteStates: Map<string, RemotePlayer>
  remoteAppearanceKeys: Map<string, string>
  switchMap: (
    mapId: string,
    x: number,
    y: number,
    floor?: number,
    facing?: 'up' | 'right' | 'down' | 'left',
    exact?: boolean,
    fallback?: boolean,
  ) => Promise<boolean>
  onFatalError?: (message: string) => void
  resyncMapFromServer: () => Promise<void>
  onInstancePatch: (payload: InstancePatchPayload) => void
  onInstanceRevision: (revision: number) => void
  onSessionReplaced: (active: { id: string; name?: string }) => void
}

export function createPresenceRuntime(host: PresenceRuntimeHost) {
  let localPresenceId = ''
    const renderRemotePlayer = (remote: RemotePlayer): void => {
    if (remote.id === localPresenceId) return
    if (DEBUG.PRESENCE) {
      console.log('[debug][presence] remote update', {
        id: remote.id,
        map: remote.map,
        x: remote.x,
        y: remote.y,
        floor: remote.floor,
        hasAppearance: Boolean(remote.appearance),
      })
    }
    const previous = host.remoteStates.get(remote.id)
    // `host.getPlayer()-state` ne transporte plus l'apparence à chaque mouvement :
    // on conserve celle reçue au join.
    const merged: RemotePlayer = {
      ...previous,
      ...remote,
      appearance: remote.appearance ?? previous?.appearance,
    }
    host.remoteStates.set(remote.id, merged)
    host.getNameplates()?.setName(remote.id, merged.name)
    const appearance = merged.appearance ?? DEFAULT_APPEARANCE
    const appearanceKey = `${appearance.set}|${Object.entries(appearance.layers)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([folder, file]) => `${folder}:${file}`)
      .join('|')}`

    if (host.remoteAppearanceKeys.get(remote.id) === appearanceKey) {
      host.game3d.setRemotePlayer(
        remote.id,
        remote.x,
        remote.y,
        remote.floor,
        remote.dz,
        remote.facing,
        remote.frame,
      )
      return
    }

    host.remoteAppearanceKeys.set(remote.id, appearanceKey)
    void loadPlayerFrames(appearance, host.map.data.game)
      .then((loaded) => {
        if (host.remoteAppearanceKeys.get(remote.id) !== appearanceKey) return
        const latest = host.remoteStates.get(remote.id) ?? merged
        host.game3d.addRemotePlayer(
          remote.id,
          loaded.frames,
          host.getPlayer().scaleX,
          host.getPlayer().scaleY,
        )
        host.knownRemotePlayers.add(remote.id)
        host.game3d.setRemotePlayer(
          remote.id,
          latest.x,
          latest.y,
          latest.floor,
          latest.dz,
          latest.facing,
          latest.frame,
        )
      })
      .catch((error) => {
        console.warn('[présence] apparence distante indisponible', remote.id, error)
        // Ne jamais réutiliser les frames locales : l'autre joueur
        // apparaîtrait avec la tête/corps du joueur qui le regarde.
        if (host.remoteAppearanceKeys.get(remote.id) !== appearanceKey) return
        void loadPlayerFrames(DEFAULT_APPEARANCE, host.map.data.game)
          .then((fallback) => {
            if (host.remoteAppearanceKeys.get(remote.id) !== appearanceKey) return
            const latest = host.remoteStates.get(remote.id) ?? merged
            host.game3d.addRemotePlayer(
              remote.id,
              fallback.frames,
              host.getPlayer().scaleX,
              host.getPlayer().scaleY,
            )
            host.knownRemotePlayers.add(remote.id)
            host.game3d.setRemotePlayer(
              remote.id,
              latest.x,
              latest.y,
              latest.floor,
              latest.dz,
              latest.facing,
              latest.frame,
            )
          })
          .catch((fallbackError) => {
            console.warn('[présence] apparence de secours indisponible', fallbackError)
          })
      })
  }
  const showChatMessage = (message: ChatMessage): void => {
    if (message.kind === 'system') {
      host.getChat()?.addSystem(message.text)
      return
    }
    host.getChat()?.addMessage(message.name, message.text, message.kind)
    const bubble =
      message.kind === 'me'
        ? `* ${message.text}`
        : message.kind === 'private'
          ? `[privé] ${message.text}`
          : message.text
    if (message.id === localPresenceId) host.getNameplates()?.setMessage('local', bubble, 'speech')
    else host.getNameplates()?.setMessage(message.id, bubble, 'speech')
  }
  const presence = new PresenceSession({
    onWelcome(me, players, instanceRevision): void {
      localPresenceId = me.id
      if (instanceRevision !== undefined) host.onInstanceRevision(instanceRevision)
      host.getNameplates()?.setName('local', host.getLocalPlayerName() || me.name)
      const saved = host.instanceData.player
      if (saved) {
        window.setTimeout(() => {
          void host.switchMap(saved.map, saved.x, saved.y, saved.floor, saved.facing, false, true)
            .then((restored) => {
              if (!restored) {
                host.onFatalError?.(
                  'Impossible de reprendre la partie : la position sauvegardée est devenue invalide.',
                )
              }
            })
        }, 0)
      }
      // Le serveur fait foi : les joueurs absents du welcome sont des fantômes
      // d'une gameData précédente (refresh, reconnexion, onglet fermé).
      const received = new Set(players.map((remote) => remote.id))
      for (const id of host.knownRemotePlayers) {
        if (received.has(id)) continue
        host.game3d.removeRemotePlayer(id)
        host.getNameplates()?.remove(id)
        host.knownRemotePlayers.delete(id)
        host.remoteStates.delete(id)
        host.remoteAppearanceKeys.delete(id)
      }
      for (const remote of players) renderRemotePlayer(remote)
    },
    onJoin(remote): void {
      renderRemotePlayer(remote)
    },
    onState(remote): void {
      renderRemotePlayer(remote)
    },
    onLeave(id): void {
      host.game3d.removeRemotePlayer(id)
      host.getNameplates()?.remove(id)
      host.knownRemotePlayers.delete(id)
      host.remoteStates.delete(id)
      host.remoteAppearanceKeys.delete(id)
    },
    onMapUpdated(payload): void {
      if (payload.game !== host.map.data.game || payload.map !== host.map.data.id) return
      void host.resyncMapFromServer()
    },
    onInstancePatch(payload): void {
      if (payload.saveId !== host.saveId) return
      host.onInstancePatch(payload)
    },
    onChat: showChatMessage,
    onSessionReplaced(active): void {
      host.onSessionReplaced(active)
    },
  }, { saveId: host.saveId })

  return { presence }
}
