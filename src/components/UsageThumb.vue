<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import TileThumb from '@/components/TileThumb.vue'
import { applyFilterOpsToSheet, type FilterOp } from '@/game/imageFilters'

const props = withDefaults(defineProps<{
  url: string
  w: number
  h: number
  anim?: number
  variants?: number
  variant?: number
  size?: number
  ops?: FilterOp[]
}>(), {
  anim: 1,
  variants: 1,
  variant: 0,
  size: 32,
  ops: () => [],
})

const ready = ref(false)
const sheetUrl = ref('')
let token = 0

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Image unavailable'))
    image.src = url
  })
}

async function render(): Promise<void> {
  const current = ++token
  ready.value = false
  if (!props.ops.length) {
    sheetUrl.value = props.url
    ready.value = true
    return
  }
  try {
    const image = await loadImage(props.url)
    if (current !== token) return
    const canvas = applyFilterOpsToSheet(
      image,
      {
        w: Math.max(1, props.w),
        h: Math.max(1, props.h),
        anim: Math.max(1, props.anim ?? 1),
        variants: Math.max(1, props.variants ?? 1),
      },
      props.ops,
    )
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (current !== token) return
    sheetUrl.value = blob ? URL.createObjectURL(blob) : props.url
    ready.value = true
  } catch {
    if (current !== token) return
    sheetUrl.value = props.url
    ready.value = true
  }
}

watch(
  () => [props.url, props.w, props.h, props.anim, props.variants, JSON.stringify(props.ops)],
  () => { void render() },
  { immediate: true },
)

onBeforeUnmount(() => {
  token += 1
  if (sheetUrl.value.startsWith('blob:')) URL.revokeObjectURL(sheetUrl.value)
})
</script>

<template>
  <TileThumb
    v-if="ready && sheetUrl"
    :url="sheetUrl"
    :w="w"
    :h="h"
    :anim="anim"
    :variants="variants"
    :variant="variant"
    :size="size"
  />
  <span v-else class="usage-thumb-placeholder" :style="{ width: `${size}px`, height: `${size}px` }" />
</template>

<style scoped>
.usage-thumb-placeholder {
  display: block;
  border-radius: 3px;
  background: var(--ed-surface-3);
}
</style>
