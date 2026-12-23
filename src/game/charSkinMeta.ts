import {
  collisionFromJson,
  cornersFromBox,
  type CollisionBox,
} from './codefunPng'
import { authHeaders } from './identity'
import { withGameVersion } from './gameVersion'
import { DEBUG, DEFAULT_CHAR_EXCLUSION_ZONE, DEFAULT_CHAR_TILE_MIDDLE, TILE } from '@/AppConsts'
import type { TileCenter } from './anchor'

/** Métadonnées de placement portées par une couche de peau (00Skin). */
export interface CharSkinMeta {
  /** Zone d'exclusion du personnage dans la frame, repère bas-gauche. */
  exclusionZone?: CollisionBox | null
  /** Image point aligned with the tile centre, in frame pixels from bottom-left. */
  tileCenter?: TileCenter | null
}

export const CHAR_SKIN_META_FORMAT = 'codefun-char-skin@1'

/** Default metadata used when a skin has no sidecar yet. */
export function defaultCharSkinMeta(): CharSkinMeta {
  return {
    exclusionZone: { ...DEFAULT_CHAR_EXCLUSION_ZONE },
    tileCenter: { x: TILE / 2, y: DEFAULT_CHAR_TILE_MIDDLE },
  }
}

function baseName(file: string): string {
  return file.replace(/\.(png|json)$/i, '')
}

/** Fichier JSON de métadonnées rangé à côté de la surcharge de la peau. */
export function charSkinMetaUrl(
  gameId: string,
  setId: string,
  folder: string,
  file: string,
): string {
  const name = encodeURIComponent(`${baseName(file)}.meta.json`)
  return withGameVersion(`/api/chars/${encodeURIComponent(setId)}/${encodeURIComponent(folder)}/${name}?game=${encodeURIComponent(gameId)}`)
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function sanitize(input: unknown): CharSkinMeta {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return defaultCharSkinMeta()
  const raw = input as Record<string, unknown>
  const result: CharSkinMeta = defaultCharSkinMeta()
  if (raw.exclusionZone === null) {
    result.exclusionZone = null
  } else if (raw.exclusionZone !== undefined) {
    const collision = collisionFromJson(raw.exclusionZone)
    result.exclusionZone = collision === false
      ? null
      : Array.isArray(collision)
        ? collision[0] ?? null
        : collision
  }
  if (
    raw.tileCenter &&
    typeof raw.tileCenter === 'object' &&
    !Array.isArray(raw.tileCenter)
  ) {
    const center = raw.tileCenter as Record<string, unknown>
    if (finiteNumber(center.x) && finiteNumber(center.y)) {
      result.tileCenter = { x: center.x, y: center.y }
    }
  }
  return result
}

export async function loadCharSkinMeta(
  gameId: string,
  setId: string,
  folder: string,
  file: string,
): Promise<CharSkinMeta> {
  if (folder !== '00Skin' || !file) return {}
  try {
    if (DEBUG.ASSETS) {
      console.log('[debug][assets] load char skin meta', { gameId, setId, folder, file })
    }
    const response = await fetch(charSkinMetaUrl(gameId, setId, folder, file), {
      cache: 'no-store',
    })
    if (!response.ok) return defaultCharSkinMeta()
    return sanitize(await response.json())
  } catch {
    return defaultCharSkinMeta()
  }
}

export async function saveCharSkinMeta(
  gameId: string,
  setId: string,
  folder: string,
  file: string,
  meta: CharSkinMeta,
): Promise<void> {
  const payload = {
    format: CHAR_SKIN_META_FORMAT,
    exclusionZone: meta.exclusionZone ? cornersFromBox(meta.exclusionZone) : null,
    tileCenter: meta.tileCenter ? { ...meta.tileCenter } : null,
  }
  if (DEBUG.ASSETS) {
    console.log('[debug][assets] save char skin meta', { gameId, setId, folder, file, payload })
  }
  const response = await fetch(charSkinMetaUrl(gameId, setId, folder, file), {
    method: 'PUT',
    headers: authHeaders({ 'content-type': 'application/json' }),
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? 'skin metadata save failed')
  }
}
