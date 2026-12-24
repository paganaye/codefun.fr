<script setup lang="ts">
import { computed } from 'vue'
import AddMenu, { type AddMenuItem } from '@/components/AddMenu.vue'
import AccordionSection from '@/components/AccordionSection.vue'
import PaletteColorPicker from '@/components/PaletteColorPicker.vue'
import RowActionButton from '@/components/RowActionButton.vue'
import type { GameEffectAsset } from '@/game/api'
import type { FilterOp } from '@/game/imageFilters'
import type { UsageFilter } from '@/game/codefunPng'

const props = defineProps<{
  modelValue?: UsageFilter[]
  effects: GameEffectAsset[]
}>()

const emit = defineEmits<{
  'update:modelValue': [value: UsageFilter[]]
}>()

const entries = computed(() => props.modelValue ?? [])
const presets = computed(() => props.effects.filter((effect) => effect.kind === 'filter'))

const addOpItems: AddMenuItem[] = [
  {
    id: 'adjust',
    label: 'Hue / Contrast / Luminance',
    iconPaths: ['M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Z', 'M8 2v12M2 8h12'],
  },
  {
    id: 'replace_color',
    label: 'Replace color',
    iconPaths: ['M8 2 4 8a4 4 0 1 0 8 0L8 2Z', 'M8 9v3'],
  },
  {
    id: 'pixelate',
    label: 'Pixelate',
    iconPaths: ['M3 3h4v4H3zM9 3h4v4H9zM3 9h4v4H3zM9 9h4v4H9z'],
  },
  {
    id: 'rotate',
    label: 'Rotate',
    iconPaths: ['M13 8a5 5 0 1 1-1.5-3.5', 'M13 3v3h-3'],
  },
  {
    id: 'dither',
    label: 'Dither',
    iconPaths: ['M2 2h4v4H2zM10 2h4v4h-4zM6 6h4v4H6zM2 10h4v4H2zM10 10h4v4h-4z'],
  },
]

const addFilterItems = computed<AddMenuItem[]>(() => [
  ...presets.value.map((preset) => ({
    id: `preset:${preset.id}`,
    label: `Preset: ${preset.name}`,
    iconPaths: ['M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Z', 'M8 5v3l2 2'],
  })),
  {
    id: 'custom',
    label: 'Custom filter',
    iconPaths: ['M3 3h10v10H3z', 'M6 8h4M8 6v4'],
  },
])

function makeOp(id: string): FilterOp | null {
  if (id === 'adjust') return { type: 'adjust', hue: 0, contrast: 0, luminance: 0 }
  if (id === 'replace_color') {
    return { type: 'replace_color', mappings: [{ from: '#de6655', to: '#4a65dc' }] }
  }
  if (id === 'pixelate') return { type: 'pixelate', size: 2 }
  if (id === 'rotate') return { type: 'rotate', angle: 90 }
  if (id === 'dither') return { type: 'dither', mode: 'bayer2' }
  return null
}

function addFilter(id: string): void {
  const next: UsageFilter[] = [...entries.value]
  if (id.startsWith('preset:')) {
    next.push({ preset: id.slice('preset:'.length) })
  } else if (id === 'custom') {
    next.push({ ops: [] })
  }
  emit('update:modelValue', next)
}

function removeFilter(index: number): void {
  const next = [...entries.value]
  next.splice(index, 1)
  emit('update:modelValue', next)
}

function addOp(entry: UsageFilter, id: string): void {
  if (!('ops' in entry)) return
  const op = makeOp(id)
  if (op) entry.ops.push(op)
}

function removeOp(entry: UsageFilter, index: number): void {
  if (!('ops' in entry)) return
  entry.ops.splice(index, 1)
}

function moveOp(entry: UsageFilter, index: number, delta: number): void {
  if (!('ops' in entry)) return
  const target = index + delta
  if (target < 0 || target >= entry.ops.length) return
  const [op] = entry.ops.splice(index, 1)
  if (op) entry.ops.splice(target, 0, op)
}

function opLabel(op: FilterOp): string {
  if (op.type === 'adjust') return 'Hue / Contrast / Luminance'
  if (op.type === 'replace_color') return 'Replace color'
  if (op.type === 'pixelate') return 'Pixelate'
  if (op.type === 'rotate') return 'Rotate'
  return 'Dither'
}

function addMapping(op: FilterOp): void {
  if (op.type !== 'replace_color') return
  op.mappings.push({ from: '#de6655', to: '#4a65dc' })
}

function removeMapping(op: FilterOp, index: number): void {
  if (op.type !== 'replace_color' || op.mappings.length <= 1) return
  op.mappings.splice(index, 1)
}
</script>

