<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { FLOOR_HEIGHT, TILE, WALL_WIDTH } from '@/AppConsts'
import type { IdeLayerVisibility } from '@/game/ideVisibility'
import type { MapData } from '@/game/GameMap'
import type { GameData } from '@/game/gameData'
import ToolbarOverflow from '@/components/ToolbarOverflow'
import { vPopupAnchor } from '@/composables/popupAnchor'

export interface MapGhostTile {
  url: string
  w: number
  h: number
  anim: number
  variants: number
  variant: number
  anchorX: number
  anchorY: number
  /** Extra vertical offset in map pixels (for back walls). */
  offsetY: number
  /** Resolve an autotile variant from the hovered cell. */
  variantAt?: (cell: { x: number; y: number }) => number
  /** Resolve the side wall to place from the pointer position inside the cell. */
  sideAt?: (fx: number, fy: number) => 'int' | 'e' | 'w'
  /** Existing layer hidden under the pointer while previewing a replacement. */
  hideLayer?: 'decor' | 'wallExt' | 'wallInt'
  /** Tile id for scene-rendered floor/surface ghosts. */
  tileId?: string
  /** Render the ghost at its real 3D layer instead of over the canvas. */
  sceneLayer?: 'ground' | 'surface'
}

export interface MapGhostActor {
  url: string
  w: number
  h: number
  anchorX: number
  anchorY: number
}

export interface MapViewRenderer {
  render(): void
  markDirty(): void
  setWallsVisible(visible: boolean): void
  setLayersVisible(layers: IdeLayerVisibility): void
  setHiddenPreview(cell: { x: number; y: number; layer: 'decor' | 'wallExt' | 'wallInt' } | null): void
  setPreviewTile(cell: { x: number; y: number; tileId: string; variant: number; layer: 'ground' | 'surface' } | null): void
  destroy(): void
}

const props = defineProps<{
  gameData?: GameData | null
  createRenderer: (
    canvas: HTMLCanvasElement,
    mapData: MapData,
  ) => MapViewRenderer | null | Promise<MapViewRenderer | null>
  maps: Array<{ id: string; name: string }>
  map: string
  floor: number
  floors: Array<{ value: number; label: string }>
  /** Map zoom factor (1 = native pixel size). */
  zoom?: number
  tilesWidth: number
  tilesHeight: number
  selected?: { x: number; y: number } | null
  /** Entry tile (map spawn) to highlight on its floor. */
  spawn?: { x: number; y: number; floor: number } | null
  previewCells?: Array<{ x: number; y: number }>
  previewErase?: boolean
  ghostCells?: Array<{ x: number; y: number }>
  /** Selected tile image drawn translucently under the pointer. */
  ghostTile?: MapGhostTile | null
  /** Selected actor preview drawn translucently under the pointer. */
  ghostActor?: MapGhostActor | null
  scriptCells?: Array<{ x: number; y: number }>
  showTileMenu?: boolean
  showToolbar?: boolean
  layers?: IdeLayerVisibility
  /** Render inside a panel instead of the fixed map area behind the IDE. */
  embedded?: boolean
  /** Replace "Modify tile..." with the tile info action. */
  tileInfoMenu?: boolean
  /** Incremented when the displayed map document changes. */
  mapRevision?: number
  /** Hide the map selector when the panel is bound to a specific map. */
  showMapSelector?: boolean
}>()

const emit = defineEmits<{
  tileAction: [action: 'interact' | 'walk' | 'edit']
  mapChange: [id: string]
  floorChange: [floor: number]
  hoverCell: [cell: { x: number; y: number } | null]
}>()

const scroller = ref<HTMLDivElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const viewRoot = ref<HTMLDivElement | null>(null)
let renderer: MapViewRenderer | null = null
let frame = 0
let viewportObserver: ResizeObserver | undefined
let disposed = false

const viewLayers = reactive<IdeLayerVisibility>({
  roofs: true,
  walls: true,
  decorations: true,
  floors: true,
  actors: true,
})
const viewOpen = ref(false)
const hoverCell = ref<{ x: number; y: number } | null>(null)
const hoverPoint = ref<{ fx: number; fy: number } | null>(null)
let lastHiddenPreviewKey = ''
let lastPreviewTileKey = ''
const effectiveLayers = computed(() => props.layers ?? viewLayers)
const allLayersVisible = computed(
  () =>
    effectiveLayers.value.roofs &&
    effectiveLayers.value.walls &&
    effectiveLayers.value.decorations &&
    effectiveLayers.value.floors,
)
const groundLayerVisible = computed(
  () => effectiveLayers.value.ground ?? effectiveLayers.value.floors,
)

