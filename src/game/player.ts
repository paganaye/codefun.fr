import { PLAYER_SCALEX, PLAYER_SCALEY } from '@/AppConsts'
import { defaultCharacterFootprint } from './anchor'
import { DEBUG } from '@/AppConsts'
import {
  DZ_STEP,
  PLAYER_LATERAL_NUDGE,
  PLAYER_SPEED,
  TILE,
  TURN_IN_PLACE_DELAY,
} from '@/AppConsts'
import type { Input } from './input'
import type { Rect, GameMap } from './GameMap'
import type { Cell } from './path'
import type { CollisionBox } from './codefunPng'
import type { Facing } from './pipoya'
import type { VarRecord, VarValue } from './variables'

const WALK_FRAMES = [0, 1, 2, 1]

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export interface PlayerScriptHooks {
  /** Appelé quand le joueur tente d'entrer dans une case occupée. */
  tryPush?(from: Cell, to: Cell): boolean
  onVarChanged?(name: string, value: VarValue): void
  onTeleport?(): void
  onTiltChanged?(degrees: number): void
  onOpacityChanged?(opacity: number): void
  onPausedChanged?(paused: boolean): void
  message?(text: string): Promise<void>
  say?(text: string, options?: { duration?: number }): void
  think?(text: string, options?: { duration?: number }): void
  input?(text: string): Promise<string | null>
  play?(id: string, options?: Record<string, unknown>): void
}

export function facingLetter(facing: Facing): 'n' | 'e' | 's' | 'o' {
  if (facing === 'up') return 'n'
  if (facing === 'right') return 'e'
  if (facing === 'down') return 's'
  return 'o'
}

function normalizeFacing(value: string | number, fallback: Facing): Facing {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const index = ((Math.trunc(value) % 4) + 4) % 4
    return (['up', 'right', 'down', 'left'] as const)[index] ?? fallback
  }
  const facing = String(value).trim().toLowerCase()
  if (/^-?\d+$/.test(facing)) return normalizeFacing(Number(facing), fallback)
  if (facing === 'n' || facing === 'north' || facing === 'up') return 'up'
  if (facing === 's' || facing === 'south' || facing === 'down') return 'down'
  if (facing === 'e' || facing === 'east' || facing === 'right') return 'right'
  if (facing === 'o' || facing === 'w' || facing === 'west' || facing === 'left') return 'left'
  return fallback
}
const FRAME_TIME = 0.13
const IDLE_FRAME = 1

/** Direction cardinale visée par les touches, avec la priorité verticale historique. */
function facingFromInput(dirX: number, dirY: number): Facing | null {
  if (dirY < 0) return 'up'
  if (dirY > 0) return 'down'
  if (dirX < 0) return 'left'
  if (dirX > 0) return 'right'
  return null
}

/**
 * Logique du joueur : position, déplacement, collision, orientation et frame.
 * Aucun rendu ici : le renderer (three.js) lit cet état et place le billboard.
 */
export class Player {
  readonly occupantKind = 'player' as const
  readonly occupantId = 'player'
  readonly blocksMovement = true
  px: number
  py: number
  facing: Facing = 'down'
  frame = IDLE_FRAME
  /** Hauteur des pieds (étage courant). */
  floorLevel: number
  /** Relief local sous les pieds, dans l'étage courant. */
  dz = 0
  /** Échelle d'affichage du personnage : largeur (x) et hauteur (z). */
  readonly scaleX = PLAYER_SCALEX
  readonly scaleY = PLAYER_SCALEY
  /** Multiplicateur courant imposé par le sol sous les pieds. */
  walkSpeed = 0.75
  /** Exclusion dérivée en coordonnées de tile, relative au coin de la case. */
  private exclusionZone: CollisionBox = defaultCharacterFootprint()

  get hitbox(): CollisionBox {
    return this.exclusionZone
  }

