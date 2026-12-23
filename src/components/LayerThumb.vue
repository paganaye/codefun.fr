<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    url: string
    /** Planche 96×512 : l'avant commence à la 5ᵉ variante. */
    backed?: boolean
    size?: number
  }>(),
  { backed: false, size: 36 },
)

/** La direction 0 est vide pour les mèches, les queues et certaines capes. */
const DIRECTIONS = [0, 3, 1, 2]

const canvasEl = ref<HTMLCanvasElement | null>(null)
const boxStyle = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
}))

let token = 0

function hasPixels(context: CanvasRenderingContext2D): boolean {
  const data = context.getImageData(0, 0, 32, 32).data
  for (let index = 3; index < data.length; index += 4) {
    if (data[index]) return true
  }
  return false
}

async function draw(): Promise<void> {
  const canvas = canvasEl.value
  if (!canvas) return
  const context = canvas.getContext('2d')
  if (!context) return
  const current = ++token
  context.clearRect(0, 0, canvas.width, canvas.height)

  const image = new Image()
  image.src = props.url
  try {
    await image.decode()
  } catch {
    return
  }
  if (current !== token) return

  context.imageSmoothingEnabled = false
  for (const direction of DIRECTIONS) {
    context.clearRect(0, 0, 32, 32)
    context.drawImage(image, 0, direction * 32, 32, 32, 0, 0, 32, 32)
    if (hasPixels(context)) return
  }
  context.clearRect(0, 0, 32, 32)
}

onMounted(() => void draw())
watch([() => props.url, () => props.backed], () => void draw())

onBeforeUnmount(() => {
  token++
})
</script>

<template>
  <span class="layer-thumb" :style="boxStyle">
    <canvas ref="canvasEl" width="32" height="32" />
  </span>
</template>

<style scoped>
.layer-thumb {
  position: relative;
  display: inline-block;
  flex: 0 0 auto;
  overflow: hidden;
  border: 1px solid rgb(0 0 0 / 35%);
  border-radius: 3px;
  background:
    linear-gradient(45deg, var(--ed-border-soft) 25%, transparent 25% 75%, var(--ed-border-soft) 75%),
    linear-gradient(45deg, var(--ed-border-soft) 25%, var(--ed-surface-1) 25% 75%, var(--ed-border-soft) 75%);
  background-position: 0 0, 4px 4px;
  background-size: 8px 8px;
}

.layer-thumb canvas {
  display: block;
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
}
</style>
