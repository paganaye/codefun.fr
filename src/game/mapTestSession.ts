import { FLOOR_HEIGHT, TILE } from '@/AppConsts'
import type { CodefunTiles } from './codefunTiles'
import type { GameMap } from './GameMap'
import { createGame3D, type Game3D, type Tile3DMap } from './render/three/game3d'
import { buildTiles3D, disposeTiles3D } from './render/three/tiles3d'

interface MapTestPlayer {
  x: number
  y: number
  floor: number
}

export interface MapTestSessionOptions {
  host: HTMLElement
  map: GameMap
  tiles: CodefunTiles
  start?: { x: number; y: number; floor: number }
  subscribe?: (listener: () => void) => () => void
}

function createMarkerImage(): Promise<HTMLImageElement> {
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 32
  const context = canvas.getContext('2d')
  if (context) {
    context.clearRect(0, 0, 32, 32)
    context.fillStyle = '#08080f'
    context.beginPath()
    context.arc(16, 16, 12, 0, Math.PI * 2)
    context.fill()
    context.fillStyle = '#f5d76e'
    context.beginPath()
    context.arc(16, 16, 9, 0, Math.PI * 2)
    context.fill()
    context.fillStyle = '#fff4bd'
    context.beginPath()
    context.arc(13, 13, 3, 0, Math.PI * 2)
    context.fill()
  }
  const image = new Image()
  image.src = canvas.toDataURL('image/png')
  return image.decode().then(() => image)
}

/** Minimal map walking session: map rendering, collision, camera. No scripts. */
export class MapTestSession {
  private readonly host: HTMLElement
  private readonly map: GameMap
  private readonly player: MapTestPlayer
  private readonly canvas: HTMLCanvasElement
  private readonly preview: Game3D
  private readonly tiles3d: Tile3DMap
  private readonly markerId: string
  private readonly unsubscribe: (() => void) | null
  private frame = 0
  private destroyed = false
  private viewportWidth = 0
  private viewportHeight = 0

  private constructor(
    options: MapTestSessionOptions,
    canvas: HTMLCanvasElement,
    preview: Game3D,
    tiles3d: Tile3DMap,
    markerId: string,
    player: MapTestPlayer,
  ) {
    this.host = options.host
    this.map = options.map
    this.player = player
    this.canvas = canvas
    this.preview = preview
    this.tiles3d = tiles3d
    this.markerId = markerId
    this.unsubscribe = options.subscribe?.(() => this.preview.markDirty()) ?? null
  }

  static async create(options: MapTestSessionOptions): Promise<MapTestSession> {
    const { grounds, decors } = options.map.collectTileIds()
    const needed = [...new Set([...grounds, ...decors])]
    const tiles3d = await buildTiles3D(options.tiles, { tileIds: needed })
    const canvas = document.createElement('canvas')
    canvas.tabIndex = 0
    canvas.style.display = 'block'
    canvas.style.width = '100%'
    canvas.style.height = '100%'
    canvas.style.outline = 'none'
    options.host.appendChild(canvas)
    const spawn = options.start ?? options.map.data.spawn
    const player = { x: spawn.x, y: spawn.y, floor: spawn.floor }
    const preview = createGame3D(options.map, tiles3d, canvas, () => player.floor)
    const image = await createMarkerImage()
    const markerId = preview.addGameEffect({
      image,
      frames: 1,
      frameWidth: 32,
      frameHeight: 32,
      duration: 1_000_000_000,
      loop: true,
      fps: 1,
      x: spawn.x,
      y: spawn.y,
      floor: spawn.floor,
      follow: () => ({ x: player.x, y: player.y, floor: player.floor }),
      scale: 0.5,
    })
    return new MapTestSession(options, canvas, preview, tiles3d, markerId, player)
  }

  start(): void {
    this.canvas.addEventListener('pointerdown', this.onPointerDown)
    window.addEventListener('keydown', this.onKeyDown, true)
    this.canvas.focus({ preventScroll: true })
    this.frame = requestAnimationFrame(this.tick)
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    cancelAnimationFrame(this.frame)
    this.canvas.removeEventListener('pointerdown', this.onPointerDown)
    window.removeEventListener('keydown', this.onKeyDown, true)
    this.unsubscribe?.()
    this.preview.removeGameEffect(this.markerId)
    this.preview.destroy()
    disposeTiles3D(this.tiles3d)
    this.canvas.remove()
  }

  private readonly onPointerDown = (): void => {
    this.canvas.focus({ preventScroll: true })
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (document.activeElement !== this.canvas) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    let dx = 0
    let dy = 0
    if (event.code === 'ArrowLeft' || event.code === 'KeyA') dx = -1
    else if (event.code === 'ArrowRight' || event.code === 'KeyD') dx = 1
    else if (event.code === 'ArrowUp' || event.code === 'KeyW') dy = -1
    else if (event.code === 'ArrowDown' || event.code === 'KeyS') dy = 1
    if (!dx && !dy) return
    event.preventDefault()
    const nextX = this.player.x + dx
    const nextY = this.player.y + dy
    if (!this.map.isWalkableTile(nextX, nextY, this.player.floor)) return
    this.player.x = nextX
    this.player.y = nextY
    this.preview.markDirty()
  }

  private readonly tick = (): void => {
    if (this.destroyed) return
    const width = this.host.clientWidth
    const height = this.host.clientHeight
    if (width > 0 && height > 0 && (width !== this.viewportWidth || height !== this.viewportHeight)) {
      this.viewportWidth = width
      this.viewportHeight = height
      this.preview.resize(width, height)
    }
    const px = (this.player.x + 0.5) * TILE
    const py = this.map.standY(this.player.x, this.player.y, this.player.floor)
    this.preview.setCenter(px, py, this.player.floor * FLOOR_HEIGHT)
    const indoors = this.map.indoorAt(this.player.x, this.player.y, this.player.floor)
    this.preview.setIndoorCut(indoors ? this.player.floor : null, indoors ? this.player.y : null)
    this.preview.render()
    this.frame = requestAnimationFrame(this.tick)
  }
}