  /** Rectangle jeu courant, utilisé par l'index d'occupation des cases. */
  get occupantRect(): Rect {
    return this.hitboxRect(this.px, this.py)
  }

  /** Applique la zone d'exclusion de la peau, ou le fallback moteur. */
  setExclusionZone(zone?: CollisionBox | null): void {
    this.exclusionZone = zone ? { ...zone } : defaultCharacterFootprint()
    this.map.syncOccupant(this)
  }

  private walkTime = 0
  /** Délai restant avant d'autoriser le déplacement après une rotation. */
  private turnTimer = 0
  /** Direction en cours de rotation, pour ne pas relancer le délai à chaque frame. */
  private turnFacing: Facing | null = null
  /** Dernière cible journalisée par `stepToward`, pour ne pas spammer chaque frame. */
  private debugStepTarget: { x: number; y: number } | null = null
  /** Destination de la case voisine, conservée même si la touche est relâchée. */
  private moveTarget: {
    x: number
    y: number
    tileX: number
    tileY: number
    dirX: number
    dirY: number
  } | null = null

  readonly vars: VarRecord
  private tiltDegrees = 0
  private opacityValue = 1
  private pausedState = false

  constructor(
    private readonly map: GameMap,
    vars: VarRecord = {},
    private readonly hooks: PlayerScriptHooks = {},
    initialPosition?: { x: number; y: number; floor: number },
  ) {
    this.vars = vars
    const start = initialPosition ?? {
      x: map.data.spawn.x,
      y: map.data.spawn.y,
      floor: map.spawnFloor,
    }
    this.px = (start.x + 0.5) * TILE
    this.py = map.standY(start.x, start.y, start.floor)
    this.floorLevel = start.floor
    this.followTerrain(map)
  }

  get mapId(): string {
    return this.map.data.id
  }

  get x(): number {
    return this.cell.x
  }

  set x(value: number) {
    if (!Number.isFinite(value)) return
    this.teleport(Math.round(value), this.y, this.map, this.floor)
  }

  get y(): number {
    return this.cell.y
  }

  set y(value: number) {
    if (!Number.isFinite(value)) return
    this.teleport(this.x, Math.round(value), this.map, this.floor)
  }

  get floor(): number {
    return this.floorLevel
  }

  set floor(value: number) {
    if (!Number.isFinite(value)) return
    this.teleport(this.x, this.y, this.map, Math.round(value))
  }

  get face(): 'n' | 'e' | 's' | 'o' {
    return facingLetter(this.facing)
  }

  set face(value: string | number) {
    this.facing = normalizeFacing(value, this.facing)
  }

  get tilt(): number {
    return this.tiltDegrees
  }

  set tilt(value: number) {
    this.tiltDegrees = Number.isFinite(value) ? value : 0
    this.hooks.onTiltChanged?.(this.tiltDegrees)
  }

  get opacity(): number {
    return this.opacityValue
  }

  set opacity(value: number) {
    const opacity = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1
    if (opacity === this.opacityValue) return
    this.opacityValue = opacity
    this.hooks.onOpacityChanged?.(opacity)
  }

  get paused(): boolean {
    return this.pausedState
  }

  set paused(value: boolean) {
    this.pausedState = Boolean(value)
    this.hooks.onPausedChanged?.(this.pausedState)
  }

  get name(): string {
    return String(this.vars.name ?? '')
  }

  set name(value: string) {
    this.setVar('name', String(value).trim().slice(0, 40))
  }

  /** Ancien nom de la variable, conservé pour les sauvegardes existantes. */
  get nom(): string {
    return this.name
  }

  set nom(value: string) {
    this.name = value
  }

  setVar(name: string, value: VarValue): void {
    this.vars[name] = value
    this.hooks.onVarChanged?.(name, value)
  }

  message(text: string): Promise<void> {
    return this.hooks.message?.(text) ?? Promise.resolve()
  }

  say(text: string, options?: { duration?: number }): void {
    this.hooks.say?.(text, options)
  }