<template>
  <div class="usage-filters">
    <div class="usage-filters-head">
      <strong>Image filters</strong>
      <AddMenu :items="addFilterItems" @select="addFilter" />
    </div>
    <p v-if="!entries.length" class="usage-filters-empty">
      No filter. The image is rendered with its usage rendering mode only.
    </p>
    <div v-for="(entry, index) in entries" :key="index" class="usage-filter-entry">
      <template v-if="'preset' in entry">
        <div class="usage-filter-preset">
          <span class="usage-filter-index">{{ index + 1 }}</span>
          <select v-model="entry.preset" aria-label="Global filter preset">
            <option v-for="preset in presets" :key="preset.id" :value="preset.id">
              {{ preset.name }}
            </option>
          </select>
          <button type="button" class="usage-filter-remove" title="Remove filter" @click="removeFilter(index)">
            ×
          </button>
        </div>
      </template>
      <template v-else>
        <div class="usage-filter-custom">
          <div class="usage-filter-custom-head">
            <span class="usage-filter-index">{{ index + 1 }}</span>
            <strong>Custom filter</strong>
            <AddMenu :items="addOpItems" @select="(id) => addOp(entry, id)" />
            <button type="button" class="usage-filter-remove" title="Remove filter" @click="removeFilter(index)">
              ×
            </button>
          </div>
          <p v-if="!entry.ops.length" class="usage-filters-empty">No operation yet.</p>
          <AccordionSection v-for="(op, opIndex) in entry.ops" :key="opIndex">
            <template #header>
              <div class="usage-op-head">
                <span>{{ opIndex + 1 }}. {{ opLabel(op) }}</span>
                <div class="usage-op-actions">
                  <RowActionButton
                    title="Move up"
                    aria-label="Move up"
                    :disabled="opIndex === 0"
                    @click.stop="moveOp(entry, opIndex, -1)"
                  >↑</RowActionButton>
                  <RowActionButton
                    title="Move down"
                    aria-label="Move down"
                    :disabled="opIndex === entry.ops.length - 1"
                    @click.stop="moveOp(entry, opIndex, 1)"
                  >↓</RowActionButton>
                  <RowActionButton danger title="Remove" aria-label="Remove" @click.stop="removeOp(entry, opIndex)">
                    ×
                  </RowActionButton>
                </div>
              </div>
            </template>
            <div class="usage-op-body">
              <template v-if="op.type === 'adjust'">
                <label class="usage-op-field">
                  <span>Hue</span>
                  <input v-model.number="op.hue" type="number" min="-180" max="180" step="1" />
                </label>
                <label class="usage-op-field">
                  <span>Contrast</span>
                  <input v-model.number="op.contrast" type="number" min="-100" max="100" step="1" />
                </label>
                <label class="usage-op-field">
                  <span>Luminance</span>
                  <input v-model.number="op.luminance" type="number" min="-100" max="100" step="1" />
                </label>
              </template>
              <template v-else-if="op.type === 'replace_color'">
                <div v-for="(mapping, mappingIndex) in op.mappings" :key="mappingIndex" class="usage-mapping">
                  <PaletteColorPicker v-model="mapping.from" />
                  <PaletteColorPicker v-model="mapping.to" align="right" />
                  <button
                    type="button"
                    class="usage-filter-remove"
                    title="Remove color"
                    :disabled="op.mappings.length <= 1"
                    @click="removeMapping(op, mappingIndex)"
                  >×</button>
                </div>
                <button type="button" class="usage-filter-add" @click="addMapping(op)">+ Add color</button>
              </template>
              <template v-else-if="op.type === 'dither'">
                <label class="usage-op-field">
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
                <label class="usage-op-field">
                  <span>Block size (px)</span>
                  <input v-model.number="op.size" type="number" min="1" max="64" step="1" />
                </label>
              </template>
              <template v-else-if="op.type === 'rotate'">
                <label class="usage-op-field">
                  <span>Angle</span>
                  <select v-model.number="op.angle">
                    <option :value="90">90°</option>
                    <option :value="180">180°</option>
                    <option :value="270">270°</option>
                  </select>
                </label>
              </template>
            </div>
          </AccordionSection>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.usage-filters {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.usage-filters-head,
.usage-filter-custom-head,
.usage-op-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.usage-filters-head {
  justify-content: space-between;
}
.usage-filter-entry {
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-0);
  padding: 6px;
}
.usage-filter-preset {
  display: flex;
  align-items: center;
  gap: 6px;
}
.usage-filter-preset select {
  flex: 1;
  min-width: 0;
}
.usage-filter-index {
  display: inline-grid;
  width: 20px;
  height: 20px;
  place-items: center;
  border-radius: 50%;
  background: var(--ed-surface-3);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}
.usage-filter-remove {
  width: 24px;
  height: 24px;
  flex: 0 0 24px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  cursor: pointer;
}
.usage-filter-remove:disabled {
  opacity: 0.4;
  cursor: default;
}
.usage-filter-custom {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.usage-filter-custom-head strong {
  flex: 1;
}
.usage-filter-add {
  align-self: flex-start;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  cursor: pointer;
  padding: 3px 7px;
}
.usage-filter-empty,
.usage-filters-empty {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}
.usage-op-head {
  justify-content: space-between;
  width: 100%;
}
.usage-op-actions {
  display: flex;
  gap: 2px;
}
.usage-op-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.usage-op-field {
  display: grid;
  grid-template-columns: minmax(110px, 1fr) 2fr;
  align-items: center;
  gap: 6px;
}
.usage-op-field input,
.usage-op-field select {
  min-width: 0;
}
.usage-mapping {
  display: flex;
  align-items: center;
  gap: 6px;
}
</style>
