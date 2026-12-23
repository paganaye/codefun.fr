<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import {
  CUSTOM_VAR_NAME_PATTERN,
  CUSTOM_VAR_TARGET_LABELS,
  CUSTOM_VAR_TYPES,
  CUSTOM_VAR_TYPE_LABELS,
  defaultCustomVarsFor,
  type CustomVarDefinition,
  type CustomVarTarget,
  type CustomVarType,
} from '@/game/customVars'

interface VarRow {
  id: number
  name: string
  type: CustomVarType
  multiple: boolean
  mandatory: boolean
  condition: string
  choices: string
  fixed: boolean
}

const props = defineProps<{
  open: boolean
  target: CustomVarTarget
  value: CustomVarDefinition[] | null
  error?: string
}>()

const emit = defineEmits<{
  cancel: []
  confirm: [definitions: CustomVarDefinition[]]
}>()

const rows = reactive<VarRow[]>([])
let nextRowId = 1
const FIXED_NAMES = new Set(['category', 'tags'])

function toRow(entry: CustomVarDefinition, fixed: boolean): VarRow {
  return {
    id: nextRowId++,
    name: entry.name,
    type: entry.type,
    multiple: entry.multiple === true,
    mandatory: entry.mandatory === true,
    condition: entry.condition ?? '',
    choices: (entry.choices ?? []).join(', '),
    fixed,
  }
}

function makeRows(value: CustomVarDefinition[] | null | undefined): VarRow[] {
  const source = value ?? defaultCustomVarsFor(props.target)
  const defaults = defaultCustomVarsFor(props.target)
  const fixed: VarRow[] = []
  for (const name of ['category', 'tags']) {
    const saved = source.find((entry) => entry.name === name)
    const definition = saved ?? defaults.find((entry) => entry.name === name)
    if (definition) fixed.push(toRow(definition, true))
  }
  const rest = source
    .filter((entry) => !FIXED_NAMES.has(entry.name))
    .map((entry) => toRow(entry, false))
  return [...fixed, ...rest]
}

watch(
  () => [props.open, props.target, props.value] as const,
  ([open]) => {
    if (!open) return
    rows.splice(0, rows.length, ...makeRows(props.value))
  },
  { immediate: true, deep: true },
)

function parseChoices(raw: string): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of raw.split(',')) {
    const value = part.trim()
    if (!value || seen.has(value)) continue
    seen.add(value)
    result.push(value)
  }
  return result
}

const validationError = computed(() => {
  const names = new Set<string>()
  for (const row of rows) {
    const name = row.name.trim()
    if (!CUSTOM_VAR_NAME_PATTERN.test(name)) {
      return `Variable name "${row.name}" is invalid.`
    }
    if (names.has(name)) return `Duplicate variable "${name}".`
    names.add(name)
    if (!row.fixed) {
      const condition = row.condition.trim()
      if (condition && !CUSTOM_VAR_NAME_PATTERN.test(condition)) {
        return `Condition "${row.condition}" is invalid.`
      }
    }
  }
  return ''
})

function addVariable(): void {
  const names = new Set(rows.map((row) => row.name.trim()))
  let index = 1
  while (names.has(`variable${index}`)) index += 1
  rows.push({
    id: nextRowId++,
    name: `variable${index}`,
    type: 'boolean',
    multiple: false,
    mandatory: false,
    condition: '',
    choices: '',
    fixed: false,
  })
}

function removeVariable(id: number): void {
  const index = rows.findIndex((row) => row.id === id && !row.fixed)
  if (index >= 0) rows.splice(index, 1)
}

function moveVariable(index: number, direction: -1 | 1): void {
  if (rows[index]?.fixed) return
  const nextIndex = index + direction
  if (nextIndex < 2 || nextIndex >= rows.length) return
  const [entry] = rows.splice(index, 1)
  if (!entry) return
  rows.splice(nextIndex, 0, entry)
}