  think(text: string, options?: { duration?: number }): void {
    this.hooks.think?.(text, options)
  }

  input(text: string): Promise<string | null> {
    return this.hooks.input?.(text) ?? Promise.resolve(null)
  }

  play(id: string, options?: Record<string, unknown>): void {
    this.hooks.play?.(id, options)
  }

  get cell(): { x: number; y: number } {
    // Le pixel reste top-down pour le rendu ; la case exposée est y-up.
    const row = Math.floor(this.py / TILE - 0.5)
    return { x: Math.floor(this.px / TILE), y: this.map.height - 1 - row }
  }

  teleport(tileX: number, tileY: number, map: GameMap, floor = this.floorLevel): void {
    if (DEBUG.PLAYER_MOVEMENT) {
      const from = this.cell
      console.log('[debug][teleport] player.teleport', {
        map: map.data.id,
        fromX: from.x,
        fromY: from.y,
        fromFloor: this.floorLevel,
        toX: tileX,
        toY: tileY,
        toFloor: floor,
      })
    }
    this.moveTarget = null
    this.debugStepTarget = null
    this.turnTimer = 0
    this.turnFacing = null
    this.floorLevel = floor
    this.px = (tileX + 0.5) * TILE
    this.py = map.standY(tileX, tileY, floor)
    this.followTerrain(map)
    this.hooks.onTeleport?.()
  }

  /** Position exacte en coordonnées de case fractionnaires (1.12, 2.44…). */
  teleportToPoint(tileX: number, tileY: number, map: GameMap, floor = this.floorLevel): void {
    if (DEBUG.PLAYER_MOVEMENT) {
      console.log('[debug][teleport] player.teleportToPoint', {
        map: map.data.id,
        fromPx: round2(this.px),
        fromPy: round2(this.py),
        fromFloor: this.floorLevel,
        toX: tileX,
        toY: tileY,
        toFloor: floor,
      })
    }
    this.moveTarget = null
    this.debugStepTarget = null
    this.turnTimer = 0
    this.turnFacing = null
    this.floorLevel = floor
    this.px = tileX * TILE
    this.py = (map.height - tileY) * TILE
    this.followTerrain(map)
    this.hooks.onTeleport?.()
  }

