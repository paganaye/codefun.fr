<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { CharGeometry } from '@/game/chars'
import { renderLayerFrame, resolveLayer } from '@/game/render/three/characterFrames'

const props = defineProps<{
  gameId: string
  setId: string
  geometry: CharGeometry
  folder: string
  file: string
  backed: boolean
  revision?: number
}>()

/** La direction 0 est vide pour les mèches, les queues et certaines capes. */
const PREVIEW_DIRECTIONS = [0, 3, 1, 2]

const hostEl = ref<HTMLElement | null>(null)
const canvasEl = ref<HTMLCanvasElement | null>(null)
let observer: IntersectionObserver | null = null
let visible = false
let token = 0

function hasPixels(canvas: HTMLCanvasElement): boolean {
  const context = canvas.getContext('2d')
  if (!context) return false
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  for (let index = 3; index < data.length; index += 4) {
    if (data[index]) return true
  }
  return false
}

function clearCanvas(): void {
  const canvas = canvasEl.value
  if (!canvas) return
  canvas.width = 64
  canvas.height = 64
}

async function draw(): Promise<void> {
  const canvas = canvasEl.value
  if (!canvas) return
  const current = ++token
  try {
    const asset = await resolveLayer(
      props.gameId,
      props.setId,
      props.folder,
      props.file,
      props.backed,
    )
    if (current !== token) return
    let frame: HTMLCanvasElement | null = null
    for (const side of ['front', 'back'] as const) {
      const image = asset[side]
      if (!image) continue
      const colormap = asset.colormaps[side]
      for (const direction of PREVIEW_DIRECTIONS) {
        const rendered = renderLayerFrame(image, direction, 0, props.geometry, colormap)
        if (hasPixels(rendered)) {
          frame = rendered
          break
        }
      }
      if (frame) break
    }
    if (current !== token || !frame) return
    const rawScale = Math.min(64 / frame.width, 64 / frame.height)
    const scale = rawScale >= 1 ? Math.floor(rawScale) : rawScale
    const width = frame.width * scale
    const height = frame.height * scale
    const context = canvas.getContext('2d')
    if (!context) return
    context.imageSmoothingEnabled = false
    context.drawImage(
      frame,
      Math.floor((64 - width) / 2),
      Math.floor((64 - height) / 2),
      width,
      height,
    )
  } catch {
    // Une couche introuvable reste sans aperçu.
  }
}

function refresh(): void {
  token += 1
  clearCanvas()
  if (visible) void draw()
}

watch(
  () => [props.gameId, props.setId, props.folder, props.file, props.backed, props.revision],
  refresh,
)

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') {
    visible = true
    refresh()
    return
  }
  observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      visible = true
      observer?.disconnect()
      observer = null
      refresh()
    },
    { rootMargin: '200px' },
  )
  if (hostEl.value) observer.observe(hostEl.value)
})

onBeforeUnmount(() => {
  token += 1
  observer?.disconnect()
  observer = null
})
</script>

<template>
  <span ref="hostEl" class="char-layer-thumb">
    <canvas ref="canvasEl" width="64" height="64" />
  </span>
</template>

<style scoped>
.char-layer-thumb {
  display: grid;
  width: 64px;
  height: 64px;
  flex: 0 0 64px;
  place-items: center;
  overflow: hidden;
  border: 1px solid rgb(0 0 0 / 35%);
  border-radius: 3px;
  background:
    linear-gradient(45deg, var(--ed-border-soft) 25%, transparent 25% 75%, var(--ed-border-soft) 75%),
    linear-gradient(45deg, var(--ed-border-soft) 25%, var(--ed-surface-1) 25% 75%, var(--ed-border-soft) 75%);
  background-position: 0 0, 4px 4px;
  background-size: 8px 8px;
}

.char-layer-thumb canvas {
  display: block;
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
}
</style>