const scrollLeft = ref(0)
const scrollTop = ref(0)
const viewportWidth = ref(0)

const TILE_MENU_WIDTH = 140
const TILE_MENU_HEIGHT = 96

function syncViewport(): void {
  const element = scroller.value
  if (!element) return
  scrollLeft.value = element.scrollLeft
  scrollTop.value = element.scrollTop
  viewportWidth.value = element.clientWidth
}

const tileMenuStyle = computed(() => {
  const cell = props.selected
  if (!cell) return null
  const cellLeft = cell.x * TILE
  const cellTop = (props.tilesHeight - 1 - cell.y) * TILE
  const minLeft = scrollLeft.value + 4
  const maxLeft = Math.max(
    minLeft,
    scrollLeft.value + viewportWidth.value - TILE_MENU_WIDTH - 4,
  )
  const left = Math.max(
    minLeft,
    Math.min(cellLeft + TILE / 2 - TILE_MENU_WIDTH / 2, maxLeft),
  )
  const aboveTop = cellTop - TILE_MENU_HEIGHT - 4
  const belowTop = cellTop + TILE + 4
  const top = aboveTop >= scrollTop.value + 4 ? aboveTop : belowTop
  return {
    left: `${left}px`,
    top: `${top}px`,
    width: `${TILE_MENU_WIDTH}px`,
  }
})

const zoom = computed(() => {
  const value = Number(props.zoom ?? 1)
  return Number.isFinite(value) && value > 0 ? value : 1
})
const mapPixelWidth = computed(() => Math.max(1, props.tilesWidth) * TILE)
const mapPixelHeight = computed(() => Math.max(1, props.tilesHeight) * TILE)
const zoomBoxStyle = computed(() => ({
  width: `${mapPixelWidth.value * zoom.value}px`,
  height: `${mapPixelHeight.value * zoom.value}px`,
}))
const surfaceStyle = computed(() => ({
  width: `${mapPixelWidth.value}px`,
  height: `${mapPixelHeight.value}px`,
  transform: `scale(${zoom.value})`,
}))

function cellStyle(cell: { x: number; y: number }) {
  return {
    left: `${cell.x * TILE}px`,
    top: `${(props.tilesHeight - 1 - cell.y) * TILE}px`,
    width: `${TILE}px`,
    height: `${TILE}px`,
  }
}

const selectedStyle = computed(() =>
  props.selected ? cellStyle(props.selected) : null,
)
const spawnStyle = computed(() => {
  const spawn = props.spawn
  if (!spawn || spawn.floor !== props.floor) return null
  return cellStyle(spawn)
})
const previewStyles = computed(() =>
  (props.previewCells ?? []).map((cell) => cellStyle(cell)),
)
const ghostStyles = computed(() =>
  (props.ghostCells ?? []).map((cell) => cellStyle(cell)),
)
const ghostSide = computed<'int' | 'e' | 'w' | null>(() => {
  const point = hoverPoint.value
  const tile = props.ghostTile
  if (!point || !tile?.sideAt) return null
  return tile.sideAt(point.fx, point.fy)
})
const ghostTileStyle = computed(() => {
  const tile = props.ghostTile
  const cell = hoverCell.value
  if (!tile || !cell || tile.sceneLayer || ghostSide.value === 'e' || ghostSide.value === 'w') return null
  const variant = Math.min(
    Math.max(0, tile.variantAt?.(cell) ?? tile.variant),
    Math.max(0, tile.variants - 1),
  )
  return {
    left: `${cell.x * TILE + tile.anchorX}px`,
    top: `${(props.tilesHeight - cell.y) * TILE - tile.h - tile.anchorY + tile.offsetY}px`,
    width: `${tile.w}px`,
    height: `${tile.h}px`,
    backgroundImage: `url("${tile.url}")`,
    backgroundSize: `${tile.w * Math.max(1, tile.anim)}px ${tile.h * Math.max(1, tile.variants)}px`,
    backgroundPosition: `0px ${-variant * tile.h}px`,
  }
})
const ghostSideStyle = computed(() => {
  const cell = hoverCell.value
  const side = ghostSide.value
  if (!cell || (side !== 'e' && side !== 'w')) return null
  return {
    left: `${cell.x * TILE + (side === 'e' ? TILE - WALL_WIDTH : 0)}px`,
    top: `${(props.tilesHeight - cell.y) * TILE - TILE - FLOOR_HEIGHT}px`,
    width: `${WALL_WIDTH}px`,
    height: `${TILE + FLOOR_HEIGHT}px`,
  }
})
const ghostActorStyle = computed(() => {
  const actor = props.ghostActor
  const cell = hoverCell.value
  if (!actor || !cell) return null
  return {
    left: `${cell.x * TILE + actor.anchorX}px`,
    top: `${(props.tilesHeight - cell.y) * TILE - actor.h - actor.anchorY}px`,
    width: `${actor.w}px`,
    height: `${actor.h}px`,
    backgroundImage: `url("${actor.url}")`,
  }
})
const scriptStyles = computed(() =>
  groundLayerVisible.value
    ? (props.scriptCells ?? []).map((cell) => ({
        left: `${cell.x * TILE + TILE - 8}px`,
        top: `${(props.tilesHeight - 1 - cell.y) * TILE}px`,
      }))
    : [],
)
const scriptFrameStyles = computed(() =>
  groundLayerVisible.value
    ? (props.scriptCells ?? []).map((cell) => cellStyle(cell))
    : [],
)

