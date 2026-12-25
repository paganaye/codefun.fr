import type { Cell } from './path'

const MOVE_TOLERANCE = 10
const WHEEL_LINE_PIXELS = 16
const WHEEL_PAGE_PIXELS = 800

export interface PointerOptions {
  canvas: HTMLCanvasElement
  toTile(clientX: number, clientY: number): Cell
  onTap(tile: Cell): void
  /** Normalized vertical wheel/trackpad delta in pixels; positive zooms in. */
  onWheelZoom?(delta: number): void
  /** Distance ratio between two frames of a two-finger pinch. */
  onPinchZoom?(scale: number): void
}

/**
 * Mouse and touch: a click/tap triggers the game action.
 * The IDE opens with F9: no double-click or long press.
 */
export class Pointer {
  private readonly active = new Map<number, { x: number; y: number }>()
  private tapPointerId: number | null = null
  private tapStartX = 0
  private tapStartY = 0
  private tapMoved = false
  private pinching = false
  private pinchDistance = 0

  private capture(pointerId: number): void {
    try {
      this.options.canvas.setPointerCapture(pointerId)
    } catch {
      // Some browsers refuse capture; pointerup still bubbles.
    }
  }

  private release(pointerId: number): void {
    try {
      this.options.canvas.releasePointerCapture(pointerId)
    } catch {
      // ignore
    }
  }

  private readPinchDistance(): number {
    const points = [...this.active.values()]
    const first = points[0]
    const second = points[1]
    if (!first || !second) return 0
    return Math.hypot(first.x - second.x, first.y - second.y)
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (this.active.has(event.pointerId)) return

    this.active.set(event.pointerId, { x: event.clientX, y: event.clientY })
    this.capture(event.pointerId)

    if (this.active.size === 1) {
      this.tapPointerId = event.pointerId
      this.tapStartX = event.clientX
      this.tapStartY = event.clientY
      this.tapMoved = false
    } else {
      this.tapPointerId = null
      this.tapMoved = true
      if (this.active.size === 2) {
        this.pinching = true
        this.pinchDistance = this.readPinchDistance()
      }
    }

    if (event.pointerType !== 'mouse') event.preventDefault()
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const pointer = this.active.get(event.pointerId)
    if (!pointer) return
    pointer.x = event.clientX
    pointer.y = event.clientY

    if (this.pinching) {
      const distance = this.readPinchDistance()
      if (distance <= 0) return
      if (this.pinchDistance <= 0) {
        this.pinchDistance = distance
        return
      }
      const scale = distance / this.pinchDistance
      this.pinchDistance = distance
      if (scale !== 1) this.options.onPinchZoom?.(scale)
      return
    }

    if (event.pointerId !== this.tapPointerId) return
    if (Math.hypot(event.clientX - this.tapStartX, event.clientY - this.tapStartY) > MOVE_TOLERANCE) {
      this.tapMoved = true
    }
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (!this.active.has(event.pointerId)) return
    this.active.delete(event.pointerId)
    this.release(event.pointerId)

    if (this.pinching) {
      if (this.active.size < 2) {
        this.pinching = false
        this.pinchDistance = 0
      }
      return
    }

    if (event.pointerId === this.tapPointerId) {
      const tap = !this.tapMoved
      this.tapPointerId = null
      if (tap) this.options.onTap(this.options.toTile(event.clientX, event.clientY))
    }
  }

  private readonly onPointerCancel = (event: PointerEvent): void => {
    if (!this.active.has(event.pointerId)) return
    this.active.delete(event.pointerId)
    this.release(event.pointerId)
    if (event.pointerId === this.tapPointerId) this.tapPointerId = null
    if (this.pinching && this.active.size < 2) {
      this.pinching = false
      this.pinchDistance = 0
    }
  }

  private readonly onWheel = (event: WheelEvent): void => {
    if (!this.options.onWheelZoom || event.deltaY === 0) return
    event.preventDefault()
    const unit = event.deltaMode === 1
      ? WHEEL_LINE_PIXELS
      : event.deltaMode === 2
        ? WHEEL_PAGE_PIXELS
        : 1
    // Trackpad pinch arrives as ctrl+wheel and uses the opposite zoom sign.
    const delta = event.ctrlKey ? event.deltaY : -event.deltaY
    this.options.onWheelZoom(delta * unit)
  }

  private readonly onContextMenu = (event: MouseEvent): void => {
    event.preventDefault()
  }

  constructor(private readonly options: PointerOptions) {
    options.canvas.addEventListener('pointerdown', this.onPointerDown)
    options.canvas.addEventListener('pointermove', this.onPointerMove)
    options.canvas.addEventListener('pointerup', this.onPointerUp)
    options.canvas.addEventListener('pointercancel', this.onPointerCancel)
    options.canvas.addEventListener('contextmenu', this.onContextMenu)
    options.canvas.addEventListener('wheel', this.onWheel, { passive: false })
  }

  destroy(): void {
    this.options.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.options.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.options.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.options.canvas.removeEventListener('pointercancel', this.onPointerCancel)
    this.options.canvas.removeEventListener('contextmenu', this.onContextMenu)
    this.options.canvas.removeEventListener('wheel', this.onWheel)
  }
}
