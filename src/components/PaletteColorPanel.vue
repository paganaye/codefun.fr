<script setup lang="ts">
import { computed, ref } from 'vue'
import { PALETTE_LEVELS } from '@/bitmap/palette'

const PALETTE_DISK_BOX = 180

const props = withDefaults(defineProps<{
  modelValue: string
  level: number
  allowTransparent?: boolean
}>(), {
  allowTransparent: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: string]
  'update:level': [level: number]
}>()

const root = ref<HTMLElement | null>(null)
const tooltip = ref<{ text: string; x: number; y: number } | null>(null)

const paletteDisk = computed(
  () => PALETTE_LEVELS[props.level] ?? PALETTE_LEVELS[PALETTE_LEVELS.length - 1]!,
)

function moveTooltip(event: PointerEvent): void {
  const target = event.target instanceof Element ? event.target : null
  const item = target?.closest<HTMLElement>('[data-tooltip]')
  if (!item || !root.value) {
    tooltip.value = null
    return
  }
  const rect = root.value.getBoundingClientRect()
  tooltip.value = {
    text: item.dataset.tooltip ?? '',
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  }
}

function choose(value: string): void {
  emit('update:modelValue', value)
}

function chooseLevel(index: number): void {
  if (index < 0 || index >= PALETTE_LEVELS.length) return
  emit('update:level', index)
}

function stepLevel(delta: number): void {
  chooseLevel(props.level + delta)
}
</script>

<template>
  <div
    ref="root"
    class="palette-panel"
    @pointermove="moveTooltip"
    @pointerleave="tooltip = null"
  >
    <div class="palette-levels-row">
      <button
        type="button"
        class="level-step"
        :disabled="level <= 0"
        title="Darker (−)"
        aria-label="Darker"
        @click="stepLevel(-1)"
      >
        −
      </button>
      <div class="palette-levels" title="Lightness: − darker, + lighter">
        <button
          v-for="(levelItem, index) in PALETTE_LEVELS"
          :key="`level-${index}`"
          type="button"
          class="level-hex"
          :class="{ 'level-hex--active': index === level }"
          :data-tooltip="`${Math.round(levelItem.lightness * 100)} %`"
          :aria-label="`Gray ${Math.round(levelItem.lightness * 100)} %`"
          @click="chooseLevel(index)"
        >
          <span class="level-fill" :style="{ background: levelItem.grey }" />
        </button>
      </div>
      <button
        type="button"
        class="level-step"
        :disabled="level >= PALETTE_LEVELS.length - 1"
        title="Lighter (+)"
        aria-label="Lighter"
        @click="stepLevel(1)"
      >
        +
      </button>
    </div>

    <div class="palette-disk">
      <button
        v-for="cell in paletteDisk.cells"
        :key="cell.hex"
        type="button"
        class="disk-cell"
        :class="{ 'disk-cell--active': modelValue.toLowerCase() === cell.hex }"
        :style="{
          left: `${cell.left}%`,
          top: `${cell.top}%`,
          width: `${(cell.width / PALETTE_DISK_BOX) * 100}%`,
          height: `${(cell.height / PALETTE_DISK_BOX) * 100}%`,
        }"
        :data-tooltip="`${cell.hex} (${cell.index})`"
        :aria-label="`Color ${cell.hex}, index ${cell.index}`"
        @click="choose(cell.hex)"
      >
        <span class="disk-fill" :style="{ background: cell.hex }" />
      </button>
      <button
        v-if="allowTransparent"
        type="button"
        class="disk-cell disk-transparent"
        :class="{ 'disk-cell--active': modelValue === 'transparent' }"
        data-tooltip="Transparent (0)"
        title="Transparent (0) - eraser"
        aria-label="Transparent, index 0"
        @click="choose('transparent')"
      >
        <span class="disk-fill disk-transparent-fill" />
      </button>
    </div>

    <span
      v-if="tooltip"
      class="palette-color-tooltip"
      :style="{ left: `${tooltip.x}px`, top: `${tooltip.y}px` }"
    >
      {{ tooltip.text }}
    </span>
  </div>
</template>

<style scoped>
.palette-panel {
  position: relative;
  display: flex;
  width: 100%;
  max-width: 244px;
  flex-direction: column;
  gap: 8px;
  margin-inline: auto;
}

.palette-levels-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}

.palette-levels {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  justify-content: center;
  gap: 1px;
}

.level-step {
  display: grid;
  width: 18px;
  height: 21px;
  padding: 0;
  place-items: center;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1)); line-height: 1; font-family: ui-monospace, monospace;
  cursor: pointer;
}

.level-step:hover:not(:disabled) {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.level-step:disabled {
  opacity: 0.35;
  cursor: default;
}

/* Le liseré est le fond du bouton, révélé par la cellule intérieure : un
   box-shadow inset ne suivrait pas le clip-path de l'hexagone. */
.level-hex {
  position: relative;
  min-width: 0;
  flex: 1 1 0;
  height: 21px;
  padding: 0;
  border: 0;
  background: var(--ed-accent);
  clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%);
  cursor: pointer;
}

.level-fill {
  position: absolute;
  inset: 0;
  display: block;
  clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%);
}

.level-hex--active .level-fill {
  inset: 2px;
}

.palette-disk {
  position: relative;
  flex: 0 0 auto;
  align-self: center;
  width: min(180px, 100%);
  height: auto;
  aspect-ratio: 1;
}

.disk-cell {
  position: absolute;
  padding: 0;
  border: 0;
  background: var(--ed-text-muted);
  clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%);
  transform: translate(-50%, -50%);
  cursor: pointer;
}

.disk-fill {
  position: absolute;
  inset: 0;
  display: block;
  clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%);
}

.disk-cell:hover {
  z-index: 1;
}

.disk-cell:hover .disk-fill {
  inset: 2px;
}

.disk-cell--active {
  z-index: 2;
  background: var(--ed-accent);
  transform: translate(-50%, -50%) scale(1.25);
}

.disk-cell--active .disk-fill {
  inset: 2px;
}

.palette-color-tooltip {
  position: absolute;
  z-index: 4;
  padding: 2px 5px;
  border: 1px solid var(--ed-accent);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-accent);
  font-size: calc(11px * var(--editor-text-scale, 1)); line-height: 1.2; font-family: ui-monospace, monospace;
  white-space: nowrap;
  pointer-events: none;
  transform: translate(10px, -50%);
}

/* Hexagone transparent, en bas à gauche du disque. */
.disk-transparent {
  left: 10%;
  top: 88.9%;
  width: 14.4%;
  height: 16.7%;
}

.disk-transparent-fill {
  background-color: var(--ed-border-control);
  background-image:
    linear-gradient(45deg, var(--ed-border) 25%, transparent 25% 75%, var(--ed-border) 75%),
    linear-gradient(45deg, var(--ed-border) 25%, transparent 25% 75%, var(--ed-border) 75%);
  background-position: 0 0, 4px 4px;
  background-size: 8px 8px, 8px 8px;
}
</style>
