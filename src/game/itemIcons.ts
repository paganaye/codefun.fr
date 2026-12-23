import { loadGameAssets } from '@/game/api'
import type { IconAsset } from '@/game/iconRef'
import { loadIconManifestData } from '@/game/pipoya'
import type { GameAsset } from '@/game/GameMap'
import type { ImageColors } from '@/game/imageColors'
import { withGameVersion } from '@/game/gameVersion'

/** Construit la liste d'icônes utilisable par l'éditeur d'items. */
export function buildItemIconAssets(
  gameId: string,
  manifestIcons: Record<string, string>,
  gameAssets: GameAsset[] | null,
  iconColors: Record<string, ImageColors> = {},
): IconAsset[] {
  const gameAssetsById = new Map((gameAssets ?? []).map((asset) => [asset.id, asset]))
  const dedicatedIcons: IconAsset[] = Object.entries(manifestIcons).map(([id, url]) => ({
    id,
    name: id,
    url,
    w: 32,
    h: 32,
    anim: 1,
    variants: 1,
    iconVariants: [0],
    colors: iconColors[id] ?? gameAssetsById.get(id)?.colors,
  }))
  const byId = new Map(dedicatedIcons.map((asset) => [asset.id, asset]))
  for (const asset of gameAssets ?? []) {
    const w = asset.w ?? 32
    const h = asset.h ?? 32
    const variants = Math.max(1, asset.variants ?? 1)
    if (w > 128 || h > 128 || byId.has(asset.id)) continue
    let iconVariants: number[]
    if (asset.role === 'wall') {
      iconVariants = [0]
    } else if (asset.autotile === 'blob47' && variants > 14) {
      iconVariants = [0, 14]
    } else if (asset.autotile || variants >= 12) {
      continue
    } else {
      iconVariants = Array.from({ length: variants }, (_, index) => index)
    }
    byId.set(asset.id, {
      id: asset.id,
      name: asset.name,
      url: withGameVersion(`/api/games/${encodeURIComponent(gameId)}/assets/tiles/${encodeURIComponent(asset.id)}.png`),
      w,
      h,
      anim: Math.max(1, asset.anim ?? 1),
      variants,
      iconVariants,
      colors: asset.colors,
    })
  }
  return [...byId.values()]
}

export async function loadItemIconAssets(gameId: string): Promise<IconAsset[]> {
  const [manifest, gameAssets] = await Promise.all([
    loadIconManifestData(gameId),
    loadGameAssets(gameId),
  ])
  return buildItemIconAssets(gameId, manifest.icons, gameAssets, manifest.colors)
}
