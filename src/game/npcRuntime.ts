import { DEBUG, DZ_STEP, PLAYER_SPEED, TILE } from '@/AppConsts'
import { defaultCharacterFootprint } from './anchor'
import type { InstanceData } from './api'
import type { GameMap, Rect } from './GameMap'
import { GameData } from './gameData'
import { cloneVarValue, isVarValue, normalizeVarRecord, type VarRecord, type VarValue } from './variables'
import { sourceOccurrenceKey, translateText } from './i18n'
import type { Facing } from './pipoya'
import { findApproachPath, findPath, type Cell } from './path'
import { NpcVisual, type StepAwayAnchor } from './npcVisual'
import type { Npc, NpcKind } from './npcs'
import type { Player } from './player'
import { loadPlayerFrames } from './render/three/player3d'
import type { Game3D } from './render/three/game3d'
import type { RemotePlayer } from './realtime'
import { interpretScript, parseScript, ScriptContextCancelled, type ScriptRuntime, type ScriptStatement, type TileRef } from './scriptLanguage'
import type { Nameplates } from './ui/nameplates'

const FACING_VECTORS: Record<Facing, [number, number]> = {
  up: [0, 1],
  right: [1, 0],
  down: [0, -1],
  left: [-1, 0],
}

export interface NpcRuntimeHost {
  map: GameMap
  gameData: GameData
  game3d: Game3D
  getNameplates: () => Nameplates | null
  getPlayer: () => Player
  visuals: Map<string, NpcVisual>
  getGeneration: () => number
  bumpGeneration: () => number
  getRemoteStates: () => Map<string, RemotePlayer>
  instanceData: InstanceData
  commitNpcVars: (visual: NpcVisual, vars: VarRecord) => Promise<void>
  markPreviewsDirty: () => void
  isPaused: () => boolean
  isIdeOpen: () => boolean
  waitWhileIdeOpen: () => Promise<void>
  breakpointBeforeStep?: (
    statement?: ScriptStatement,
    runtime?: ScriptRuntime,
    depth?: number,
  ) => Promise<void> | undefined
  walkSpeedAt: (x: number, y: number, floor: number) => number
  walkCostAt: (x: number, y: number, floor: number) => number
  clampEntityStat: (value: number) => number
  scriptRuntime: (visual: NpcVisual) => any
  sendPlayerEvent: (type: string, visual: NpcVisual) => unknown
  reportScriptError: (context: string, error: unknown, identity?: string) => void
  getScriptFunctions: () => any
}