function confirm(): void {
  if (validationError.value) return
  emit('confirm', rows.map((row) => ({
    name: row.name.trim(),
    type: row.type,
    ...(row.multiple ? { multiple: true } : {}),
    ...(row.type === 'choice' ? { choices: parseChoices(row.choices) } : {}),
    ...(!row.fixed && row.mandatory ? { mandatory: true } : {}),
    ...(!row.fixed && row.condition.trim() ? { condition: row.condition.trim() } : {}),
  })))
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="custom-backdrop" @click.self="emit('cancel')">
      <section
        class="custom-dialog"
        role="dialog"
        aria-modal="true"
        :aria-label="`Custom variables for ${CUSTOM_VAR_TARGET_LABELS[target]}`"
      >
        <header>
          <div>
            <h3>Custom variables for {{ CUSTOM_VAR_TARGET_LABELS[target] }}</h3>
            <p>Declared fields shown in the matching object editors.</p>
          </div>
          <button type="button" class="ui-dialog-close" aria-label="Close" @click="emit('cancel')">
            ×
          </button>
        </header>

        <div class="custom-table-wrap">
          <div v-if="rows.length" class="custom-table">
            <div class="custom-row custom-row--head">
              <span></span>
              <span>Name</span>
              <span>Type</span>
              <span>Multiple</span>
              <span>Required</span>
              <span>Condition</span>
              <span>Choices</span>
              <span></span>
            </div>
            <div v-for="(row, index) in rows" :key="row.id" class="custom-row">
              <span class="custom-order">
                <button
                  type="button"
                  title="Move up"
                  aria-label="Move up"
                  :disabled="row.fixed || index <= 2"
                  @click="moveVariable(index, -1)"
                >
                  ↑
                </button>
                <button
                  type="button"
                  title="Move down"
                  aria-label="Move down"
                  :disabled="row.fixed || index === rows.length - 1"
                  @click="moveVariable(index, 1)"
                >
                  ↓
                </button>
              </span>
              <input
                v-model="row.name"
                type="text"
                spellcheck="false"
                aria-label="Variable name"
                :disabled="row.fixed"
              />
              <select v-model="row.type" aria-label="Variable type" :disabled="row.fixed">
                <option v-for="type in CUSTOM_VAR_TYPES" :key="type" :value="type">
                  {{ CUSTOM_VAR_TYPE_LABELS[type] }}
                </option>
              </select>
              <label class="custom-check">
                <input
                  v-model="row.multiple"
                  type="checkbox"
                  aria-label="Multiple values"
                  :disabled="row.fixed"
                />
              </label>
              <label class="custom-check">
                <input
                  v-model="row.mandatory"
                  type="checkbox"
                  aria-label="Mandatory"
                  :disabled="row.fixed"
                />
              </label>
              <input
                v-model="row.condition"
                type="text"
                spellcheck="false"
                placeholder="optional field"
                aria-label="Condition"
                :disabled="row.fixed"
              />
              <input
                v-if="row.type === 'choice'"
                v-model="row.choices"
                type="text"
                spellcheck="false"
                placeholder="common, rare, epic"
                aria-label="Choices"
              />
              <span v-else class="custom-empty-cell">-</span>
              <button
                v-if="!row.fixed"
                type="button"
                class="custom-remove"
                title="Remove variable"
                aria-label="Remove variable"
                @click="removeVariable(row.id)"
              >
                ×
              </button>
              <span v-else class="custom-lock" title="Required variable">*</span>
            </div>
          </div>
          <p v-else class="custom-empty">No variables for this type.</p>
        </div>

        <p v-if="validationError" class="custom-error">{{ validationError }}</p>
        <p v-else-if="error" class="custom-error">{{ error }}</p>

        <div class="custom-footer">
          <button type="button" class="ui-button" @click="addVariable">+ Add variable</button>
          <span class="custom-actions">
            <button type="button" class="ui-button" @click="emit('cancel')">Cancel</button>
            <button
              type="button"
              class="ui-button ui-button--primary"
              :disabled="Boolean(validationError)"
              @click="confirm"
            >
              Save
            </button>
          </span>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.custom-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 78%);
}

.custom-dialog {
  display: flex;
  width: min(980px, 100%);
  max-height: min(86vh, 720px);
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-1);
  box-shadow: 0 18px 60px rgb(0 0 0 / 65%);
}

.custom-dialog header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.custom-dialog h3 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(17px * var(--editor-text-scale, 1));
}

.custom-dialog header p {
  margin: 3px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.custom-table-wrap {
  min-height: 150px;
  overflow: auto;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-0);
}

.custom-table {
  display: flex;
  min-width: 900px;
  flex-direction: column;
}

.custom-row {
  display: grid;
  grid-template-columns: 42px minmax(110px, 1fr) 120px 58px 58px minmax(100px, 1fr) minmax(130px, 1.3fr) 30px;
  align-items: center;
  gap: 7px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--ed-border-soft);
}

.custom-row:last-child {
  border-bottom: 0;
}

.custom-row--head {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.custom-row input[type='text'],
.custom-row select {
  min-width: 0;
  padding: 5px 7px;
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.custom-row input:disabled,
.custom-row select:disabled {
  color: var(--ed-text-muted);
  opacity: 0.8;
}

.custom-order {
  display: flex;
  gap: 2px;
}

.custom-order button,
.custom-remove {
  display: grid;
  width: 22px;
  height: 22px;
  place-items: center;
  padding: 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.custom-order button:disabled {
  opacity: 0.35;
  cursor: default;
}

.custom-remove {
  color: var(--ed-danger-soft);
}

.custom-lock {
  color: var(--ed-accent);
  font-size: calc(13px * var(--editor-text-scale, 1));
  text-align: center;
}

.custom-check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.custom-empty-cell {
  color: #4f5f8d;
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-align: center;
}

.custom-empty {
  margin: 0;
  padding: 20px;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-align: center;
}

.custom-error {
  margin: 0;
  color: var(--ed-danger);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.custom-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.custom-actions {
  display: flex;
  gap: 8px;
}
</style>
