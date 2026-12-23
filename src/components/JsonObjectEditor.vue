<script setup lang="ts">
import { ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    modelValue?: Record<string, unknown> | null
    label?: string
    addLabel?: string
  }>(),
  {
    modelValue: null,
    label: 'Variables',
    addLabel: '+ Add variable',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: Record<string, unknown> | undefined]
}>()

type Mode = 'table' | 'json'

interface Row {
  id: number
  key: string
  value: string
}

const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
const mode = ref<Mode>('table')
const rows = ref<Row[]>([])
const jsonDraft = ref('')
const error = ref('')
let nextRowId = 1

function formatValue(value: unknown): string {
  if (typeof value === 'string') {
    try {
      JSON.parse(value)
      return JSON.stringify(value)
    } catch {
      return value
    }
  }
  return JSON.stringify(value) ?? 'null'
}

function parseValue(raw: string): unknown {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  try {
    return JSON.parse(trimmed)
  } catch {
    return raw
  }
}

function rowsFromObject(value: Record<string, unknown> | null | undefined): Row[] {
  return Object.entries(value ?? {}).map(([key, entry]) => ({
    id: nextRowId++,
    key,
    value: formatValue(entry),
  }))
}

function objectFromRows(): Record<string, unknown> | null {
  const entries: Array<[string, unknown]> = []
  const seen = new Set<string>()
  for (const row of rows.value) {
    const key = row.key.trim()
    if (!key) {
      error.value = 'Variable name is required.'
      return null
    }
    if (DANGEROUS_KEYS.has(key)) {
      error.value = `Variable name "${key}" is forbidden.`
      return null
    }
    if (seen.has(key)) {
      error.value = `Duplicate variable name: "${key}".`
      return null
    }
    seen.add(key)
    entries.push([key, parseValue(row.value)])
  }
  return Object.fromEntries(entries)
}

function emitRows(): void {
  const value = objectFromRows()
  if (!value) return
  error.value = ''
  emit('update:modelValue', Object.keys(value).length ? value : undefined)
}

function onRowKeyInput(): void {
  mode.value = 'table'
  emitRows()
}

function onRowValueInput(): void {
  mode.value = 'table'
  emitRows()
}

function addRow(): void {
  const taken = new Set(rows.value.map((row) => row.key.trim()))
  let index = 1
  while (taken.has(`variable${index}`)) index += 1
  rows.value.push({ id: nextRowId++, key: `variable${index}`, value: '' })
  mode.value = 'table'
  emitRows()
}

function removeRow(id: number): void {
  rows.value = rows.value.filter((row) => row.id !== id)
  emitRows()
}

function onJsonInput(event: Event): void {
  jsonDraft.value = (event.target as HTMLTextAreaElement).value
  if (!jsonDraft.value.trim()) {
    rows.value = []
    error.value = ''
    emit('update:modelValue', undefined)
    return
  }
  try {
    const parsed: unknown = JSON.parse(jsonDraft.value)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Expected a JSON object')
    }
    const object = parsed as Record<string, unknown>
    rows.value = rowsFromObject(object)
    error.value = ''
    emit('update:modelValue', Object.keys(object).length ? object : undefined)
  } catch {
    error.value = 'Invalid JSON object.'
  }
}

function switchMode(next: Mode): void {
  if (next === mode.value) return
  if (next === 'table') {
    try {
      const parsed: unknown = jsonDraft.value.trim() ? JSON.parse(jsonDraft.value) : {}
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Expected a JSON object')
      }
      rows.value = rowsFromObject(parsed as Record<string, unknown>)
      error.value = ''
    } catch {
      error.value = 'Fix the JSON before switching to table view.'
      return
    }
  } else {
    const value = objectFromRows()
    if (!value) return
    jsonDraft.value = JSON.stringify(value, null, 2)
    error.value = ''
  }
  mode.value = next
}

watch(
  () => props.modelValue,
  (value) => {
    const current = objectFromRows()
    if (current && JSON.stringify(current) === JSON.stringify(value ?? {})) return
    rows.value = rowsFromObject(value)
    jsonDraft.value = JSON.stringify(value ?? {}, null, 2)
    error.value = ''
  },
  { immediate: true, deep: true },
)
</script>

<template>
  <section class="json-object-editor">
    <header class="json-object-head">
      <span>{{ label }}</span>
      <span class="json-object-tabs">
        <button
          type="button"
          class="json-object-tab"
          :class="{ 'json-object-tab--active': mode === 'table' }"
          @click="switchMode('table')"
        >
          Table
        </button>
        <button
          type="button"
          class="json-object-tab"
          :class="{ 'json-object-tab--active': mode === 'json' }"
          @click="switchMode('json')"
        >
          JSON
        </button>
      </span>
    </header>

    <template v-if="mode === 'table'">
      <div v-if="rows.length" class="json-object-rows">
        <div class="json-object-row json-object-row--head">
          <span>Variable name</span>
          <span>Value</span>
          <span></span>
        </div>
        <div v-for="row in rows" :key="row.id" class="json-object-row">
          <input
            v-model="row.key"
            type="text"
            spellcheck="false"
            aria-label="Variable name"
            @input="onRowKeyInput"
          />
          <input
            v-model="row.value"
            type="text"
            spellcheck="false"
            aria-label="Variable value"
            @input="onRowValueInput"
          />
          <button type="button" class="json-object-remove" title="Remove variable" @click="removeRow(row.id)">
            ×
          </button>
        </div>
      </div>
      <p v-else class="json-object-empty">No variables.</p>
      <button type="button" class="ui-button json-object-add" @click="addRow">{{ addLabel }}</button>
    </template>

    <textarea
      v-else
      v-model="jsonDraft"
      class="json-object-json"
      rows="6"
      spellcheck="false"
      aria-label="JSON object"
      @input="onJsonInput"
    />

    <p v-if="error" class="json-object-error">{{ error }}</p>
  </section>
</template>

<style scoped>
.json-object-editor {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.json-object-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.json-object-tabs {
  display: inline-flex;
  gap: 3px;
}

.json-object-tab {
  padding: 3px 8px;
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-0);
  color: var(--ed-text-muted);
  font: inherit;
  cursor: pointer;
}

.json-object-tab:hover,
.json-object-tab--active {
  border-color: var(--ed-border-accent);
  background: var(--ed-surface-3);
  color: var(--ed-text);
}

.json-object-rows {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.json-object-row {
  display: grid;
  grid-template-columns: minmax(110px, 0.8fr) minmax(140px, 1.2fr) 26px;
  gap: 5px;
  align-items: center;
}

.json-object-row--head {
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.json-object-row input {
  min-width: 0;
  padding: 5px 7px;
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-0);
  color: var(--ed-text);
  font: inherit;
}

.json-object-row input:focus {
  border-color: var(--ed-border-accent);
  outline: none;
}

.json-object-remove {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--ed-danger-border);
  border-radius: 3px;
  background: transparent;
  color: var(--ed-danger-soft);
  font-size: calc(16px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.json-object-remove:hover {
  background: var(--ed-danger-bg);
}

.json-object-add {
  align-self: flex-start;
}

.json-object-json {
  width: 100%;
  box-sizing: border-box;
  padding: 6px 8px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-0);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); line-height: 1.45; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  resize: vertical;
}

.json-object-json:focus {
  border-color: var(--ed-border-accent);
  outline: none;
}

.json-object-empty {
  margin: 0;
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.json-object-error {
  margin: 0;
  color: var(--ed-danger-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
}
</style>
