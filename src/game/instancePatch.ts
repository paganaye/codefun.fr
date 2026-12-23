import type { FlipMode, TileOffset, TileOverride } from './GameMap'
import type { VarRecord, VarValue } from './variables'

export interface InstanceMapSnapshot {
  tiles: Record<string, TileOverride>
  vars: VarRecord
  npcs: Record<string, VarRecord>
}

export interface InstanceMapPatch {
  tiles?: Record<string, TileOverride>
  deleteTiles?: string[]
  vars?: Record<string, VarValue>
  deleteVars?: string[]
  npcs?: Record<string, VarRecord>
  deleteNpcs?: string[]
}

export interface InstanceLibraryPatch {
  vars?: Record<string, VarValue>
  deleteVars?: string[]
}

export interface InstanceReplace {
  gamevars?: VarRecord
  maps?: Record<string, {
    vars: VarRecord
    tiles: Record<string, TileOverride>
    npcs?: Record<string, VarRecord>
  }>
  npcs?: Record<string, VarRecord>
  libraries?: Record<string, VarRecord>
}

/** Server-authoritative mutation batch for the shared instance state. */
export interface InstancePatch {
  maps?: Record<string, InstanceMapPatch>
  gamevars?: Record<string, VarValue>
  deleteGamevars?: string[]
  npcs?: Record<string, VarRecord>
  deleteNpcs?: string[]
  libraries?: Record<string, InstanceLibraryPatch>
  replace?: InstanceReplace
}

export interface InstancePatchPayload {
  saveId: string
  game: string
  revision: number
  batchId: string
  patch: InstancePatch
}

export function cloneInstanceMapSnapshot(source?: {
  tiles?: Record<string, TileOverride>
  vars?: VarRecord
  npcs?: Record<string, VarRecord>
}): InstanceMapSnapshot {
  return {
    tiles: structuredClone(source?.tiles ?? {}),
    vars: structuredClone(source?.vars ?? {}),
    npcs: structuredClone(source?.npcs ?? {}),
  }
}

/** Applies a map patch as the server does, with deletes before writes. */
export function applyInstanceMapPatch(
  target: InstanceMapSnapshot,
  patch: InstanceMapPatch,
): void {
  for (const key of patch.deleteTiles ?? []) delete target.tiles[key]
  for (const [key, value] of Object.entries(patch.tiles ?? {})) {
    target.tiles[key] = structuredClone(value)
  }
  for (const name of patch.deleteVars ?? []) delete target.vars[name]
  for (const [name, value] of Object.entries(patch.vars ?? {})) {
    target.vars[name] = structuredClone(value)
  }
  for (const key of patch.deleteNpcs ?? []) delete target.npcs[key]
  for (const [key, value] of Object.entries(patch.npcs ?? {})) {
    target.npcs[key] = structuredClone(value)
  }
}

export function setTileOverrideValue(
  current: TileOverride | undefined,
  property: 'variant' | 'decor' | 'decorTint' | 'decorFlip' | 'decorOffset' | 'ground' | 'surface',
  value: unknown,
): TileOverride | null {
  const next = { ...(current ?? {}) }
  if (property === 'variant') next.decorVariant = Number(value)
  else if (property === 'decor') next.decor = value === null ? null : String(value)
  else if (property === 'decorTint') next.decorTint = value === null ? null : String(value)
  else if (property === 'decorFlip') next.decorFlip = value === null ? null : value as FlipMode
  else if (property === 'decorOffset') {
    next.decorOffset = value === null ? null : structuredClone(value as TileOffset)
  } else if (property === 'ground') next.ground = value === null ? null : String(value)
  else next.surface = value === null ? null : String(value)
  return Object.keys(next).length > 0 ? next : null
}

export function deleteTileOverrideKeys(
  current: TileOverride | undefined,
  keys: Array<'decor' | 'decorVariant' | 'data'>,
): TileOverride | null {
  const next = { ...(current ?? {}) }
  for (const key of keys) delete next[key]
  return Object.keys(next).length > 0 ? next : null
}

export function setTileOverrideData(
  current: TileOverride | undefined,
  key: string,
  value: unknown,
): TileOverride | null {
  const next = { ...(current ?? {}) }
  if (value === null) {
    if (!next.data || !(key in next.data)) {
      return Object.keys(next).length > 0 ? next : null
    }
    const data = { ...next.data }
    delete data[key]
    if (Object.keys(data).length > 0) next.data = data
    else delete next.data
  } else {
    next.data = { ...(next.data ?? {}), [key]: structuredClone(value) }
  }
  return Object.keys(next).length > 0 ? next : null
}
