import { VIEW_H, VIEW_W } from '@/AppConsts'

interface TintState {
  color: string
  opacity: number
  from: number
  to: number
  elapsed: number
  duration: number
}

const EMPTY_TINT: TintState = {
  color: '#000000',
  opacity: 0,
  from: 0,
  to: 0,
  elapsed: 0,
  duration: 0,
}

/** Persistent full-screen color tint controlled by scripts. */
export class TintEffect {
  private state: TintState = { ...EMPTY_TINT }

  get active(): boolean {
    return this.state.opacity > 0 || this.state.to > 0 || this.state.duration > 0
  }

  set(color: string, opacity: number, duration = 0.5): void {
    const target = Math.max(0, Math.min(1, opacity))
    this.start(color, target, duration)
  }

  stop(duration = 0.5): void {
    this.start(this.state.color, 0, duration)
  }

  private start(color: string, target: number, duration: number): void {
    const from = this.state.opacity
    this.state = {
      color,
      opacity: from,
      from,
      to: target,
      elapsed: 0,
      duration: Math.max(0, duration),
    }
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
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    if (this.state.opacity <= 0) return
    ctx.globalAlpha = Math.max(0, Math.min(1, this.state.opacity))
    ctx.fillStyle = this.state.color
    ctx.fillRect(0, 0, VIEW_W, VIEW_H)
  }

  clear(): void {
    this.state = { ...EMPTY_TINT }
  }
}
