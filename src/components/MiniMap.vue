<script setup lang="ts">
import { withGameVersion } from '@/game/gameVersion'
import { onMounted, ref, watch } from 'vue'
import type { CellData, MapData, GameAsset } from '@/game/GameMap'
import { parseTileRef } from '@/game/tileRef'

const props = withDefaults(defineProps<{
  map: MapData
  width?: number
  assets?: GameAsset[]
  pixelsPerTile?: number
}>(), { width: 128, assets: () => [], pixelsPerTile: 8 })

const emit = defineEmits<{
  rendered: [dataUrl: string]
  pick: [cell: { x: number; y: number; floor: number }]
}>()

const canvas = ref<HTMLCanvasElement | null>(null)
const images = new Map<string, HTMLImageElement>()
const assetsById = new Map<string, GameAsset>()
let redrawFrame = 0
let pendingImages = 0

function colorOf(cell: CellData | undefined): string {
  if (!cell) return '#0b1026'
  const decor = cell.decor?.toLowerCase() ?? ''
  if (decor.includes('arbre') || decor.includes('tree') || decor.includes('buisson')) return '#2f6b34'
  if (decor.includes('fleur') || decor.includes('flower')) return '#b86b8a'
  const id = (parseTileRef(cell.surface ?? cell.ground)?.asset ?? '').toLowerCase()
  if (id.includes('water') || id.includes('eau')) return '#2d6fa8'
  if (id.includes('sand') || id.includes('sable')) return '#d8c184'
  if (id.includes('grass') || id.includes('herbe')) return '#4f8f3a'
  if (id.includes('path') || id.includes('chemin')) return '#b08a58'
  if (id.includes('stone') || id.includes('pierre')) return '#7f858f'
  if (id.includes('wood') || id.includes('bois')) return '#8b5a32'
  if (id.includes('floor') || id.includes('sol')) return '#8d7b68'
  let hash = 0
  for (const char of id || 'empty') hash = (hash * 31 + char.charCodeAt(0)) | 0
  return `hsl(${Math.abs(hash) % 360} 35% 42%)`
}

function scheduleDraw(): void {
  if (redrawFrame) return
  redrawFrame = requestAnimationFrame(() => {
    redrawFrame = 0
    draw()
  })
}

function prepareThumbnails(): void {
  images.clear()
  assetsById.clear()
  pendingImages = 0
  for (const asset of props.assets) {
    assetsById.set(asset.id, asset)
    const image = new Image()
    pendingImages += 1
    image.onload = () => {
      pendingImages = Math.max(0, pendingImages - 1)
      scheduleDraw()
    }
    image.onerror = () => {
      pendingImages = Math.max(0, pendingImages - 1)
      scheduleDraw()
    }
    const imageId = asset.imageId ?? asset.id
    image.src = withGameVersion(`/api/games/${encodeURIComponent(props.map.game)}/assets/tiles/${encodeURIComponent(imageId)}.png`)
    images.set(asset.id, image)
  }
}

function drawAsset(value: string | undefined, px: number, py: number): void {
  const ref = parseTileRef(value)
  if (!ref) return
  const id = ref.asset
  const variant = ref.variant
  const image = images.get(id)
  const asset = assetsById.get(id)
  if (!image?.complete || !image.naturalWidth || !asset) return
  const ctx = canvas.value?.getContext('2d')
  if (!ctx) return
  const w = Math.max(1, Math.round(asset.w ?? 32))
  const h = Math.max(1, Math.round(asset.h ?? 32))
  const variants = Math.max(1, Math.round(asset.variants ?? 1))
  const sourceY = Math.min(variants - 1, Math.max(0, Math.round(variant))) * h
  ctx.drawImage(image, 0, sourceY, w, h, px, py, props.pixelsPerTile, props.pixelsPerTile)
}

function draw(): void {
  const element = canvas.value
  if (!element) return
  const width = props.map.size.x
  const height = props.map.size.y
  element.width = width * props.pixelsPerTile
  element.height = height * props.pixelsPerTile
  const ctx = element.getContext('2d')
  if (!ctx) return
  const cells = props.map.cells as unknown as Record<string, CellData>
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const cell = cells[`${x},${y},0`] ?? cells[`${x},${y}`]
      const px = x * props.pixelsPerTile
      const py = (height - 1 - y) * props.pixelsPerTile
      ctx.fillStyle = colorOf(cell)
      ctx.fillRect(px, py, props.pixelsPerTile, props.pixelsPerTile)
      if (cell) {
        drawAsset(cell.ground, px, py)
        drawAsset(cell.surface, px, py)
        drawAsset(cell.wallS, px, py)
        drawAsset(cell.wallN, px, py)
        drawAsset(cell.roof, px, py)
        drawAsset(cell.decor, px, py)
      }
    }
  }
  const spawn = props.map.spawn
  if (spawn && spawn.floor === 0) {
    ctx.fillStyle = '#f5d76e'
    ctx.fillRect(
      spawn.x * props.pixelsPerTile,
      (height - 1 - spawn.y) * props.pixelsPerTile,
      props.pixelsPerTile,
      props.pixelsPerTile,
    )
  }
  if (pendingImages === 0) emit('rendered', element.toDataURL('image/png'))
}

function onClick(event: MouseEvent): void {
  const element = canvas.value
  if (!element) return
  const rect = element.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  const x = Math.max(0, Math.min(props.map.size.x - 1, Math.floor((event.clientX - rect.left) / rect.width * props.map.size.x)))
  const y = Math.max(0, Math.min(props.map.size.y - 1, Math.floor((event.clientY - rect.top) / rect.height * props.map.size.y)))
  emit('pick', { x, y: props.map.size.y - 1 - y, floor: 0 })
}

onMounted(() => {
  prepareThumbnails()
  draw()
})
watch(() => props.map, draw, { deep: false })
watch(() => props.assets, prepareThumbnails, { deep: false })
</script>

<template>
  <canvas
    ref="canvas"
    class="mini-map"
    :style="{ width: `${width}px`, aspectRatio: `${map.size.x} / ${map.size.y}` }"
    :aria-label="`Mini-map ${map.name}`"
    @click="onClick"
  />
</template>

<style scoped>
.mini-map {
  display: block;
  height: auto;
  max-width: 100%;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  image-rendering: pixelated;
}
</style>
