import { defaultCharacterFootprint } from './anchor'
import { DEBUG, TILE } from '@/AppConsts'
import type { Npc } from './npcs'
import type { Cell } from './path'
import type { Facing } from './pipoya'
import type { PlayerFrames } from './render/three/player3d'
import { ScriptContextCancelled } from './scriptLanguage'
import type { VarRecord } from './variables'
import type { Rect } from './GameMap'

export interface NpcPathState {
  path: Cell[]
  index: number
  speed: number
  face?: Facing
  run: number
  resolve: () => void
  reject: (error: Error) => void
}

export interface NpcStepAwayState {
  targetX: number
  targetY: number
  run: number
  generation: number
  resolve: () => void
  reject: (error: Error) => void
}

export interface StepAwayAnchor {
  mapId: string
  floor: number
  facing: Facing
  centerX: number
  centerY: number
  lastX: number
  lastY: number
}

export interface NpcMovementPauseSnapshot {
  x: number
  y: number
  floor: number
  facing: Facing
  lookFacing: Facing
}

export interface NpcMovementPauseOptions {
  savePosition?: boolean
}

export interface NpcVisualHost {
  renderPose(npc: NpcVisual): void
  syncOccupant(npc: NpcVisual): void
  dzAt(x: number, y: number, floor: number): number
  standY(x: number, y: number, floor: number): number
  setTilt(npc: NpcVisual, degrees: number): void
  saveVars(npc: NpcVisual, vars: VarRecord): Promise<void>
  restartMovement(npc: NpcVisual): void
}

export interface NpcVisualInit {
  id: string
  runtimeKey: string
  npc: Npc
  displayName: string
  home: { x: number; y: number; floor: number }
  interact: string
  movement: string
  hostile: boolean
  pushable: boolean
  action: string
  engage: number
  x: number
  y: number
  floor: number
  dz: number
  tilt: number
  dead: boolean
  vars: VarRecord
  frames: PlayerFrames
  avatar?: string
}

export class NpcVisual {
  readonly occupantKind = 'npc' as const
  readonly occupantId: string

  get blocksMovement(): boolean {
    return !this.dead
  }
  /** Identifiant runtime unique du visuel dans la carte. */
  id: string
  /** Clé de stockage runtime : id de fiche pour un char, id local pour un npc. */
  runtimeKey: string
  npc: Npc
  /** Nom unique de cette instance, affiché et exposé comme `pnj.name`. */
  displayName: string
  /** Case de départ dans la map. */
  home: { x: number; y: number; floor: number }
  interact: string
  movement: string
  hostile: boolean
  pushable: boolean
  action: string
  engage: number
  engaged = false
  x: number
  y: number
  floor: number
  dz: number
  tilt: number
  opacity = 1
  dead: boolean
  facing: Facing = 'down'
  vars: VarRecord
  /** Direction de regard persistante, non modifiée par une interaction. */
  lookFacing: Facing = 'down'
  frame = 1
  walkTime = 0
  movementPause: number
  movementPauseStack: Array<NpcMovementPauseSnapshot | null> = []
  movementRun = 0
  movementRunning = false
  /** Numéro de l'interaction en cours, pour invalider les anciens dialogues. */
  interactionRun = 0
  path: NpcPathState | null = null
  stepAway: NpcStepAwayState | null = null
  stepAwayAnchor: StepAwayAnchor | null = null
  frames: PlayerFrames
  avatar?: string

  constructor(
    init: NpcVisualInit,
    private readonly host: NpcVisualHost,
  ) {
    this.id = init.id
    this.occupantId = init.id
    this.runtimeKey = init.runtimeKey
    this.npc = init.npc
    this.displayName = init.displayName
    this.home = init.home
    this.interact = init.interact
    this.movement = init.movement
    this.hostile = init.hostile
    this.pushable = init.pushable
    this.action = init.action
    this.engage = init.engage
    this.x = init.x
    this.y = init.y
    this.floor = init.floor
    this.dz = init.dz
    this.tilt = init.tilt
    this.dead = init.dead
    this.vars = init.vars
    this.frames = init.frames
    this.avatar = init.avatar
    this.movementPause = init.dead ? 1 : 0
  }

  get occupantRect(): Rect {
    const footprint = this.frames.footprint ?? defaultCharacterFootprint()
    return {
      x: this.x - TILE / 2 + footprint.x,
      y: this.y - footprint.y - footprint.h,
      w: footprint.w,
      h: footprint.h,
    }
  }

  finishPath(error?: Error): void {
    const state = this.path
    if (!state) return
    if (DEBUG.NPC) {
      console.log('[debug][npc] path finish', {
        id: this.id,
        x: this.x,
        y: this.y,
        floor: this.floor,
        error: error?.message,
      })
    }
    if (state.face) this.facing = state.face
    // La direction de regard persistante correspond à la pose d'arrivée,
    // pas à la direction temporaire prise pendant le trajet.
    this.lookFacing = this.facing
    this.path = null
    this.frame = 1
    this.walkTime = 0
    this.host.renderPose(this)
    this.host.syncOccupant(this)
    if (error) state.reject(error)
    else state.resolve()
  }

