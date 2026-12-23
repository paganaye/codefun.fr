<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import type { GameEffectAsset } from '@/game/api'
import { JS_EFFECT_TEMPLATES, type JsEffectTemplate } from '@/game/ui/effects/catalog'
import CustomDataEditor from '@/components/CustomDataEditor.vue'
import PreviewSourceControl from '@/components/PreviewSourceControl.vue'
import VisualEffectPreviewCanvas from '@/components/VisualEffectPreviewCanvas.vue'
import type { PreviewAsset, PreviewSourceSelection } from '@/components/previewSource'
import { useEditorDocumentGuard } from '@/editor/editorDocuments'

const props = defineProps<{
  preset: GameEffectAsset | null
  assets?: PreviewAsset[]
  tabId?: string
  save: (meta: GameEffectAsset) => Promise<GameEffectAsset | null>
}>()

const currentId = ref(props.preset?.id ?? '')
const name = ref(props.preset?.name ?? 'New visual effect')
const selectedId = ref('')
const duration = ref(0.5)
const params = ref<Record<string, unknown>>({})
const previewSource = ref<PreviewSourceSelection>({
  mode: 'calibration',
  assetId: '',
  variant: 0,
})
const applyingSave = ref(false)

const template = computed<JsEffectTemplate | null>(
  () => JS_EFFECT_TEMPLATES.find((entry) => entry.id === selectedId.value) ?? null,
)
const paramDefinitions = computed(
  () => template.value?.params.map((entry) => entry.definition) ?? [],
)
function cloneValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneValue)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, cloneValue(entry)]),
    )
  }
  return value
}

function defaultParams(entry: JsEffectTemplate): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const param of entry.params) {
    if (param.defaultValue !== undefined) {
      result[param.definition.name] = cloneValue(param.defaultValue)
    }
  }
  return result
}

function resetFromPreset(): void {
  const preset = props.preset
  const entry =
    JS_EFFECT_TEMPLATES.find((candidate) => candidate.id === preset?.preset) ??
    JS_EFFECT_TEMPLATES[0] ??
    null
  currentId.value = preset?.id ?? ''
  name.value = preset?.name ?? 'New visual effect'
  selectedId.value = entry?.id ?? ''
  duration.value = Math.max(0.1, Number(preset?.duration ?? entry?.duration ?? 0.5))
  params.value = preset?.params
    ? cloneValue(preset.params) as Record<string, unknown>
    : entry
      ? defaultParams(entry)
      : {}
}

function chooseTemplate(id: string): void {
  const entry = JS_EFFECT_TEMPLATES.find((candidate) => candidate.id === id)
  if (!entry) return
  selectedId.value = entry.id
  duration.value = entry.duration
  params.value = defaultParams(entry)
}

const {
  schedule: scheduleAutoSave,
  flush: flushAutoSave,
  cancel: cancelAutoSave,
} = useDebouncedSave({
  delay: 500,
  label: () => `visual effect "${currentId.value || name.value || 'new'}"`,
  save: async () => {
    const entry = template.value
    const cleanName = name.value.trim().slice(0, 80)
    if (!entry || !cleanName || !currentId.value) return false
    const cleanParams: Record<string, unknown> = {}
    for (const param of entry.params) {
      const value = params.value[param.definition.name]
      if (value !== undefined && value !== '') cleanParams[param.definition.name] = value
    }
    const meta: GameEffectAsset = {
      format: 'codefun-effect@1',
      id: currentId.value,
      name: cleanName,
      kind: 'js',
      duration: Math.max(0.1, Number(duration.value) || entry.duration),
      preset: entry.id,
      ...(Object.keys(cleanParams).length ? { params: cleanParams } : {}),
    }
    const saved = await props.save(meta)
    if (!saved) return false
    applyingSave.value = true
    currentId.value = saved.id
    name.value = saved.name
    await nextTick()
    applyingSave.value = false
    return true
  },
})

resetFromPreset()

watch(
  [name, selectedId, duration, params],
  () => {
    if (!applyingSave.value) scheduleAutoSave()
  },
  { deep: true },
)

watch(
  () => props.preset?.id,
  (next, previous) => {
    if (next && next !== previous) resetFromPreset()
  },
)

useEditorDocumentGuard(
  () => props.tabId,
  {
    flush: () => flushAutoSave(),
    discard: () => cancelAutoSave(),
    getName: () => name.value,
    setName: (value) => {
      name.value = value.slice(0, 80)
    },
    getKind: () => 'Visual effect',
  },
)
</script>

<template>
  <div class="visual-effect-editor">
    <section class="visual-effect-fields">
      <header>
        <strong>Operations</strong>
      </header>
      <label class="visual-effect-field">
        <span>Script</span>
        <select :value="selectedId" @change="chooseTemplate(($event.target as HTMLSelectElement).value)">
          <option v-for="entry in JS_EFFECT_TEMPLATES" :key="entry.id" :value="entry.id">
            {{ entry.label }}
          </option>
        </select>
      </label>
      <label class="visual-effect-field visual-effect-duration">
        <span>Duration (s)</span>
        <input v-model.number="duration" type="number" min="0.1" step="0.1" />
      </label>
      <CustomDataEditor
        v-if="paramDefinitions.length"
        :model-value="params"
        :definitions="paramDefinitions"
        mode="fields"
        @update:model-value="params = $event ?? {}"
      />
      <p v-else class="visual-effect-empty">This script has no parameters.</p>
    </section>

    <section class="visual-effect-preview-pane">
      <header>
        <strong>Preview</strong>
        <span>{{ template?.label ?? 'Visual effect' }}</span>
      </header>
      <PreviewSourceControl v-model="previewSource" :assets="assets ?? []" />
      <VisualEffectPreviewCanvas
        :preset-id="selectedId"
        :duration="duration"
        :params="params"
        :source="previewSource"
        :assets="assets ?? []"
      />
    </section>

  </div>
</template>

<style scoped>
.visual-effect-editor {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 12px;
  padding: 10px;
  overflow: auto;
  color: var(--ed-text);
}

.visual-effect-preview-pane,
.visual-effect-fields {
  display: flex;
  min-width: 0;
  flex: 1 1 280px;
  flex-direction: column;
  gap: 10px;
  padding: 10px;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-2);
}

.visual-effect-preview-pane {
  max-width: 440px;
}

.visual-effect-preview-pane header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.visual-effect-preview-pane header strong,
.visual-effect-fields header strong {
  color: var(--ed-accent);
  font-size: calc(13px * var(--editor-text-scale, 1));
}

.visual-effect-preview-pane header span {
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}


.visual-effect-field {
  display: flex;
  max-width: 520px;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-transform: uppercase;
}

.visual-effect-field input,
.visual-effect-field select {
  padding: 7px 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(13px * var(--editor-text-scale, 1));
  font-family: system-ui, sans-serif;
  text-transform: none;
}

.visual-effect-duration {
  max-width: 180px;
}

.visual-effect-empty {
  margin: 0;
  color: var(--ed-text-muted);
}
</style>
