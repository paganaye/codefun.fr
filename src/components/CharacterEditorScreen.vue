<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import CharacterEditor from '@/components/CharacterEditor.vue'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import EditorSaveAsDialog from '@/components/EditorSaveAsDialog.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useEditorDocumentGuard } from '@/editor/editorDocuments'
import { useGameData } from '@/game/gameDataContext'
import {
  loadCharacterAvatarColors,
  loadCharacterPortrait,
} from '@/game/render/three/characterFrames'
import CustomDataEditor from '@/components/CustomDataEditor.vue'
import { defaultCustomVarsFor, type CustomVarOption } from '@/game/customVars'
import type { CharEditRequest } from '@/components/characterEditor'
import { DEFAULT_ITEM_LIST, type ItemDef } from '@/game/items'
import {
  emptyNpc,
  emptyNpcFile,
  newNpcId,
  type Npc,
  type NpcAppearance,
  type NpcFile,
  type NpcKind,
} from '@/game/npcs'

const props = defineProps<{
  gameId?: string
  /** Incrémenté après une retouche de couche, pour recharger les aperçus. */
  revision?: number
  /** PNJ à sélectionner à l'ouverture depuis une case. */
  focusNpcId?: string
  /** Workspace tab id, used by the shared close guard. */
  tabId?: string
  getNpcPlacements?: (characterId: string) => Array<{ x: number; y: number; floor: number; map: string }>
  getPlayerPlacement?: () => { x: number; y: number; floor: number; map: string } | null
}>()

const emit = defineEmits<{
  editCharLayer: [request: CharEditRequest]
  playerAppearance: [appearance: NpcAppearance]
  playerName: [name: string]
  npcsChanged: []
  selectionChange: [label: string]
  selectionId: [id: string]
  navigate: [target: { x: number; y: number; floor: number; map: string }]
  openCharacter: [id: string]
  characterDeleted: [id: string]
}>()

const PLAYER_ID = '__player__'
const gameId = computed(() => props.gameId ?? 'g2')
const gameData = useGameData()

const loading = ref(true)
const error = ref('')
const file = ref<NpcFile>(emptyNpcFile())
const selectedId = ref(PLAYER_ID)
const playerAppearance = ref<NpcAppearance>({ set: '', layers: {} })
const playerName = ref('Player')
const items = ref<ItemDef[]>(DEFAULT_ITEM_LIST)
const deleteDialogOpen = ref(false)
const saveAsDialogOpen = ref(false)
const saveAsNameDraft = ref('')
const portraitUrl = ref<string | null>(null)
let portraitTimer: ReturnType<typeof setTimeout> | undefined
let portraitRequest = 0

const player = computed<Npc>(() => ({
  id: PLAYER_ID,
  kind: 'char',
  name: playerName.value,
  appearance: playerAppearance.value,
}))
const characters = computed<Npc[]>(() => [player.value, ...file.value.npcs])
const selected = computed<Npc | null>(() =>
  characters.value.find((character) => character.id === selectedId.value) ?? null,
)
const selectedLabel = computed(() => selected.value?.name || selected.value?.id || '')

watch(
  selectedLabel,
  (label) => emit('selectionChange', label),
  { immediate: true },
)
watch(
  selectedId,
  (id) => emit('selectionId', id),
  { immediate: true },
)
const isPlayer = computed(() => selectedId.value === PLAYER_ID)
const customVarTarget = computed<'character' | 'mob'>(() =>
  selected.value?.kind === 'npc' ? 'mob' : 'character',
)
const customVars = computed(() => {
  const target = customVarTarget.value
  return gameData.value?.manifest?.customVars?.[target] ?? defaultCustomVarsFor(target)
})
const itemOptions = computed<CustomVarOption[]>(() =>
  items.value.map((entry) => ({ id: entry.id, name: entry.name || entry.id })),
)
const characterOptions = computed<CustomVarOption[]>(() =>
  file.value.npcs.map((entry) => ({ id: entry.id, name: entry.name || entry.id })),
)
interface NpcPlacement {
  x: number
  y: number
  floor: number
  map: string
  mapName: string
}

