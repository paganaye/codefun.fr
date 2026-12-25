import { loadGameAssets, type GameEffectAsset } from '@/game/api'
import type { IconAsset } from '@/game/iconRef'
import { loadIconManifestData } from '@/game/pipoya'
import type { GameAsset } from '@/game/GameMap'
import type { ImageColors } from '@/game/imageColors'
import { withGameVersion } from '@/game/gameVersion'
import { usageRenderOps } from '@/game/assetUsages'

/** Construit la liste d'icônes utilisable par l'éditeur d'items. */
export function buildItemIconAssets(
  gameId: string,
  manifestIcons: Record<string, string>,
  gameAssets: GameAsset[] | null,
  iconColors: Record<string, ImageColors> = {},
  effects: GameEffectAsset[] = [],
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
    if (w > 128 || h > 128) continue
    const url = withGameVersion(
      `/api/games/${encodeURIComponent(gameId)}/assets/tiles/${encodeURIComponent(asset.id)}.png`,
    )
    const candidates = (asset.usages?.length ?? 0) > 0
      ? (asset.usages ?? [])
          .filter((usage) => usage.item && !byId.has(usage.id))
          .map((usage) => ({
            id: usage.id,
            name: usage.name,
            role: usage.role,
            autotile: usage.autotile,
            ops: usageRenderOps(usage, effects),
          }))
      : byId.has(asset.id)
        ? []
        : [{ id: asset.id, name: asset.name, role: asset.role, autotile: asset.autotile, ops: [] }]
    for (const candidate of candidates) {
      if (byId.has(candidate.id)) continue
      let iconVariants: number[]
      if (candidate.role === 'wall') {
        iconVariants = [0]
      } else if (candidate.autotile === 'blob47' && variants > 14) {
        iconVariants = [0, 14]
      } else if (candidate.autotile || variants >= 12) {
        continue
      } else {
        iconVariants = Array.from({ length: variants }, (_, index) => index)
      }
      byId.set(candidate.id, {
        id: candidate.id,
        name: candidate.name,
        url,
        w,
        h,
        anim: Math.max(1, asset.anim ?? 1),
        variants,
        iconVariants,
        colors: asset.colors,
        ...(candidate.ops?.length ? { ops: candidate.ops } : {}),
      })
    }
  }
  return [...byId.values()]
}

export async function loadItemIconAssets(
  gameId: string,
  effects: GameEffectAsset[] = [],
): Promise<IconAsset[]> {
  const [manifest, gameAssets] = await Promise.all([
    loadIconManifestData(gameId),
    loadGameAssets(gameId),
  ])
  return buildItemIconAssets(gameId, manifest.icons, gameAssets, manifest.colors, effects)
}
