import type { FilterOp } from '@/game/imageFilters'

export interface FilterOpOption {
  id: string
  label: string
  iconPaths: string[]
  create: () => FilterOp
}

export const FILTER_OP_OPTIONS: FilterOpOption[] = [
  {
    id: 'adjust',
    label: 'Hue / Saturation / Contrast / Luminance',
    iconPaths: ['M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Z', 'M8 2v12M2 8h12'],
    create: () => ({ type: 'adjust', hue: 0, saturation: 0, contrast: 0, luminance: 0 }),
  },
  {
    id: 'colorize',
    label: 'Colorize',
    iconPaths: ['M8 2s4 4 4 7a4 4 0 0 1-8 0c0-3 4-7 4-7Z'],
    create: () => ({ type: 'colorize', hue: 0, saturation: 60, mix: 100 }),
  },
  {
    id: 'replace_color',
    label: 'Replace color',
    iconPaths: ['M8 2 4 8a4 4 0 1 0 8 0L8 2Z', 'M8 9v3'],
    create: () => ({
      type: 'replace_color',
      mappings: [{ from: '#de6655', to: '#4a65dc' }],
    }),
  },
  {
    id: 'pixelate',
    label: 'Pixelate',
    iconPaths: ['M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z'],
    create: () => ({ type: 'pixelate', size: 2 }),
  },
  {
    id: 'rotate',
    label: 'Rotate / Flip',
    iconPaths: ['M13 8a5 5 0 1 1-1.5-3.5', 'M13 3v3h-3'],
    create: () => ({ type: 'rotate', angle: 90, flip: null }),
  },
  {
    id: 'dither',
    label: 'Dither',
    iconPaths: ['M2 2h4v4H2zM10 2h4v4h-4zM6 6h4v4H6zM2 10h4v4H2zM10 10h4v4h-4z'],
    create: () => ({ type: 'dither', mode: 'bayer2' }),
  },
]

export function filterOpLabel(op: FilterOp): string {
  if (op.type === 'adjust') return 'Hue / Saturation / Contrast / Luminance'
  if (op.type === 'colorize') return 'Colorize'
  if (op.type === 'replace_color') return 'Replace color'
  if (op.type === 'pixelate') return 'Pixelate'
  if (op.type === 'rotate') return 'Rotate / Flip'
  const mode =
    op.mode === 'bayer2'
      ? '2×2'
      : op.mode === 'bayer3'
        ? '3×3'
        : op.mode === 'bayer4'
          ? '4×4'
          : 'nearest'
  return `Dither ${mode}`
}

export function cloneFilterOps(source: FilterOp[]): FilterOp[] {
  return source.map((op) =>
    op.type === 'replace_color'
      ? { ...op, mappings: op.mappings.map((mapping) => ({ ...mapping })) }
      : { ...op },
  )
}
