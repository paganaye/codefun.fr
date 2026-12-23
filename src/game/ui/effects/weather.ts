import { VIEW_H, VIEW_W } from '@/AppConsts'

export type WeatherType = 'rain' | 'snow'

interface WeatherParticle {
  x: number
  y: number
  speed: number
  length: number
  size: number
  phase: number
  drift: number
}

interface WeatherState {
  type: WeatherType | null
  intensity: number
  color: string | null
  opacity: number
  from: number
  to: number
  elapsed: number
  duration: number
  particles: WeatherParticle[]
  time: number
}

const EMPTY_WEATHER: WeatherState = {
  type: null,
  intensity: 0.6,
  color: null,
  opacity: 0,
  from: 0,
  to: 0,
  elapsed: 0,
  duration: 0,
  particles: [],
  time: 0,
}

const RAIN_COLOR = '#b8d8ff'
const SNOW_COLOR = '#ffffff'

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function spawnParticles(type: WeatherType, intensity: number): WeatherParticle[] {
  const count = Math.round((type === 'rain' ? 140 : 70) * clamp01(intensity))
  const particles: WeatherParticle[] = []
  for (let index = 0; index < count; index += 1) {
    particles.push({
      x: Math.random() * (VIEW_W + 80) - 40,
      y: Math.random() * VIEW_H,
      speed: type === 'rain' ? 360 + Math.random() * 260 : 28 + Math.random() * 42,
      length: type === 'rain' ? 6 + Math.random() * 9 : 0,
      size: type === 'snow' ? 1 + Math.random() * 1.5 : 1,
      phase: Math.random() * Math.PI * 2,
      drift: type === 'rain' ? -0.18 : 0.06,
    })
  }
  return particles
}

/** Persistent full-screen weather layer controlled by scripts. */
export class WeatherEffect {
  private state: WeatherState = { ...EMPTY_WEATHER }

  get active(): boolean {
    return (
      (this.state.type !== null && this.state.opacity > 0) ||
      this.state.to > 0 ||
      this.state.duration > 0
    )
  }

  play(
    type: WeatherType,
    intensity: number,
    color: string | null,
    duration = 0,
  ): void {
    if (this.state.type !== type) this.state.particles = []
    this.state.type = type
    this.state.intensity = clamp01(intensity)
    this.state.color = color
    if (!this.state.particles.length) {
      this.state.particles = spawnParticles(type, this.state.intensity)
    }
    this.startFade(1, duration)
  }

  stop(duration = 0): void {
    this.startFade(0, duration)
  }

  private startFade(target: number, duration: number): void {
    this.state.from = this.state.opacity
    this.state.to = target
    this.state.elapsed = 0
    this.state.duration = Math.max(0, duration)
    if (this.state.duration <= 0) {
      this.state.opacity = target
      if (target <= 0) this.clear()
    }
  }

  update(dt: number): void {
    if (this.state.duration > 0) {
      this.state.elapsed += dt
      const t = Math.min(1, this.state.elapsed / this.state.duration)
      const eased = t * t * (3 - 2 * t)
      this.state.opacity = this.state.from + (this.state.to - this.state.from) * eased
      if (t >= 1) {
        this.state.opacity = this.state.to
        this.state.duration = 0
        if (this.state.to <= 0) {
          this.clear()
          return
        }
      }
    }
    if (!this.state.type || this.state.opacity <= 0) return
    this.state.time += dt
    for (const particle of this.state.particles) {
      particle.x += particle.drift * particle.speed * dt
      particle.y += particle.speed * dt
      if (this.state.type === 'snow') {
        particle.x += Math.sin(this.state.time * 1.7 + particle.phase) * 12 * dt
      }
      if (particle.y > VIEW_H + 20) {
        particle.y = -20
        particle.x = Math.random() * (VIEW_W + 80) - 40
      }
      if (particle.x < -40) particle.x = VIEW_W + 40
      else if (particle.x > VIEW_W + 40) particle.x = -40
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    const type = this.state.type
    if (!type || this.state.opacity <= 0) return
    const opacity = clamp01(this.state.opacity)
    if (type === 'rain') {
      ctx.globalAlpha = opacity * 0.75
      ctx.strokeStyle = this.state.color ?? RAIN_COLOR
      ctx.lineWidth = 1
      ctx.beginPath()
      for (const particle of this.state.particles) {
        ctx.moveTo(particle.x, particle.y)
        ctx.lineTo(particle.x - particle.length * 0.35, particle.y + particle.length)
      }
      ctx.stroke()
      return
    }
    ctx.globalAlpha = opacity
    ctx.fillStyle = this.state.color ?? SNOW_COLOR
    for (const particle of this.state.particles) {
      ctx.beginPath()
      ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  clear(): void {
    this.state = { ...EMPTY_WEATHER, particles: [] }
  }
}
