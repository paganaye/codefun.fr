import type { ImageColors } from './imageColors'
import type { FilterOp } from './imageFilters'

/** Référence d'icône sérialisée : `asset` ou `asset@variant`. */
export interface IconRef {
  id: string
  variant: number
}

/** Image source utilisable comme icône. */
export interface IconAsset {
  id: string
  name: string
  url: string
  w: number
  h: number
  anim: number
  variants: number
  /** Variantes réellement proposées comme icônes. */
  iconVariants: number[]
  /** Couleurs UI précalculées pour la vignette. */
  colors?: ImageColors
  /** Image filter operations of the source usage. */
  ops?: FilterOp[]
}

export function parseIconRef(value: string): IconRef {
  const at = value.lastIndexOf('@')
  if (at <= 0) return { id: value, variant: 0 }
  const variant = Number(value.slice(at + 1))
  return {
    id: value.slice(0, at),
    variant: Number.isInteger(variant) && variant >= 0 ? variant : 0,
  }
}

export function formatIconRef(id: string, variant = 0): string {
  return variant > 0 ? `${id}@${variant}` : id
}
