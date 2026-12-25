import {
  CAMERA_FOLLOW_SMOOTHING,
  PLAYER_ZOOM_DEFAULT,
  PLAYER_ZOOM_MAX,
  PLAYER_ZOOM_MIN,
  VIEW_H,
  VIEW_W,
} from '@/AppConsts'
import type { GameMap } from './GameMap'

interface ScreenRect {
  x: number
  y: number
  width: number
  height: number
}

export class Camera {
  x = 0
  y = 0
  private baseW = VIEW_W
  private baseH = VIEW_H
  private viewW = VIEW_W / PLAYER_ZOOM_DEFAULT
  private viewH = VIEW_H / PLAYER_ZOOM_DEFAULT
  private zoom = PLAYER_ZOOM_DEFAULT
  /** Screen area that must always be covered by the map. */
  private visibleRect: ScreenRect | null = null
  private targetX: number | null = null
  private targetY: number | null = null
  private targetSmoothing = CAMERA_FOLLOW_SMOOTHING
  private smoothingLocked = false

  constructor(private readonly map: GameMap) {}

  setViewport(width: number, height: number): void {
    this.baseW = width
    this.baseH = height
    this.applyZoom()
  }

  /** World-space size of the visible viewport at the current zoom. */
  get viewWidth(): number {
    return this.viewW
  }

  get viewHeight(): number {
    return this.viewH
  }

  get currentZoom(): number {
    return this.zoom
  }

  setZoom(zoom: number): void {
    const next = Number.isFinite(zoom)
      ? Math.max(PLAYER_ZOOM_MIN, Math.min(PLAYER_ZOOM_MAX, zoom))
      : PLAYER_ZOOM_DEFAULT
    if (next === this.zoom) return
    const centerX = this.x + this.viewW / 2
    const centerY = this.y + this.viewH / 2
    this.zoom = next
    this.applyZoom()
    this.x = centerX - this.viewW / 2
    this.y = centerY - this.viewH / 2
  }

  private applyZoom(): void {
    this.viewW = this.baseW / this.zoom
    this.viewH = this.baseH / this.zoom
  }

  /**
   * Screen rect that must remain fully covered by the map.
   * The camera centers the requested point inside it, then shifts if the
   * map edges prevent it from filling the rect.
   */
  setVisibleRect(rect: ScreenRect | null): void {
    this.visibleRect = rect
  }

  /** Pans the camera while staying within the game bounds. */
  panBy(dx: number, dy: number): void {
    const spareX = this.map.gameW - this.viewW
    const spareY = this.map.gameH - this.viewH
    const clampX = (value: number): number =>
      spareX >= 0 ? Math.min(Math.max(value, 0), spareX) : spareX / 2
    const clampY = (value: number): number =>
      spareY >= 0 ? Math.min(Math.max(value, 0), spareY) : spareY / 2
    this.x = Math.round(clampX(this.x + dx))
    this.y = Math.round(clampY(this.y + dy))
  }

  /** Follows the player with light smoothing to avoid micro-jitter. */
  follow(px: number, py: number): void {
    const target = this.targetFor(px, py - 16)
    this.targetX = target.x
    this.targetY = target.y
    if (!this.smoothingLocked) this.targetSmoothing = CAMERA_FOLLOW_SMOOTHING
  }

  /** Centers the view on a point; `smooth` animates the movement. */
  centerOn(px: number, py: number, smooth = false, smoothing = CAMERA_FOLLOW_SMOOTHING): void {
    const target = this.targetFor(px, py)
    if (smooth) {
      this.targetX = target.x
      this.targetY = target.y
      this.targetSmoothing = smoothing
      this.smoothingLocked = true
      return
    }
    this.targetX = null
    this.targetY = null
    this.x = target.x
    this.y = target.y
  }

  isTransitioning(): boolean {
    return this.targetX !== null && this.targetY !== null
  }

  /** Stops a smoothing transition without changing the current camera position. */
  cancelTransition(): void {
    this.targetX = null
    this.targetY = null
    this.smoothingLocked = false
  }

  /** Advances any transition. Returns true if the camera moved. */
  update(dt: number): boolean {
    if (this.targetX === null || this.targetY === null) return false
    const k = 1 - Math.exp(-this.targetSmoothing * dt)
    this.x += (this.targetX - this.x) * k
    this.y += (this.targetY - this.y) * k
    if (Math.abs(this.targetX - this.x) < 0.6 && Math.abs(this.targetY - this.y) < 0.6) {
      this.x = this.targetX
      this.y = this.targetY
      this.targetX = null
      this.targetY = null
      this.smoothingLocked = false
    }
    return true
  }

  private targetFor(px: number, py: number): { x: number; y: number } {
    const rect = this.visibleRect ?? { x: 0, y: 0, width: this.viewW, height: this.viewH }
    const targetX = px - (rect.x + rect.width / 2)
    const targetY = py - (rect.y + rect.height / 2)

    return {
      x: this.clampToCover(targetX, rect.x, this.map.gameW, rect.width),
      y: this.clampToCover(targetY, rect.y, this.map.gameH, rect.height),
    }
  }

  /** Keeps the map under the visible rect, even if the point cannot be centered. */
  private clampToCover(target: number, rectStart: number, gameSize: number, rectSize: number): number {
    const min = -rectStart
    const max = gameSize - rectStart - rectSize
    if (max < min) return (min + max) / 2
    return Math.min(Math.max(target, min), max)
  }
}
