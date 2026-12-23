import type { BuiltinEffect } from './types'

type SetPixelation = (size: number) => void

export function createPixelateEffect(setPixelation: SetPixelation): BuiltinEffect {
  return {
    id: 'pixelate',
    definition: {
      duration: 0.6,
      render: (_ctx, t, options) => {
        const target = Math.max(2, options.pixelSize ?? 16)
        const eased = t * t * (3 - 2 * t)
        setPixelation(1 + (target - 1) * eased)
      },
      finish: (options) => {
        setPixelation(Math.max(2, options.pixelSize ?? 16))
      },
    },
    summary: { name: 'Pixelation (JS)', stoppable: true },
  }
}

export function createDepixelateEffect(setPixelation: SetPixelation): BuiltinEffect {
  return {
    id: 'depixelate',
    definition: {
      duration: 0.6,
      render: (_ctx, t, options) => {
        const start = Math.max(2, options.pixelSize ?? 16)
        const eased = t * t * (3 - 2 * t)
        setPixelation(1 + (start - 1) * (1 - eased))
      },
      finish: () => {
        setPixelation(1)
      },
    },
    summary: { name: 'Depixelation (JS)' },
  }
}