  update(dt: number, input: Input, map: GameMap): boolean {
    const dirX = (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0)
    const dirY = (input.isDown('down') ? 1 : 0) - (input.isDown('up') ? 1 : 0)
    const held = dirX !== 0 || dirY !== 0
    const requestedFacing = facingFromInput(dirX, dirY)

    if (!held) {
      this.turnTimer = 0
      this.turnFacing = null
    } else if (!this.moveTarget && requestedFacing) {
      // On ne démarre un pas que si le personnage regarde déjà dans la bonne
      // direction, ou si la touche est restée enfoncée après la rotation.
      if (this.turnTimer > 0 && this.turnFacing === requestedFacing) {
        this.turnTimer = Math.max(0, this.turnTimer - dt)
        if (this.turnTimer > 0) {
          this.idle()
          return false
        }
        this.turnFacing = null
      } else if (requestedFacing !== this.facing) {
        this.facing = requestedFacing
        this.turnFacing = requestedFacing
        this.turnTimer = TURN_IN_PLACE_DELAY
        this.idle()
        return false
      } else {
        this.turnTimer = 0
        this.turnFacing = null
      }
    }

    if (held && (!this.moveTarget || this.moveTarget.dirX !== dirX || this.moveTarget.dirY !== dirY)) {
      // Une flèche vise toujours le centre de la case voisine, même si la
      // touche est relâchée avant d'arriver. Si une direction est ajoutée
      // pendant le pas, on garde l'axe déjà engagé et on ajoute uniquement
      // le nouvel axe : up puis left vise ainsi la case nord-ouest, même si
      // les deux touches n'arrivent pas exactement sur la même frame.
      const cell = this.cell
      let tileX = cell.x + dirX
      let tileY = cell.y - dirY
      if (this.moveTarget) {
        tileX = this.moveTarget.tileX
        tileY = this.moveTarget.tileY
        // Axe nouveau : on l'ajoute à la destination du pas en cours.
        // Axe inversé : on repart de la case la plus proche dans l'autre sens.
        if (dirX !== 0 && this.moveTarget.dirX === 0) tileX += dirX
        else if (
          dirX !== 0 &&
          this.moveTarget.dirX !== 0 &&
          Math.sign(dirX) !== Math.sign(this.moveTarget.dirX)
        ) {
          tileX = cell.x + dirX
        }
        if (dirY !== 0 && this.moveTarget.dirY === 0) tileY -= dirY
        else if (
          dirY !== 0 &&
          this.moveTarget.dirY !== 0 &&
          Math.sign(dirY) !== Math.sign(this.moveTarget.dirY)
        ) {
          tileY = cell.y - dirY
        }
      }
      this.moveTarget = {
        x: (tileX + 0.5) * TILE,
        y: map.standY(tileX, tileY, this.floorLevel),
        tileX,
        tileY,
        dirX,
        dirY,
      }
    }

    if (!this.moveTarget) {
      this.idle()
      return false
    }

    const arrived = this.stepToward(this.moveTarget.x, this.moveTarget.y, dt, map)
    // On regarde la direction visée, pas le micro-décalage vertical du terrain.
    // Ce réglage vient après `stepToward`, car `move()` oriente selon le
    // vecteur réel et peut voir un `dy` infime.
    if (this.moveTarget.dirY < 0) this.facing = 'up'
    else if (this.moveTarget.dirY > 0) this.facing = 'down'
    else if (this.moveTarget.dirX < 0) this.facing = 'left'
    else if (this.moveTarget.dirX > 0) this.facing = 'right'
    if (arrived) {
      // `stepToward` renvoie aussi vrai quand le pas est bloqué : on ne
      // signale une arrivée que si le centre de la tile est réellement atteint.
      const reachedCenter =
        Math.abs(this.px - this.moveTarget.x) <= 2.5 &&
        Math.abs(this.py - this.moveTarget.y) <= 2.5
      this.moveTarget = null
      if (!held) this.idle()
      return reachedCenter
    }
    return false
  }

  /** Avance vers un point (utilisé par le clic-to-move). true si arrivé. */
  stepToward(px: number, py: number, dt: number, map: GameMap): boolean {
    const from = this.cell
    const to = map.cellAt(px, py)
    if (
      (to.x !== from.x || to.y !== from.y) &&
      Math.abs(to.x - from.x) + Math.abs(to.y - from.y) === 1
    ) {
      this.hooks.tryPush?.(from, to)
    }
    const dx = px - this.px
    const dy = py - this.py
    if (
      DEBUG.PLAYER_MOVEMENT &&
      (this.debugStepTarget?.x !== px || this.debugStepTarget?.y !== py)
    ) {
      this.debugStepTarget = { x: px, y: py }
      const from = this.cell
      const to = map.cellAt(px, py)
      console.log('[debug][movement] target', {
        fromX: from.x,
        fromY: from.y,
        fromPx: round2(this.px),
        fromPy: round2(this.py),
        toX: to.x,
        toY: to.y,
        toPx: round2(px),
        toPy: round2(py),
        facing: this.facing,
      })
    }
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) {
      if (DEBUG.PLAYER_MOVEMENT) {
        const cell = this.cell
        const target = map.cellAt(px, py)
        console.log('[debug][movement] arrived', {
          x: cell.x,
          y: cell.y,
          px: round2(this.px),
          py: round2(this.py),
          targetX: target.x,
          targetY: target.y,
          targetPx: round2(px),
          targetPy: round2(py),
        })
      }
      this.debugStepTarget = null
      this.px = px
      this.py = py
      this.followTerrain(map)
      this.idle()
      return true
    }

