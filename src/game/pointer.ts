import type { Cell } from './path'

const MOVE_TOLERANCE = 10

export interface PointerOptions {
  canvas: HTMLCanvasElement
  toTile(clientX: number, clientY: number): Cell
  onTap(tile: Cell): void
}

/**
 * Souris et tactile : un clic/tap déclenche l'action du jeu.
 * L'IDE s'ouvre avec F9 : plus de double-clic ni d'appui long.
 */
export class Pointer {
  private down = false
  private moved = false
  private startX = 0
  private startY = 0
  private pointerId: number | null = null

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (this.down) return

    this.down = true
    this.moved = false
    this.startX = event.clientX
    this.startY = event.clientY
    this.pointerId = event.pointerId

    try {
      this.options.canvas.setPointerCapture(event.pointerId)
    } catch {
      // Certains navigateurs refusent la capture ; le pointerup remonte quand même.
    }

    if (event.pointerType !== 'mouse') event.preventDefault()
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (!this.down) return
    if (Math.hypot(event.clientX - this.startX, event.clientY - this.startY) > MOVE_TOLERANCE) {
      this.moved = true
    }
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (!this.down) return
    this.down = false
    if (this.pointerId !== null) {
      try {
        this.options.canvas.releasePointerCapture(this.pointerId)
      } catch {
        // ignore
      }
      this.pointerId = null
    }
    if (this.moved) {
      this.moved = false
      return
    }
    this.options.onTap(this.options.toTile(event.clientX, event.clientY))
  }

  private readonly onPointerCancel = (): void => {
    this.down = false
    this.moved = false
    this.pointerId = null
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
  }

  destroy(): void {
    this.options.canvas.removeEventListener('pointerdown', this.onPointerDown)
    this.options.canvas.removeEventListener('pointermove', this.onPointerMove)
    this.options.canvas.removeEventListener('pointerup', this.onPointerUp)
    this.options.canvas.removeEventListener('pointercancel', this.onPointerCancel)
    this.options.canvas.removeEventListener('contextmenu', this.onContextMenu)
  }
}
