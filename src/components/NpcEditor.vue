<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import ListFilter from '@/components/ListFilter.vue'
import ListEntry from '@/components/ListEntry.vue'
import { extractCanvasColors } from '@/bitmap/imageColors'
import type { ImageColors } from '@/game/imageColors'
import { useGameData } from '@/game/gameDataContext'
import { randomAppearance, type CharSet } from '@/game/chars'
import {
  composeAppearanceFrame,
  loadCharacterAvatarColors,
} from '@/game/render/three/characterFrames'
import {
  emptyNpc,
  emptyNpcFile,
  newNpcId,
  type Npc,
  type NpcAppearance,
  type NpcFile,
  type NpcKind,
} from '@/game/npcs'
import { useQueryFilters } from '@/composables/useQueryFilters'

const props = defineProps<{
  /** Jeu courant de l'IDE. */
  gameId?: string
  /** PNJ à sélectionner à l'ouverture depuis une case. */
  focusNpcId?: string
  revision?: number
  /** Category shown by this screen. */
  kind?: NpcKind
}>()

const emit = defineEmits<{
  openCharacterEditor: [id: string]
  characterDeleted: [id: string]
}>()

const PLAYER_ID = '__player__'
const gameId = computed(() => props.gameId ?? 'g2')
const gameData = useGameData()

const loading = ref(true)
const error = ref('')
const file = ref<NpcFile>(emptyNpcFile())
const selectedId = ref(PLAYER_ID)
const screenKind = computed<NpcKind>(() => props.kind ?? 'char')
const { q: search } = useQueryFilters(
  props.kind === 'npc' ? 'mobs' : 'characters',
  { q: '' },
)
const deleteTarget = ref<Npc | null>(null)
const avatars = ref<Record<string, string>>({})
const avatarTints = ref<Record<string, ImageColors>>({})
/** Bibliothèque de personnages pour le tirage aléatoire. */
const charSets = ref<CharSet[]>([])

const playerAppearance = ref<NpcAppearance>({ set: '', layers: {} })
const playerName = ref('Player')
const player = computed<Npc>(() => ({
  id: PLAYER_ID,
  kind: 'char',
  name: playerName.value,
  appearance: playerAppearance.value,
}))
const characters = computed<Npc[]>(() => [player.value, ...file.value.npcs])
function characterDisplayName(character: Npc): string {
  if (character.id === PLAYER_ID) return 'Player'
  return character.name || 'Unnamed'
}

function byCharacterName(left: Npc, right: Npc): number {
  return (
    characterDisplayName(left).localeCompare(characterDisplayName(right), 'fr', {
      sensitivity: 'base',
    }) || left.id.localeCompare(right.id)
  )
}

const mainCharacters = computed<Npc[]>(() =>
  [
    player.value,
    ...file.value.npcs.filter((npc) => npc.kind === 'char'),
  ].sort(byCharacterName),
)
const extrasAndMobs = computed<Npc[]>(() =>
  file.value.npcs.filter((npc) => npc.kind === 'npc').sort(byCharacterName),
)
function charactersForKind(kind: NpcKind): Npc[] {
  return kind === 'char' ? mainCharacters.value : extrasAndMobs.value
}

function filteredCharactersForKind(kind: NpcKind): Npc[] {
  const query = search.value.trim().toLowerCase()
  const list = charactersForKind(kind)
  if (!query) return list
  return list.filter((character) =>
    characterDisplayName(character).toLowerCase().includes(query),
  )
}

const characterSearchCount = computed(
  () => filteredCharactersForKind(screenKind.value).length,
)
const characterSearchTotal = computed(
  () => charactersForKind(screenKind.value).length,
)

function initials(name: string): string {
  return name.trim().slice(0, 2).toUpperCase() || '?'
}

function openCharacter(character: Npc): void {
  selectedId.value = character.id
  emit('openCharacterEditor', character.id)
}

async function refreshAvatars(): Promise<void> {
  await Promise.all(
    characters.value.map(async (character) => {
      try {
        const frame = await composeAppearanceFrame(character.appearance, gameId.value, {
          direction: 0,
          frame: 0,
        })
        avatars.value[character.id] = frame.toDataURL('image/png')
        const colors = character.id === PLAYER_ID
          ? extractCanvasColors(frame)
          : character.colors
        if (colors) avatarTints.value[character.id] = colors
        else delete avatarTints.value[character.id]
      } catch {
        // Garde les initiales si le rendu échoue.
      }
    }),
  )
}

