<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { PALETTE_LEVELS } from '@/bitmap/palette'
import PaletteColorPanel from '@/components/PaletteColorPanel.vue'
import { vPopupAnchor } from '@/composables/popupAnchor'

const props = withDefaults(defineProps<{
  modelValue: string
  align?: 'left' | 'right'
  disabled?: boolean
}>(), {
  align: 'left',
  disabled: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const root = ref<HTMLElement | null>(null)
const popover = ref<HTMLElement | null>(null)
const open = ref(false)

function levelForColor(value: string): number {
  const normalized = value.toLowerCase()
  const index = PALETTE_LEVELS.findIndex((level) =>
    level.cells.some((cell) => cell.hex === normalized),
  )
  return index >= 0 ? index : 5
}

const level = ref(levelForColor(props.modelValue))

function onDocumentPointerDown(event: PointerEvent): void {
  const target = event.target
  if (!(target instanceof Node)) return
  if (root.value?.contains(target) || popover.value?.contains(target)) return
  open.value = false
}

function toggle(): void {
  if (open.value) {
    open.value = false
    return
  }
  open.value = true
}

function pick(value: string): void {
  emit('update:modelValue', value)
  open.value = false
}

onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown))
</script>

<template>
  <div ref="root" class="palette-picker">
    <button
      type="button"
      class="palette-trigger"
      :disabled="disabled"
      :aria-expanded="open"
      @click.stop="toggle"
    >
      <span
        class="palette-swatch"
        :class="{ 'palette-swatch--transparent': modelValue === 'transparent' }"
        :style="modelValue === 'transparent' ? undefined : { background: modelValue }"
      />
      <span class="palette-hex">{{ modelValue }}</span>
    </button>
    <Teleport to="body">
      <div
        v-if="open"
        ref="popover"
        class="palette-popover"
        v-popup-anchor="{ trigger: root, align: align === 'right' ? 'end' : 'start' }"
      >
        <PaletteColorPanel
          :model-value="modelValue"
          :level="level"
          :allow-transparent="false"
          @update:model-value="pick"
          @update:level="level = $event"
        />
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.palette-picker {
  position: relative;
  display: inline-block;
}

.palette-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: ui-monospace, SFMono-Regular, monospace;
  cursor: pointer;
}

.palette-trigger:hover:not(:disabled) {
  border-color: var(--ed-accent);
}

.palette-trigger:disabled {
  opacity: 0.45;
  cursor: default;
}

.palette-swatch {
  display: block;
  width: 16px;
  height: 16px;
  flex: 0 0 16px;
  border: 1px solid var(--ed-border-active);
  border-radius: 3px;
}

.palette-swatch--transparent {
  background-color: var(--ed-border-control);
  background-image:
    linear-gradient(45deg, var(--ed-border) 25%, transparent 25% 75%, var(--ed-border) 75%),
    linear-gradient(45deg, var(--ed-border) 25%, transparent 25% 75%, var(--ed-border) 75%);
  background-position: 0 0, 4px 4px;
  background-size: 8px 8px, 8px 8px;
}

.palette-popover {
  position: fixed;
  z-index: 1600;
  padding: 8px;
  border: 1px solid var(--ed-border-active);
  border-radius: 4px;
  background: var(--ed-surface-2);
  box-shadow: 0 8px 24px rgb(0 0 0 / 50%);
}
</style>
