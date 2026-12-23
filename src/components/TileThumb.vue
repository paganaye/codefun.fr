<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    /** URL du PNG d'origine (planche complète). */
    url: string
    /** Taille d'une cellule en pixels. */
    w: number
    h: number
    /** Nombre de frames d'animation (axe X) et de variantes (axe Y). */
    anim?: number
    variants?: number
    /** Cellule affichée ; par défaut la première frame de la première variante. */
    frame?: number
    variant?: number
    /** Cadence de l'animation, en frames par seconde. */
    fps?: number
    /** Taille du carré affiché, en pixels CSS. */
    size?: number
  }>(),
  { anim: 1, variants: 1, frame: 0, variant: 0, fps: 4, size: 64 },
)

const host = ref<HTMLSpanElement | null>(null)
/** Loaded only when the thumbnail enters the viewport. */
const backgroundUrl = ref('')
const reduceMotion =
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Même cadrage que l'ancienne vignette canvas : la cellule entière tient dans le carré. */
const style = computed(() => {
  const size = props.size
  const anim = Math.max(1, props.anim)
  const variants = Math.max(1, props.variants)
  const frame = Math.min(Math.max(props.frame, 0), anim - 1)
  const variant = Math.min(Math.max(props.variant, 0), variants - 1)
  const scale = Math.min(size / props.w, size / props.h)
  const offsetX = (size - props.w * scale) / 2 - frame * props.w * scale
  const offsetY = (size - props.h * scale) / 2 - variant * props.h * scale

  return {
    width: `${size}px`,
    height: `${size}px`,
    backgroundImage: backgroundUrl.value ? `url("${backgroundUrl.value}")` : 'none',
    backgroundSize: `${props.w * anim * scale}px ${props.h * variants * scale}px`,
    backgroundPosition: `${offsetX}px ${offsetY}px`,
  }
})

let animation: Animation | null = null
let visible = false
let observer: IntersectionObserver | null = null

function stopAnimation(): void {
  animation?.cancel()
  animation = null
}

/**
 * Anime `background-position-x` avec des sauts de frame.
 * Deux keyframes + `steps(anim)` donnent exactement les positions
 * `-frame × largeur`, sans passer par un canvas.
 */
function startAnimation(): void {
  stopAnimation()
  const element = host.value
  if (!element || !visible || reduceMotion) return
  const anim = Math.max(1, props.anim)
  if (anim < 2 || props.frame !== 0) return

  const scale = Math.min(props.size / props.w, props.size / props.h)
  const frameWidth = props.w * scale
  const startX = (props.size - frameWidth) / 2
  const fps = Math.max(1, props.fps)

  animation = element.animate(
    [
      { backgroundPositionX: `${startX}px` },
      { backgroundPositionX: `${startX - anim * frameWidth}px` },
    ],
    {
      duration: (anim / fps) * 1000,
      iterations: Infinity,
      easing: `steps(${anim}, end)`,
    },
  )
}

onMounted(() => {
  if (typeof IntersectionObserver === 'undefined') {
    visible = true
    backgroundUrl.value = props.url
    startAnimation()
    return
  }
  observer = new IntersectionObserver((entries) => {
    visible = entries.some((entry) => entry.isIntersecting)
    if (visible) {
      backgroundUrl.value = props.url
      startAnimation()
    } else stopAnimation()
  })
  if (host.value) observer.observe(host.value)
})

watch(
  () => [
    props.url,
    props.w,
    props.h,
    props.anim,
    props.variants,
    props.frame,
    props.variant,
    props.fps,
    props.size,
  ],
  () => {
    if (visible) backgroundUrl.value = props.url
    startAnimation()
  },
)

onBeforeUnmount(() => {
  observer?.disconnect()
  stopAnimation()
})
</script>

<template>
  <span ref="host" class="tile-thumb" :style="style" aria-hidden="true" />
</template>

<style scoped>
.tile-thumb {
  display: block;
  flex: 0 0 auto;
  background-repeat: no-repeat;
  image-rendering: pixelated;
}
</style>
