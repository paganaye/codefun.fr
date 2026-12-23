import type { GameMap } from './GameMap'
import { DEBUG } from '@/AppConsts'

export interface Cell {
  x: number
  y: number
}

const DIRECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
]

function key(x: number, y: number): string {
  return `${x},${y}`
}

/** Coût de passage d'une case pour le pathfinding. Absent = 1. */
export type WalkCostAt = (x: number, y: number, floor: number) => number

function stepCost(
  x: number,
  y: number,
  floor: number,
  costAt?: WalkCostAt,
): number {
  return Math.max(0.01, costAt?.(x, y, floor) ?? 1)
}

interface SkipStep {
  from: Cell
  to: Cell
  outside: boolean
  stepBlocked: boolean
  climbBlocked: boolean
  actorBlocked: boolean
}

function searchPaths(
  map: GameMap,
  start: Cell,
  floor: number,
  extraBlocked: ((x: number, y: number) => boolean) | undefined,
  costAt: WalkCostAt | undefined,
  options: {
    onVisit: (cell: Cell) => boolean | void
    onSkip?: (step: SkipStep) => void
  },
): Map<string, Cell | null> {
  const startKey = key(start.x, start.y)
  const cameFrom = new Map<string, Cell | null>([[startKey, null]])
  const distances = new Map<string, number>([[startKey, 0]])
  const open: Array<{ cell: Cell; cost: number }> = [{ cell: start, cost: 0 }]

  while (open.length) {
    let bestIndex = 0
    for (let index = 1; index < open.length; index++) {
      if (open[index]!.cost < open[bestIndex]!.cost) bestIndex = index
    }
    const current = open.splice(bestIndex, 1)[0]!
    const currentKey = key(current.cell.x, current.cell.y)
    if (distances.get(currentKey) !== current.cost) continue
    if (options.onVisit(current.cell) === false) break
    for (const [dx, dy] of DIRECTIONS) {
      const x = current.cell.x + dx
      const y = current.cell.y + dy
      const nextKey = key(x, y)
      const stepBlocked = map.blockedStep(current.cell, { x, y }, floor, true)
      const climbBlocked = !map.canClimb(current.cell, { x, y }, floor)
      const actorBlocked = extraBlocked?.(x, y) === true
      if (!map.isInside(x, y) || stepBlocked || climbBlocked || actorBlocked) {
        options.onSkip?.({
          from: current.cell,
          to: { x, y },
          outside: !map.isInside(x, y),
          stepBlocked,
          climbBlocked,
          actorBlocked,
        })
        continue
      }
      const nextCost = current.cost + stepCost(x, y, floor, costAt)
      if (nextCost >= (distances.get(nextKey) ?? Number.POSITIVE_INFINITY)) continue
      distances.set(nextKey, nextCost)
      cameFrom.set(nextKey, current.cell)
      open.push({ cell: { x, y }, cost: nextCost })
    }
  }
  return cameFrom
}

/** Plus court chemin pondéré par le coût de passage, case d'arrivée comprise. */
export function findPath(
  map: GameMap,
  start: Cell,
  goal: Cell,
  floor = 0,
  extraBlocked?: (x: number, y: number) => boolean,
  costAt?: WalkCostAt,
): Cell[] | null {
  if (DEBUG.PATHFINDING) {
    console.log('[debug][path] findPath', { start, goal, floor })
  }
  if (
    !map.isInside(goal.x, goal.y) ||
    map.blocked(goal.x, goal.y, floor) ||
    extraBlocked?.(goal.x, goal.y)
  ) {
    if (DEBUG.PATHFINDING) {
      console.log('[debug][path] findPath rejected goal', { goal, floor })
    }
    return null
  }
  if (start.x === goal.x && start.y === goal.y) return []

  const cameFrom = searchPaths(map, start, floor, extraBlocked, costAt, {
    onVisit: (cell) => (cell.x === goal.x && cell.y === goal.y ? false : undefined),
    onSkip: (step) => {
      if (DEBUG.PATHFINDING) console.log('[debug][path] skip', step)
    },
  })
  if (!cameFrom.has(key(goal.x, goal.y))) {
    if (DEBUG.PATHFINDING) {
      console.log('[debug][path] findPath no route', { start, goal })
    }
    return null
  }
  const result = reconstruct(cameFrom, start, goal)
  if (DEBUG.PATHFINDING) {
    console.log('[debug][path] findPath found', result)
  }
  return result
}

/**
 * Chemin vers la case atteignable la plus proche de `goal`.
 * Utilisé quand la destination exacte est bloquée ou dans une zone isolée.
 */
export function findClosestPath(
  map: GameMap,
  start: Cell,
  goal: Cell,
  floor = 0,
  extraBlocked?: (x: number, y: number) => boolean,
  costAt?: WalkCostAt,
): Cell[] | null {
  if (DEBUG.PATHFINDING) {
    console.log('[debug][path] findClosestPath', { start, goal, floor })
  }
  if (!map.isInside(goal.x, goal.y)) return null
  if (start.x === goal.x && start.y === goal.y) return []

  let best = start
  let bestDistance = Math.abs(start.x - goal.x) + Math.abs(start.y - goal.y)
  const cameFrom = searchPaths(map, start, floor, extraBlocked, costAt, {
    onVisit: (cell) => {
      const distance = Math.abs(cell.x - goal.x) + Math.abs(cell.y - goal.y)
      if (distance < bestDistance) {
        best = cell
        bestDistance = distance
      }
    }
  })

  if (best.x === start.x && best.y === start.y) return []
  const result = reconstruct(cameFrom, start, best)
  if (DEBUG.PATHFINDING) {
    console.log('[debug][path] findClosestPath found', result)
  }
  return result
}

/**
 * Chemin vers une case adjacente à `target`, pour parler/ouvrir/creuser.
 * Renvoie [] si le joueur est déjà à côté.
 */
export function findApproachPath(
  map: GameMap,
  start: Cell,
  target: Cell,
  floor = 0,
  extraBlocked?: (x: number, y: number) => boolean,
  costAt?: WalkCostAt,
): Cell[] | null {
  if (!map.isInside(target.x, target.y)) return null

  let best: Cell[] | null = null
  for (const [dx, dy] of DIRECTIONS) {
    const x = target.x + dx
    const y = target.y + dy
    if (!map.isInside(x, y) || map.blocked(x, y, floor)) continue
    const path = findPath(map, start, { x, y }, floor, extraBlocked, costAt)
    if (!path) continue
    if (!best || path.length < best.length) best = path
  }
  return best
}

export function isCardinalNeighbor(a: Cell, b: Cell): boolean {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1
}

function reconstruct(
  cameFrom: Map<string, Cell | null>,
  start: Cell,
  goal: Cell,
): Cell[] {
  const cells: Cell[] = []
  let current = goal
  while (!(current.x === start.x && current.y === start.y)) {
    cells.push(current)
    const parent = cameFrom.get(key(current.x, current.y))
    if (!parent) break
    current = parent
  }
  cells.reverse()
  return cells
}