const placements = ref<NpcPlacement[]>([])
let placementsToken = 0

function mapNameFor(mapId: string): string {
  return gameData.value?.maps.find((entry) => entry.id === mapId)?.name ?? mapId
}

function fallbackPlacements(characterId: string): NpcPlacement[] {
  return (props.getNpcPlacements?.(characterId) ?? []).map((place) => ({
    ...place,
    mapName: mapNameFor(place.map),
  }))
}

async function refreshPlacements(): Promise<void> {
  const token = ++placementsToken
  const character = selected.value
  if (!character) {
    placements.value = []
    return
  }
  if (selectedId.value === PLAYER_ID) {
    const current = props.getPlayerPlacement?.()
    placements.value = current
      ? [{ ...current, mapName: mapNameFor(current.map) }]
      : []
    return
  }

  const data = gameData.value
  const maps = data?.maps ?? []
  if (!data || !maps.length) {
    placements.value = fallbackPlacements(character.id)
    return
  }

  const next: NpcPlacement[] = []
  await Promise.all(
    maps.map(async (map) => {
      const mapData = data.getMapData(map.id) ?? (await data.loadMapData(map.id))
      if (!mapData) return
      for (const [key, cell] of Object.entries(mapData.cells)) {
        const npc = cell?.npc
        if (!npc || (npc.char !== character.id && npc.npc !== character.id)) continue
        const [rawX, rawY, rawFloor] = key.split(',')
        const x = Number(rawX)
        const y = Number(rawY)
        const floor = Number(rawFloor)
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(floor)) continue
        next.push({
          x,
          y,
          floor,
          map: map.id,
          mapName: map.name || map.id,
        })
      }
    }),
  )
  if (token !== placementsToken) return
  placements.value = next.sort(
    (left, right) =>
      left.mapName.localeCompare(right.mapName, 'fr', { sensitivity: 'base' }) ||
      left.floor - right.floor ||
      left.y - right.y ||
      left.x - right.x,
  )
}

watch(
  [selectedId, () => props.revision ?? 0],
  () => void refreshPlacements(),
  { immediate: true },
)

function normalizeName(value: string, fallback = 'Character'): string {
  return value.trim().slice(0, 80) || fallback
}

function cloneAppearance(value: NpcAppearance): NpcAppearance {
  return { set: value.set, layers: { ...value.layers } }
}

const {
  schedule: scheduleSave,
  flush: flushSave,
  cancel: cancelSave,
} = useDebouncedSave({
  delay: 500,
  label: () => selected.value ? `character "${selected.value.id}"` : 'character',
  save: async () => {
    const character = selected.value
    if (!character) return false
    if (isPlayer.value) {
      const saved = await gameData.value?.saveMeData({
        name: playerName.value,
        appearance: cloneAppearance(playerAppearance.value),
      }) ?? null
      if (!saved) {
        console.error('[autosave] player profile failed')
        return false
      }
      emit('playerAppearance', cloneAppearance(playerAppearance.value))
      emit('playerName', playerName.value)
      return true
    }
    const colors = await loadCharacterAvatarColors(character.appearance, gameId.value).catch(() => null)
    if (colors) character.colors = colors
    const saved = await gameData.value?.saveNpc(character) ?? null
    if (!saved) {
      console.error(`[autosave] character "${character.id}" failed`)
      return false
    }
    const index = file.value.npcs.findIndex((entry) => entry.id === saved.id)
    if (index >= 0) file.value.npcs[index] = saved
    return true
  },
  onSaved: () => emit('npcsChanged'),
})

function openSaveAsDialog(): void {
  saveAsNameDraft.value = `${selected.value?.name || 'Character'} copy`
  saveAsDialogOpen.value = true
}

