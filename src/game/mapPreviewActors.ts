import { PLAYER_SCALEX, PLAYER_SCALEY, TILE } from '@/AppConsts'
import type { GameMap } from './GameMap'
import type { Npc } from './npcs'
import { loadPlayerFrames, type PlayerFrames } from './render/three/characterFrames'
import type { Game3D } from './render/three/game3d'

export interface MapPreviewActorSyncOptions {
  map: GameMap
  gameId: string
  getNpcType: (id: string) => Npc | undefined
}

/** Draws the NPC placements of a map as static actors in a map preview. */
export interface MapPreviewActorSync {
  sync(preview: Game3D, renderedMap: GameMap, requestRender?: () => void): void
}

interface PreviewActor {
  framesKey: string
}

interface TargetActor {
  framesKey: string
  type: Npc
  x: number
  y: number
  floor: number
}

export function createMapPreviewActorSync(
  options: MapPreviewActorSyncOptions,
): MapPreviewActorSync {
  const actors = new Map<string, PreviewActor>()
  const framesByKey = new Map<string, PlayerFrames>()
  const pending = new Set<string>()
  let requestRender: (() => void) | null = null

  function loadFrames(framesKey: string, type: Npc): void {
    if (pending.has(framesKey) || framesByKey.has(framesKey)) return
    pending.add(framesKey)
    void loadPlayerFrames(type.appearance, options.gameId)
      .then((loaded) => {
        framesByKey.set(framesKey, loaded.frames)
        requestRender?.()
      })
      .catch(() => {})
      .finally(() => pending.delete(framesKey))
  }

  function place(preview: Game3D, id: string, target: TargetActor): void {
    const px = (target.x + 0.5) * TILE
    const py = options.map.standY(target.x, target.y, target.floor)
    const dz = options.map.dzAtPoint(px, py, target.floor)
    preview.setRemotePlayer(id, px, py, target.floor, dz, 'down', 1)
  }

  return {
    sync(preview, renderedMap, nextRequestRender) {
      if (renderedMap !== options.map) return
      requestRender = nextRequestRender ?? (() => preview.markDirty())
      const targets = new Map<string, TargetActor>()
      options.map.forEachNpc((x, y, floor, placement) => {
        const kind = placement.char ? 'char' : 'npc'
        const typeId = kind === 'char' ? placement.char : placement.npc
        if (!typeId) return
        const type = options.getNpcType(typeId)
        if (!type || type.kind !== kind) return
        const framesKey = `${type.id}:${JSON.stringify(type.appearance)}`
        const id = `${options.map.data.id}:${floor}:${x},${y}`
        targets.set(id, { framesKey, type, x, y, floor })
      })
      for (const [id, actor] of actors) {
        const target = targets.get(id)
        if (target && target.framesKey === actor.framesKey) continue
        preview.removeRemotePlayer(id)
        actors.delete(id)
      }
      for (const [id, target] of targets) {
        if (actors.get(id)?.framesKey) {
          place(preview, id, target)
          continue
        }
        const frames = framesByKey.get(target.framesKey)
        if (!frames) {
          loadFrames(target.framesKey, target.type)
          continue
        }
        preview.addRemotePlayer(id, frames, PLAYER_SCALEX, PLAYER_SCALEY)
        actors.set(id, { framesKey: target.framesKey })
        place(preview, id, target)
      }
    },
  }
}
