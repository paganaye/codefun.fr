import { FLOOR_HEIGHT } from '@/AppConsts'
import type { MapViewRenderer } from '@/components/MapView.vue'
import type { IdeLayerVisibility } from './ideVisibility'
import type { GameMap } from './GameMap'
import { createGame3D, type Game3D, type Tile3DMap } from './render/three/game3d'

interface TileConsumer {
  setTiles(next: Tile3DMap): void
}

export interface MapPreviewRendererDeps {
  floor: () => number
  wallsVisible: () => boolean
  syncActors?: (preview: Game3D, map: GameMap, requestRender: () => void) => void
  tileConsumers?: Set<TileConsumer>
  renderers?: Set<MapViewRenderer>
}

/** Creates the 3D map preview renderer shared by the game and the IDE. */
export function createMapPreviewRenderer(
  canvas: HTMLCanvasElement,
  previewMap: GameMap,
  previewTiles: Tile3DMap,
  deps: MapPreviewRendererDeps,
): MapViewRenderer {
  const preview = createGame3D(previewMap, previewTiles, canvas, deps.floor)
  preview.setCheckerboardBackground(true)
  preview.setViewport(previewMap.gameW, previewMap.gameH)
  preview.setCenter(previewMap.gameW / 2, previewMap.gameH / 2, deps.floor() * FLOOR_HEIGHT)
  preview.setIdeWallsVisible(deps.wallsVisible())
  let dirty = true
  const previewTilesConsumer: TileConsumer = {
    setTiles(next: Tile3DMap): void {
      preview.setTiles(next)
      dirty = true
    },
  }
  deps.tileConsumers?.add(previewTilesConsumer)
  const renderer: MapViewRenderer = {
    render(): void {
      if (!dirty) return
      dirty = false
      deps.syncActors?.(preview, previewMap, () => {
        dirty = true
      })
      preview.setViewport(previewMap.gameW, previewMap.gameH)
      preview.setCenter(previewMap.gameW / 2, previewMap.gameH / 2, deps.floor() * FLOOR_HEIGHT)
      preview.markDirty()
      preview.render()
    },
    markDirty(): void {
      dirty = true
    },
    setWallsVisible(visible: boolean): void {
      preview.setIdeWallsVisible(visible)
      dirty = true
    },
    setLayersVisible(layers: IdeLayerVisibility): void {
      preview.setIdeLayersVisible(layers)
      dirty = true
    },
    setHiddenPreview(cell: { x: number; y: number; layer: 'decor' | 'wallExt' | 'wallInt' } | null): void {
      preview.setHiddenPreview(cell)
      dirty = true
    },
    setPreviewTile(cell: { x: number; y: number; tileId: string; variant: number; layer: 'ground' | 'surface' } | null): void {
      preview.setPreviewTile(cell)
      dirty = true
    },
    destroy(): void {
      deps.tileConsumers?.delete(previewTilesConsumer)
      deps.renderers?.delete(renderer)
      preview.destroy()
    },
  }
  deps.renderers?.add(renderer)
  return renderer
}
