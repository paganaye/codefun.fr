import { VIEW_H, VIEW_W } from '@/AppConsts'
import type { BuiltinEffect } from './types'

export const flashEffect: BuiltinEffect = {
  id: 'flash',
  definition: {
    duration: 0.25,
    render(ctx, t, options) {
      const alpha = Math.sin(t * Math.PI) * (options.opacity ?? 1)
      ctx.fillStyle = options.color ?? '#ffffff'
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
      ctx.fillRect(0, 0, VIEW_W, VIEW_H)
    },
  },
  summary: { name: 'Flash (JS)' },
}