async function createNpc(): Promise<void> {
  const kind = screenKind.value
  const id = newNpcId(kind, file.value.npcs.map((entry) => entry.id))
  const index = Number(id.replace(/^\D+/, '')) || 1
  const npc = emptyNpc(id, index, kind)
  npc.appearance = randomAppearance(charSets.value) ?? npc.appearance
  const colors = await loadCharacterAvatarColors(npc.appearance, gameId.value).catch(() => null)
  if (colors) npc.colors = colors
  const saved = await gameData.value?.saveNpc(npc) ?? null
  if (!saved) {
    console.error(`[characters] unable to create character "${npc.id}"`)
    error.value = 'Unable to create the character.'
    return
  }
  file.value.npcs = [...file.value.npcs, saved]
  selectedId.value = npc.id
  emit('openCharacterEditor', id)
}

function removeNpc(npc: Npc): void {
  if (npc.id === PLAYER_ID) return
  deleteTarget.value = npc
}

async function confirmDelete(): Promise<void> {
  const npc = deleteTarget.value
  if (!npc) return
  deleteTarget.value = null
  const deleted = await gameData.value?.deleteNpc(npc.id) ?? false
  if (!deleted) {
    console.error(`[characters] unable to delete character "${npc.id}"`)
    error.value = 'Unable to delete the character.'
    return
  }
  file.value.npcs = file.value.npcs.filter((entry) => entry.id !== npc.id)
  selectedId.value = npc.kind === 'char'
    ? (mainCharacters.value.find((entry) => entry.id !== PLAYER_ID)?.id ?? PLAYER_ID)
    : (extrasAndMobs.value[0]?.id ?? '')
  emit('characterDeleted', npc.id)
}

watch(
  () => props.revision,
  async () => {
    const data = await gameData.value?.loadNpcCatalog() ?? null
    if (data) file.value = data
  },
)

watch(
  () => props.focusNpcId,
  (id) => {
    const npc = id ? file.value.npcs.find((entry) => entry.id === id) : undefined
    if (!npc) return
    selectedId.value = npc.id
  },
)

watch(
  () => [file.value.npcs.map((npc) => npc.appearance), playerAppearance.value, playerName.value],
  () => void refreshAvatars(),
  { deep: true },
)

