import type { PreviewAsset } from './previewSource'

/** Extracts one variant row from a stacked asset sheet. */
export function extractVariantRow(
  image: CanvasImageSource,
  asset: PreviewAsset,
  variant: number,
): HTMLCanvasElement {
  const anim = Math.max(1, asset.anim)
  const row = document.createElement('canvas')
  row.width = Math.max(1, asset.w * anim)
  row.height = Math.max(1, asset.h)
  const ctx = row.getContext('2d')
  if (ctx) {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(
      image,
      0,
      variant * asset.h,
      row.width,
      asset.h,
      0,
      0,
      row.width,
      asset.h,
    )
  }
  return row
}
