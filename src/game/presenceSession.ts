import {
  connectPresence,
  type ChatMessage,
  type PlayerState,
  type PresenceOptions,
  type RemotePlayer,
  type SavedPosition,
} from './realtime'
import type { InstancePatchPayload } from './instancePatch'

export interface PresenceSessionHandlers {
  onWelcome(
    me: { id: string; name: string; position?: SavedPosition | null },
    players: RemotePlayer[],
    instanceRevision?: number,
  ): void
  onJoin(player: RemotePlayer): void
  onState(player: RemotePlayer): void
  onLeave(id: string): void
  onMapUpdated?(payload: { game: string; map: string; version: number }): void
  onInstancePatch?(payload: InstancePatchPayload): void
  onChat?(message: ChatMessage): void
  onSessionReplaced?(active: { id: string; name?: string }): void
}

/** Présence temps réel d'une fenêtre de jeu. */
export class PresenceSession {
  private readonly presence
  private suspended = false

  constructor(handlers: PresenceSessionHandlers, options: PresenceOptions = {}) {
    this.presence = connectPresence(
      {
        ...handlers,
        onSessionReplaced: (active): void => {
          this.suspended = true
          handlers.onSessionReplaced?.(active)
        },
      },
      options,
    )
  }

  send(state: PlayerState): void {
    if (!this.suspended) this.presence.send(state)
  }

  sendChat(text: string): void {
    this.presence.sendChat(text)
  }

  close(): void {
    this.presence.close()
  }
}