onMounted(async () => {
  void (gameData.value?.loadCharSetsData() ?? Promise.resolve([])).then((sets) => {
    charSets.value = sets
  }).catch(() => {
    charSets.value = []
  })
  const me = await gameData.value?.loadMeData() ?? null
  if (me?.name) playerName.value = me.name
  playerAppearance.value = await gameData.value?.loadOrCreateAppearance() ?? playerAppearance.value
  try {
    const data = await gameData.value?.loadNpcCatalog() ?? null
    if (!data) {
      error.value = 'API server unavailable (missing /npcs route? restart pnpm dev).'
      return
    }
    file.value = data
    const focus = props.focusNpcId
    const focused = focus ? data.npcs.find((npc) => npc.id === focus) : undefined
    if (focused) {
      selectedId.value = focused.id
    } else {
      selectedId.value = PLAYER_ID
    }
    await refreshAvatars()
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <section class="npc-editor">
    <p v-if="loading" class="npc-state">Loading…</p>
    <p v-else-if="error" class="npc-state npc-state--error">{{ error }}</p>
    <template v-else>
      <ListFilter
        v-model="search"
        placeholder="Search"
        aria-label="Search characters"
        :count="characterSearchCount"
        :total="characterSearchTotal"
      />

      <div class="npc-accordion ui-list-grid">
        <button type="button" class="npc-create-row ui-list-create" @click="createNpc">
          <span class="npc-avatar npc-avatar--create ui-list-create-icon">+</span>
          <span class="npc-row-text ui-list-create-text">
            <strong>{{ screenKind === 'char' ? '[New Character]' : '[New Extra or Mob]' }}</strong>
            <small>Create and open in Character Editor</small>
          </span>
        </button>
        <p v-if="!filteredCharactersForKind(screenKind).length" class="npc-empty npc-empty--inline">
          {{ search.trim() ? 'No character matches this filter.' : screenKind === 'char' ? 'No main characters yet.' : 'No extras or mobs yet.' }}
        </p>
        <ListEntry
          v-for="character in filteredCharactersForKind(screenKind)"
          :key="character.id"
          :label="characterDisplayName(character)"
          :subtitle="`${character.id === PLAYER_ID ? 'Player' : character.kind === 'char' ? 'Main character' : 'Extra or mob'} · ${character.id}`"
          :selected="selectedId === character.id"
          :icon-tint="avatarTints[character.id]"
          :deletable="character.id !== PLAYER_ID"
          delete-title="Delete"
          delete-label="Delete"
          @select="openCharacter(character)"
          @delete="removeNpc(character)"
        >
          <template #icon>
            <img v-if="avatars[character.id]" :src="avatars[character.id]" :alt="character.name" />
            <template v-else>{{ initials(character.name) }}</template>
          </template>
        </ListEntry>
      </div>
    </template>

    <ConfirmDialog :open="Boolean(deleteTarget)" title="Delete NPC?"
      :message="deleteTarget ? `The NPC “${deleteTarget.name || deleteTarget.id}” will be permanently deleted.` : ''"
      confirm-label="Delete" cancel-label="Cancel" danger @confirm="confirmDelete" @cancel="deleteTarget = null" />
  </section>
</template>

<style scoped>
.npc-editor {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.npc-editor > * {
  flex: 0 0 auto;
}

.npc-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
}

.npc-head h2 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(18px * var(--editor-text-scale, 1));
  letter-spacing: 0.04em;
}

.npc-head p {
  margin: 4px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.npc-head .npc-hint {
  color: var(--ed-text-faint);
}

.npc-head-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.npc-status {
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.npc-status--error {
  color: var(--ed-danger);
}

.npc-status--saved {
  color: var(--ed-success);
}

.npc-new {
  min-height: 34px;
  padding: 0 13px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-button-bg);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  font-weight: 700;
  cursor: pointer;
}

.npc-new:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.npc-state {
  margin: 0;
  padding: 16px;
  border: 1px dashed var(--ed-border-soft);
  border-radius: 6px;
  color: var(--ed-text-muted);
  font-size: calc(13px * var(--editor-text-scale, 1));
}

.npc-state--error {
  border-color: var(--ed-danger-border);
  color: var(--ed-danger);
}

.npc-kind-count {
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 8px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-size: calc(10px * var(--editor-text-scale, 1)); line-height: 1.3; font-family: system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
}

.npc-tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--ed-border-soft);
}

.npc-tab {
  padding: 7px 12px;
  border: 1px solid transparent;
  border-bottom: 0;
  border-radius: 4px 4px 0 0;
  background: transparent;
  color: var(--ed-text-muted);
  font: inherit;
  font-size: calc(12px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.npc-tab:hover {
  color: var(--ed-text);
}

.npc-tab--active {
  border-color: var(--ed-border-active);
  background: var(--ed-surface-2);
  color: var(--ed-accent);
}

.npc-tab-body {
  min-height: 220px;
  padding: 12px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 0 0 6px 6px;
  background: var(--ed-surface-2);
}

.npc-empty {
  margin: 0;
  padding: 24px;
  border: 1px dashed var(--ed-border-soft);
  border-radius: 6px;
  color: var(--ed-text-muted);
  font-size: calc(13px * var(--editor-text-scale, 1));
}

.npc-create-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 9px;
  padding: 8px 10px;
  border: 1px dashed var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  text-align: left;
  cursor: pointer;
}

.npc-create-row:hover {
  border-color: var(--ed-accent);
  background: var(--ed-surface-3);
}

.npc-avatar--create {
  color: var(--ed-accent);
  font-size: calc(20px * var(--editor-text-scale, 1));
}

.npc-empty--inline {
  grid-column: 1 / -1;
  padding: 10px;
  border: 0;
}

.npc-item {
  overflow: hidden;
}

.npc-row {
  display: flex;
  align-items: center;
}

.npc-toggle {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 9px;
  padding: 8px 10px;
  border: 0;
  background: transparent;
  color: var(--ed-text);
  text-align: left;
  cursor: pointer;
}

.npc-toggle:hover {
  background: var(--ed-surface-3);
}

.npc-avatar {
  display: grid;
  width: 38px;
  height: 38px;
  flex: 0 0 38px;
  place-items: center;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1));
  font-weight: 700;
}

.npc-avatar img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  image-rendering: pixelated;
}

.npc-avatar--player {
  background: var(--ed-surface-4);
  color: var(--ed-accent-soft);
}

.npc-row-text {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.npc-row-text strong {
  color: var(--ed-accent);
  font-size: calc(13px * var(--editor-text-scale, 1));
}

.npc-row-text small {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.npc-delete-x {
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  margin-right: 7px;
  border: 1px solid var(--ed-danger-border);
  border-radius: 4px;
  background: transparent;
  color: var(--ed-danger-soft);
  font-size: calc(18px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.npc-delete-x:hover {
  background: var(--ed-danger-bg);
}
</style>
