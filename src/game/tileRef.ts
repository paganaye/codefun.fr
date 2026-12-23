import { isValidId } from '../../shared/ids.mjs'

/** Référence de tuile sérialisée : `asset` ou `asset@variante`. */
export interface TileAssetRef {
  asset: string
  variant: number
}

export function parseTileRef(value: unknown): TileAssetRef | null {
  if (typeof value !== 'string') return null
  const at = value.lastIndexOf('@')
  if (at < 0) {
    return isValidId(value) ? { asset: value, variant: 0 } : null
  }
  const asset = value.slice(0, at)
  const rawVariant = value.slice(at + 1)
  if (!isValidId(asset) || !/^\d+$/.test(rawVariant)) return null
  const variant = Number(rawVariant)
  if (!Number.isSafeInteger(variant) || variant < 0) return null
  return { asset, variant }
}

export function formatTileRef(asset: string, variant = 0): string {
  return variant > 0 ? `${asset}@${variant}` : asset
}
