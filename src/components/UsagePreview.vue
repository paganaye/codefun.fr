<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { applyFilterOpsToSheet, type FilterOp } from '@/game/imageFilters'
import type { Collision } from '@/game/codefunPng'
import { extractVariantRow } from '@/components/previewCanvas'
import TilePlacementOverlay from '@/components/TilePlacementOverlay.vue'

const props = withDefaults(defineProps<{
  url?: string | null
  w: number
  h: number
  anim?: number
  variants?: number
  variant?: number
  ops?: FilterOp[]
  tileCenter?: { x: number; y: number } | null
  collision?: Collision
  showTileCenter?: boolean
  showCollision?: boolean
  showBefore?: boolean
  layout?: 'grid' | 'column'
}>(), {
  url: null,
  anim: 1,
  variants: 1,
  variant: 0,
  ops: () => [],
  tileCenter: null,
  collision: false,
  showTileCenter: false,
  showCollision: false,
  showBefore: true,
  layout: 'grid',
})

const PREVIEW_WIDTH = 420
const PREVIEW_HEIGHT = 260
const beforeCanvas = ref<HTMLCanvasElement | null>(null)
const afterCanvas = ref<HTMLCanvasElement | null>(null)
let token = 0

const frameCount = computed(() => Math.max(1, props.anim ?? 1))
const gridClass = computed(() => [
  'usage-preview-grid',
  `usage-preview-grid--${props.layout}`,
  { 'usage-preview-grid--single': !props.showBefore },
])

const overlayGridStyle = computed(() => {
  const anim = frameCount.value
  const srcW = Math.max(1, props.w * anim)
  const srcH = Math.max(1, props.h)
  const scale = Math.min(
    (PREVIEW_WIDTH - 16) / srcW,
    (PREVIEW_HEIGHT - 16) / srcH,
  )
  const width = Math.max(1, Math.round(srcW * scale))
  const height = Math.max(1, Math.round(srcH * scale))
  const left = Math.round((PREVIEW_WIDTH - width) / 2)
  const top = Math.round((PREVIEW_HEIGHT - height) / 2)
  return {
    left: `${(left / PREVIEW_WIDTH) * 100}%`,
    top: `${(top / PREVIEW_HEIGHT) * 100}%`,
    width: `${(width / PREVIEW_WIDTH) * 100}%`,
    height: `${(height / PREVIEW_HEIGHT) * 100}%`,
    gridTemplateColumns: `repeat(${anim}, minmax(0, 1fr))`,
  }
})

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Image unavailable'))
    image.src = url
  })
}

function fillCheckerboard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const cell = 10
  for (let y = 0; y < height; y += cell) {
    for (let x = 0; x < width; x += cell) {
      ctx.fillStyle = ((x / cell + y / cell) % 2 === 0) ? '#d2d2d2' : '#9b9b9b'
      ctx.fillRect(x, y, cell, cell)
    }
  }
}

function drawPreview(
  target: HTMLCanvasElement,
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
): void {
  const ctx = target.getContext('2d')
  if (!ctx) return
  ctx.imageSmoothingEnabled = false
  fillCheckerboard(ctx, target.width, target.height)
  const scale = Math.min(
    (target.width - 16) / Math.max(1, sourceWidth),
    (target.height - 16) / Math.max(1, sourceHeight),
  )
  const width = Math.max(1, Math.round(sourceWidth * scale))
  const height = Math.max(1, Math.round(sourceHeight * scale))
  const left = Math.round((target.width - width) / 2)
  const top = Math.round((target.height - height) / 2)
  ctx.drawImage(source, 0, 0, sourceWidth, sourceHeight, left, top, width, height)
}

async function render(): Promise<void> {
  const before = beforeCanvas.value
  const after = afterCanvas.value
  if (!before || !after || !props.url) return
  const current = ++token
  try {
    const image = await loadImage(props.url)
    if (current !== token) return
    const variant = Math.min(
      Math.max(0, props.variant ?? 0),
      Math.max(0, (props.variants ?? 1) - 1),
    )
    const row = extractVariantRow(image, {
      id: '',
      name: '',
      url: props.url,
      w: props.w,
      h: props.h,
      anim: Math.max(1, props.anim ?? 1),
      variants: Math.max(1, props.variants ?? 1),
    }, variant)
    const filtered = applyFilterOpsToSheet(
      row,
      { w: props.w, h: props.h, anim: Math.max(1, props.anim ?? 1), variants: 1 },
      props.ops ?? [],
    )
    drawPreview(before, row, row.width, row.height)
    drawPreview(after, filtered, filtered.width, filtered.height)
  } catch {
    // Keep the last rendered preview when the image cannot be loaded.
  }
}

watch(
  () => [
    props.url,
    props.w,
    props.h,
    props.anim,
    props.variants,
    props.variant,
    JSON.stringify(props.ops),
  ],
  () => { void render() },
  { flush: 'post' },
)

onMounted(() => { void render() })

onBeforeUnmount(() => {
  token += 1
})
</script>

<template>
  <section class="usage-preview">
    <div v-if="url" :class="gridClass">
      <figure v-if="showBefore">
        <canvas ref="beforeCanvas" class="usage-preview-canvas" width="420" height="260" />
        <figcaption>Before</figcaption>
      </figure>
      <figure>
        <div class="usage-preview-canvas-wrap">
          <canvas ref="afterCanvas" class="usage-preview-canvas" width="420" height="260" />
          <div
            v-if="showTileCenter || showCollision"
            class="usage-preview-overlay-grid"
            :style="overlayGridStyle"
          >
            <div
              v-for="frame in frameCount"
              :key="frame"
              class="usage-preview-overlay-cell"
            >
              <TilePlacementOverlay
                :width="w"
                :height="h"
                :tile-center="tileCenter"
                :collision="collision"
                :show-tile-center="showTileCenter"
                :show-collision="showCollision"
              />
            </div>
          </div>
        </div>
        <figcaption v-if="showBefore">After</figcaption>
      </figure>
    </div>
    <p v-else class="usage-preview-hint">No image preview.</p>
  </section>
</template>

<style scoped>
.usage-preview {
  display: flex;
  min-width: 0;
  flex: 1 1 260px;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-2);
}
.usage-preview-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.usage-preview-grid--column,
.usage-preview-grid--single {
  grid-template-columns: minmax(0, 1fr);
}
.usage-preview-grid figure {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
  margin: 0;
}
.usage-preview-grid figcaption {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
}
.usage-preview-canvas {
  display: block;
  width: 100%;
  max-height: 320px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-bg);
  image-rendering: pixelated;
  object-fit: contain;
}
.usage-preview-canvas-wrap {
  position: relative;
}
.usage-preview-overlay-grid {
  position: absolute;
  display: grid;
  pointer-events: none;
}
.usage-preview-overlay-cell {
  position: relative;
  min-width: 0;
}
.usage-preview-hint {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  line-height: 1.4;
}
@media (max-width: 620px) {
  .usage-preview-grid {
    grid-template-columns: 1fr;
  }
}
</style>
