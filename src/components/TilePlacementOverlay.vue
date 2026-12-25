<script setup lang="ts">
import { computed } from 'vue'
import { collisionBoxes, type Collision } from '@/game/codefunPng'

const props = withDefaults(defineProps<{
  width: number
  height: number
  tileCenter?: { x: number; y: number } | null
  collision?: Collision
  showTileCenter?: boolean
  showCollision?: boolean
}>(), {
  tileCenter: null,
  collision: false,
  showTileCenter: false,
  showCollision: false,
})

const boxes = computed(() => {
  if (!props.showCollision) return []
  return collisionBoxes(props.collision ?? false).map((box) => ({
    left: `${(box.x / Math.max(1, props.width)) * 100}%`,
    top: `${((props.height - box.y - box.h) / Math.max(1, props.height)) * 100}%`,
    width: `${(box.w / Math.max(1, props.width)) * 100}%`,
    height: `${(box.h / Math.max(1, props.height)) * 100}%`,
  }))
})

const horizontalGuide = computed(() => {
  if (!props.showTileCenter || !props.tileCenter) return null
  const y = Math.min(props.height, Math.max(0, props.tileCenter.y))
  return { bottom: `${(y / Math.max(1, props.height)) * 100}%` }
})

const verticalGuide = computed(() => {
  if (!props.showTileCenter || !props.tileCenter) return null
  const x = Math.min(props.width, Math.max(0, props.tileCenter.x))
  return { left: `${(x / Math.max(1, props.width)) * 100}%` }
})
</script>

<template>
  <div class="tile-placement-overlay" aria-hidden="true">
    <div v-for="(box, index) in boxes" :key="index" class="tile-placement-box" :style="box" />
    <div
      v-if="horizontalGuide"
      class="tile-placement-guide tile-placement-guide--horizontal"
      :style="horizontalGuide"
    />
    <div
      v-if="verticalGuide"
      class="tile-placement-guide tile-placement-guide--vertical"
      :style="verticalGuide"
    />
  </div>
</template>

<style scoped>
.tile-placement-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.tile-placement-box {
  position: absolute;
  box-sizing: border-box;
  border: 1px solid rgb(255 93 93 / 75%);
  background: rgb(255 93 93 / 22%);
  pointer-events: none;
}
.tile-placement-guide {
  position: absolute;
  z-index: 4;
  pointer-events: none;
  border: 0 dashed var(--ed-accent);
}
.tile-placement-guide--horizontal {
  right: 0;
  left: 0;
  border-top-width: 1px;
}
.tile-placement-guide--vertical {
  top: 0;
  bottom: 0;
  border-left-width: 1px;
}
</style>
