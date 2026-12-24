<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  CUSTOM_VAR_TYPE_LABELS,
  type CustomVarDefinition,
  type CustomVarOption,
  type CustomVarType,
} from '@/game/customVars'

const props = withDefaults(defineProps<{
  modelValue?: Record<string, unknown> | null
  definitions: CustomVarDefinition[]
  /** `fields` renders only declared fields, without category, tags or free extras. `meta` renders only category and tags. */
  mode?: 'custom' | 'fields' | 'meta'
  /** Built-in fields used to evaluate declaration conditions. */
  context?: Record<string, unknown> | null
  itemOptions?: CustomVarOption[]
  characterOptions?: CustomVarOption[]
  /** Standard single category carried by every editable object. */
  category?: string
  /** Standard tags array carried by every editable object. */
  tags?: string[]
}>(), {
  mode: 'custom',
  modelValue: null,
  context: null,
  itemOptions: () => [],
  characterOptions: () => [],
  category: '',
  tags: () => [],
})

const emit = defineEmits<{
  'update:modelValue': [value: Record<string, unknown> | undefined]
  'update:category': [value: string | undefined]
  'update:tags': [value: string[]]
}>()

const declaredNames = computed(() => new Set(props.definitions.map((entry) => entry.name)))
const extraEntries = computed<Array<[string, unknown]>>(() =>
  props.mode === 'custom'
    ? Object.entries(props.modelValue ?? {}).filter(([key]) => !declaredNames.value.has(key))
    : [],
)

function isConditionActive(definition: CustomVarDefinition): boolean {
  const condition = definition.condition?.trim()
  if (!condition) return true
  if (props.context && condition in props.context) return Boolean(props.context[condition])
  return Boolean(props.modelValue?.[condition])
}

const categoryDefinition = computed(() =>
  props.definitions.find((entry) => entry.name === 'category') ?? null,
)
const tagsDefinition = computed(() =>
  props.definitions.find((entry) => entry.name === 'tags') ?? null,
)
const categoryChoices = computed(() => categoryDefinition.value?.choices ?? [])
const availableTagChoices = computed(() => tagsDefinition.value?.choices ?? [])
const visibleDefinitions = computed(() =>
  props.mode === 'meta'
    ? []
    : props.definitions.filter((entry) =>
        entry.name !== 'category' && entry.name !== 'tags' && isConditionActive(entry),
      ),
)

function update(name: string, value: unknown): void {
  const next: Record<string, unknown> = { ...(props.modelValue ?? {}) }
  if (value === undefined) delete next[name]
  else next[name] = value
  emit('update:modelValue', Object.keys(next).length ? next : undefined)
}

function emitObject(next: Record<string, unknown>): void {
  emit('update:modelValue', Object.keys(next).length ? next : undefined)
}

