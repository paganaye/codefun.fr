<script setup lang="ts">
import PaletteColorPicker from '@/components/PaletteColorPicker.vue'
import type { FilterOp } from '@/game/imageFilters'

const props = defineProps<{
  op: FilterOp
}>()

function addMapping(): void {
  if (props.op.type !== 'replace_color') return
  props.op.mappings.push({ from: '#000000', to: '#ffffff' })
}

function removeMapping(index: number): void {
  if (props.op.type !== 'replace_color' || props.op.mappings.length <= 1) return
  props.op.mappings.splice(index, 1)
}
</script>

<template>
  <template v-if="op.type === 'adjust'">
    <label class="filter-op-field">
      <span>Hue</span>
      <div class="filter-op-range">
        <input v-model.number="op.hue" type="range" min="-180" max="180" step="1" />
        <input v-model.number="op.hue" type="number" min="-180" max="180" step="1" />
      </div>
    </label>
    <label class="filter-op-field">
      <span>Saturation</span>
      <div class="filter-op-range">
        <input v-model.number="op.saturation" type="range" min="-100" max="100" step="1" />
        <input v-model.number="op.saturation" type="number" min="-100" max="100" step="1" />
      </div>
    </label>
    <label class="filter-op-field">
      <span>Contrast</span>
      <div class="filter-op-range">
        <input v-model.number="op.contrast" type="range" min="-100" max="100" step="1" />
        <input v-model.number="op.contrast" type="number" min="-100" max="100" step="1" />
      </div>
    </label>
    <label class="filter-op-field">
      <span>Luminance</span>
      <div class="filter-op-range">
        <input v-model.number="op.luminance" type="range" min="-100" max="100" step="1" />
        <input v-model.number="op.luminance" type="number" min="-100" max="100" step="1" />
      </div>
    </label>
  </template>
  <template v-else-if="op.type === 'colorize'">
    <p class="filter-op-hint">
      Rebuilds the color from each pixel's luminance. Mix keeps part of the original colors.
    </p>
    <label class="filter-op-field">
      <span>Hue</span>
      <div class="filter-op-range">
        <input v-model.number="op.hue" type="range" min="0" max="360" step="1" />
        <input v-model.number="op.hue" type="number" min="0" max="360" step="1" />
      </div>
    </label>
    <label class="filter-op-field">
      <span>Saturation</span>
      <div class="filter-op-range">
        <input v-model.number="op.saturation" type="range" min="0" max="100" step="1" />
        <input v-model.number="op.saturation" type="number" min="0" max="100" step="1" />
      </div>
    </label>
    <label class="filter-op-field">
      <span>Mix</span>
      <div class="filter-op-range">
        <input v-model.number="op.mix" type="range" min="0" max="100" step="1" />
        <input v-model.number="op.mix" type="number" min="0" max="100" step="1" />
      </div>
    </label>
  </template>
  <template v-else-if="op.type === 'replace_color'">
    <p class="filter-op-hint">
      Matches the nearest palette color in OKLab to each pixel.
    </p>
    <div
      v-for="(mapping, mappingIndex) in op.mappings"
      :key="`mapping-${mappingIndex}`"
      class="filter-mapping"
    >
      <label class="filter-op-field">
        <span>From palette</span>
        <PaletteColorPicker v-model="mapping.from" />
      </label>
      <label class="filter-op-field">
        <span>To palette</span>
        <PaletteColorPicker v-model="mapping.to" align="right" />
      </label>
      <button
        type="button"
        class="filter-mapping-remove"
        title="Remove color"
        aria-label="Remove color"
        :disabled="op.mappings.length <= 1"
        @click="removeMapping(mappingIndex)"
      >
        ×
      </button>
    </div>
    <button
      type="button"
      class="filter-op-add-mapping"
      @click="addMapping"
    >
      + Add color
    </button>
  </template>
  <template v-else-if="op.type === 'dither'">
    <label class="filter-op-field">
      <span>Matrix</span>
      <select v-model="op.mode">
        <option value="bayer2">Bayer 2×2</option>
        <option value="bayer3">Bayer 3×3</option>
        <option value="bayer4">Bayer 4×4</option>
        <option value="nearest">Nearest color</option>
      </select>
    </label>
  </template>
  <template v-else-if="op.type === 'pixelate'">
    <label class="filter-op-field">
      <span>Block size (px)</span>
      <input v-model.number="op.size" type="number" min="1" max="64" step="1" />
    </label>
  </template>
  <template v-else-if="op.type === 'rotate'">
    <p class="filter-op-hint">
      Rotation is applied first, then the flip.
    </p>
    <label class="filter-op-field">
      <span>Angle</span>
      <select v-model.number="op.angle">
        <option :value="90">90°</option>
        <option :value="180">180°</option>
        <option :value="270">270°</option>
      </select>
    </label>
    <label class="filter-op-field">
      <span>Flip</span>
      <select v-model="op.flip">
        <option :value="null">None</option>
        <option value="x">Horizontal (X)</option>
        <option value="y">Vertical (Y)</option>
        <option value="xy">Both (XY)</option>
      </select>
    </label>
  </template>
</template>

<style scoped>
.filter-op-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  font-family: system-ui, sans-serif;
}
.filter-op-field > span {
  min-width: 110px;
}
.filter-op-field input[type='number'],
.filter-op-field select {
  padding: 5px 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1));
  font-family: system-ui, sans-serif;
}
.filter-op-range {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.filter-op-range input[type='range'] {
  min-width: 80px;
  flex: 1;
}
.filter-op-range input[type='number'] {
  width: 64px;
  flex: 0 0 64px;
}
.filter-op-hint {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  line-height: 1.4;
}
.filter-mapping {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 8px;
}
.filter-mapping-remove {
  width: 28px;
  height: 28px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  cursor: pointer;
}
.filter-mapping-remove:disabled {
  opacity: 0.4;
  cursor: default;
}
.filter-op-add-mapping {
  align-self: flex-start;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  cursor: pointer;
  padding: 3px 7px;
}
</style>