  finishStepAway(error?: Error): void {
    const state = this.stepAway
    if (!state) return
    this.stepAway = null
    this.frame = 1
    this.walkTime = 0
    this.host.renderPose(this)
    this.host.syncOccupant(this)
    if (!error && this.stepAwayAnchor) {
      this.stepAwayAnchor.lastX = this.x
      this.stepAwayAnchor.lastY = this.y
    }
    if (error) state.reject(error)
    else state.resolve()
  }

  cancelCurrentMovement(): void {
    if (this.path) this.finishPath(new ScriptContextCancelled())
    if (this.stepAway) this.finishStepAway(new ScriptContextCancelled())
  }

  cancelMovementScript(): void {
    if (!this.movementRunning && !this.path && !this.stepAway) return
    this.movementRunning = false
    this.movementRun += 1
    if (this.path) this.finishPath(new ScriptContextCancelled())
    if (this.stepAway) this.finishStepAway(new ScriptContextCancelled())
    this.clearPause()
  }

  setFacing(facing: Facing): void {
    this.facing = facing
    this.frame = 1
    this.walkTime = 0
    this.host.renderPose(this)
  }

  async resetToHome(restartMovement = true): Promise<void> {
    this.movementRun += 1
    if (this.path) this.finishPath(new Error('NPC repositioned'))
    if (this.stepAway) this.finishStepAway(new Error('NPC repositioned'))
    this.clearPause()
    const wasDead = this.dead || this.vars.dead === true
    const nextVars: VarRecord = { ...this.vars, dead: false }
    if (wasDead) {
      delete nextVars.hp
    }
    await this.host.saveVars(this, nextVars)
    const home = this.home
    this.floor = home.floor
    this.x = (home.x + 0.5) * TILE
    this.y = this.host.standY(home.x, home.y, home.floor)
    this.dz = this.host.dzAt(this.x, this.y, this.floor)
    this.facing = 'down'
    this.lookFacing = 'down'
    this.dead = false
    this.tilt = 0
    this.host.setTilt(this, 0)
    this.frame = 1
    this.walkTime = 0
    this.host.renderPose(this)
    this.host.syncOccupant(this)
    if (restartMovement) this.host.restartMovement(this)
  }

  async reboot(): Promise<void> {
    this.interactionRun += 1
    await this.resetToHome()
  }

  pause(source = '', options: NpcMovementPauseOptions = {}): void {
    const snapshot = options.savePosition
      ? {
          x: this.x,
          y: this.y,
          floor: this.floor,
          facing: this.facing,
          lookFacing: this.lookFacing,
        }
      : null
    this.movementPauseStack.push(snapshot)
    this.movementPause += 1
    if (DEBUG.LOG_NPC_PAUSE_RESUME) {
      console.log('[debug][npc-pause] pause', {
        id: this.runtimeKey,
        source,
        saved: snapshot !== null,
        x: this.x,
        y: this.y,
        floor: this.floor,
        pause: this.movementPause,
        stack: this.movementPauseStack.length,
      })
    }
    this.frame = 1
    this.walkTime = 0
    this.host.renderPose(this)
  }

  resume(source = ''): void {
    if (this.movementPause <= 0) {
      if (DEBUG.LOG_NPC_PAUSE_RESUME) {
        console.log('[debug][npc-pause] resume ignored', {
          id: this.runtimeKey,
          source,
          pause: this.movementPause,
          stack: this.movementPauseStack.length,
        })
      }
      return
    }
    const from = { x: this.x, y: this.y, floor: this.floor }
    this.movementPause -= 1
    const snapshot = this.movementPauseStack.pop()
    if (DEBUG.LOG_NPC_PAUSE_RESUME) {
      console.log('[debug][npc-pause] resume', {
        id: this.runtimeKey,
        source,
        from,
        restore: snapshot
          ? { x: snapshot.x, y: snapshot.y, floor: snapshot.floor }
          : null,
        dead: this.dead,
        pause: this.movementPause,
        stack: this.movementPauseStack.length,
      })
    }
    if (!snapshot || this.dead) return
    this.x = snapshot.x
    this.y = snapshot.y
    this.floor = snapshot.floor
    this.dz = this.host.dzAt(this.x, this.y, this.floor)
    this.facing = snapshot.facing
    this.lookFacing = snapshot.lookFacing
    this.frame = 1
    this.walkTime = 0
    this.host.renderPose(this)
    this.host.syncOccupant(this)
  }

  clearPause(): void {
    this.movementPause = 0
    this.movementPauseStack.length = 0
  }
}
