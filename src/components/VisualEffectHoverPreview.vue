<script setup lang="ts">
import type { GameEffectAsset } from '@/game/api'
import VisualEffectPreviewCanvas from '@/components/VisualEffectPreviewCanvas.vue'
import { vPopupAnchor } from '@/composables/popupAnchor'

const props = defineProps<{
  open: boolean
  effect: GameEffectAsset | null
  anchor?: { x: number; y: number }
}>()

const emit = defineEmits<{
  hoverEnter: []
  hoverLeave: []
}>()

</script>

<template>
  <Teleport to="body">
    <section
      v-if="open && effect"
      class="visual-effect-hover-preview"
      v-popup-anchor="{ x: anchor?.x ?? 16, y: anchor?.y ?? 16 }"
      role="tooltip"
      :aria-label="`Preview ${effect.name}`"
      @mouseenter="emit('hoverEnter')"
      @mouseleave="emit('hoverLeave')"
    >
      <header>{{ effect.name }}</header>
      <VisualEffectPreviewCanvas
        :preset-id="effect.preset ?? ''"
        :duration="effect.duration"
        :params="effect.params ?? {}"
      />
    </section>
  </Teleport>
</template>

<style scoped>
.visual-effect-hover-preview {
  position: fixed;
  z-index: 2300;
  display: flex;
  width: 300px;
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

.visual-effect-hover-preview header {
  overflow: hidden;
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1));
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