    const beforeX = this.px
    const beforeY = this.py
    this.move(dx, dy, dt, map)
    const movedX = this.px !== beforeX
    const movedY = this.py !== beforeY

    // Une bande de bord est plus fine que la hitbox : quand l'axe principal est
    // bloqué, on dégage l'axe secondaire à pleine vitesse avant de reprendre.
    const dominantX = Math.abs(dx) >= Math.abs(dy)
    if (dominantX ? !movedX : !movedY) {
      const step = PLAYER_SPEED * this.walkSpeed * dt
      if (dominantX) {
        const ny = dy >= 0 ? Math.min(this.py + step, py) : Math.max(this.py - step, py)
        if (ny !== this.py && !this.collides(this.px, ny, map)) {
          this.py = ny
          this.followTerrain(map)
          return false
        }
      } else {
        const nx = dx >= 0 ? Math.min(this.px + step, px) : Math.max(this.px - step, px)
        if (nx !== this.px && !this.collides(nx, this.py, map)) {
          this.px = nx
          this.followTerrain(map)
          return false
        }
      }
      // Rien ne bouge : le pas est terminé (arrêt avant une bande).
      if (DEBUG.PLAYER_MOVEMENT) {
        const cell = this.cell
        const target = map.cellAt(px, py)
        console.log('[debug][movement] step blocked', {
          x: cell.x,
          y: cell.y,
          px: round2(this.px),
          py: round2(this.py),
          targetX: target.x,
          targetY: target.y,
          targetPx: round2(px),
          targetPy: round2(py),
        })
      }
      this.debugStepTarget = null
      this.idle()
      return true
    }
    return false
  }

  /**
   * S'écarte vers un point sans changer de direction. Renvoie `true` quand le
   * point est atteint ou que le mouvement est bloqué.
   */
  stepAwayToward(px: number, py: number, dt: number, map: GameMap): boolean {
    const dx = px - this.px
    const dy = py - this.py
    const remaining = Math.hypot(dx, dy)
    if (remaining <= 0.5) {
      this.px = px
      this.py = py
      this.followTerrain(map)
      this.idle()
      return true
    }
    const step = Math.min(PLAYER_SPEED * this.walkSpeed * dt, remaining)
    const nx = this.px + (dx / remaining) * step
    const ny = this.py + (dy / remaining) * step
    if (this.collides(nx, ny, map)) {
      this.idle()
      return true
    }
    this.px = nx
    this.py = ny
    this.followTerrain(map)
    this.walkTime += dt
    const index = Math.floor(this.walkTime / FRAME_TIME) % WALK_FRAMES.length
    this.frame = WALK_FRAMES[index] ?? IDLE_FRAME
    return step >= remaining
  }

  /**
   * Cherche un petit décalage latéral qui débloque l'axe demandé.
   * Exemple : le coin d'une souche bloque la descente de quelques pixels ;
   * on glisse de 8 px maximum sur le côté au lieu de rester collé.
   */
  private lateralEscape(
    targetY: number | null,
    targetX: number | null,
    map: GameMap,
  ): number {
    for (let distance = 1; distance <= PLAYER_LATERAL_NUDGE; distance++) {
      for (const side of [1, -1]) {
        if (targetY !== null) {
          const x = this.px + side * distance
          if (
            !this.collides(x, this.py, map) &&
            !this.collides(x, targetY, map)
          ) {
            return side * distance
          }
        } else if (targetX !== null) {
          const y = this.py + side * distance
          if (
            !this.collides(this.px, y, map) &&
            !this.collides(targetX, y, map)
          ) {
            return side * distance
          }
        }
      }
    }
    return 0
  }

  private move(dirX: number, dirY: number, dt: number, map: GameMap): void {
    const length = Math.hypot(dirX, dirY)
    if (length === 0) return

    const stepX = (dirX / length) * PLAYER_SPEED * this.walkSpeed * dt
    const stepY = (dirY / length) * PLAYER_SPEED * this.walkSpeed * dt
    const maxNudge = PLAYER_SPEED * this.walkSpeed * dt
    // Un nudge latéral sert à contourner un coin, pas à danser autour d'une
    // cible elle-même bloquée. Si le point visé est déjà en collision, on
    // laisse l'axe principal s'arrêter au lieu de glisser indéfiniment.
    const targetBlocked = this.collides(this.px + dirX, this.py + dirY, map)

    let movedX = false
    let movedY = false

    if (!this.collides(this.px + stepX, this.py, map)) {
      this.px += stepX
      this.followTerrain(map)
      movedX = true
    }
    if (!this.collides(this.px, this.py + stepY, map)) {
      this.py += stepY
      this.followTerrain(map)
      movedY = true
    }

    // Axe bloqué : tente un glissement latéral court, puis réessaie l'axe.
    if (!movedY && stepY !== 0 && !targetBlocked) {
      const escape = this.lateralEscape(this.py + stepY, null, map)
      if (escape !== 0) {
        const nudge = Math.sign(escape) * Math.min(Math.abs(escape), maxNudge)
        if (!this.collides(this.px + nudge, this.py, map)) {
          this.px += nudge
          this.followTerrain(map)
          if (!this.collides(this.px, this.py + stepY, map)) {
            this.py += stepY
            this.followTerrain(map)
            movedY = true
          }
        }
      }
    }
    if (!movedX && stepX !== 0 && !targetBlocked) {
      const escape = this.lateralEscape(null, this.px + stepX, map)
      if (escape !== 0) {
        const nudge = Math.sign(escape) * Math.min(Math.abs(escape), maxNudge)
        if (!this.collides(this.px, this.py + nudge, map)) {
          this.py += nudge
          this.followTerrain(map)
          if (!this.collides(this.px + stepX, this.py, map)) {
            this.px += stepX
            this.followTerrain(map)
            movedX = true
          }
        }
      }
    }

    if (Math.abs(dirY) > Math.abs(dirX)) {
      if (dirY < 0) this.facing = 'up'
      else if (dirY > 0) this.facing = 'down'
    } else if (dirX < 0) {
      this.facing = 'left'
    } else if (dirX > 0) {
      this.facing = 'right'
    }

    this.walkTime += dt
    const index = Math.floor(this.walkTime / FRAME_TIME) % WALK_FRAMES.length
    this.frame = WALK_FRAMES[index] ?? IDLE_FRAME
  }

  private idle(): void {
    this.walkTime = 0
    this.frame = IDLE_FRAME
  }

  /** Recale le relief sous les pieds après un déplacement. */
  followTerrain(map: GameMap): void {
    this.dz = map.dzAtPoint(this.px, this.py, this.floorLevel)
    map.syncOccupant(this)
  }

  private hitboxRect(px: number, py: number): { x: number; y: number; w: number; h: number } {
    const box = this.exclusionZone
    return {
      x: px - TILE / 2 + box.x,
      y: py - box.y - box.h,
      w: box.w,
      h: box.h,
    }
  }

  private collides(px: number, py: number, map: GameMap): boolean {
    const climb = map.dzAtPoint(px, py, this.floorLevel) - this.dz
    if (climb > DZ_STEP + 0.01) return true
    return map.collidesRectFrom(
      this.hitboxRect(this.px, this.py),
      this.hitboxRect(px, py),
      this.floorLevel,
    )
  }
}


/** Enveloppe la même instance Player : les noms inconnus vont dans playervars. */
export function withScriptProxy(player: Player): Player {
  return new Proxy(player, {
    get(target, property, receiver) {
      if (typeof property === 'string' && !(property in target)) {
        return target.vars[property]
      }
      return Reflect.get(target, property, receiver)
    },
    set(target, property, value, receiver) {
      if (typeof property === 'string' && !(property in target)) {
        target.setVar(property, value as VarValue)
        return true
      }
      return Reflect.set(target, property, value, receiver)
    },
  })
}