export function createNpcRuntime(host: NpcRuntimeHost) {
  const sharedCharVars = new Map<string, VarRecord>()
  const NPC_DESIGN_KEYS = new Set([
    'id',
    'kind',
    'name',
    'language',
    'appearance',
    'private',
    'hostile',
    'action',
    'engage',
    'interact',
    'movement',
  ])

  function npcScriptCode(value: unknown): string {
    if (Array.isArray(value)) {
      return value.filter((line): line is string => typeof line === 'string').join('\n').trim()
    }
    return typeof value === 'string' ? value.trim() : ''
  }

  function npcTypeVars(npc: Npc): VarRecord {
    const result: VarRecord = {}
    for (const [key, value] of Object.entries(npc)) {
      if (NPC_DESIGN_KEYS.has(key) || !isVarValue(value)) continue
      result[key] = cloneVarValue(value)
    }
    return result
  }

  async function loadMapNpcs(): Promise<void> {
    const started = performance.now()
    const generation = host.bumpGeneration()
    cancelNpcMovements()
    for (const visual of host.visuals.values()) host.map.removeOccupant(visual)
    for (const id of host.visuals.keys()) {
      host.game3d.removeRemotePlayer(id)
      host.getNameplates()?.remove(id)
    }
    host.visuals.clear()
    const npcHost = {
      renderPose(npc: NpcVisual) {
        host.game3d.setRemotePlayer(npc.id, npc.x, npc.y, npc.floor, npc.dz, npc.facing, npc.frame)
      },
      syncOccupant(npc: NpcVisual) {
        host.map.syncOccupant(npc)
      },
      dzAt(x: number, y: number, floor: number) {
        return host.map.dzAtPoint(x, y, floor)
      },
      standY(x: number, y: number, floor: number) {
        return host.map.standY(x, y, floor)
      },
      setTilt(npc: NpcVisual, degrees: number) {
        host.game3d.setRemotePlayerTilt(npc.id, degrees)
        host.game3d.setRemotePlayerDead(npc.id, npc.dead)
      },
      saveVars(npc: NpcVisual, vars: VarRecord): Promise<void> {
        return saveNpcVars(npc, vars)
      },
      restartMovement(npc: NpcVisual) {
        void runNpcMovement(npc, host.getGeneration())
      },
    }
    // Le cache de carte ne contient que les types déjà utilisés au chargement.
    // On recharge le catalogue complet pour pouvoir afficher un acteur ajouté
    // ensuite dans l'éditeur.
    let loadedFile = null
    const catalogStart = performance.now()
    try {
      loadedFile = await GameData.loadNpcsFor(host.map.data.game)
    } catch {
      loadedFile = null
    }
    const catalogMs = performance.now() - catalogStart
    if (DEBUG.MAP_LOAD_TIME) {
      console.log('[debug][host.map-load] npc catalog', {
        map: host.map.data.id,
        catalogMs: Math.round(catalogMs),
        totalMs: Math.round(performance.now() - started),
      })
    }
    if (generation !== host.getGeneration()) return
    const file = loadedFile ?? (
      host.gameData.npcs
        ? { format: 'codefun-npcs@3' as const, npcs: host.gameData.npcs }
        : null
    )
    if (!file) return
    host.gameData.npcs = file.npcs
    const mapId = host.map.data.id
    const types = new Map(file.npcs.map((npc) => [npc.id, npc]))
    interface LoadedNpc {
      x: number
      y: number
      floor: number
      visualId: string
      runtimeKey: string
      kind: NpcKind
      type: Npc
      vars: VarRecord
      baseName: string
      explicitName: string
      displayName: string
      interact: string
      movement: string
      hostile: boolean
      pushable: boolean
      action: string
      engage: number
    }
    const loaded: LoadedNpc[] = []
    host.map.forEachNpc((x, y, floor, placement) => {
      if (!host.map.isInside(x, y)) return
      const kind: NpcKind = placement.char ? 'char' : 'npc'
      const typeId = kind === 'char' ? placement.char : placement.npc
      if (!typeId) return
      const type = types.get(typeId)
      if (!type || type.kind !== kind) return
      const runtimeKey = kind === 'char'
        ? type.id
        : (placement.id ?? `npc:${mapId}:${x},${y},${floor}`)
      const typeVars = npcTypeVars(type)
      let vars: VarRecord
      if (kind === 'char') {
        // All placements of a People character share the same game-level vars.
        const existing = sharedCharVars.get(type.id)
        if (existing) {
          vars = existing
        } else {
          if (!host.instanceData.npcs) host.instanceData.npcs = {}
          const saved = normalizeVarRecord(host.instanceData.npcs[type.id])
          vars = cloneVarValue({ ...typeVars, ...saved } as unknown as VarValue) as unknown as VarRecord
          sharedCharVars.set(type.id, vars)
          if (!host.instanceData.npcs[type.id]) {
            host.instanceData.npcs[type.id] = cloneVarValue(vars as unknown as VarValue) as unknown as VarRecord
          }
        }
      } else {
        // Mob instance vars live in the host.map section of the save.
        const placementVars = placement.vars ? { ...placement.vars } : {}
        if (!host.instanceData.maps[mapId]) host.instanceData.maps[mapId] = { vars: {}, tiles: {} }
        const mapRuntime = normalizeVarRecord(host.instanceData.maps[mapId].npcs?.[runtimeKey])
        const merged = {
          ...typeVars,
          ...placementVars,
          ...mapRuntime,
        }
        vars = cloneVarValue(merged as unknown as VarValue) as unknown as VarRecord
        delete vars.hpMax
        delete vars.hp
        for (const stat of ['attack', 'magicAttack', 'defense']) {
          if (typeof vars[stat] === 'number') vars[stat] = host.clampEntityStat(vars[stat] as number)
        }
        if (!host.instanceData.maps[mapId].npcs) host.instanceData.maps[mapId].npcs = {}
        if (!host.instanceData.maps[mapId].npcs![runtimeKey]) {
          host.instanceData.maps[mapId].npcs![runtimeKey] = cloneVarValue(vars as unknown as VarValue) as unknown as VarRecord
        }
      }
      const hostile = placement.hostile === true
      const savedName = kind === 'npc' && typeof vars.name === 'string' ? vars.name.trim() : ''
      const explicitName = kind === 'npc' ? (placement.name?.trim() || savedName) : ''
      const baseName = kind === 'char'
        ? (type.name || type.id)
        : (explicitName || type.name || type.id)
      loaded.push({
        x,
        y,
        floor,
        visualId: `${kind}:${mapId}:${runtimeKey}:${x},${y},${floor}`,
        runtimeKey,
        kind,
        type,
        vars,
        baseName,
        explicitName,
        displayName: baseName,
        interact: npcScriptCode(placement.interact),
        movement: npcScriptCode(placement.movement),
        hostile,
        pushable: placement.pushable === true,
        action: placement.action ?? (hostile ? 'attack' : 'talk'),
        engage: Number.isFinite(placement.engage)
          ? Math.max(0, Math.round(Number(placement.engage)))
          : 0,
      })
    })
    const nameSeen = new Map<string, number>()
    for (const entry of loaded) {
      if (entry.kind === 'char' || entry.explicitName) {
        entry.displayName = entry.baseName
        continue
      }
      const index = (nameSeen.get(entry.baseName) ?? 0) + 1
      nameSeen.set(entry.baseName, index)
      entry.displayName = index === 1 ? entry.baseName : `${entry.baseName}${index}`
    }
    for (const entry of loaded) {
      const { x, y, floor, visualId, runtimeKey, type, vars, displayName } = entry
      const savedDead = vars.dead === true
      const frames = await loadPlayerFrames(type.appearance, host.map.data.game)
      if (generation !== host.getGeneration() || mapId !== host.map.data.id) return
      const px = (x + 0.5) * TILE
      const py = host.map.standY(x, y, floor)
      const dz = host.map.dzAtPoint(px, py, floor)
      host.game3d.addRemotePlayer(visualId, frames.frames, host.getPlayer().scaleX, host.getPlayer().scaleY)
      host.game3d.setRemotePlayer(visualId, px, py, floor, dz, 'down', 1)
      host.game3d.setRemotePlayerDead(visualId, savedDead)
      if (savedDead) host.game3d.setRemotePlayerTilt(visualId, -90)
      host.getNameplates()?.setName(visualId, displayName)
      const downFrame = frames.frames.directions.down[1] ?? frames.frames.directions.down[0]
      const avatarImage = downFrame?.image
      const avatar = avatarImage instanceof HTMLCanvasElement ? avatarImage.toDataURL('image/png') : undefined
      host.visuals.set(visualId, new NpcVisual({
        id: visualId,
        runtimeKey,
        npc: type,
        displayName,
        home: { x, y, floor },
        interact: entry.interact,
        movement: entry.movement,
        hostile: entry.hostile,
        pushable: entry.pushable,
        action: entry.action,
        engage: entry.engage,
        x: px,
        y: py,
        floor,
        dz,
        tilt: savedDead ? -90 : 0,
        dead: savedDead,
        vars,
        frames: frames.frames,
        avatar,
      }, npcHost))
    }
    if (DEBUG.MAP_LOAD_TIME) {
      console.log('[debug][host.map-load] npcs loaded', {
        map: host.map.data.id,
        npcCount: host.visuals.size,
        totalMs: Math.round(performance.now() - started),
      })
    }
    if (DEBUG.NPC) {
      console.log('[debug][npc] loaded', {
        map: host.map.data.id,
        count: host.visuals.size,
      })
    }
    syncAllNpcOccupants()
    host.markPreviewsDirty()
    for (const visual of host.visuals.values()) {
      if (!visual.dead && visual.movement.trim()) void runNpcMovement(visual, generation)
    }
  }

  const NPC_WALK_FRAMES = [0, 1, 2, 1]
  const NPC_FRAME_TIME = 0.13

  function npcCellOf(visual: NpcVisual): Cell {
    return {
      x: Math.floor(visual.x / TILE),
      y: host.map.height - 1 - Math.floor((visual.y - 1) / TILE),
    }
  }

  /** Case de départ du PNJ, exposée comme `origin` dans ses scripts. */
  function npcOriginTile(visual: NpcVisual): TileRef {
    return {
      x: visual.home.x,
      y: visual.home.y,
      floor: visual.home.floor,
      map: host.map.data.id,
    }
  }

  /**
   * Sokoban : pousse le mob présent sur `to` d'une case dans la direction
   * joueur -> mob, si la case suivante est libre.
   */
  function tryPushNpc(from: Cell, to: Cell): boolean {
    const dx = to.x - from.x
    const dy = to.y - from.y
    if (Math.abs(dx) + Math.abs(dy) !== 1) return false
    let target: NpcVisual | undefined
    for (const visual of host.visuals.values()) {
      if (!visual.pushable || visual.dead || visual.floor !== host.getPlayer().floor) continue
      const cell = npcCellOf(visual)
      if (cell.x === to.x && cell.y === to.y) {
        target = visual
        break
      }
    }
    if (!target || target.path || target.stepAway) return false
    const dest = { x: to.x + dx, y: to.y + dy }
    if (!host.map.isInside(dest.x, dest.y)) return false
    if (host.map.blockedStep(to, dest, target.floor) || !host.map.canClimb(to, dest, target.floor)) return false
    if (actorOccupiesCell(dest.x, dest.y, target.floor, target.id)) return false
    target.clearPause()
    void walkNpcDirect(target, dx, dy, host.getGeneration(), {}, target.movementRun).catch(() => {
      // Un reset ou un rechargement de carte peut interrompre la poussée.
    })
    return true
  }

  /** Un cadavre de PNJ occupe encore sa case logique pour le pathfinding. */
  function hasDeadNpcAt(x: number, y: number, floor: number): boolean {
    for (const visual of host.visuals.values()) {
      if (!visual.dead || visual.floor !== floor) continue
      const cell = npcCellOf(visual)
      if (cell.x === x && cell.y === y) return true
    }
    return false
  }

  function npcRectAt(visual: NpcVisual, x: number, y: number): Rect {
    const footprint = visual.frames.footprint ?? defaultCharacterFootprint()
    return {
      x: x - TILE / 2 + footprint.x,
      y: y - footprint.y - footprint.h,
      w: footprint.w,
      h: footprint.h,
    }
  }

  function npcTranslate(visual: NpcVisual, trigger: 'interact' | 'movement') {
    const owner = `${host.map.data.game}/${host.map.data.id}/cell/${visual.home.x},${visual.home.y},${visual.home.floor}/${trigger}`
    return (text: string, key?: string, start?: number): string =>
      translateText(text, key ?? (start === undefined ? undefined : sourceOccurrenceKey(owner, start, text)))
  }

  function npcOverlapsPlayer(visual: NpcVisual): boolean {
    if (visual.floor !== host.getPlayer().floor) return false
    const cell = npcCellOf(visual)
    const playerCell = host.getPlayer().cell
    return cell.x === playerCell.x && cell.y === playerCell.y
  }

  function syncAllNpcOccupants(): void {
    for (const visual of host.visuals.values()) host.map.syncOccupant(visual)
  }

  /** Case occupée par le joueur, un joueur distant ou un autre PNJ. */
  function actorOccupiesCell(
    x: number,
    y: number,
    floor: number,
    ignoredNpcId?: string,
  ): boolean {
    if (host.getPlayer().floor === floor) {
      const cell = host.getPlayer().cell
      if (cell.x === x && cell.y === y) return true
    }
    for (const remote of host.getRemoteStates().values()) {
      if (remote.floor !== floor) continue
      const rx = Math.floor(remote.x / TILE)
      const ry = host.map.height - 1 - Math.floor((remote.y - 1) / TILE)
      if (rx === x && ry === y) return true
    }
    for (const visual of host.visuals.values()) {
      if (visual.id === ignoredNpcId || !visual.blocksMovement) continue
      const cell = npcCellOf(visual)
      if (visual.floor === floor && cell.x === x && cell.y === y) return true
    }
    return false
  }

  /** Case occupée par un acteur autre que le joueur, pour son pathfinding. */
  function playerPathBlocked(x: number, y: number): boolean {
    const cell = host.getPlayer().cell
    if (cell.x === x && cell.y === y) return false
    return actorOccupiesCell(x, y, host.getPlayer().floor)
  }

  function cancelNpcMovements(): void {
    for (const visual of host.visuals.values()) {
      visual.movementRun += 1
      if (visual.path) visual.finishPath(new Error('Movement cancelled'))
      if (visual.stepAway) visual.finishStepAway(new Error('Movement cancelled'))
    }
  }

  /** Direction to face for a delta in host.map-cell coordinates (+y is up). */
  function facingForCellDelta(dx: number, dy: number): Facing | null {
    if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right'
    if (Math.abs(dy) > 0.01) return dy > 0 ? 'up' : 'down'
    return null
  }

  function faceNpcToward(visual: NpcVisual, cell: Cell): void {
    const current = npcCellOf(visual)
    const facing = facingForCellDelta(cell.x - current.x, cell.y - current.y)
    if (facing) visual.setFacing(facing)
  }

  /**
   * Persists runtime vars: game-level for People characters, host.map-level for mob
   * instances. Never written on a host.map cell.
   */
  function saveNpcVars(visual: NpcVisual, vars: VarRecord = visual.vars): Promise<void> {
    return host.commitNpcVars(visual, vars)
  }

  /** Reapplies the shared instance state to the already loaded NPC visuals. */
  function refreshStoredNpcVars(): void {
    for (const visual of host.visuals.values()) {
      if (visual.npc.kind === 'char') {
        const stored = host.instanceData.npcs?.[visual.npc.id]
        if (!stored) continue
        let vars = sharedCharVars.get(visual.npc.id)
        if (!vars) {
          vars = cloneVarValue(stored) as VarRecord
          sharedCharVars.set(visual.npc.id, vars)
        } else {
          for (const key of Object.keys(vars)) delete vars[key]
          Object.assign(vars, cloneVarValue(stored) as VarRecord)
        }
        visual.vars = vars
      } else {
        const stored = host.instanceData.maps[host.map.data.id]?.npcs?.[visual.runtimeKey]
        if (!stored) continue
        visual.vars = cloneVarValue(stored) as VarRecord
      }
      const dead = visual.vars.dead === true
      if (visual.dead !== dead) {
        visual.dead = dead
        visual.tilt = dead ? -90 : 0
        host.game3d.setRemotePlayerDead(visual.id, dead)
        host.game3d.setRemotePlayerTilt(visual.id, visual.tilt)
      }
    }
  }

  function findNpcVisual(nameOrId: string): NpcVisual | undefined {
    const query = nameOrId.trim().toLowerCase()
    if (!query) return undefined
    const visuals = [...host.visuals.values()]
    return (
      visuals.find(
        (visual) =>
          visual.runtimeKey.toLowerCase() === query ||
          visual.id.toLowerCase() === query ||
          visual.displayName.toLowerCase() === query,
      ) ??
      visuals.find(
        (visual) =>
          (visual.runtimeKey.toLowerCase() === query || visual.npc.id.toLowerCase() === query) || visual.npc.name.toLowerCase() === query,
      )
    )
  }

  /** Montre si un PNJ correspond à son nom, son id ou son id runtime. */
  function npcMatchesQuery(visual: NpcVisual, query: string): boolean {
    return (
      visual.runtimeKey.toLowerCase() === query ||
      visual.npc.id.toLowerCase() === query ||
      visual.npc.name.toLowerCase() === query ||
      visual.displayName.toLowerCase() === query
    )
  }

  function waitForNpcResume(
    visual: NpcVisual,
    run: number,
    generation: number,
  ): Promise<void> {
    if (run !== visual.movementRun || generation !== host.getGeneration()) {
      return Promise.reject(new Error('Movement script cancelled'))
    }
    if (visual.movementPause === 0 && !host.isPaused() && !host.isIdeOpen()) return Promise.resolve()
    return new Promise((resolve, reject) => {
      const check = (): void => {
        if (run !== visual.movementRun || generation !== host.getGeneration()) {
          reject(new Error('Movement script cancelled'))
          return
        }
        if (visual.movementPause === 0 && !host.isPaused() && !host.isIdeOpen()) {
          resolve()
          return
        }
        window.setTimeout(check, 50)
      }
      window.setTimeout(check, 50)
    })
  }

  function waitNpc(
    visual: NpcVisual,
    seconds: number,
    run: number,
    generation: number,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      let remaining = Math.max(0, seconds)
      let last = performance.now()
      const check = (): void => {
        if (run !== visual.movementRun || generation !== host.getGeneration()) {
          reject(new Error('Movement script cancelled'))
          return
        }
        const now = performance.now()
        if (visual.movementPause === 0 && !host.isPaused() && !host.isIdeOpen()) {
          remaining -= (now - last) / 1000
        }
        last = now
        if (remaining <= 0) resolve()
        else window.setTimeout(check, 50)
      }
      check()
    })
  }

  function updateNpcMovements(dt: number): void {
    for (const visual of host.visuals.values()) {
      if (visual.dead) {
        visual.frame = 1
        visual.walkTime = 0
        host.game3d.setRemotePlayer(
          visual.id,
          visual.x,
          visual.y,
          visual.floor,
          visual.dz,
          visual.facing,
          1,
        )
        continue
      }
      const back = visual.stepAway
      if (back) {
        if (
          back.generation !== host.getGeneration() ||
          back.run !== visual.movementRun ||
          !host.visuals.has(visual.id)
        ) {
          visual.finishStepAway(new Error('Movement script cancelled'))
          continue
        }
        if (visual.movementPause > 0) {
          visual.frame = 1
          visual.walkTime = 0
          host.game3d.setRemotePlayer(
            visual.id,
            visual.x,
            visual.y,
            visual.floor,
            visual.dz,
            visual.facing,
            1,
          )
          continue
        }
        const dx = back.targetX - visual.x
        const dy = back.targetY - visual.y
        const remaining = Math.hypot(dx, dy)
        if (remaining <= 0.5) {
          visual.x = back.targetX
          visual.y = back.targetY
          visual.dz = host.map.dzAtPoint(visual.x, visual.y, visual.floor)
          visual.finishStepAway()
          continue
        }
        const cell = npcCellOf(visual)
        const speed = host.walkSpeedAt(cell.x, cell.y, visual.floor)
        const step = Math.min(PLAYER_SPEED * speed * dt, remaining)
        const nx = visual.x + (dx / remaining) * step
        const ny = visual.y + (dy / remaining) * step
        const climb = host.map.dzAtPoint(nx, ny, visual.floor) - visual.dz
        const blocked =
          climb > DZ_STEP + 0.01 ||
          host.map.collidesRectFrom(
            npcRectAt(visual, visual.x, visual.y),
            npcRectAt(visual, nx, ny),
            visual.floor,
          )
        if (blocked) {
          visual.finishStepAway()
          continue
        }
        visual.x = step >= remaining ? back.targetX : nx
        visual.y = step >= remaining ? back.targetY : ny
        visual.dz = host.map.dzAtPoint(visual.x, visual.y, visual.floor)
        host.map.syncOccupant(visual)
        if (step >= remaining) {
          visual.finishStepAway()
          continue
        }
        visual.walkTime += dt
        const index = Math.floor(visual.walkTime / NPC_FRAME_TIME) % NPC_WALK_FRAMES.length
        visual.frame = NPC_WALK_FRAMES[index] ?? 1
        host.game3d.setRemotePlayer(
          visual.id,
          visual.x,
          visual.y,
          visual.floor,
          visual.dz,
          visual.facing,
          visual.frame,
        )
        continue
      }
      const state = visual.path
      if (!state) continue
      if (visual.movementPause > 0 || npcOverlapsPlayer(visual)) {
        visual.frame = 1
        visual.walkTime = 0
        host.game3d.setRemotePlayer(
          visual.id,
          visual.x,
          visual.y,
          visual.floor,
          visual.dz,
          visual.facing,
          1,
        )
        continue
      }
      const node = state.path[state.index]
      if (!node) {
        visual.finishPath()
        continue
      }
      const targetX = (node.x + 0.5) * TILE
      const targetY = host.map.standY(node.x, node.y, visual.floor)
      const dx = targetX - visual.x
      const dy = targetY - visual.y
      // Keep facing the next cell even while waiting for it to become free.
      const facing = facingForCellDelta(dx, -dy)
      if (facing) visual.facing = facing
      // Le chemin a été calculé, mais un joueur peut s'être arrêté dessus.
      // Le PNJ attend sans traverser l'acteur.
      if (actorOccupiesCell(node.x, node.y, visual.floor, visual.id)) {
        visual.frame = 1
        visual.walkTime = 0
        host.game3d.setRemotePlayer(
          visual.id,
          visual.x,
          visual.y,
          visual.floor,
          visual.dz,
          visual.facing,
          visual.frame,
        )
        continue
      }
      const speed = host.walkSpeedAt(node.x, node.y, visual.floor)
      const step = PLAYER_SPEED * speed * state.speed * dt
      if (Math.abs(dx) <= step && Math.abs(dy) <= step) {
        visual.x = targetX
        visual.y = targetY
        state.index += 1
      } else {
        visual.x += Math.sign(dx) * Math.min(step, Math.abs(dx))
        visual.y += Math.sign(dy) * Math.min(step, Math.abs(dy))
      }
      host.map.syncOccupant(visual)
      visual.dz = host.map.dzAtPoint(visual.x, visual.y, visual.floor)
      visual.walkTime += dt
      const index = Math.floor(visual.walkTime / NPC_FRAME_TIME) % NPC_WALK_FRAMES.length
      visual.frame = NPC_WALK_FRAMES[index] ?? 1
      host.game3d.setRemotePlayer(
        visual.id,
        visual.x,
        visual.y,
        visual.floor,
        visual.dz,
        visual.facing,
        visual.frame,
      )
      if (state.index >= state.path.length) visual.finishPath()
    }
  }

  function npcFacing(value: string | number | undefined): Facing | undefined {
    if (typeof value === 'number' && Number.isFinite(value)) {
      const index = ((Math.trunc(value) % 4) + 4) % 4
      return (['up', 'right', 'down', 'left'] as const)[index]
    }
    if (value === undefined) return undefined
    const facing = String(value).trim().toLowerCase()
    if (/^-?\d+$/.test(facing)) return npcFacing(Number(facing))
    if (facing === 'n' || facing === 'north' || facing === 'up') return 'up'
    if (facing === 's' || facing === 'south' || facing === 'down') return 'down'
    if (facing === 'e' || facing === 'east' || facing === 'right') return 'right'
    if (facing === 'o' || facing === 'w' || facing === 'west' || facing === 'left') return 'left'
    return undefined
  }

  /** Écarte le PNJ de `distance` pixels depuis le centre de sa case. */
  function stepAwayNpc(
    visual: NpcVisual,
    distance: number,
    generation: number,
    run = visual.movementRun,
  ): Promise<void> {
    if (
      generation !== host.getGeneration() ||
      run !== visual.movementRun ||
      !host.visuals.has(visual.id)
    ) {
      return Promise.reject(new Error('NPC unloaded'))
    }
    const length = Number(distance)
    if (!Number.isFinite(length) || length <= 0) return Promise.resolve()
    if (visual.path || visual.stepAway) visual.cancelCurrentMovement()
    const facing = visual.facing
    const cell = npcCellOf(visual)
    const centerX = (cell.x + 0.5) * TILE
    const centerY = host.map.standY(cell.x, cell.y, visual.floor)
    const previous = visual.stepAwayAnchor
    const sameAnchor =
      previous !== null &&
      previous.mapId === host.map.data.id &&
      previous.floor === visual.floor &&
      previous.facing === facing &&
      Math.abs(previous.lastX - visual.x) <= 0.01 &&
      Math.abs(previous.lastY - visual.y) <= 0.01
    const anchor: StepAwayAnchor = sameAnchor
      ? previous
      : {
        mapId: host.map.data.id,
        floor: visual.floor,
        facing,
        centerX,
        centerY,
        lastX: visual.x,
        lastY: visual.y,
      }
    visual.stepAwayAnchor = anchor
    const [vx, vy] = FACING_VECTORS[facing]
    const targetX = anchor.centerX - vx * length
    const targetY = anchor.centerY - vy * length
    const remaining = (targetX - visual.x) * -vx + (targetY - visual.y) * -vy
    if (remaining <= 0) return Promise.resolve()
    return new Promise((resolve, reject) => {
      visual.stepAway = {
        targetX,
        targetY,
        run,
        generation,
        resolve,
        reject,
      }
    })
  }

  function walkNpcTo(
    visual: NpcVisual,
    x: number,
    y: number,
    generation: number,
    options: { speed?: number; face?: string } = {},
    run = visual.movementRun,
  ): Promise<void> {
    if (
      generation !== host.getGeneration() ||
      run !== visual.movementRun ||
      !host.visuals.has(visual.id)
    ) {
      return Promise.reject(new Error('NPC unloaded'))
    }
    if (visual.path || visual.stepAway) visual.cancelCurrentMovement()
    const goal = { x: Math.round(x), y: Math.round(y) }
    const current = npcCellOf(visual)
    // Déjà sur place : ce n'est pas une erreur, même si un acteur occupe la case.
    if (current.x === goal.x && current.y === goal.y) {
      const facing = npcFacing(options.face)
      if (facing) {
        visual.facing = facing
        visual.lookFacing = facing
        host.game3d.setRemotePlayer(
          visual.id,
          visual.x,
          visual.y,
          visual.floor,
          visual.dz,
          visual.facing,
          visual.frame,
        )
      }
      return Promise.resolve()
    }
    const blocked = (x: number, y: number): boolean =>
      actorOccupiesCell(x, y, visual.floor, visual.id)
    let path = findPath(host.map, current, goal, visual.floor, blocked, host.walkCostAt)
    if (!path) {
      // Destination occupée ou bloquée : on s'approche comme le joueur.
      path = findApproachPath(host.map, current, goal, visual.floor, blocked, host.walkCostAt)
    }
    if (!path) {
      if (host.getPlayer().floor === visual.floor && host.getPlayer().cell.x === goal.x && host.getPlayer().cell.y === goal.y) {
        return Promise.resolve()
      }
      return Promise.reject(new Error(`Unable to move to ${goal.x},${goal.y}`))
    }
    if (!path.length) return Promise.resolve()
    const speed =
      typeof options.speed === 'number' && Number.isFinite(options.speed) && options.speed > 0
        ? options.speed
        : 1
    return new Promise((resolve, reject) => {
      visual.path = { path, index: 0, speed, face: npcFacing(options.face), run, resolve, reject }
    })
  }

  /**
   * `walk(dx, dy)` avance d'une case à la fois, sans pathfinding ni destination.
   * Si la case suivante est occupée par un acteur, le PNJ attend.
   */
  async function walkNpcDirect(
    visual: NpcVisual,
    dx: number,
    dy: number,
    generation: number,
    options: { speed?: number; face?: string } = {},
    run = visual.movementRun,
  ): Promise<void> {
    const checkAlive = (): void => {
      if (
        generation !== host.getGeneration() ||
        run !== visual.movementRun ||
        !host.visuals.has(visual.id)
      ) {
        throw new Error('NPC unloaded')
      }
    }
    checkAlive()
    if (visual.path || visual.stepAway) visual.cancelCurrentMovement()

    const stepX = Math.sign(Math.round(dx))
    const stepY = Math.sign(Math.round(dy))
    const steps = Math.max(Math.abs(Math.round(dx)), Math.abs(Math.round(dy)))
    const speed =
      typeof options.speed === 'number' && Number.isFinite(options.speed) && options.speed > 0
        ? options.speed
        : 1
    const face = npcFacing(options.face)

    for (let step = 0; step < steps; step++) {
      checkAlive()
      const current = npcCellOf(visual)
      const next = { x: current.x + stepX, y: current.y + stepY }
      // On avance ou on attend, sans jamais viser une case plus loin.
      // Même un mur ou le bord de la host.map bloque le script plutôt que d'être
      // ignoré : `walk(0, 50)` ne se termine pas s'il n'y a pas 50 cases.
      while (
        !host.map.isInside(next.x, next.y) ||
        host.map.blocked(next.x, next.y, visual.floor) ||
        actorOccupiesCell(next.x, next.y, visual.floor, visual.id)
      ) {
        checkAlive()
        // Keep facing the next cell while it is blocked.
        const nextFacing = facingForCellDelta(stepX, stepY)
        if (nextFacing && visual.facing !== nextFacing) visual.setFacing(nextFacing)
        await waitNpc(visual, 0.05, run, generation)
      }
      await new Promise<void>((resolve, reject) => {
        visual.path = { path: [next], index: 0, speed, face, run, resolve, reject }
      })
    }
  }

  async function runNpcMovement(visual: NpcVisual, generation: number): Promise<void> {
    if (!visual.movement.trim()) return
    const run = ++visual.movementRun
    visual.movementRunning = true
    if (DEBUG.NPC) {
      console.log('[debug][npc] movement start', {
        id: visual.id,
        name: visual.displayName,
        movement: visual.movement,
        run,
      })
    }
    try {
      const ast = parseScript(visual.movement)
      await interpretScript(ast, {
        ...host.scriptRuntime(visual),
        breakpointKey: `map:${host.map.data.id}:npc:${visual.home.x},${visual.home.y},${visual.home.floor}:spawn`,
        translate: npcTranslate(visual, 'movement'),
        wait: (seconds) => waitNpc(visual, seconds, run, generation),
        send: (type: string) => host.sendPlayerEvent(type, visual),
        walk: (dx, dy, options) => walkNpcDirect(visual, dx, dy, generation, options, run),
        walkTo: (x, y, options) => walkNpcTo(visual, x, y, generation, options, run),
        stepAway: (distance) => stepAwayNpc(visual, distance, generation, run),
        npcPause: () => visual.pause('pnj.pause movement script'),
        npcResume: () => visual.resume('pnj.resume movement script'),
        beforeStep: async (
          statement?: ScriptStatement,
          runtime?: ScriptRuntime,
          depth?: number,
        ) => {
          await waitForNpcResume(visual, run, generation)
          await host.waitWhileIdeOpen()
          await host.breakpointBeforeStep?.(statement, runtime, depth)
        },
        isValid: () =>
          run === visual.movementRun &&
          generation === host.getGeneration() &&
          host.visuals.get(visual.id) === visual,
      }, { functions: host.getScriptFunctions() })
    } catch (error) {
      if (error instanceof ScriptContextCancelled) return
      if (run === visual.movementRun && generation === host.getGeneration()) {
        host.reportScriptError(`NPC movement ${visual.displayName}`, error, visual.movement)
      }
    } finally {
      if (run === visual.movementRun) visual.movementRunning = false
    }
  }

  return {
    loadMapNpcs,
    npcCellOf,
    npcOriginTile,
    tryPushNpc,
    hasDeadNpcAt,
    npcRectAt,
    npcTranslate,
    npcOverlapsPlayer,
    syncAllNpcOccupants,
    actorOccupiesCell,
    playerPathBlocked,
    cancelNpcMovements,
    facingForCellDelta,
    faceNpcToward,
    saveNpcVars,
    refreshStoredNpcVars,
    findNpcVisual,
    npcMatchesQuery,
    waitForNpcResume,
    waitNpc,
    updateNpcMovements,
    npcFacing,
    stepAwayNpc,
    walkNpcTo,
    walkNpcDirect,
    runNpcMovement,
  }
}