async function confirmSaveAs(): Promise<boolean> {
  const source = selected.value
  if (!source) return false
  await flushSave()
  const name = normalizeName(saveAsNameDraft.value, source.name || 'Character')
  const kind: NpcKind = source.id === PLAYER_ID ? 'char' : source.kind
  const id = newNpcId(kind, file.value.npcs.map((entry) => entry.id))
  let copy: Npc
  if (source.id === PLAYER_ID) {
    const index = Number(id.replace(/^\D+/, '')) || 1
    copy = emptyNpc(id, index, 'char')
    copy.name = name
    copy.appearance = cloneAppearance(playerAppearance.value)
  } else {
    copy = JSON.parse(JSON.stringify(source)) as Npc
    copy.id = id
    copy.name = name
  }
  const colors = await loadCharacterAvatarColors(copy.appearance, gameId.value).catch(() => null)
  if (colors) copy.colors = colors
  saveAsDialogOpen.value = false
  const saved = await gameData.value?.saveNpc(copy) ?? null
  if (!saved) {
    console.error(`[autosave] character copy "${copy.id}" failed`)
    return false
  }
  file.value.npcs = [...file.value.npcs, saved]
  cancelSave()
  emit('npcsChanged')
  emit('openCharacter', saved.id)
  return true
}

function requestDeleteCharacter(): void {
  if (!selected.value || isPlayer.value) return
  deleteDialogOpen.value = true
}

async function confirmDeleteCharacter(): Promise<void> {
  const character = selected.value
  deleteDialogOpen.value = false
  if (!character || character.id === PLAYER_ID) return
  await flushSave()
  const deleted = await gameData.value?.deleteNpc(character.id) ?? false
  if (!deleted) {
    error.value = 'Unable to delete the character.'
    return
  }
  cancelSave()
  file.value.npcs = file.value.npcs.filter((entry) => entry.id !== character.id)
  emit('npcsChanged')
  emit('characterDeleted', character.id)
}

function onDisplayNameInput(rawValue: string): void {
  const character = selected.value
  if (!character) return
  if (character.id === PLAYER_ID) {
    const value = rawValue.slice(0, 40)
    playerName.value = value
    emit('playerName', value)
    scheduleSave()
    return
  }
  character.name = rawValue.slice(0, 80)
  scheduleSave()
}

function onCharacterCategory(category: string | undefined): void {
  const character = selected.value
  if (!character || isPlayer.value) return
  if (category) character.category = category
  else delete character.category
  scheduleSave()
}

function onCharacterTags(tags: string[]): void {
  const character = selected.value
  if (!character || isPlayer.value) return
  if (tags.length) character.tags = tags
  else delete character.tags
  scheduleSave()
}

function onCharacterCustom(custom: Record<string, unknown> | undefined): void {
  const character = selected.value
  if (!character || isPlayer.value) return
  if (custom && Object.keys(custom).length) character.custom = custom
  else delete character.custom
  scheduleSave()
}

function onAppearance(value: NpcAppearance): void {
  if (isPlayer.value) {
    playerAppearance.value = value
    emit('playerAppearance', value)
    scheduleSave()
    return
  }
  const character = file.value.npcs.find((entry) => entry.id === selectedId.value)
  if (!character) return
  character.appearance = value
  scheduleSave()
}

function onEditLayer(request: CharEditRequest): void {
  void flushSave()
  emit('editCharLayer', request)
}

function goToPlacement(place: { x: number; y: number; floor: number; map: string }): void {
  emit('navigate', place)
}

async function loadGameItems(): Promise<void> {
  try {
    const loaded = await gameData.value?.loadItemsCatalog() ?? null
    items.value = loaded?.items ?? DEFAULT_ITEM_LIST
  } catch {
    items.value = DEFAULT_ITEM_LIST
  }
}

watch(
  () => props.focusNpcId,
  (id) => {
    if (id === PLAYER_ID) {
      selectedId.value = PLAYER_ID
      return
    }
    const npc = id ? file.value.npcs.find((entry) => entry.id === id) : undefined
    if (npc) selectedId.value = npc.id
  },
)

function schedulePortraitLoad(): void {
  if (portraitTimer) clearTimeout(portraitTimer)
  portraitTimer = setTimeout(() => {
    portraitTimer = undefined
    const token = ++portraitRequest
    const character = selected.value
    if (!character) {
      portraitUrl.value = null
      return
    }
    void loadCharacterPortrait(character.appearance, gameId.value)
      .then((url) => {
        if (token === portraitRequest) portraitUrl.value = url
      })
      .catch(() => {
        if (token === portraitRequest) portraitUrl.value = null
      })
  }, 250)
}

