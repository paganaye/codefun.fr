export interface PreviewAsset {
  id: string
  name: string
  url: string
  w: number
  h: number
  anim: number
  variants: number
}

export interface PreviewSourceSelection {
  mode: 'calibration' | 'asset'
  assetId: string
  variant: number
}
