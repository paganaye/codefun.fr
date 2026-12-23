<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import CustomDataEditor from '@/components/CustomDataEditor.vue'
import type { MapData } from '@/game/GameMap'
import { resizeMapData, type MapResizeAnchor } from '@/game/mapResize'
import type { MapSettingsRequest } from '@/game/mapSettings'
import type { CustomVarDefinition } from '@/game/customVars'

const props = defineProps<{
  open: boolean
  map: MapData | null
  music: Array<{ id: string; name: string }>
  customVars: CustomVarDefinition[]
}>()

const emit = defineEmits<{
  cancel: []
  confirm: [input: Omit<MapSettingsRequest, 'mapId'>]
}>()

const ANCHORS: Array<{
  id: MapResizeAnchor
  label: string
  rotation: number | null
}> = [
  { id: 'nw', label: 'North-west', rotation: -45 },
  { id: 'n', label: 'North', rotation: 0 },
  { id: 'ne', label: 'North-east', rotation: 45 },
  { id: 'w', label: 'West', rotation: -90 },
  { id: 'center', label: 'Center', rotation: null },
  { id: 'e', label: 'East', rotation: 90 },
  { id: 'sw', label: 'South-west', rotation: 225 },
  { id: 's', label: 'South', rotation: 180 },
  { id: 'se', label: 'South-east', rotation: 135 },
]

const draft = reactive({
  name: '',
  music: '',
  width: 1,
  height: 1,
  anchor: 'center' as MapResizeAnchor,
  category: '',
  tags: [] as string[],
  custom: undefined as Record<string, unknown> | undefined,
})

watch(
  () => [props.open, props.map?.id] as const,
  ([open]) => {
    if (!open || !props.map) return
    draft.name = props.map.name
    draft.music = props.map.music ?? ''
    draft.width = props.map.size.x
    draft.height = props.map.size.y
    draft.anchor = 'center'
    draft.category = props.map.category ?? ''
    draft.tags = [...(props.map.tags ?? [])]
    draft.custom = props.map.custom ? structuredClone(props.map.custom) : undefined
  },
  { immediate: true },
)

const musicOptions = computed(() => {
  const options = [...props.music]
  const current = props.map?.music ?? ''
  if (current && !options.some((item) => item.id === current)) {
    options.unshift({ id: current, name: current })
  }
  return options
})

const name = computed(() => draft.name.trim())
const width = computed(() => Math.trunc(Number(draft.width)))
const height = computed(() => Math.trunc(Number(draft.height)))
const valid = computed(() =>
  name.value.length >= 1 && name.value.length <= 80 &&
  Number.isInteger(width.value) && Number.isInteger(height.value) &&
  width.value >= 1 && width.value <= 256 &&
  height.value >= 1 && height.value <= 256,
)
const resized = computed(() =>
  Boolean(props.map) &&
  (width.value !== props.map!.size.x || height.value !== props.map!.size.y),
)
const changed = computed(() =>
  Boolean(props.map) &&
  (draft.music !== (props.map!.music ?? '') ||
    resized.value ||
    draft.category.trim() !== (props.map!.category ?? '') ||
    JSON.stringify(draft.tags) !== JSON.stringify(props.map!.tags ?? []) ||
    JSON.stringify(draft.custom ?? null) !== JSON.stringify(props.map!.custom ?? null)),
)
const preview = computed(() => {
  if (!props.map || !valid.value || !resized.value) return null
  return resizeMapData(props.map, width.value, height.value, draft.anchor)
})

