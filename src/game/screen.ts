import { PIXEL_ART, VIEW_H, VIEW_W } from '@/AppConsts'

export interface Viewport {
  width: number
  height: number
}

export interface Screen {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  viewport: Viewport
  onResize(listener: (viewport: Viewport) => void): void
  destroy(): void
}

/**
 * Canvas 2D transparent pour les calques d'édition (sélection, peinture).
 * Il remplit le host et partage le même viewport logique que la scène 3D.
 */
export async function createScreen(host: HTMLElement): Promise<Screen> {
  if (!host || !host.isConnected) throw new Error('Game host missing or unmounted')
  const canvas = document.createElement('canvas')
  canvas.style.position = 'absolute'
  canvas.style.inset = '0'
  canvas.style.width = '100%'
  canvas.style.height = '100%'
  canvas.style.zIndex = '1'
  canvas.style.pointerEvents = 'auto'
  canvas.tabIndex = 0
  canvas.style.outline = 'none'
  canvas.style.touchAction = 'none'
  canvas.style.userSelect = 'none'
  canvas.style.imageRendering = PIXEL_ART ? 'pixelated' : 'auto'
  host.insertBefore(canvas, host.firstChild)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D unavailable')

  const viewport: Viewport = { width: VIEW_W, height: VIEW_H }
  canvas.width = VIEW_W
  canvas.height = VIEW_H
  const listeners: Array<(viewport: Viewport) => void> = []

  const apply = (): void => {
    // Résolution logique fixe : 17 x 13 tuiles = 544 x 416 px.
    if (viewport.width === VIEW_W && viewport.height === VIEW_H) return
    viewport.width = VIEW_W
    viewport.height = VIEW_H
    canvas.width = VIEW_W
    canvas.height = VIEW_H
    for (const listener of listeners) listener(viewport)
  }

  let observer: ResizeObserver | undefined
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(apply)
    observer.observe(host)
  } else {
    window.addEventListener('resize', apply)
  }
  apply()

  return {
    canvas,
    ctx,
    viewport,
    onResize(listener): void {
      listeners.push(listener)
    },
    destroy(): void {
      observer?.disconnect()
      window.removeEventListener('resize', apply)
      canvas.remove()
    },
  }
}
