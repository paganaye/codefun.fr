import { VIEW_H, VIEW_W } from '@/AppConsts'
import type { BuiltinEffect, EffectRect } from './types'

const DUST_PUFFS = [
  { dx: -0.34, dy: -0.18, delay: 0, size: 0.19 },
  { dx: 0.28, dy: -0.22, delay: 0.08, size: 0.16 },
  { dx: -0.12, dy: -0.34, delay: 0.16, size: 0.22 },
  { dx: 0.39, dy: -0.12, delay: 0.04, size: 0.13 },
  { dx: -0.42, dy: -0.05, delay: 0.12, size: 0.15 },
  { dx: 0.08, dy: -0.08, delay: 0.2, size: 0.2 },
] as const

function drawDust(
  ctx: CanvasRenderingContext2D,
  t: number,
  rect: EffectRect,
  opacity = 1,
): void {
  const cx = rect.x + rect.w / 2
  const cy = rect.y + rect.h * 0.78
  for (const puff of DUST_PUFFS) {
    const local = Math.max(0, Math.min(1, (t - puff.delay) / (1 - puff.delay)))
    if (local <= 0 || local >= 1) continue
    const alpha = Math.sin(Math.PI * local) * 0.55 * opacity
    const distance = local * 0.42
    const size = rect.w * puff.size * (0.6 + local * 0.8)
    ctx.globalAlpha = alpha
    ctx.fillStyle = '#d8b98a'
    ctx.beginPath()
    ctx.arc(
      cx + rect.w * (puff.dx + (puff.dx >= 0 ? distance : -distance)),
      cy + rect.h * (puff.dy - local * 0.12),
      size,
      0,
      Math.PI * 2,
    )
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

export const dustEffect: BuiltinEffect = {
  id: 'poussiere',
  definition: {
    duration: 0.55,
    render(ctx, t, options) {
      drawDust(
        ctx,
        t,
        { x: VIEW_W / 2 - 24, y: VIEW_H / 2 - 24, w: 48, h: 48 },
        options.opacity ?? 1,
      )
    },
    renderAt(ctx, t, options, rect) {
      drawDust(ctx, t, rect, options.opacity ?? 1)
    },
  },
  summary: { name: 'Dust (JS)' },
}
