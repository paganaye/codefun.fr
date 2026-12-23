import { VIEW_H, VIEW_W } from '@/AppConsts'
import type { BuiltinEffect, EffectRect } from './types'

function drawSelection(
  ctx: CanvasRenderingContext2D,
  t: number,
  rect: EffectRect,
): void {
  const fade = Math.sin(Math.min(1, t) * Math.PI)
  const pulse = 0.65 + 0.35 * Math.sin(t * Math.PI * 4)
  // `rect` est ancré en bas-centre par le projecteur (comme les sprites
  // d'effet). Pour un curseur de case, on veut le centre de la case, pas son
  // coin supérieur.
  const size = Math.min(rect.w, rect.h) * 0.78
  const left = rect.x + rect.w / 2 - size / 2
  const top = rect.y + rect.h - size / 2
  const right = left + size
  const bottom = top + size
  const corner = size * 0.28

  ctx.globalAlpha = fade * pulse
  ctx.fillStyle = 'rgba(245,215,110,.12)'
  ctx.fillRect(left, top, right - left, bottom - top)

  ctx.lineWidth = Math.max(2, rect.w * 0.055)
  ctx.strokeStyle = '#f5d76e'
  ctx.beginPath()
  ctx.moveTo(left, top + corner)
  ctx.lineTo(left, top)
  ctx.lineTo(left + corner, top)
  ctx.moveTo(right - corner, top)
  ctx.lineTo(right, top)
  ctx.lineTo(right, top + corner)
  ctx.moveTo(right, bottom - corner)
  ctx.lineTo(right, bottom)
  ctx.lineTo(right - corner, bottom)
  ctx.moveTo(left + corner, bottom)
  ctx.lineTo(left, bottom)
  ctx.lineTo(left, bottom - corner)
  ctx.stroke()

  ctx.globalAlpha = 1
}

export const selectionEffect: BuiltinEffect = {
  id: 'selection',
  definition: {
    duration: 2.0,
    render(ctx, t) {
      drawSelection(ctx, t, {
        x: VIEW_W / 2 - 24,
        y: VIEW_H / 2 - 24,
        w: 48,
        h: 48,
      })
    },
    renderAt(ctx, t, _options, rect) {
      drawSelection(ctx, t, rect)
    },
  },
  summary: { name: 'Tile selection (JS)' },
}
