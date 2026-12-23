<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import type { EffectSummary } from '@/game/ui/effects/types'
import {
  applyFilterOpsToCanvas,
  applyFilterOpsToSheet,
} from '@/game/imageFilters'
import {
  CALIBRATION_HEIGHT,
  CALIBRATION_WIDTH,
  calibrationImage,
} from '@/game/calibrationImage'
import type { PreviewAsset } from '@/components/previewSource'
import { extractVariantRow } from '@/components/previewCanvas'
import { vPopupAnchor } from '@/composables/popupAnchor'

const props = defineProps<{
  open: boolean
  effect: EffectSummary | null
  assets: PreviewAsset[]
  anchor?: { x: number; y: number }
}>()

const emit = defineEmits<{
  hoverEnter: []
  hoverLeave: []
}>()

const beforeCanvas = ref<HTMLCanvasElement | null>(null)
const afterCanvas = ref<HTMLCanvasElement | null>(null)
let renderToken = 0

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
  const cell = 8
  for (let y = 0; y < height; y += cell) {
    for (let x = 0; x < width; x += cell) {
      ctx.fillStyle = ((x / cell + y / cell) % 2 === 0) ? '#d2d2d2' : '#9b9b9b'
      ctx.fillRect(x, y, cell, cell)
    }
  }
}

function drawContained(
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
    (target.width - 10) / Math.max(1, sourceWidth),
    (target.height - 10) / Math.max(1, sourceHeight),
  )
  const width = Math.max(1, Math.round(sourceWidth * scale))
  const height = Math.max(1, Math.round(sourceHeight * scale))
  const x = Math.round((target.width - width) / 2)
  const y = Math.round((target.height - height) / 2)
  ctx.drawImage(source, 0, 0, sourceWidth, sourceHeight, x, y, width, height)
}

async function render(): Promise<void> {
  const effect = props.effect
  if (!props.open || !effect) return
  const token = ++renderToken
  await nextTick()
  const before = beforeCanvas.value
  const after = afterCanvas.value
  if (!before || !after) return

  const ops = effect.ops ?? []
  const previewAsset = effect.preview?.asset
    ? props.assets.find((asset) => asset.id === effect.preview?.asset)
    : null
  if (previewAsset) {
    try {
      const image = await loadImage(previewAsset.url)
      if (token !== renderToken) return
      const variant = Math.min(
        Math.max(0, Math.round(Number(effect.preview?.variant) || 0)),
        Math.max(0, previewAsset.variants - 1),
      )
      const row = extractVariantRow(image, previewAsset, variant)
      const filtered = applyFilterOpsToSheet(
        row,
        {
          w: previewAsset.w,
          h: previewAsset.h,
          anim: Math.max(1, previewAsset.anim),
          variants: 1,
        },
        ops,
      )
      drawContained(before, row, row.width, row.height)
      drawContained(after, filtered, filtered.width, filtered.height)
      return
    } catch {
      // Fall back to the calibration card.
    }
  }

  if (token !== renderToken) return
  const calibration = calibrationImage()
  const filtered = applyFilterOpsToCanvas(
    calibration,
    CALIBRATION_WIDTH,
    CALIBRATION_HEIGHT,
    ops,
  )
  drawContained(before, calibration, CALIBRATION_WIDTH, CALIBRATION_HEIGHT)
  drawContained(after, filtered, filtered.width, filtered.height)
}

watch(
  () => [props.open, props.effect, props.assets] as const,
  () => {
    void render()
  },
  { deep: true },
)
</script>

<template>
  <Teleport to="body">
    <section
      v-if="open && effect"
      class="filter-hover-preview"
      v-popup-anchor="{ x: anchor?.x ?? 16, y: anchor?.y ?? 16 }"
      role="tooltip"
      :aria-label="`Preview ${effect.name}`"
      @mouseenter="emit('hoverEnter')"
      @mouseleave="emit('hoverLeave')"
    >
      <header>{{ effect.name }}</header>
      <div class="filter-hover-preview-grid">
        <figure>
          <canvas ref="beforeCanvas" width="176" height="140" />
          <figcaption>Before</figcaption>
        </figure>
        <figure>
          <canvas ref="afterCanvas" width="176" height="140" />
          <figcaption>After</figcaption>
        </figure>
      </div>
    </section>
  </Teleport>
</template>

<style scoped>
.filter-hover-preview {
  position: fixed;
  z-index: 2300;
  display: flex;
  width: 380px;
  max-width: calc(100vw - 16px);
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-3);
  box-shadow: 0 12px 36px rgb(0 0 0 / 60%);
  pointer-events: auto;
}

.filter-hover-preview header {
  overflow: hidden;
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1));
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.filter-hover-preview-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.filter-hover-preview-grid figure {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  margin: 0;
}

.filter-hover-preview-grid canvas {
  display: block;
  width: 100%;
  height: auto;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: #05050a;
  image-rendering: pixelated;
}

.filter-hover-preview-grid figcaption {
  color: var(--ed-text-muted);
  font-size: calc(9px * var(--editor-text-scale, 1));
  text-transform: uppercase;
}
</style>