function tick(): void {
  frame = 0
  renderer?.render()
  frame = requestAnimationFrame(tick)
}

function cellPointAtClient(
  clientX: number,
  clientY: number,
): { x: number; y: number; fx: number; fy: number } {
  const element = canvas.value
  if (!element) return { x: -1, y: -1, fx: 0, fy: 0 }
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return { x: -1, y: -1, fx: 0, fy: 0 }
  const nx = (clientX - rect.left) / rect.width
  const ny = (clientY - rect.top) / rect.height
  if (nx < 0 || nx >= 1 || ny < 0 || ny >= 1) return { x: -1, y: -1, fx: 0, fy: 0 }
  const tx = nx * props.tilesWidth
  const ty = ny * props.tilesHeight
  return {
    x: Math.floor(tx),
    y: props.tilesHeight - 1 - Math.floor(ty),
    fx: tx - Math.floor(tx),
    fy: ty - Math.floor(ty),
  }
}

function cellAtClient(clientX: number, clientY: number): { x: number; y: number } {
  const point = cellPointAtClient(clientX, clientY)
  return { x: point.x, y: point.y }
}

function syncHiddenDecor(): void {
  const tile = props.ghostTile
  const cell = hoverCell.value
  let layer = tile?.hideLayer
  if (layer === 'wallInt' && (ghostSide.value === 'e' || ghostSide.value === 'w')) {
    layer = undefined
  }
  const next = layer && cell ? { x: cell.x, y: cell.y, layer } : null
  const key = next ? `${next.x},${next.y},${next.layer}` : ''
  if (key === lastHiddenPreviewKey) return
  lastHiddenPreviewKey = key
  renderer?.setHiddenPreview(next)
}

function syncPreviewTile(): void {
  const tile = props.ghostTile
  const cell = hoverCell.value
  const next =
    tile?.sceneLayer && tile.tileId && cell
      ? {
          x: cell.x,
          y: cell.y,
          tileId: tile.tileId,
          variant: tile.variantAt?.(cell) ?? tile.variant,
          layer: tile.sceneLayer,
        }
      : null
  const key = next
    ? `${next.x},${next.y},${next.tileId},${next.variant},${next.layer}`
    : ''
  if (key === lastPreviewTileKey) return
  lastPreviewTileKey = key
  renderer?.setPreviewTile(next)
}

function syncRendererOverlays(): void {
  syncHiddenDecor()
  syncPreviewTile()
}

function setHoverCell(cell: { x: number; y: number } | null): void {
  const previous = hoverCell.value
  if (
    (previous === null && cell === null) ||
    (previous !== null && cell !== null && previous.x === cell.x && previous.y === cell.y)
  ) {
    return
  }
  hoverCell.value = cell
  emit('hoverCell', cell)
}

function clearHover(): void {
  setHoverCell(null)
  hoverPoint.value = null
  syncRendererOverlays()
}

