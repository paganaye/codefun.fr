import type { ItemStack } from './items'
import { STARTING_GOLD, STARTING_ITEMS } from './items'

export interface GameState {
  gold: number
  items: ItemStack[]
  /** Outil équipé depuis l'inventaire (pelle, etc.). */
  activeTool: string | null
}

export function createState(items?: ItemStack[]): GameState {
  return {
    gold: STARTING_GOLD,
    items: (items ?? STARTING_ITEMS).map((item) => ({ ...item })),
    activeTool: null,
  }
}

export function addItem(state: GameState, id: string, qty = 1): void {
  const stack = state.items.find((item) => item.id === id)
  if (stack) stack.qty += qty
  else state.items.push({ id, qty })
}

export function removeItem(state: GameState, id: string, qty = 1): void {
  const stack = state.items.find((item) => item.id === id)
  if (!stack) return
  stack.qty -= qty
  if (stack.qty <= 0) state.items = state.items.filter((item) => item !== stack)
}
