import { VIEW_H, VIEW_W } from '@/AppConsts'
import type { BuiltinEffect } from './types'

function drawExplosion(
  ctx: CanvasRenderingContext2D,
  t: number,
  options: { color?: string; opacity?: number },
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const cx = x + width / 2
  const cy = y + height / 2
  const radius = Math.hypot(width, height) * 0.55 * t
  const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, radius))
  gradient.addColorStop(0, '#ffffff')
  gradient.addColorStop(0.28, options.color ?? '#ffd36b')
  gradient.addColorStop(0.62, '#f06a2a')
  gradient.addColorStop(1, 'rgba(40,8,0,0)')
  ctx.globalAlpha = Math.max(0, 1 - t) * (options.opacity ?? 1)
  ctx.fillStyle = gradient
  ctx.fillRect(x, y, width, height)
}

export const explosionEffect: BuiltinEffect = {
  id: 'explosion',
  definition: {
    duration: 0.8,
    cameraShake: { duration: 0.45, amplitude: Math.PI / 42, frequency: 24 },
    render(ctx, t, options) {
      drawExplosion(ctx, t, options, 0, 0, VIEW_W, VIEW_H)
    },
    renderAt(ctx, t, options, rect) {
      drawExplosion(ctx, t, options, rect.x, rect.y, rect.w, rect.h)
    },
  },
  summary: { name: 'Explosion (JS)' },
}