function formatExtraValue(value: unknown): string {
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

function parseExtraValue(raw: string): unknown {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  try {
    return JSON.parse(trimmed)
  } catch {
    return raw
  }
}

function addExtra(): void {
  const next: Record<string, unknown> = { ...(props.modelValue ?? {}) }
  let index = 1
  while (`custom${index}` in next || declaredNames.value.has(`custom${index}`)) index += 1
  next[`custom${index}`] = ''
  emitObject(next)
}

function renameExtra(index: number, event: Event): void {
  const entry = extraEntries.value[index]
  if (!entry) return
  const [oldKey] = entry
  const newKey = (event.target as HTMLInputElement).value.trim()
  if (newKey === oldKey) return
  const next: Record<string, unknown> = { ...(props.modelValue ?? {}) }
  const value = next[oldKey]
  delete next[oldKey]
  if (newKey) next[newKey] = value
  emitObject(next)
}

function setExtraValue(key: string, event: Event): void {
  const next: Record<string, unknown> = { ...(props.modelValue ?? {}) }
  next[key] = parseExtraValue((event.target as HTMLInputElement).value)
  emitObject(next)
}

function removeExtra(key: string): void {
  const next: Record<string, unknown> = { ...(props.modelValue ?? {}) }
  delete next[key]
  emitObject(next)
}

function asText(value: unknown): string {
  if (value === null || value === undefined) return ''
  return typeof value === 'string' ? value : String(value)
}

function asNumberInput(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

function onNumberInput(name: string, event: Event): void {
  const raw = (event.target as HTMLInputElement).value.trim()
  if (!raw) {
    update(name, undefined)
    return
  }
  const parsed = Number(raw)
  if (!Number.isFinite(parsed)) return
  update(name, parsed)
}

function onTextInput(name: string, event: Event): void {
  update(name, (event.target as HTMLInputElement | HTMLTextAreaElement).value)
}

function parseTags(event: Event): string[] {
  return (event.target as HTMLInputElement).value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function onCategorySelect(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  emit('update:category', value || undefined)
}

function onCategoryInput(event: Event): void {
  const value = (event.target as HTMLInputElement).value.trim()
  emit('update:category', value || undefined)
}

function tagChoices(current: string[]): string[] {
  const seen = new Set<string>()
  const choices: string[] = []
  for (const tag of [...availableTagChoices.value, ...current]) {
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    choices.push(tag)
  }
  return choices
}

function toggleStringArray(current: string[], value: string): string[] {
  const next = [...current]
  const index = next.indexOf(value)
  if (index >= 0) next.splice(index, 1)
  else next.push(value)
  return next
}

function onStandardTagClick(tag: string): void {
  emit('update:tags', toggleStringArray(props.tags, tag))
}

const addingTag = ref(false)
const newTagDraft = ref('')
const newTagInput = ref<HTMLInputElement | null>(null)

function beginAddTag(): void {
  if (addingTag.value) {
    newTagInput.value?.focus()
    return
  }
  addingTag.value = true
  newTagDraft.value = ''
  void nextTick(() => newTagInput.value?.focus())
}

function cancelAddTag(): void {
  addingTag.value = false
  newTagDraft.value = ''
}

function commitTag(): void {
  const tag = newTagDraft.value.trim()
  if (tag && !props.tags.includes(tag)) {
    emit('update:tags', [...props.tags, tag])
  }
  cancelAddTag()
}

function onChoiceSelect(name: string, event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  update(name, value || undefined)
}

function onMultiRefSelect(name: string, event: Event): void {
  const select = event.target as HTMLSelectElement
  update(name, [...select.selectedOptions].map((option) => option.value))
}

function onRefSelect(name: string, event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  update(name, value || undefined)
}

function refOptions(type: CustomVarType): CustomVarOption[] {
  return type === 'item' ? props.itemOptions : props.characterOptions
}

function refValueOptions(current: unknown, options: CustomVarOption[]): CustomVarOption[] {
  const value = typeof current === 'string' ? current : ''
  if (!value || options.some((option) => option.id === value)) return options
  return [{ id: value, name: value }, ...options]
}

function multiRefOptions(current: unknown, options: CustomVarOption[]): CustomVarOption[] {
  const result = [...options]
  for (const id of asStringArray(current)) {
    if (!result.some((option) => option.id === id)) result.push({ id, name: id })
  }
  return result
}

function onStringArrayText(name: string, event: Event): void {
  update(name, parseTags(event))
}

function addPrimitiveArrayValue(definition: CustomVarDefinition): void {
  const next = [...asArray(props.modelValue?.[definition.name])]
  if (definition.type === 'number') next.push(0)
  else if (definition.type === 'boolean') next.push(false)
  else next.push('')
  update(definition.name, next)
}

function setPrimitiveArrayValue(definition: CustomVarDefinition, index: number, value: unknown): void {
  const next = [...asArray(props.modelValue?.[definition.name])]
  next[index] = value
  update(definition.name, next)
}

function removePrimitiveArrayValue(definition: CustomVarDefinition, index: number): void {
  const next = [...asArray(props.modelValue?.[definition.name])]
  next.splice(index, 1)
  update(definition.name, next)
}

function primitiveArrayInput(def: CustomVarDefinition, value: unknown, event: Event): void {
  if (def.type === 'boolean') {
    setPrimitiveArrayValue(def, asArray(props.modelValue?.[def.name]).indexOf(value), (event.target as HTMLInputElement).checked)
    return
  }
  if (def.type === 'number') {
    const index = Number((event.target as HTMLInputElement).dataset.index)
    const raw = (event.target as HTMLInputElement).value.trim()
    setPrimitiveArrayValue(def, index, raw ? Number(raw) : 0)
    return
  }
  const index = Number((event.target as HTMLInputElement).dataset.index)
  setPrimitiveArrayValue(def, index, (event.target as HTMLInputElement).value)
}

function onChoiceChip(name: string, value: string): void {
  update(name, toggleStringArray(asStringArray(props.modelValue?.[name]), value))
}

function asChoiceValue(value: unknown): string {
  return typeof value === 'string' ? value : ''
}
</script>

<template>
  <section class="custom-data-editor">
    <header v-if="mode === 'custom'" class="custom-data-head">
      <span>Custom data (readable by scripts)</span>
      <button type="button" class="custom-data-add" @click="addExtra">+ Add</button>
    </header>

    <div v-if="mode === 'custom' || mode === 'meta'" class="custom-data-fields">
      <div class="custom-data-field">
        <div class="custom-data-label">
          <strong>category</strong>
          <span>single choice</span>
        </div>
        <div class="custom-data-control">
          <select
            v-if="categoryChoices.length"
            :value="category ?? ''"
            @change="onCategorySelect"
          >
            <option value="">None</option>
            <option v-for="choice in categoryChoices" :key="choice" :value="choice">
              {{ choice }}
            </option>
          </select>
          <input
            v-else
            type="text"
            :value="category ?? ''"
            placeholder="category"
            @input="onCategoryInput"
          />
        </div>
      </div>

      <div class="custom-data-field">
        <div class="custom-data-label">
          <strong>tags</strong>
          <span>multiple choice</span>
        </div>
        <div class="custom-data-control">
          <div class="custom-tag-editor">
            <div class="custom-tag-list">
              <button
                v-for="tag in tagChoices(tags)"
                :key="tag"
                type="button"
                class="custom-tag"
                :class="{ 'custom-tag--active': tags.includes(tag) }"
                :aria-pressed="tags.includes(tag)"
                @click="onStandardTagClick(tag)"
              >
                {{ tag }}
              </button>
              <input
                v-if="addingTag"
                ref="newTagInput"
                v-model="newTagDraft"
                type="text"
                class="custom-tag-input"
                placeholder="New tag"
                aria-label="New tag"
                @keydown.enter.prevent.stop="commitTag"
                @keydown.esc.prevent.stop="cancelAddTag"
                @blur="commitTag"
              />
            </div>
            <button
              type="button"
              class="custom-tag-add"
              :class="{ 'custom-tag-add--active': addingTag }"
              title="Add a custom tag"
              aria-label="Add a custom tag"
              :aria-expanded="addingTag"
              @mousedown.prevent
              @click="beginAddTag"
            >
              +
            </button>
          </div>
        </div>
      </div>
    </div>

    <p
      v-if="mode === 'custom' && !visibleDefinitions.length && !categoryDefinition && !tagsDefinition"
      class="custom-data-empty"
    >
      No custom variables declared.
    </p>

    <div v-if="visibleDefinitions.length" class="custom-data-fields">
      <div v-for="definition in visibleDefinitions" :key="definition.name" class="custom-data-field">
        <div class="custom-data-label">
          <strong>{{ definition.name }}</strong>
          <span>
            {{ CUSTOM_VAR_TYPE_LABELS[definition.type] }}{{ definition.multiple ? '[]' : '' }}
            <em v-if="definition.mandatory">required</em>
          </span>
        </div>

        <div class="custom-data-control">
          <template v-if="definition.multiple && (definition.type === 'boolean' || definition.type === 'number' || definition.type === 'string')">
            <div class="custom-array-list">
              <div
                v-for="(entry, index) in asArray(modelValue?.[definition.name])"
                :key="index"
                class="custom-array-row"
              >
                <input
                  v-if="definition.type === 'boolean'"
                  type="checkbox"
                  :checked="entry === true"
                  @change="setPrimitiveArrayValue(definition, index, ($event.target as HTMLInputElement).checked)"
                />
                <input
                  v-else-if="definition.type === 'number'"
                  type="number"
                  :data-index="index"
                  :value="asNumberInput(entry)"
                  @input="primitiveArrayInput(definition, entry, $event)"
                />
                <input
                  v-else
                  type="text"
                  :data-index="index"
                  :value="asText(entry)"
                  @input="primitiveArrayInput(definition, entry, $event)"
                />
                <button
                  type="button"
                  class="custom-array-remove"
                  title="Remove value"
                  aria-label="Remove value"
                  @click="removePrimitiveArrayValue(definition, index)"
                >
                  ×
                </button>
              </div>
              <button type="button" class="custom-array-add" @click="addPrimitiveArrayValue(definition)">
                + Add value
              </button>
            </div>
          </template>

          <label v-else-if="definition.type === 'boolean'" class="custom-data-check">
            <input
              type="checkbox"
              :checked="modelValue?.[definition.name] === true"
              @change="update(definition.name, ($event.target as HTMLInputElement).checked)"
            />
            <span>{{ modelValue?.[definition.name] === true ? 'Yes' : 'No' }}</span>
          </label>

          <input
            v-else-if="definition.type === 'number'"
            type="number"
            :value="asNumberInput(modelValue?.[definition.name])"
            @input="onNumberInput(definition.name, $event)"
          />

          <input
            v-else-if="definition.type === 'string'"
            type="text"
            :value="asText(modelValue?.[definition.name])"
            @input="onTextInput(definition.name, $event)"
          />

          <template v-else-if="definition.type === 'choice'">
            <div v-if="definition.multiple" class="custom-tag-list">
              <button
                v-for="choice in definition.choices ?? []"
                :key="choice"
                type="button"
                class="custom-tag"
                :class="{ 'custom-tag--active': asStringArray(modelValue?.[definition.name]).includes(choice) }"
                :aria-pressed="asStringArray(modelValue?.[definition.name]).includes(choice)"
                @click="onChoiceChip(definition.name, choice)"
              >
                {{ choice }}
              </button>
            </div>
            <select
              v-else
              :value="asChoiceValue(modelValue?.[definition.name])"
              @change="onChoiceSelect(definition.name, $event)"
            >
              <option value="">None</option>
              <option v-for="choice in definition.choices ?? []" :key="choice" :value="choice">
                {{ choice }}
              </option>
            </select>
          </template>

          <template v-else-if="definition.type === 'item' || definition.type === 'character'">
            <template v-if="definition.multiple">
              <select
                v-if="refOptions(definition.type).length || asStringArray(modelValue?.[definition.name]).length"
                multiple
                size="4"
                :value="asStringArray(modelValue?.[definition.name])"
                @change="onMultiRefSelect(definition.name, $event)"
              >
                <option
                  v-for="option in multiRefOptions(modelValue?.[definition.name], refOptions(definition.type))"
                  :key="option.id"
                  :value="option.id"
                >
                  {{ option.name }}
                </option>
              </select>
              <input
                v-else
                type="text"
                :value="asStringArray(modelValue?.[definition.name]).join(', ')"
                placeholder="ids, comma separated"
                @input="onStringArrayText(definition.name, $event)"
              />
            </template>
            <template v-else>
              <select
                v-if="refOptions(definition.type).length || typeof modelValue?.[definition.name] === 'string'"
                :value="asText(modelValue?.[definition.name])"
                @change="onRefSelect(definition.name, $event)"
              >
                <option value="">None</option>
                <option
                  v-for="option in refValueOptions(modelValue?.[definition.name], refOptions(definition.type))"
                  :key="option.id"
                  :value="option.id"
                >
                  {{ option.name }}
                </option>
              </select>
              <input
                v-else
                type="text"
                :value="asText(modelValue?.[definition.name])"
                placeholder="id"
                @input="onTextInput(definition.name, $event)"
              />
            </template>
          </template>
        </div>
      </div>
    </div>

    <div v-if="mode === 'custom' && extraEntries.length" class="custom-data-fields">
      <div
        v-for="([key, value], index) in extraEntries"
        :key="index"
        class="custom-data-field custom-data-field--extra"
      >
        <div class="custom-data-label custom-data-extra-key">
          <input
            type="text"
            :value="key"
            spellcheck="false"
            aria-label="Custom data key"
            @input="renameExtra(index, $event)"
          />
          <span>custom</span>
        </div>
        <div class="custom-data-control custom-data-extra-value">
          <input
            type="text"
            :value="formatExtraValue(value)"
            spellcheck="false"
            aria-label="Custom data value"
            @input="setExtraValue(key, $event)"
          />
          <button
            type="button"
            class="custom-array-remove"
            title="Remove custom data"
            aria-label="Remove custom data"
            @click="removeExtra(key)"
          >
            ×
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.custom-data-editor {
  display: flex;
  flex-direction: column;
  gap: 7px;
  width: 100%;
}

.custom-data-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.custom-data-add {
  padding: 3px 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-4);
  color: var(--ed-accent);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.custom-data-add:hover {
  border-color: var(--ed-accent);
}

.custom-data-extra-key input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 5px 7px;
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: ui-monospace, SFMono-Regular, monospace;
}

.custom-data-extra-value {
  display: flex;
  align-items: center;
  gap: 5px;
}

.custom-data-extra-value input {
  flex: 1;
}

.custom-data-empty {
  margin: 0;
  padding: 7px 8px;
  border: 1px dashed var(--ed-border);
  border-radius: 4px;
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.custom-data-fields {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.custom-data-field {
  display: grid;
  grid-template-columns: minmax(110px, 0.8fr) minmax(160px, 1.2fr);
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-0);
}

.custom-data-label {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.custom-data-label strong {
  overflow: hidden;
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1));
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.custom-data-label span {
  color: var(--ed-text-muted);
  font-size: calc(9px * var(--editor-text-scale, 1));
}

.custom-data-label em {
  margin-left: 4px;
  color: var(--ed-accent);
  font-style: normal;
}

.custom-data-control {
  min-width: 0;
}

.custom-data-control input[type='text'],
.custom-data-control input[type='number'],
.custom-data-control select {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 5px 7px;
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.custom-data-control select[multiple] {
  min-height: 72px;
}

.custom-data-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.custom-tag-editor {
  display: flex;
  align-items: flex-start;
  gap: 6px;
}

.custom-tag-list {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  flex-wrap: wrap;
  gap: 4px;
}

.custom-tag {
  padding: 4px 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 12px;
  background: var(--ed-surface-3);
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.custom-tag:hover {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
  color: var(--ed-text);
}

.custom-tag--active {
  position: relative;
  padding-right: 19px;
  border-color: var(--ed-accent);
  background: var(--ed-surface-4);
  color: var(--ed-accent);
  font-weight: 600;
}

.custom-tag--active::after {
  position: absolute;
  top: 50%;
  right: 6px;
  color: var(--ed-danger-soft);
  content: '×';
  font-size: calc(13px * var(--editor-text-scale, 1));
  font-weight: 400;
  line-height: 1;
  opacity: 0;
  pointer-events: none;
  transform: translateY(-50%);
}

.custom-tag--active:hover::after,
.custom-tag--active:focus-visible::after {
  opacity: 1;
}

.custom-tag-add {
  display: grid;
  width: 26px;
  height: 26px;
  flex: 0 0 26px;
  place-items: center;
  padding: 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 12px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-size: calc(16px * var(--editor-text-scale, 1));
  line-height: 1;
  cursor: pointer;
}

.custom-tag-add:hover,
.custom-tag-add--active {
  border-color: var(--ed-accent);
  background: var(--ed-surface-4);
  color: var(--ed-accent);
}

.custom-tag-input {
  width: 104px;
  min-width: 0;
  padding: 4px 7px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 12px;
  background: var(--ed-surface-0);
  color: var(--ed-text);
  font: inherit;
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.custom-tag-input:focus {
  border-color: var(--ed-accent);
  outline: none;
}

.custom-array-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.custom-array-row {
  display: flex;
  align-items: center;
  gap: 5px;
}

.custom-array-row input[type='text'],
.custom-array-row input[type='number'] {
  flex: 1;
}

.custom-array-add,
.custom-array-remove {
  padding: 3px 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.custom-array-add {
  align-self: flex-start;
}

.custom-array-remove {
  color: var(--ed-danger-soft);
}

</style>
