import { withGameVersion } from './gameVersion'
import type { ImageColors } from './imageColors'

export type Facing = 'down' | 'up' | 'left' | 'right'

function iconsBase(gameId: string): string {
  return `/api/games/${encodeURIComponent(gameId)}/assets/ui/codefun/icons`
}

/** Icônes dessinées par le moteur, indépendantes du contenu du jeu. */
const ENGINE_ICON_IDS = ['heart', 'mana', 'diamond', 'coin'] as const

export function friendIconUrl(gameId: string, id: string): string {
  return withGameVersion(`${iconsBase(gameId)}/${encodeURIComponent(id)}.png`)
}

/** Icônes minimales dont le HUD et l'inventaire ont besoin. */
export function engineIcons(gameId: string): Record<string, string> {
  return Object.fromEntries(ENGINE_ICON_IDS.map((id) => [id, friendIconUrl(gameId, id)]))
}

export interface IconManifestData {
  icons: Record<string, string>
  colors: Record<string, ImageColors>
}

function parseIconColors(value: unknown): Record<string, ImageColors> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const colors: Record<string, ImageColors> = {}
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const raw = entry as Partial<ImageColors>
    if (typeof raw.background !== 'string' || typeof raw.border !== 'string') continue
    colors[id] = { background: raw.background, border: raw.border }
  }
  return colors
}

/** Icônes et couleurs UI précalculées, pour l'IDE Items. */
export async function loadIconManifestData(gameId: string): Promise<IconManifestData> {
  try {
    const response = await fetch(withGameVersion(`${iconsBase(gameId)}/icons.json`), { cache: 'no-store' })
    if (!response.ok) return { icons: {}, colors: {} }
    const body = (await response.json()) as { icons?: unknown; colors?: unknown }
    if (!Array.isArray(body.icons)) return { icons: {}, colors: {} }
    const icons = Object.fromEntries(
      body.icons
        .filter((id): id is string => typeof id === 'string')
        .map((id) => [id, friendIconUrl(gameId, id)]),
    )
    return { icons, colors: parseIconColors(body.colors) }
  } catch {
    return { icons: {}, colors: {} }
  }
}

/** Liste complète des icônes disponibles, pour le runtime et l'IDE. */
export async function loadIconManifest(gameId: string): Promise<Record<string, string>> {
  return (await loadIconManifestData(gameId)).icons
}