watch(
  () => [selectedId.value, selected.value?.appearance] as const,
  () => schedulePortraitLoad(),
  { deep: true, immediate: true },
)

onMounted(async () => {
  void loadGameItems()
  try {
    playerAppearance.value = await gameData.value?.loadOrCreateAppearance() ?? playerAppearance.value
    const me = await gameData.value?.loadMeData() ?? null
    if (me?.name) playerName.value = me.name
    const data = await gameData.value?.loadNpcCatalog() ?? null
    if (!data) {
      error.value = 'API server unavailable (missing /npcs route? restart pnpm dev).'
      return
    }
    file.value = data
    const focus = props.focusNpcId
    const focused = focus ? data.npcs.find((npc) => npc.id === focus) : undefined
    selectedId.value = focused?.id ?? PLAYER_ID
    void refreshPlacements()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Unable to load characters.'
  } finally {
    loading.value = false
  }
})

onBeforeUnmount(() => {
  if (portraitTimer) clearTimeout(portraitTimer)
  portraitRequest += 1
})

useEditorDocumentGuard(
  () => props.tabId,
  {
    flush: () => flushSave(),
    discard: () => cancelSave(),
    getName: () => isPlayer.value ? playerName.value : selected.value?.name ?? '',
    setName: (value) => onDisplayNameInput(value),
    duplicate: () => openSaveAsDialog(),
    remove: () => requestDeleteCharacter(),
    canDuplicate: () => Boolean(selected.value) && !loading.value && !error.value,
    canRemove: () => Boolean(selected.value) && !isPlayer.value && !loading.value,
    getKind: () => selected.value?.kind === 'npc' ? 'Mob' : 'Character',
    getIcon: () => portraitUrl.value ? { url: portraitUrl.value } : null,
  },
)
</script>

<template>
  <section class="character-editor-screen">
    <p v-if="loading" class="character-editor-screen-state">Loading…</p>
    <p v-else-if="error" class="character-editor-screen-state character-editor-screen-state--error">
      {{ error }}
    </p>
    <div v-else-if="selected" class="character-editor-screen-body">
      <p v-if="isPlayer" class="npc-player-note">
        Your player character. Name and appearance are saved on the server.
      </p>

      <CharacterEditor
        :key="selected.id"
        :revision="revision"
        :game-id="gameId"
        :appearance="selected.appearance"
        @update:appearance="onAppearance"
        @edit="onEditLayer"
      />

      <section class="npc-section">
        <h3>{{ isPlayer ? 'Current position' : 'Placements' }}</h3>
        <p v-if="!placements.length" class="npc-placements-empty">
          {{ isPlayer ? 'Position unavailable.' : 'Not placed on any map.' }}
        </p>
        <div v-else class="npc-placement-list">
          <ListEntry
            v-for="(place, index) in placements"
            :key="`${place.map}:${place.x}:${place.y}:${place.floor}:${index}`"
            :label="place.mapName"
            :subtitle="`${place.map} · ${place.x}, ${place.y} · floor ${place.floor}`"
            @select="goToPlacement(place)"
          >
            <template #icon>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 21s7-6.2 7-12a7 7 0 10-14 0c0 5.8 7 12 7 12z" />
                <circle cx="12" cy="9" r="2.5" />
              </svg>
            </template>
            <template #meta>
              <span class="npc-placement-go">Go</span>
            </template>
          </ListEntry>
        </div>
      </section>

      <section v-if="!isPlayer" class="npc-section">
        <h3>Custom data</h3>
        <CustomDataEditor
          :model-value="selected.custom ?? null"
          :definitions="customVars"
          :context="selected as unknown as Record<string, unknown>"
          :item-options="itemOptions"
          :character-options="characterOptions"
          :category="selected.category"
          :tags="selected.tags ?? []"
          @update:model-value="onCharacterCustom"
          @update:category="onCharacterCategory"
          @update:tags="onCharacterTags"
        />
      </section>

    </div>


    <EditorSaveAsDialog
      :open="saveAsDialogOpen"
      v-model="saveAsNameDraft"
      title="Duplicate character"
      @cancel="saveAsDialogOpen = false"
      @confirm="confirmSaveAs"
    />

    <ConfirmDialog
      :open="deleteDialogOpen"
      title="Delete character"
      :message="selected ? `Delete « ${selected.name || selected.id} » from npcs?` : ''"
      confirm-label="Delete"
      cancel-label="Cancel"
      danger
      @confirm="confirmDeleteCharacter"
      @cancel="deleteDialogOpen = false"
    />
  </section>
