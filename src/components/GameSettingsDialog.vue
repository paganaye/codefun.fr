<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import type { GameMeta } from '@/game/api'

const props = defineProps<{
  open: boolean
  game: GameMeta | null
  maps: Array<{ id: string; name: string }>
  error?: string
}>()

const emit = defineEmits<{
  cancel: []
  confirm: [input: {
    name: string
    description?: string
    author?: string
    language?: string
    mapChanges: 'personal' | 'shared'
    defaultMap: string
  }]
}>()

const draft = reactive({
  name: '',
  description: '',
  author: '',
  language: '',
  mapChanges: 'personal' as 'personal' | 'shared',
  defaultMap: '',
})

watch(
  () => [props.open, props.game?.id] as const,
  ([open]) => {
    if (!open || !props.game) return
    draft.name = props.game.name
    draft.description = props.game.description ?? ''
    draft.author = props.game.author ?? ''
    draft.language = props.game.language ?? ''
    draft.mapChanges = props.game.mapChanges
    draft.defaultMap = props.game.defaultMap
  },
  { immediate: true },
)

const mapOptions = computed(() => {
  const options = [...props.maps]
  if (draft.defaultMap && !options.some((entry) => entry.id === draft.defaultMap)) {
    options.unshift({ id: draft.defaultMap, name: draft.defaultMap })
  }
  return options
})

const name = computed(() => draft.name.trim())
const description = computed(() => draft.description.trim())
const author = computed(() => draft.author.trim())
const language = computed(() => draft.language.trim())
const valid = computed(() =>
  name.value.length >= 1 && name.value.length <= 80 &&
  description.value.length <= 2000 &&
  author.value.length <= 80 &&
  language.value.length <= 16 &&
  Boolean(draft.defaultMap),
)
const changed = computed(() => Boolean(props.game) && (
  name.value !== props.game!.name ||
  description.value !== (props.game!.description ?? '') ||
  author.value !== (props.game!.author ?? '') ||
  language.value !== (props.game!.language ?? '') ||
  draft.mapChanges !== props.game!.mapChanges ||
  draft.defaultMap !== props.game!.defaultMap
))

function confirm(): void {
  if (!valid.value || !changed.value) return
  emit('confirm', {
    name: name.value,
    description: description.value,
    ...(author.value ? { author: author.value } : {}),
    ...(language.value ? { language: language.value } : {}),
    mapChanges: draft.mapChanges,
    defaultMap: draft.defaultMap,
  })
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="settings-backdrop" @click.self="emit('cancel')">
      <section class="settings-dialog" role="dialog" aria-modal="true" aria-label="Game settings">
        <header>
          <h3>Game settings</h3>
          <button type="button" class="ui-dialog-close" aria-label="Close" @click="emit('cancel')">
            ×
          </button>
        </header>

        <div class="settings-fields">
          <label>
            <span>Name</span>
            <input v-model="draft.name" type="text" maxlength="80" />
          </label>
          <label>
            <span>Author</span>
            <input v-model="draft.author" type="text" maxlength="80" />
          </label>
          <label>
            <span>Description</span>
            <textarea
              v-model="draft.description"
              rows="4"
              maxlength="2000"
              placeholder="Describe the game…"
            />
          </label>
          <label>
            <span>Language</span>
            <input v-model="draft.language" type="text" maxlength="16" placeholder="en" />
          </label>
          <div class="settings-row">
            <label>
              <span>Map changes</span>
              <select v-model="draft.mapChanges">
                <option value="personal">Personal</option>
                <option value="shared">Shared</option>
              </select>
            </label>
            <label>
              <span>Default map</span>
              <select v-model="draft.defaultMap">
                <option v-for="map in mapOptions" :key="map.id" :value="map.id">
                  {{ map.name }}
                </option>
              </select>
            </label>
          </div>
        </div>

        <p v-if="error" class="settings-error">{{ error }}</p>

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
  width: min(520px, 100%);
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

.settings-fields {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.settings-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.settings-fields label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.settings-fields input,
.settings-fields select,
.settings-fields textarea {
  padding: 7px 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(13px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.settings-fields textarea {
  min-height: 92px;
  resize: vertical;
  line-height: 1.4;
}

.settings-error {
  margin: 0;
  color: var(--ed-danger);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.settings-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
