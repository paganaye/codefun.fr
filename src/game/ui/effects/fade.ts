import { VIEW_H, VIEW_W } from '@/AppConsts'
import type { EffectSummary } from './types'

interface FadeState {
  color: string
  opacity: number
  from: number
  to: number
  elapsed: number
  duration: number
  resolve: (() => void) | null
}

const EMPTY_FADE: FadeState = {
  color: '#000000',
  opacity: 0,
  from: 0,
  to: 0,
  elapsed: 0,
  duration: 0,
  resolve: null,
}

export const fadeSummary: Partial<EffectSummary> = {
  name: 'Fade (JS)',
  duration: 0.5,
  stoppable: true,
}

/** État autonome du fondu ; le gestionnaire d'effets lui délègue update/render. */
export class FadeEffect {
  private state: FadeState = { ...EMPTY_FADE }

  get opacity(): number {
    return this.state.opacity
  }

  /** Fondu vers une couleur opaque ; la promesse finit quand l'écran est plein. */
  fadeOut(duration = 0.5, options: { color?: string } = {}): Promise<void> {
    return this.start(1, duration, options.color ?? '#000000')
  }

  /** Fondu depuis la couleur courante vers le jeu visible. */
  fadeIn(duration = 0.5, options: { color?: string } = {}): Promise<void> {
    return this.start(0, duration, options.color ?? this.state.color)
  }

  private start(to: number, duration: number, color: string): Promise<void> {
    const previous = this.state.resolve
    if (previous) previous()
    const from = this.state.opacity
    if (duration <= 0) {
      this.state = { color, opacity: to, from: to, to, elapsed: 0, duration: 0, resolve: null }
      return Promise.resolve()
    }
    this.state = { color, opacity: from, from, to, elapsed: 0, duration, resolve: null }
    return new Promise((resolve) => {
      this.state.resolve = resolve
    })
  }

  update(dt: number): void {
    if (this.state.duration <= 0) return
    this.state.elapsed += dt
    const t = Math.min(1, this.state.elapsed / this.state.duration)
    const eased = t * t * (3 - 2 * t)
    this.state.opacity = this.state.from + (this.state.to - this.state.from) * eased
    if (t >= 1) {
      this.state.opacity = this.state.to
      this.state.duration = 0
      const resolve = this.state.resolve
      this.state.resolve = null
      resolve?.()
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    if (this.state.opacity <= 0) return
    ctx.globalAlpha = Math.max(0, Math.min(1, this.state.opacity))
    ctx.fillStyle = this.state.color
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  }

  /** Coupe immédiatement le fondu et libère une éventuelle attente. */
  clear(): void {
    const resolve = this.state.resolve
    this.state = { ...EMPTY_FADE }
    resolve?.()
  }
}
