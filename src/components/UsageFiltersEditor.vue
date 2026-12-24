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
  ...addOpItems,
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
  } else {
    const op = makeOp(id)
    if (!op) return
    next.push(op)
  }
  emit('update:modelValue', next)
}

function removeFilter(index: number): void {
  const next = [...entries.value]
  next.splice(index, 1)
  emit('update:modelValue', next)
}

function moveFilter(index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= entries.value.length) return
  const next = [...entries.value]
  const [entry] = next.splice(index, 1)
  if (entry) next.splice(target, 0, entry)
  emit('update:modelValue', next)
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
      <strong>Operations</strong>
      <AddMenu :items="addFilterItems" @select="addFilter" />
    </div>
    <p v-if="!entries.length" class="usage-filters-empty">
      No filter. The image is rendered with its usage rendering mode only.
    </p>
    <template v-for="(entry, index) in entries" :key="index">
      <div v-if="'preset' in entry" class="usage-filter-preset">
        <span class="usage-filter-index">{{ index + 1 }}</span>
        <select v-model="entry.preset" aria-label="Global filter preset">
          <option v-for="preset in presets" :key="preset.id" :value="preset.id">
            {{ preset.name }}
          </option>
        </select>
        <div class="usage-op-actions">
          <RowActionButton
            title="Move up"
            aria-label="Move up"
            :disabled="index === 0"
            @click.stop="moveFilter(index, -1)"
          >↑</RowActionButton>
          <RowActionButton
            title="Move down"
            aria-label="Move down"
            :disabled="index === entries.length - 1"
            @click.stop="moveFilter(index, 1)"
          >↓</RowActionButton>
          <RowActionButton danger title="Remove filter" aria-label="Remove filter" @click.stop="removeFilter(index)">
            ×
          </RowActionButton>
        </div>
      </div>
      <AccordionSection v-else>
        <template #header>
          <div class="usage-op-head">
            <span>{{ index + 1 }}. {{ opLabel(entry) }}</span>
            <div class="usage-op-actions">
              <RowActionButton
                title="Move up"
                aria-label="Move up"
                :disabled="index === 0"
                @click.stop="moveFilter(index, -1)"
              >↑</RowActionButton>
              <RowActionButton
                title="Move down"
                aria-label="Move down"
                :disabled="index === entries.length - 1"
                @click.stop="moveFilter(index, 1)"
              >↓</RowActionButton>
              <RowActionButton danger title="Remove" aria-label="Remove" @click.stop="removeFilter(index)">
                ×
              </RowActionButton>
            </div>
          </div>
        </template>
        <div class="usage-op-body">
          <template v-if="entry.type === 'adjust'">
            <label class="usage-op-field">
              <span>Hue</span>
              <input v-model.number="entry.hue" type="number" min="-180" max="180" step="1" />
            </label>
            <label class="usage-op-field">
              <span>Contrast</span>
              <input v-model.number="entry.contrast" type="number" min="-100" max="100" step="1" />
            </label>
            <label class="usage-op-field">
              <span>Luminance</span>
              <input v-model.number="entry.luminance" type="number" min="-100" max="100" step="1" />
            </label>
          </template>
          <template v-else-if="entry.type === 'replace_color'">
            <div v-for="(mapping, mappingIndex) in entry.mappings" :key="mappingIndex" class="usage-mapping">
              <PaletteColorPicker v-model="mapping.from" />
              <PaletteColorPicker v-model="mapping.to" align="right" />
              <button
                type="button"
                class="usage-filter-remove"
                title="Remove color"
                :disabled="entry.mappings.length <= 1"
                @click="removeMapping(entry, mappingIndex)"
              >×</button>
            </div>
            <button type="button" class="usage-filter-add" @click="addMapping(entry)">+ Add color</button>
          </template>
          <template v-else-if="entry.type === 'dither'">
            <label class="usage-op-field">
              <span>Matrix</span>
              <select v-model="entry.mode">
                <option value="bayer2">Bayer 2×2</option>
                <option value="bayer3">Bayer 3×3</option>
                <option value="bayer4">Bayer 4×4</option>
                <option value="nearest">Nearest color</option>
              </select>
            </label>
          </template>
          <template v-else-if="entry.type === 'pixelate'">
            <label class="usage-op-field">
              <span>Block size (px)</span>
              <input v-model.number="entry.size" type="number" min="1" max="64" step="1" />
            </label>
          </template>
          <template v-else-if="entry.type === 'rotate'">
            <label class="usage-op-field">
              <span>Angle</span>
              <select v-model.number="entry.angle">
                <option :value="90">90°</option>
                <option :value="180">180°</option>
                <option :value="270">270°</option>
              </select>
            </label>
          </template>
        </div>
      </AccordionSection>
    </template>
  </div>
</template>

<style scoped>
.usage-filters {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.usage-filters-head,
.usage-op-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.usage-filters-head {
  justify-content: space-between;
}
.usage-filter-preset {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-0);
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