function onHoverPointerMove(event: PointerEvent): void {
  const point = cellPointAtClient(event.clientX, event.clientY)
  if (point.x < 0) {
    clearHover()
    return
  }
  setHoverCell({ x: point.x, y: point.y })
  hoverPoint.value = { fx: point.fx, fy: point.fy }
  syncRendererOverlays()
}

/** Case au centre de la zone visible de l'aperçu. */
function centerCell(): { x: number; y: number } | null {
  const element = scroller.value
  if (!element) return null
  const rect = element.getBoundingClientRect()
  const cell = cellAtClient(rect.left + rect.width / 2, rect.top + rect.height / 2)
  return cell.x < 0 ? null : cell
}

function scrollBy(dx: number, dy: number): void {
  scroller.value?.scrollBy(dx, dy)
}

/** Centre la zone visible sur une case, pour suivre l'inspection depuis le jeu. */
function scrollToCell(cell: { x: number; y: number }): void {
  const element = scroller.value
  if (!element) return
  const scale = zoom.value
  const tileSize = TILE * scale
  element.scrollLeft = Math.max(0, cell.x * tileSize + tileSize / 2 - element.clientWidth / 2)
  element.scrollTop = Math.max(
    0,
    (props.tilesHeight - 1 - cell.y) * tileSize + tileSize / 2 - element.clientHeight / 2,
  )
  syncViewport()
}

function focus(): void {
  canvas.value?.focus()
}

defineExpose({ cellAtClient, cellPointAtClient, centerCell, scrollBy, scrollToCell, focus })

function onDocumentPointerDown(event: PointerEvent): void {
  if (!viewOpen.value) return
  const root = viewRoot.value
  if (root && event.target instanceof Node && root.contains(event.target)) return
  viewOpen.value = false
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') viewOpen.value = false
}

watch(
  () => [props.tilesWidth, props.tilesHeight] as const,
  () => {
    renderer?.markDirty()
  },
)

watch(
  () => ({ ...effectiveLayers.value }),
  (layers) => {
    renderer?.setLayersVisible(layers)
  },
)

watch(
  () => props.ghostTile,
  () => syncRendererOverlays(),
)

watch(
  () => props.mapRevision,
  () => {
    renderer?.markDirty()
  },
)

async function initializeRenderer(): Promise<void> {
  const element = canvas.value
  if (!element || !props.gameData) return
  let mapData: MapData | null = null
  try {
    mapData = await props.gameData.loadMapData(props.map)
  } catch {
    mapData = null
  }
  if (disposed || !element.isConnected || !mapData) return
  let created: MapViewRenderer | null = null
  try {
    created = await props.createRenderer(element, mapData)
  } catch {
    created = null
  }
  if (disposed || !element.isConnected) {
    created?.destroy()
    return
  }
  renderer = created
  renderer?.setLayersVisible({ ...effectiveLayers.value })
  lastHiddenPreviewKey = ''
  lastPreviewTileKey = ''
  syncRendererOverlays()
  if (renderer && !frame) frame = requestAnimationFrame(tick)
}

onMounted(() => {
  syncViewport()
  if (scroller.value && typeof ResizeObserver !== 'undefined') {
    viewportObserver = new ResizeObserver(syncViewport)
    viewportObserver.observe(scroller.value)
  }
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onDocumentKeydown)
  void initializeRenderer()
})

onBeforeUnmount(() => {
  disposed = true
  if (frame) cancelAnimationFrame(frame)
  frame = 0
  viewportObserver?.disconnect()
  viewportObserver = undefined
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onDocumentKeydown)
  renderer?.destroy()
  renderer = null
})
</script>