</template>

<style scoped>
.character-editor-screen {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.character-editor-screen-state {
  margin: 0;
  padding: 16px;
  border: 1px dashed var(--ed-border-soft);
  border-radius: 6px;
  color: var(--ed-text-muted);
  font-size: calc(13px * var(--editor-text-scale, 1));
}

.character-editor-screen-state--error {
  border-color: var(--ed-danger-border);
  color: var(--ed-danger);
}

.character-editor-screen-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: var(--editor-layout-page-padding, 8px) var(--editor-layout-page-padding, 8px);
}

.npc-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 5px;
  background: var(--ed-surface-2);
}

.npc-section h3 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1));
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.npc-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.npc-field--name {
  flex: 0 0 auto;
  max-width: 320px;
}

.npc-field input {
  padding: 6px 8px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font: inherit;
  font-size: calc(13px * var(--editor-text-scale, 1));
  letter-spacing: 0;
  text-transform: none;
}

.npc-field input:focus {
  outline: none;
  border-color: var(--ed-accent);
}

.npc-player-note {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.npc-characteristics {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.npc-characteristics .npc-field {
  flex: 0 0 110px;
}

.npc-characteristics .npc-field--bag,
.npc-characteristics .npc-field--script {
  flex: 1 1 100%;
  min-width: 0;
}

.npc-characteristics .npc-field--script {
  width: 100%;
}

.npc-characteristics .npc-field--script :deep(.script-source),
.npc-characteristics .npc-field--script :deep(.cm-editor),
.npc-characteristics .npc-field--script :deep(.cm-scroller) {
  width: 100%;
  min-width: 0;
}

.npc-characteristics .npc-field--script :deep(.cm-scroller) {
  overflow-x: auto;
}

.npc-characteristics .npc-field--checkbox {
  flex: 0 0 84px;
}

.npc-characteristics .npc-field--checkbox input {
  width: 18px;
  height: 18px;
  margin: 5px 0;
  padding: 0;
  accent-color: var(--ed-accent);
}

.npc-bag {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.npc-bag-rows {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.npc-bag-row {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) 90px 30px;
  gap: 6px;
  align-items: center;
}

.npc-bag-row select,
.npc-bag-row input {
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font: inherit;
  font-size: calc(13px * var(--editor-text-scale, 1));
  letter-spacing: 0;
  text-transform: none;
}

.npc-bag-row select:focus,
.npc-bag-row input:focus {
  outline: none;
  border-color: var(--ed-accent);
}

.npc-bag-remove {
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid var(--ed-danger-border);
  border-radius: 4px;
  background: transparent;
  color: var(--ed-danger-soft);
  font-size: calc(18px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.npc-bag-remove:hover {
  background: var(--ed-danger-bg);
}

.npc-bag-empty,
.npc-placements-empty {
  margin: 0;
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.npc-bag-add {
  align-self: flex-start;
  padding: 5px 9px;
  border: 1px solid var(--ed-border-active);
  border-radius: 4px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font: inherit;
  font-size: calc(12px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.npc-bag-add:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.npc-placement-list {
  display: flex;
  flex-direction: column;
  gap: var(--editor-layout-gap, 5px);
}

.npc-placement-go {
  flex: 0 0 auto;
  padding: 3px 8px;
  border: 1px solid var(--ed-border-active);
  border-radius: 4px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
  font-family: system-ui, sans-serif;
}

</style>
