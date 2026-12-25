<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AccordionSection from '@/components/AccordionSection.vue'
import AddMenu, { type AddMenuItem } from '@/components/AddMenu.vue'
import FilterOpFields from '@/components/FilterOpFields.vue'
import RowActionButton from '@/components/RowActionButton.vue'
import type { UsageFilter } from '@/game/codefunPng'
import {
  FILTER_OP_OPTIONS,
  filterOpLabel,
} from '@/components/filterOps'

const props = withDefaults(defineProps<{
  modelValue: UsageFilter[]
  presets?: Array<{ id: string; name: string }>
  openFirst?: boolean
}>(), {
  presets: () => [],
  openFirst: false,
})

const emit = defineEmits<{
  'update:modelValue': [value: UsageFilter[]]
}>()

const entries = computed(() => props.modelValue)
const openEntries = ref<boolean[]>(
  props.modelValue.map((_, index) => props.openFirst && index === 0),
)

watch(
  () => props.modelValue.length,
  (length) => {
    if (openEntries.value.length === length) return
    const next = openEntries.value.slice(0, length)
    while (next.length < length) next.push(false)
    openEntries.value = next
  },
)

const addItems = computed<AddMenuItem[]>(() => [
  ...props.presets.map((preset) => ({
    id: `preset:${preset.id}`,
    label: `Preset: ${preset.name}`,
    iconPaths: ['M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2Z', 'M8 5v3l2 2'],
  })),
  ...FILTER_OP_OPTIONS.map((option) => ({
    id: option.id,
    label: option.label,
    iconPaths: option.iconPaths,
  })),
])

function addEntry(id: string): void {
  const next = [...entries.value]
  let open = true
  if (id.startsWith('preset:')) {
    next.push({ preset: id.slice('preset:'.length) })
    open = false
  } else {
    const option = FILTER_OP_OPTIONS.find((entry) => entry.id === id)
    if (!option) return
    next.push(option.create())
  }
  openEntries.value = [...openEntries.value, open]
  emit('update:modelValue', next)
}

function removeEntry(index: number): void {
  const next = [...entries.value]
  next.splice(index, 1)
  openEntries.value.splice(index, 1)
  emit('update:modelValue', next)
}

function moveEntry(index: number, delta: number): void {
  const target = index + delta
  if (target < 0 || target >= entries.value.length) return
  const next = [...entries.value]
  const [entry] = next.splice(index, 1)
  if (entry) next.splice(target, 0, entry)
  const open = openEntries.value[index]
  openEntries.value.splice(index, 1)
  if (open !== undefined) openEntries.value.splice(target, 0, open)
  emit('update:modelValue', next)
}
</script>

<template>
  <section class="filter-ops-pane">
    <div class="filter-ops-head">
      <strong>Operations</strong>
      <div class="filter-ops-head-right">
        <span>{{ entries.length }}</span>
        <AddMenu :items="addItems" @select="addEntry" />
      </div>
    </div>
    <p v-if="!entries.length" class="filter-ops-empty">No operation yet.</p>
    <template v-for="(entry, index) in entries" :key="index">
      <div v-if="'preset' in entry" class="filter-op-preset">
        <span class="filter-op-title">{{ index + 1 }}.</span>
        <select v-model="entry.preset" aria-label="Global filter preset">
          <option v-for="preset in presets" :key="preset.id" :value="preset.id">
            {{ preset.name }}
          </option>
        </select>
        <div class="filter-op-move">
          <RowActionButton
            title="Move up"
            aria-label="Move up"
            :disabled="index === 0"
            @click.stop="moveEntry(index, -1)"
          >↑</RowActionButton>
          <RowActionButton
            title="Move down"
            aria-label="Move down"
            :disabled="index === entries.length - 1"
            @click.stop="moveEntry(index, 1)"
          >↓</RowActionButton>
          <RowActionButton danger title="Remove filter" aria-label="Remove filter" @click.stop="removeEntry(index)">
            ×
          </RowActionButton>
        </div>
      </div>
      <AccordionSection
        v-else
        :open="openEntries[index] === true"
        @update:open="openEntries[index] = $event"
      >
        <template #header>
          <div class="filter-op-header">
            <span class="filter-op-title">{{ index + 1 }}. {{ filterOpLabel(entry) }}</span>
            <div class="filter-op-move">
              <RowActionButton
                title="Move up"
                aria-label="Move up"
                :disabled="index === 0"
                @click.stop="moveEntry(index, -1)"
              >↑</RowActionButton>
              <RowActionButton
                title="Move down"
                aria-label="Move down"
                :disabled="index === entries.length - 1"
                @click.stop="moveEntry(index, 1)"
              >↓</RowActionButton>
              <RowActionButton danger title="Remove" aria-label="Remove" @click.stop="removeEntry(index)">
                ×
              </RowActionButton>
            </div>
          </div>
        </template>
        <div class="filter-op-body">
          <FilterOpFields :op="entry" />
        </div>
      </AccordionSection>
    </template>
  </section>
</template>

<style scoped>
.filter-ops-pane {
  display: flex;
  min-width: 0;
  flex: 1 1 260px;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-2);
}
.filter-ops-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: calc(12px * var(--editor-text-scale, 1));
}
.filter-ops-head span {
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}
.filter-ops-head-right {
  display: flex;
  align-items: center;
  gap: 8px;
}
.filter-ops-empty {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  line-height: 1.4;
}
.filter-op-preset {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 4px 6px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 4px;
  background: var(--ed-surface-2);
}
.filter-op-preset select {
  flex: 1;
  min-width: 0;
  padding: 5px 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1));
  font-family: system-ui, sans-serif;
}
.filter-op-header {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.filter-op-title {
  overflow: hidden;
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}
.filter-op-move {
  display: flex;
  flex: 0 0 auto;
  gap: 3px;
}
.filter-op-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
</style>
