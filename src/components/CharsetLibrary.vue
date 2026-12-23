<script setup lang="ts">
import { ref } from 'vue'
import CharLayerThumb from '@/components/CharLayerThumb.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import type { CharLayer, CharSet } from '@/game/chars'
import { GameData } from '@/game/gameData'

const props = defineProps<{
  gameId: string
  sets: CharSet[]
  loading: boolean
  error: string
  revision?: number
}>()

const emit = defineEmits<{
  created: [id: string]
  select: [id: string]
  deleted: [id: string]
}>()

interface SizeOption {
  value: string
  label: string
  width: number
  height: number
}

const SIZE_OPTIONS: SizeOption[] = [
  { value: '32x32', label: '32x32 normal', width: 32, height: 32 },
  { value: '32x64', label: '32x64 double hauteur', width: 32, height: 64 },
  { value: '64x64', label: '64x64 double taille', width: 64, height: 64 },
]

const ANIMATION_OPTIONS = [
  { value: 'none', label: 'None', frames: 1 },
  { value: 'normal', label: 'Normal (3)', frames: 3 },
] as const

const createOpen = ref(false)
const createName = ref('')
const createSize = ref('32x32')
const createAnimation = ref<string>('normal')
const createError = ref('')
const creating = ref(false)
const deleteTarget = ref<CharSet | null>(null)
const deleting = ref(false)
const deleteError = ref('')

function previewOf(set: CharSet): { layer: CharLayer; file: string } | null {
  for (const layer of set.layers) {
    const file = layer.files.find((entry) => entry.endsWith('.png')) ?? layer.files[0]
    if (file) return { layer, file }
  }
  return null
}

function fileCount(set: CharSet): number {
  return set.layers.reduce((total, layer) => total + layer.files.length, 0)
}

function slug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
}

function openCreate(): void {
  createName.value = ''
  createSize.value = '32x32'
  createAnimation.value = 'normal'
  createError.value = ''
  createOpen.value = true
}

function askDelete(set: CharSet): void {
  deleteError.value = ''
  deleteTarget.value = set
}

function cancelDelete(): void {
  if (deleting.value) return
  deleteTarget.value = null
}

async function confirmDelete(): Promise<void> {
  const target = deleteTarget.value
  if (!target || deleting.value) return
  deleting.value = true
  deleteError.value = ''
  try {
    const deleted = await GameData.deleteCharsetFor(props.gameId ?? '', target.id)
    if (!deleted) {
      deleteError.value = 'Suppression refusée ou serveur indisponible.'
      deleteTarget.value = null
      return
    }
    deleteTarget.value = null
    emit('deleted', target.id)
  } finally {
    deleting.value = false
  }
}

async function submitCreate(): Promise<void> {
  if (creating.value) return
  createError.value = ''
  const name = createName.value.trim()
  const id = slug(name)
  const size = SIZE_OPTIONS.find((option) => option.value === createSize.value) ?? SIZE_OPTIONS[0]!
  const animation = ANIMATION_OPTIONS.find((option) => option.value === createAnimation.value) ?? ANIMATION_OPTIONS[1]
  if (!name) {
    createError.value = 'Nom requis.'
    return
  }
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) {
    createError.value = 'Nom invalide : utilisez des lettres ou des chiffres.'
    return
  }
  creating.value = true
  try {
    const saved = await GameData.createCharsetFor(props.gameId ?? '', {
      id,
      name,
      frameWidth: size.width,
      frameHeight: size.height,
      animationFrames: animation.frames,
    })
    if (!saved) {
      createError.value = 'Création refusée : identifiant déjà utilisé ou serveur indisponible.'
      return
    }
    createOpen.value = false
    emit('created', saved.id)
  } finally {
    creating.value = false
  }
}
</script>