<template>
  <div class="map-preview" :class="{ 'map-preview--embedded': embedded }">
    <div v-if="showToolbar !== false" class="map-preview-bar">
      <ToolbarOverflow
        :gap="6"
        :measure-key="`${map}|${floor}|${maps.map((entry) => entry.name).join(',')}|${floors.map((entry) => entry.label).join(',')}`"
      >
      <select
        v-if="showMapSelector !== false"
        class="map-preview-map"
        :value="map"
        title="Map"
        @change="emit('mapChange', ($event.target as HTMLSelectElement).value)"
      >
        <option
          v-for="entry in maps"
          :key="entry.id"
          :value="entry.id"
        >
          {{ entry.name }}
        </option>
      </select>
      <select
        class="map-preview-floor"
        :value="floor"
        title="Storey"
        @change="emit('floorChange', Number(($event.target as HTMLSelectElement).value))"
      >
        <option
          v-for="entry in floors"
          :key="entry.value"
          :value="entry.value"
        >
          {{ entry.label }}
        </option>
      </select>
      <div ref="viewRoot" class="map-preview-view">
        <button
          type="button"
          class="map-preview-view-button"
          :class="{ 'map-preview-view-button--active': !allLayersVisible }"
          :aria-expanded="viewOpen"
          aria-haspopup="true"
          title="Choose visible layers"
          @click="viewOpen = !viewOpen"
        >
          View
        </button>
        <div v-if="viewOpen" class="map-preview-view-menu" v-popup-anchor>
          <label class="map-preview-view-item">
            <input v-model="viewLayers.roofs" type="checkbox" />
            Roofs
          </label>
          <label class="map-preview-view-item">
            <input v-model="viewLayers.walls" type="checkbox" />
            Walls
          </label>
          <label class="map-preview-view-item">
            <input v-model="viewLayers.decorations" type="checkbox" />
            Decorations
          </label>
          <label class="map-preview-view-item">
            <input v-model="viewLayers.floors" type="checkbox" />
            Floors
          </label>
          <label class="map-preview-view-item">
            <input v-model="viewLayers.actors" type="checkbox" />
            Actors
          </label>
        </div>
      </div>
      </ToolbarOverflow>
    </div>
    <div ref="scroller" class="map-preview-scroll" @scroll="syncViewport">
      <div class="map-preview-zoom" :style="zoomBoxStyle">
      <div
        class="map-preview-surface"
        :style="surfaceStyle"
        @pointermove="onHoverPointerMove"
        @pointerleave="clearHover"
      >
        <canvas ref="canvas" class="map-preview-canvas" tabindex="0" />
        <div
          v-for="(style, index) in previewStyles"
          :key="`preview-${index}`"
          class="map-preview-cell"
          :class="previewErase ? 'map-preview-cell--erase' : 'map-preview-cell--paint'"
          :style="style"
        />
        <div
          v-for="(style, index) in ghostStyles"
          :key="`ghost-${index}`"
          class="map-preview-cell map-preview-cell--ghost"
          :style="style"
        />
        <div
          v-if="ghostTileStyle"
          class="map-preview-ghost-tile"
          :style="ghostTileStyle"
        />
        <div
          v-if="ghostSideStyle"
          class="map-preview-ghost-wall-side"
          :style="ghostSideStyle"
        />
        <div
          v-if="ghostActorStyle"
          class="map-preview-ghost-actor"
          :style="ghostActorStyle"
        />
        <div
          v-for="(style, index) in scriptStyles"
          :key="`script-${index}`"
          class="map-preview-script"
          :style="style"
          title="Tile has a script"
        />
        <div
          v-for="(style, index) in scriptFrameStyles"
          :key="`script-frame-${index}`"
          class="map-preview-script-frame"
          :style="style"
        />
        <div
          v-if="selectedStyle"
          class="map-preview-selection"
          :style="selectedStyle"
        />
        <div
          v-if="spawnStyle"
          class="map-preview-spawn"
          :style="spawnStyle"
          title="Entry tile"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 21V4" />
            <path d="M6 4h11l-2.5 4L17 12H6" />
          </svg>
        </div>
        <div
          v-if="showTileMenu && selected && tileMenuStyle"
          class="map-preview-menu"
          :style="tileMenuStyle"
          @pointerdown.stop
          @contextmenu.stop
        >
          <button
            type="button"
            class="map-preview-menu-item"
            @click.stop="emit('tileAction', 'interact')"
          >
            {{ tileInfoMenu ? 'Interact function' : 'Interact script' }}
          </button>
          <button
            type="button"
            class="map-preview-menu-item"
            @click.stop="emit('tileAction', 'walk')"
          >
            {{ tileInfoMenu ? 'Walk function' : 'Walk script' }}
          </button>
          <button
            type="button"
            class="map-preview-menu-item"
            @click.stop="emit('tileAction', 'edit')"
          >
            {{ tileInfoMenu ? 'Modify' : 'Modify tile...' }}
          </button>
        </div>
      </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.map-preview {
  position: fixed;
  top: var(--map-area-top, 0px);
  left: var(--map-area-left, 0px);
  width: var(--map-area-width, 100vw);
  height: var(--map-area-height, 100vh);
  display: flex;
  flex-direction: column;
  background: var(--ed-bg-deep);
}

