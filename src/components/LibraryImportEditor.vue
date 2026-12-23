<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import type { GameMeta } from '@/game/api'
import { GameData } from '@/game/gameData'
import { formatScriptBuiltinName, isScriptBuiltinName } from '@/game/scriptBuiltins'

interface LibraryRef {
  name: string
  as: string
}

const props = defineProps<{ gameId: string }>()

const emit = defineEmits<{ librariesChanged: [] }>()

const games = ref<GameMeta[]>([])
const libraries = ref<LibraryRef[]>([])
const loading = ref(true)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const selectedName = ref('')
const addAlias = ref('')
const aliasTouched = ref(false)
const removeIndex = ref<number | null>(null)

const currentGame = computed(() => games.value.find((game) => game.id === props.gameId) ?? null)

/** True when `gameId` depends on `targetId`, directly or through libraries. */
function dependsOn(gameId: string, targetId: string, seen = new Set<string>()): boolean {
  if (seen.has(gameId)) return false
  seen.add(gameId)
  const game = games.value.find((entry) => entry.id === gameId)
  for (const library of game?.libraries ?? []) {
    if (library.name === targetId) return true
    if (dependsOn(library.name, targetId, seen)) return true
  }
  return false
}

const available = computed(() =>
  games.value
    .filter((game) => game.id !== props.gameId)
    .filter((game) => !libraries.value.some((library) => library.name === game.id))
    // Importing a game that already depends on the current one would create a cycle.
    .filter((game) => !dependsOn(game.id, props.gameId))
    .sort((left, right) => left.name.localeCompare(right.name)),
)

function resetForm(): void {
  selectedName.value = ''
  addAlias.value = ''
  aliasTouched.value = false
}

function selectLibrary(): void {
  if (!aliasTouched.value) addAlias.value = selectedName.value
}

function validateAlias(alias: string): string {
  if (!alias) return ''
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) {
    return 'Alias invalide : lettres, chiffres et _ uniquement.'
  }
  if (isScriptBuiltinName(alias)) return `Alias réservé par le langage : ${formatScriptBuiltinName(alias)}.`
  if (libraries.value.some((library) => library.as === alias)) {
    return `Alias déjà utilisé : ${alias}.`
  }
  return ''
}

async function load(): Promise<void> {
  loading.value = true
  error.value = ''
  notice.value = ''
  try {
    const allGames = await GameData.loadGamesList()
    games.value = allGames
    const current = allGames.find((game) => game.id === props.gameId)
    libraries.value = (current?.libraries ?? []).map((library) => ({
      name: library.name,
      as: library.as,
    }))
    resetForm()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : 'Impossible de charger les librairies.'
  } finally {
    loading.value = false
  }
}

async function persist(next: LibraryRef[], successMessage: string): Promise<boolean> {
  busy.value = true
  error.value = ''
  notice.value = ''
  try {
    const saved = await GameData.saveLibrariesFor(props.gameId ?? '', next)
    if (!saved) {
      error.value = 'Enregistrement refusé : cycle, doublon, permission ou serveur indisponible.'
      return false
    }
    libraries.value = next
    games.value = games.value.map((game) =>
      game.id === props.gameId ? { ...game, libraries: next } : game,
    )
    notice.value = successMessage
    emit('librariesChanged')
    return true
  } finally {
    busy.value = false
  }
}

async function addLibrary(): Promise<void> {
  const name = selectedName.value
  const enteredAlias = addAlias.value.trim()
  if (!name) {
    error.value = 'Choisis une librairie à importer.'
    return
  }
  if (libraries.value.some((library) => library.name === name)) {
    error.value = `Librairie déjà importée : ${name}.`
    return
  }
  if (dependsOn(name, props.gameId)) {
    error.value = `Import impossible : ${name} dépend déjà de ${props.gameId}.`
    return
  }
  // An empty alias means the library is referenced by its own name.
  const alias = enteredAlias || name
  const aliasError = validateAlias(alias)
  if (aliasError) {
    error.value = aliasError
    return
  }
  if (await persist([...libraries.value, { name, as: alias }], `Librairie ${name} importée.`)) {
    resetForm()
  }
}

async function removeLibrary(): Promise<void> {
  const index = removeIndex.value
  removeIndex.value = null
  if (index === null || !libraries.value[index]) return
  const removed = libraries.value[index]!
  const next = libraries.value.filter((_, itemIndex) => itemIndex !== index)
  await persist(next, `Librairie ${removed.name} retirée.`)
}

async function moveLibrary(index: number, delta: number): Promise<void> {
  const target = index + delta
  if (target < 0 || target >= libraries.value.length) return
  const next = [...libraries.value]
  const [item] = next.splice(index, 1)
  if (!item) return
  next.splice(target, 0, item)
  await persist(next, 'Ordre des librairies mis à jour.')
}

watch(
  () => props.gameId,
  () => void load(),
)

onMounted(() => void load())
</script>