function confirm(): void {
  if (!valid.value || !changed.value) return
  emit('confirm', {
    name: name.value,
    music: draft.music,
    width: width.value,
    height: height.value,
    anchor: draft.anchor,
    category: draft.category.trim() || undefined,
    tags: [...draft.tags],
    custom: draft.custom && Object.keys(draft.custom).length ? draft.custom : undefined,
  })
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="settings-backdrop" @click.self="emit('cancel')">
      <section class="settings-dialog" role="dialog" aria-modal="true" aria-label="Map settings">
        <header>
          <h3>Map settings</h3>
          <button type="button" class="ui-dialog-close" aria-label="Close" @click="emit('cancel')">
            ×
          </button>
        </header>

        <div class="settings-fields">
          <label>
            <span>Music</span>
            <select v-model="draft.music">
              <option value="">No music</option>
              <option v-for="item in musicOptions" :key="item.id" :value="item.id">
                {{ item.name }}
              </option>
            </select>
          </label>
        </div>

        <div class="settings-geometry">
          <div class="settings-size">
            <label>
              <span>Width</span>
              <input v-model.number="draft.width" type="number" min="1" max="256" step="1" />
            </label>
            <label>
              <span>Height</span>
              <input v-model.number="draft.height" type="number" min="1" max="256" step="1" />
            </label>
          </div>

          <div class="settings-anchor">
            <span class="settings-label">Resize anchor</span>
            <div class="settings-anchor-grid" role="group" aria-label="Resize anchor">
              <button
                v-for="anchor in ANCHORS"
                :key="anchor.id"
                type="button"
                class="settings-anchor-button"
                :class="{ 'settings-anchor-button--active': draft.anchor === anchor.id }"
                :title="anchor.label"
                :aria-label="anchor.label"
                :aria-pressed="draft.anchor === anchor.id"
                @click="draft.anchor = anchor.id"
              >
                <svg
                  v-if="anchor.rotation !== null"
                  class="settings-anchor-icon"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  :style="{ transform: `rotate(${anchor.rotation}deg)` }"
                >
                  <path d="M12 20V5M6 11l6-6 6 6" />
                </svg>
                <svg v-else class="settings-anchor-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="4" y="5" width="16" height="14" rx="1.5" />
                  <path d="M5 16l4-4 3 3 2-2 5 4" />
                  <circle cx="15.5" cy="9" r="1.2" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        <p v-if="preview" class="settings-preview">
          {{ preview.keptCells }} cells kept, {{ preview.removedCells }} removed.
          <template v-if="preview.dx || preview.dy">
            Existing content is shifted by {{ preview.dx }},{{ preview.dy }}.
          </template>
        </p>
        <p v-if="resized" class="settings-warning">
          Scripts and absolute coordinates are not rewritten.
        </p>

        <CustomDataEditor
          :model-value="draft.custom ?? null"
          :definitions="customVars"
          :context="{ name: draft.name, category: draft.category }"
          :category="draft.category"
          :tags="draft.tags"
          @update:model-value="draft.custom = $event"
          @update:category="draft.category = $event ?? ''"
          @update:tags="draft.tags = $event"
        />

        <footer class="settings-actions">
          <button type="button" class="ui-button" @click="emit('cancel')">Cancel</button>
          <button
            type="button"
            class="ui-button ui-button--primary"
            :disabled="!valid || !changed"
            @click="confirm"
          >
            Save
          </button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.settings-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 78%);
}

.settings-dialog {
  display: flex;
  width: min(560px, 100%);
  max-height: min(88vh, 760px);
  overflow: auto;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-1);
  box-shadow: 0 18px 60px rgb(0 0 0 / 65%);
}

.settings-dialog header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.settings-dialog h3 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(17px * var(--editor-text-scale, 1));
}

.settings-fields,
.settings-size {
  display: grid;
  gap: 10px;
}

.settings-fields {
  grid-template-columns: 1fr;
}

.settings-size {
  grid-template-columns: 1fr 1fr;
}

.settings-fields label,
.settings-size label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.settings-fields input,
.settings-fields select,
.settings-size input {
  padding: 7px 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(13px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.settings-geometry {
  display: flex;
  align-items: flex-end;
  gap: 14px;
  flex-wrap: wrap;
}

.settings-geometry .settings-size {
  min-width: 180px;
  flex: 1;
}

.settings-anchor {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 0 0 auto;
}

.settings-label {
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.settings-anchor-grid {
  display: grid;
  width: max-content;
  grid-template-columns: repeat(3, 40px);
  gap: 5px;
}

.settings-anchor-button {
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  padding: 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 8px;
  background: var(--ed-surface-3);
  color: #dbe5ff;
  cursor: pointer;
}

.settings-anchor-button:hover {
  border-color: var(--ed-link);
}

.settings-anchor-button--active {
  border-color: var(--ed-accent);
  background: #2b3f82;
  color: var(--ed-accent);
}

.settings-anchor-icon {
  width: 21px;
  height: 21px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.settings-preview {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.settings-warning {
  margin: 0;
  color: #d7b76d;
  font-size: calc(11px * var(--editor-text-scale, 1));
  line-height: 1.35;
}

.settings-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 2px;
}
</style>