.map-preview--embedded {
  position: relative;
  inset: auto;
  width: 100%;
  height: 100%;
  min-height: 0;
}

.map-preview-bar {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 3px 6px;
  border-bottom: 1px solid var(--ed-border);
  background: var(--ed-surface-2);
}

.map-preview-map {
  flex: 1 1 auto;
  min-width: 0;
  height: 26px;
  padding: 0 4px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-button-bg);
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.map-preview-floor {
  flex: 0 0 auto;
  height: 26px;
  padding: 0 4px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-button-bg);
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.map-preview-view {
  position: relative;
  flex: 0 0 auto;
}

.map-preview-view-button {
  flex: 0 0 auto;
  height: 26px;
  padding: 0 6px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.map-preview-view-button:hover {
  color: var(--ed-text);
}

.map-preview-view-button--active {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-weight: 700;
}

.map-preview-view-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 10;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 130px;
  padding: 6px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  box-shadow: 0 8px 24px rgb(0 0 0 / 45%);
}

.map-preview-view-item {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  white-space: nowrap;
  cursor: pointer;
}

.map-preview-scroll {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  background: var(--ed-bg-deep);
}

.map-preview-zoom {
  position: relative;
  overflow: hidden;
}

.map-preview-surface {
  position: relative;
  transform-origin: top left;
}

.map-preview-canvas {
  display: block;
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
  cursor: crosshair;
}

.map-preview-canvas:focus {
  outline: none;
}

.map-preview-cell,
.map-preview-selection,
.map-preview-spawn {
  position: absolute;
  box-sizing: border-box;
  pointer-events: none;
}

.map-preview-cell--paint {
  border: 1px solid rgb(110 231 168 / 80%);
  background: rgb(110 231 168 / 24%);
}

.map-preview-cell--erase {
  border: 1px solid rgb(226 85 85 / 80%);
  background: rgb(226 85 85 / 24%);
}

.map-preview-cell--ghost {
  border: 1px solid rgb(245 215 110 / 80%);
  background: rgb(245 215 110 / 20%);
}

.map-preview-ghost-tile {
  position: absolute;
  background-repeat: no-repeat;
  image-rendering: pixelated;
  opacity: 0.62;
  pointer-events: none;
}

.map-preview-ghost-actor {
  position: absolute;
  background-repeat: no-repeat;
  background-size: 100% 100%;
  image-rendering: pixelated;
  opacity: 0.58;
  pointer-events: none;
}

.map-preview-ghost-wall-side {
  position: absolute;
  box-sizing: border-box;
  border: 1px solid rgb(245 215 110 / 80%);
  background: rgb(143 143 150 / 58%);
  pointer-events: none;
}

.map-preview-script {
  position: absolute;
  width: 0;
  height: 0;
  border-top: 8px solid var(--ed-accent);
  border-left: 8px solid transparent;
  pointer-events: none;
}

.map-preview-script-frame {
  position: absolute;
  box-sizing: border-box;
  border: 1px solid rgb(245 215 110 / 70%);
  pointer-events: none;
}

.map-preview-selection {
  border: 2px solid var(--ed-accent);
  background: rgb(245 215 110 / 20%);
  box-shadow: 0 0 0 1px var(--ed-surface-3);
}

.map-preview-spawn {
  display: grid;
  place-items: center;
  border: 2px solid #8fd3ff;
  background: rgb(143 211 255 / 16%);
  box-shadow: 0 0 0 1px var(--ed-surface-3);
  color: #8fd3ff;
}

.map-preview-spawn svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.4;
  stroke-linecap: round;
  stroke-linejoin: round;
  filter: drop-shadow(0 0 2px var(--ed-surface-3));
}

.map-preview-menu {
  position: absolute;
  z-index: 5;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-3);
  box-shadow: 0 8px 24px rgb(0 0 0 / 45%);
}

.map-preview-menu-item {
  padding: 5px 10px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-align: left;
  cursor: pointer;
}

.map-preview-menu-item:hover {
  background: var(--ed-button-bg);
}
</style>