<template>
  <section class="library-imports">
    <p v-if="!loading" class="library-summary">
      {{ libraries.length }} {{ libraries.length > 1 ? 'libraries' : 'library' }}
      · order defines unqualified lookup
    </p>
    <p v-if="loading" class="library-state">Loading libraries…</p>

    <template v-else>
      <p v-if="error" class="library-state library-state--error" role="alert">{{ error }}</p>
      <p v-else-if="notice" class="library-state library-state--ok">{{ notice }}</p>

      <section class="import-add">
        <h3>Add a library</h3>
        <div class="import-add-fields">
          <label>
            <span>Library</span>
            <select v-model="selectedName" :disabled="busy || !available.length" @change="selectLibrary">
              <option value="">{{ available.length ? 'Choose…' : 'No library available' }}</option>
              <option v-for="game in available" :key="game.id" :value="game.id">
                {{ game.name }} ({{ game.id }})
              </option>
            </select>
          </label>
          <label>
            <span>Alias in scripts</span>
            <input
              v-model="addAlias"
              type="text"
              spellcheck="false"
              placeholder="libA"
              :disabled="busy || !selectedName"
              @input="aliasTouched = true"
            />
          </label>
          <button
            type="button"
            class="ui-button ui-button--primary"
            :disabled="busy || !selectedName"
            @click="addLibrary"
          >
            Add
          </button>
        </div>
        <p class="import-hint">
          The library is appended at the end of the lookup order. Use the arrows to reorder.
        </p>
      </section>

      <div v-if="!libraries.length" class="library-state">
        No imported libraries. Add one to expose its assets, variables and functions.
      </div>

      <div v-else class="import-list">
        <article v-for="(library, index) in libraries" :key="library.name" class="import-row">
          <span class="import-order">{{ index + 1 }}</span>
          <div class="import-identity">
            <strong>{{ library.name }}</strong>
            <code>{{ library.as }}</code>
            <span v-if="currentGame && library.name === currentGame.id" class="import-warning">
              self import
            </span>
          </div>
          <div class="import-actions">
            <button
              type="button"
              class="ui-button"
              title="Move up"
              aria-label="Move up"
              :disabled="busy || index === 0"
              @click="moveLibrary(index, -1)"
            >
              ↑
            </button>
            <button
              type="button"
              class="ui-button"
              title="Move down"
              aria-label="Move down"
              :disabled="busy || index === libraries.length - 1"
              @click="moveLibrary(index, 1)"
            >
              ↓
            </button>
            <button
              type="button"
              class="ui-button import-remove"
              :disabled="busy"
              @click="removeIndex = index"
            >
              Remove
            </button>
          </div>
        </article>
      </div>
    </template>

    <ConfirmDialog
      :open="removeIndex !== null"
      title="Remove library"
      :message="removeIndex !== null ? `Remove ${libraries[removeIndex]?.name ?? 'this library'} from this game?` : ''"
      confirm-label="Remove"
      :danger="true"
      @confirm="removeLibrary"
      @cancel="removeIndex = null"
    />
  </section>
</template>

<style scoped>
.library-imports {
  display: flex;
  flex-direction: column;
  min-height: 0;
  gap: 10px;
  padding: 0;
}

.library-summary {
  margin: 0;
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

.library-state--ok {
  border-color: var(--ed-success);
  color: var(--ed-success);
}

.import-add {
  padding: 14px;
  border: 1px solid var(--ed-border-control);
  background: var(--ed-surface-2);
}

.import-add h3 {
  margin: 0 0 10px;
  font-size: calc(14px * var(--editor-text-scale, 1));
  color: var(--ed-text);
}

.import-add-fields {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) minmax(160px, 1fr) auto;
  gap: 10px;
  align-items: end;
}

.import-add-fields label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.import-add-fields select,
.import-add-fields input {
  height: 32px;
  padding: 0 8px;
  border: 1px solid #3a4b8c;
  background: var(--ed-surface-0);
  color: var(--ed-text);
  font: inherit;
}

.import-hint {
  margin: 10px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.import-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.import-row {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) auto;
  gap: 10px;
  align-items: center;
  padding: 10px 12px;
  border: 1px solid var(--ed-border);
  background: var(--ed-surface-2);
}

.import-order {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border: 1px solid #45599e;
  color: var(--ed-link);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.import-identity {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.import-identity strong {
  color: var(--ed-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.import-identity code {
  padding: 2px 6px;
  border: 1px solid var(--ed-border-control);
  background: var(--ed-surface-0);
  color: var(--ed-accent-soft);
}

.import-warning {
  color: #ffbc6b;
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.import-actions {
  display: flex;
  gap: 6px;
}

.import-remove {
  border-color: var(--ed-danger);
  color: var(--ed-danger-soft);
}

@media (max-width: 760px) {
  .import-add-fields {
    grid-template-columns: 1fr;
  }

  .import-row {
    grid-template-columns: 28px minmax(0, 1fr);
  }

  .import-actions {
    grid-column: 2;
  }
}
</style>