<template>
  <section class="charset-library">
    <header class="screen-head">
      <div>
        <h2>{{ sets.length }} Characters Set</h2>
      </div>
      <button type="button" class="ui-button ui-button--primary" @click="openCreate">
        New charset
      </button>
    </header>

    <p v-if="loading" class="library-state">Loading charsets…</p>
    <p v-else-if="error" class="library-state library-state--error">{{ error }}</p>
    <p v-if="deleteError" class="library-state library-state--error">{{ deleteError }}</p>
    <p v-else-if="!sets.length" class="library-state">No charset.</p>

    <div v-else class="charset-grid">
      <article v-for="set in sets" :key="set.id" class="charset-card">
        <button
          type="button"
          class="charset-open"
          title="Open charset"
          @click="emit('select', set.id)"
        >
          <div class="charset-preview">
            <CharLayerThumb
              v-if="set.geometry && previewOf(set)"
              :game-id="gameId"
              :set-id="set.id"
              :geometry="set.geometry"
              :folder="previewOf(set)!.layer.folder"
              :file="previewOf(set)!.file"
              :backed="previewOf(set)!.layer.backed"
              :revision="revision"
            />
            <span v-else>{{ set.name.slice(0, 1) }}</span>
          </div>

          <div class="charset-info">
            <strong>{{ set.name }}</strong>
            <code>{{ set.id }}</code>
            <span>
              {{ set.layers.length }} layers · {{ fileCount(set) }} files
              <template v-if="set.clips?.variants"> · {{ Object.keys(set.clips.variants).length }} clips</template>
            </span>
          </div>
        </button>

        <button
          type="button"
          class="ui-close ui-close--row charset-delete"
          title="Delete charset"
          aria-label="Delete charset"
          @click="askDelete(set)"
        >
          ×
        </button>
      </article>
    </div>

    <Teleport to="body">
      <div v-if="createOpen" class="charset-dialog-backdrop" @click.self="createOpen = false">
        <section class="charset-dialog" role="dialog" aria-modal="true" aria-label="New charset">
          <header>
            <h3>New charset</h3>
            <button type="button" class="ui-dialog-close" aria-label="Close" @click="createOpen = false">×</button>
          </header>
          <div class="charset-dialog-fields">
            <label>
              <span>Name</span>
              <input v-model="createName" type="text" maxlength="80" placeholder="Heroes" />
            </label>
            <label>
              <span>Size</span>
              <select v-model="createSize">
                <option v-for="option in SIZE_OPTIONS" :key="option.value" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
            </label>
            <label>
              <span>Animations</span>
              <select v-model="createAnimation">
                <option v-for="option in ANIMATION_OPTIONS" :key="option.value" :value="option.value">
                  {{ option.label }}
                </option>
              </select>
            </label>
          </div>
          <p v-if="createError" class="library-state library-state--error">{{ createError }}</p>
          <div class="charset-dialog-actions">
            <button type="button" class="ui-button" :disabled="creating" @click="createOpen = false">Cancel</button>
            <button type="button" class="ui-button ui-button--primary" :disabled="creating" @click="submitCreate">
              {{ creating ? 'Creating…' : 'Create' }}
            </button>
          </div>
        </section>
      </div>
    </Teleport>

    <ConfirmDialog
      :open="Boolean(deleteTarget)"
      title="Delete charset"
      :message="`Delete ${deleteTarget?.name ?? deleteTarget?.id ?? ''} and all its layers? This cannot be undone.`"
      confirm-label="Delete"
      cancel-label="Cancel"
      danger
      @confirm="confirmDelete"
      @cancel="cancelDelete"
    />
  </section>
</template>

<style scoped>
.charset-library {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  gap: 14px;
  padding: 16px;
  overflow: auto;
}

.charset-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}

.charset-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  align-items: center;
  padding: 10px;
  border: 1px solid var(--ed-border);
  background: var(--ed-surface-2);
}

.charset-card:hover {
  border-color: var(--ed-link);
  background: var(--ed-surface-3);
}

.charset-open {
  display: grid;
  grid-template-columns: 72px minmax(0, 1fr);
  gap: 10px;
  align-items: center;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.charset-delete {
  align-self: center;
}

.charset-preview {
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  border: 1px solid var(--ed-border-control);
  background: var(--ed-surface-0);
  color: var(--ed-link);
  font-size: calc(22px * var(--editor-text-scale, 1));
}

.charset-info {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.charset-info strong {
  color: var(--ed-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.charset-info code {
  color: var(--ed-accent-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.charset-info span {
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.library-state {
  margin: 0;
  padding: 12px;
  border: 1px solid var(--ed-border);
  background: var(--ed-surface-2);
  color: var(--ed-text-muted);
  font-size: calc(13px * var(--editor-text-scale, 1));
}

.library-state--error {
  border-color: var(--ed-danger-border);
  color: var(--ed-danger-soft);
}

.charset-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 78%);
}

.charset-dialog {
  width: min(480px, 100%);
  padding: 16px;
  border: 1px solid var(--ed-border-accent);
  background: var(--ed-surface-2);
}

.charset-dialog header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.charset-dialog h3 {
  margin: 0;
  color: var(--ed-text);
}

.charset-dialog-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.charset-dialog-fields label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.charset-dialog-fields input,
.charset-dialog-fields select {
  height: 32px;
  padding: 0 8px;
  border: 1px solid #3a4b8c;
  background: var(--ed-surface-0);
  color: var(--ed-text);
  font: inherit;
}

.charset-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}

</style>
