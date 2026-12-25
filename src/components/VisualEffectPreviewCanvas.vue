<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { SCREEN_VIEW_H as VIEW_H, SCREEN_VIEW_W as VIEW_W } from '@/AppConsts'
import {
  CALIBRATION_HEIGHT,
  CALIBRATION_WIDTH,
  calibrationImage,
} from '@/game/calibrationImage'
import type { EffectOptions } from '@/game/ui/effects/types'
import { flashEffect } from '@/game/ui/effects/flash'
import { explosionEffect } from '@/game/ui/effects/explosion'
import { dustEffect } from '@/game/ui/effects/dust'
import { selectionEffect } from '@/game/ui/effects/selection'
import type { PreviewAsset, PreviewSourceSelection } from '@/components/previewSource'

const props = withDefaults(
  defineProps<{
    presetId: string
    duration: number
    params?: Record<string, unknown>
    source?: PreviewSourceSelection
    assets?: PreviewAsset[]
  }>(),
  {
    params: () => ({}),
    source: () => ({ mode: 'calibration', assetId: '', variant: 0 }),
    assets: () => [],
  },
)

const canvas = ref<HTMLCanvasElement | null>(null)
let animationFrame = 0
let previewStart = 0
let sceneCanvas: HTMLCanvasElement | null = null
let pixelCanvas: HTMLCanvasElement | null = null
let sourceImage: HTMLImageElement | null = null
let sourceLoadToken = 0

const PREVIEW_EFFECTS = {
  flash: flashEffect.definition,
  explosion: explosionEffect.definition,
  poussiere: dustEffect.definition,
  selection: selectionEffect.definition,
} as const

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Image unavailable'))
    image.src = url
  })
}

watch(
  () => [props.source.mode, props.source.assetId, props.assets] as const,
  async () => {
    const token = ++sourceLoadToken
    const asset = props.assets.find((entry) => entry.id === props.source.assetId)
    if (props.source.mode !== 'asset' || !asset) {
      sourceImage = null
      return
    }
    try {
      const image = await loadImage(asset.url)
      if (token === sourceLoadToken) sourceImage = image
    } catch {
      if (token === sourceLoadToken) sourceImage = null
    }
  },
  { immediate: true, deep: true },
)

watch(
  () => props.presetId,
  () => {
    previewStart = performance.now()
  },
)

function fillCheckerboard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const cell = 12
  for (let y = 0; y < height; y += cell) {
    for (let x = 0; x < width; x += cell) {
      ctx.fillStyle = ((x / cell + y / cell) % 2 === 0) ? '#d2d2d2' : '#9b9b9b'
      ctx.fillRect(x, y, cell, cell)
    }
  }
}

function drawContainedCell(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
): void {
  const scale = Math.min(VIEW_W / Math.max(1, sw), VIEW_H / Math.max(1, sh))
  const width = Math.max(1, Math.round(sw * scale))
  const height = Math.max(1, Math.round(sh * scale))
  const x = Math.round((VIEW_W - width) / 2)
  const y = Math.round((VIEW_H - height) / 2)
  ctx.drawImage(source, sx, sy, sw, sh, x, y, width, height)
}

function drawPreviewBackground(
  ctx: CanvasRenderingContext2D,
  now: number,
): void {
  fillCheckerboard(ctx, VIEW_W, VIEW_H)
  const asset = props.assets.find((entry) => entry.id === props.source.assetId)
  if (props.source.mode === 'asset' && asset && sourceImage) {
    const anim = Math.max(1, asset.anim)
    const frame = anim > 1 ? Math.floor((now / 1000) * 4) % anim : 0
    const variant = Math.min(
      Math.max(0, Math.round(props.source.variant)),
      Math.max(0, asset.variants - 1),
    )
    drawContainedCell(
      ctx,
      sourceImage,
      frame * asset.w,
      variant * asset.h,
      asset.w,
      asset.h,
    )
    return
  }
  const calibration = calibrationImage()
  drawContainedCell(ctx, calibration, 0, 0, CALIBRATION_WIDTH, CALIBRATION_HEIGHT)
}

function drawPixelatedPreview(
  ctx: CanvasRenderingContext2D,
  size: number,
): void {
  if (!sceneCanvas) return
  if (!pixelCanvas) pixelCanvas = document.createElement('canvas')
  const downW = Math.max(1, Math.ceil(VIEW_W / Math.max(1, size)))
  const downH = Math.max(1, Math.ceil(VIEW_H / Math.max(1, size)))
  if (pixelCanvas.width !== downW) pixelCanvas.width = downW
  if (pixelCanvas.height !== downH) pixelCanvas.height = downH
  const down = pixelCanvas.getContext('2d')
  if (!down) return
  down.imageSmoothingEnabled = false
  down.drawImage(sceneCanvas, 0, 0, downW, downH)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(pixelCanvas, 0, 0, VIEW_W, VIEW_H)
}

function renderFrame(now: number): void {
  animationFrame = requestAnimationFrame(renderFrame)
  const target = canvas.value
  if (!target || !props.presetId) return
  const ctx = target.getContext('2d')
  if (!ctx) return

  if (!sceneCanvas) {
    sceneCanvas = document.createElement('canvas')
    sceneCanvas.width = VIEW_W
    sceneCanvas.height = VIEW_H
  }
  const sceneCtx = sceneCanvas.getContext('2d')
  if (!sceneCtx) return
  sceneCtx.imageSmoothingEnabled = false
  drawPreviewBackground(sceneCtx, now)

  const effectDuration = Math.max(0.1, Number(props.duration) || 0.5)
  const elapsed = ((now - previewStart) / 1000) % (effectDuration + 0.2)
  const t = Math.min(1, elapsed / effectDuration)
  const options = props.params as EffectOptions

  ctx.save()
  ctx.clearRect(0, 0, VIEW_W, VIEW_H)
  ctx.imageSmoothingEnabled = false
  if (props.presetId === 'pixelate' || props.presetId === 'depixelate') {
    const targetSize = Math.max(2, Number(options.pixelSize) || 16)
    const eased = t * t * (3 - 2 * t)
    const size = props.presetId === 'pixelate'
      ? 1 + (targetSize - 1) * eased
      : 1 + (targetSize - 1) * (1 - eased)
    drawPixelatedPreview(ctx, size)
  } else {
    ctx.drawImage(sceneCanvas, 0, 0)
    const definition = PREVIEW_EFFECTS[props.presetId as keyof typeof PREVIEW_EFFECTS]
    if (definition) {
      ctx.save()
      definition.render(ctx, t, options)
      ctx.restore()
    }
  }
  ctx.restore()
}

onMounted(() => {
  previewStart = performance.now()
  animationFrame = requestAnimationFrame(renderFrame)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(animationFrame)
})
</script>

<template>
  <canvas ref="canvas" class="visual-effect-preview-canvas" :width="VIEW_W" :height="VIEW_H" />
</template>

<style scoped>
.visual-effect-preview-canvas {
  display: block;
  width: 100%;
  height: auto;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: #05050a;
  image-rendering: pixelated;
}
</style>
