<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { loadGameBackup, type GameMeta, type GamePublication } from '@/game/api'
import { GameData } from '@/game/gameData'
import { useGameData } from '@/game/gameDataContext'
import type { MapData, GameAsset } from '@/game/GameMap'
import AccordionSection from '@/components/AccordionSection.vue'
import CustomVarsDialog from '@/components/CustomVarsDialog.vue'
import GameSettingsDialog from '@/components/GameSettingsDialog.vue'
import EditorDialog from '@/components/EditorDialog.vue'
import LibraryImportEditor from '@/components/LibraryImportEditor.vue'
import CharsetLibrary from '@/components/CharsetLibrary.vue'
import type { CharSet } from '@/game/chars'
import { useEditorPreferences } from '@/composables/useEditorPreferences'
import {
  CUSTOM_VAR_TARGETS,
  CUSTOM_VAR_TARGET_LABELS,
  cleanCustomVars,
  defaultCustomVarsFor,
  type CustomVarDefinition,
  type CustomVarTarget,
  type CustomVars,
} from '@/game/customVars'

const props = defineProps<{
  gameId?: string
  maps?: Array<{ id: string; name: string }>
  charSets?: CharSet[]
  charSetsLoading?: boolean
  charSetsError?: string
  charRevision?: number
  beforePublish?: () => Promise<boolean>
}>()

const emit = defineEmits<{
  openMapEditor: [id: string]
  openCharset: [id: string]
  charsetCreated: [id: string]
  charsetDeleted: [id: string]
  librariesChanged: []
  publicationChanged: []
}>()

const currentGameId = computed(() => props.gameId ?? 'g2')
const { preferences } = useEditorPreferences()
const gameData = useGameData()
const loading = ref(true)
const error = ref('')
const actionError = ref('')
const assets = ref<GameAsset[]>([])
const gameInfo = ref<GameMeta | null>(null)
const gameSettingsOpen = ref(false)
const publication = ref<GamePublication | null>(null)
const publishing = ref(false)
const publishNotice = ref('')
const publishError = ref('')
const publishConfirmOpen = ref(false)
const publishFinished = ref(false)
const publishPegi = ref(3)
const customVarsTarget = ref<CustomVarTarget | null>(null)
type GameSettingsSection = 'settings' | 'backup' | 'libraries' | 'charsets' | 'variables' | 'editor'
const openSection = ref<GameSettingsSection | null>('settings')
const downloadingBackup = ref(false)
const backupError = ref('')
const backupNotice = ref('')
const maps = ref<Array<{
  id: string
  name: string
  width: number
  height: number
  music: string
  cells: number
  aliases: number
  mapvars: number
  npcs: number
  data: MapData
}>>([])
const musicOptions = ref<Array<{ id: string; name: string }>>([])

function countNpcs(data: MapData): number {
  let total = 0
  for (const cell of Object.values(data.cells ?? {}) as Array<{ npc?: unknown }>) {
    if (cell?.npc) total += 1
  }
  return total
}

function rowFromMap(map: MapData) {
  return {
    id: map.id,
    name: map.name,
    width: map.size.x,
    height: map.size.y,
    music: map.music ?? '',
    cells: Object.keys(map.cells ?? {}).length,
    aliases: Object.keys(map.tile_aliases ?? {}).length,
    mapvars: Object.keys(map.mapvars ?? {}).length,
    npcs: countNpcs(map),
    data: map,
  }
}

const defaultMapName = computed(
  () => maps.value.find((map) => map.id === gameInfo.value?.defaultMap)?.name ?? gameInfo.value?.defaultMap ?? '-',
)
const gameMapChangesLabel = computed(() =>
  gameInfo.value?.mapChanges === 'shared' ? 'Shared' : 'Personal',
)
const publishedInfo = computed(() => {
  if (!publication.value?.published) return null
  return {
    version: publication.value.version,
    publishedAt: publication.value.publishedAt,
    updatedAt: publication.value.updatedAt,
    pegi: publication.value.pegi ?? null,
  }
})
const isPublished = computed(() => publishedInfo.value !== null)
const publishButtonLabel = computed(() => isPublished.value ? 'Publish update' : 'Publish')
const publishDialogConfirmLabel = computed(() =>
  publishing.value
    ? 'Publishing…'
    : publishFinished.value
      ? 'Done'
      : publishButtonLabel.value,
)

function formatDate(value: string | undefined): string {
  if (!value) return '-'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
}

interface BackupWritable {
  write(chunk: Uint8Array): Promise<void>
  close(): Promise<void>
}

interface BackupFileHandle {
  createWritable(): Promise<BackupWritable>
}

type SaveFilePicker = (options?: { suggestedName?: string }) => Promise<BackupFileHandle>

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function backupFilename(response: Response): string {
  const header = response.headers.get('content-disposition') ?? ''
  const match = /filename="([^"]+)"/.exec(header)
  return match?.[1] ?? `codefun-${currentGameId.value}-backup.tar.gz`
}

async function downloadBackup(): Promise<void> {
  if (downloadingBackup.value) return
  downloadingBackup.value = true
  backupError.value = ''
  backupNotice.value = ''
  try {
    const response = await loadGameBackup(currentGameId.value)
    if (!response) {
      backupError.value = 'Unable to download the backup.'
      return
    }
    const filename = backupFilename(response)
    const picker = (window as unknown as { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker
    if (picker) {
      let handle: BackupFileHandle
      try {
        handle = await picker({ suggestedName: filename })
      } catch (cause) {
        if (cause instanceof DOMException && cause.name === 'AbortError') return
        throw cause
      }
      const writable = await handle.createWritable()
      const reader = response.body?.getReader()
      if (!reader) throw new Error('Backup stream unavailable')
      let received = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        await writable.write(value)
        received += value.byteLength
        backupNotice.value = `Downloading ${formatBytes(received)}...`
      }
      await writable.close()
      backupNotice.value = `Downloaded ${filename}`
      return
    }
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    link.click()
    URL.revokeObjectURL(url)
    backupNotice.value = `Downloaded ${filename}`
  } catch (cause) {
    console.error('[backup] download failed', cause)
    backupError.value = 'Unable to download the backup.'
  } finally {
    downloadingBackup.value = false
  }
}
function effectiveDefinitions(target: CustomVarTarget): CustomVarDefinition[] {
  const saved = gameInfo.value?.customVars?.[target]
  return saved === undefined ? defaultCustomVarsFor(target) : saved
}

const customVarTotal = computed(() =>
  CUSTOM_VAR_TARGETS.reduce((total, target) => total + effectiveDefinitions(target).length, 0),
)
const customVarSummary = computed(() =>
  CUSTOM_VAR_TARGETS.map((target) => {
    const entries = effectiveDefinitions(target)
    const category = entries.find((entry) => entry.name === 'category')
    const tags = entries.find((entry) => entry.name === 'tags')
    return {
      target,
      label: CUSTOM_VAR_TARGET_LABELS[target],
      categoryChoices: category?.choices ?? [],
      tagChoices: tags?.choices ?? [],
      entries: entries.filter((entry) => entry.name !== 'category' && entry.name !== 'tags'),
    }
  }),
)

async function loadPublication(): Promise<void> {
  const state = await GameData.loadGamePublicationFor(currentGameId.value)
  publication.value = state
  if (state?.published && state.pegi) publishPegi.value = state.pegi
}

function requestPublish(): void {
  publishError.value = ''
  publishNotice.value = ''
  publishFinished.value = false
  publishConfirmOpen.value = true
}

function cancelPublishDialog(): void {
  if (publishing.value) return
  publishConfirmOpen.value = false
  publishFinished.value = false
}

async function confirmPublish(): Promise<void> {
  if (publishing.value) return
  if (publishFinished.value) {
    publishConfirmOpen.value = false
    publishFinished.value = false
    return
  }
  await publishCurrentGame()
  if (!publishError.value) publishFinished.value = true
}

async function publishCurrentGame(): Promise<void> {
  if (publishing.value) return
  publishing.value = true
  publishNotice.value = ''
  publishError.value = ''
  try {
    if (props.beforePublish && !(await props.beforePublish())) {
      publishError.value = 'Unable to save pending changes before publishing.'
      return
    }
    const result = await GameData.publishGameFor(currentGameId.value, publishPegi.value)
    if (!result) {
      publishError.value = 'Unable to publish.'
      return
    }
    if (result.noChanges) {
      publishNotice.value = result.pegiChanged
        ? 'PEGI updated'
        : result.republished
          ? `Published v${result.version}`
          : 'No changes to publish'
    } else {
      publishNotice.value = `Published v${result.version}`
    }
    await loadPublication()
    emit('publicationChanged')
  } catch (cause) {
    publishError.value = cause instanceof Error ? cause.message : 'Unable to publish.'
  } finally {
    publishing.value = false
  }
}

async function unpublishCurrentGame(): Promise<void> {
  if (publishing.value || !isPublished.value) return
  publishing.value = true
  publishNotice.value = ''
  publishError.value = ''
  try {
    const result = await GameData.unpublishGameFor(currentGameId.value)
    if (!result) {
      publishError.value = 'Unpublish failed.'
      return
    }
    publishNotice.value = ''
    await loadPublication()
    emit('publicationChanged')
  } catch (cause) {
    publishError.value = cause instanceof Error ? cause.message : 'Unpublish failed.'
  } finally {
    publishing.value = false
  }
}

async function loadMaps(): Promise<void> {
  loading.value = true
  error.value = ''
  actionError.value = ''
  try {
    const store = gameData.value
    if (!store?.manifest) {
      error.value = 'Unable to load the game.'
      return
    }
    assets.value = store.gameAssets
    musicOptions.value = store.audio
      .filter((asset) => asset.kind === 'music')
      .map((asset) => ({ id: asset.id, name: asset.name }))
    gameInfo.value = store.manifest
    void loadPublication()
    const loaded = await Promise.all(
      store.maps.map((entry) => store.loadMapData(entry.id)),
    )
    maps.value = loaded
      .filter((map): map is MapData => Boolean(map))
      .map(rowFromMap)
      .sort((left, right) =>
        left.name.localeCompare(right.name, 'fr', { sensitivity: 'base' }) ||
        left.id.localeCompare(right.id),
      )
  } catch (reason) {
    console.error('[game-settings] load failed', reason)
    error.value = 'Unable to load maps.'
  } finally {
    loading.value = false
  }
}

async function saveGameSettings(input: Parameters<NonNullable<typeof gameData.value>['saveGameSettings']>[0]): Promise<void> {
  const store = gameData.value
  if (!store) {
    actionError.value = 'Unable to save game settings.'
    return
  }
  const saved = await store.saveGameSettings(input)
  if (!saved) {
    actionError.value = 'Unable to save game settings.'
    return
  }
  gameInfo.value = saved
  gameSettingsOpen.value = false
  customVarsTarget.value = null
  actionError.value = ''
}

function setSectionOpen(section: GameSettingsSection, open: boolean): void {
  openSection.value = open
    ? section
    : (openSection.value === section ? null : openSection.value)
}

function openGameSettingsDialog(): void {
  actionError.value = ''
  gameSettingsOpen.value = true
}

function openCustomVarsDialog(target: CustomVarTarget): void {
  actionError.value = ''
  customVarsTarget.value = target
}

function confirmGameSettings(input: Parameters<typeof saveGameSettings>[0]): void {
  void saveGameSettings(input)
}

function confirmCustomVars(definitions: CustomVarDefinition[]): void {
  const target = customVarsTarget.value
  if (!target) return
  const nextVars: CustomVars = { ...(gameInfo.value?.customVars ?? {}) }
  nextVars[target] = definitions
  void saveGameSettings({ customVars: cleanCustomVars(nextVars) })
}

watch(
  () => [currentGameId.value, props.maps?.map((map) => `${map.id}:${map.name}`).join('|')],
  () => void loadMaps(),
)

onMounted(() => void loadMaps())
</script>

<template>
  <section class="game-settings-page">

    <p v-if="error" class="page-error">{{ error }}</p>
    <p v-else-if="loading" class="page-empty">Loading game settings…</p>

    <template v-else>
      <p v-if="actionError" class="page-error">{{ actionError }}</p>

      <AccordionSection :open="openSection === 'settings'" compact @update:open="setSectionOpen('settings', $event)">
        <template #header>
          <strong>Game settings</strong>
          <span class="accordion-meta">Identity and defaults</span>
          <button type="button" class="ui-button accordion-action" @click.stop="openGameSettingsDialog">
            Edit
          </button>
        </template>
        <div class="identity-form">
          <div class="identity-row">
            <div class="identity-field">
              <span>Name</span>
              <strong>{{ gameInfo?.name || '-' }}</strong>
            </div>
            <div class="identity-field">
              <span>Author</span>
              <strong>{{ gameInfo?.author || '-' }}</strong>
            </div>
          </div>
          <div class="identity-field">
            <span>Language</span>
            <strong>{{ gameInfo?.language || '-' }}</strong>
          </div>
          <div class="identity-row">
            <div class="identity-field">
              <span>Map changes</span>
              <strong>{{ gameMapChangesLabel }}</strong>
            </div>
            <div class="identity-field">
              <span>Default map</span>
              <strong>{{ defaultMapName }}</strong>
            </div>
          </div>
          <div class="identity-field identity-field--description">
            <span>Description</span>
            <p :class="{ 'identity-description--empty': !gameInfo?.description }">
              {{ gameInfo?.description || 'No description yet.' }}
            </p>
          </div>
          <section class="game-publish-box">
            <header class="game-publish-head">
              <strong>Publication</strong>
              <span
                class="game-publish-state"
                :class="{ 'game-publish-state--published': isPublished }"
              >
                {{
                  isPublished
                    ? `Published · PEGI ${publishedInfo?.pegi ?? '-'}`
                    : 'Unpublished'
                }}
              </span>
            </header>
            <p v-if="!isPublished" class="game-publish-note">
              Game {{ gameInfo?.name || currentGameId }} is not playable by players.
            </p>
            <div v-if="isPublished" class="identity-row">
              <div class="identity-field">
                <span>Version</span>
                <strong>v{{ publishedInfo?.version ?? '-' }}</strong>
              </div>
              <div class="identity-field">
                <span>Date</span>
                <strong>{{ formatDate(publishedInfo?.updatedAt ?? publishedInfo?.publishedAt ?? undefined) }}</strong>
              </div>
            </div>
            <div class="game-publish-actions">
              <button
                type="button"
                class="ui-button ui-button--primary game-publish-button"
                :disabled="publishing"
                @click="requestPublish"
              >
                {{ publishing ? 'Publishing…' : publishButtonLabel }}
              </button>
              <button
                v-if="isPublished"
                type="button"
                class="ui-button game-unpublish-button"
                :disabled="publishing"
                @click="unpublishCurrentGame"
              >
                Unpublish
              </button>
            </div>
            <p v-if="publishError" class="page-error" role="alert">{{ publishError }}</p>
            <p v-else-if="publishNotice" class="library-state library-state--ok">{{ publishNotice }}</p>
          </section>
        </div>
      </AccordionSection>

      <AccordionSection :open="openSection === 'backup'" compact @update:open="setSectionOpen('backup', $event)">
        <template #header>
          <strong>Backup</strong>
          <span class="accordion-meta">Game files, history and saves</span>
        </template>
        <div class="identity-form">
          <p class="game-publish-note">
            Downloads a .tar.gz archive with the game files, translations, publication, snapshots and saves.
          </p>
          <div class="game-publish-actions">
            <button
              type="button"
              class="ui-button ui-button--primary game-publish-button"
              :disabled="downloadingBackup"
              @click="downloadBackup"
            >
              {{ downloadingBackup ? 'Downloading…' : 'Download backup' }}
            </button>
          </div>
          <p v-if="backupError" class="page-error" role="alert">{{ backupError }}</p>
          <p v-else-if="backupNotice" class="library-state library-state--ok">{{ backupNotice }}</p>
        </div>
      </AccordionSection>

      <AccordionSection :open="openSection === 'libraries'" compact @update:open="setSectionOpen('libraries', $event)">
        <template #header>
          <strong>Imported libraries</strong>
          <span class="accordion-meta">Manage libraries exposed to scripts and assets</span>
        </template>
        <LibraryImportEditor :game-id="currentGameId" @libraries-changed="emit('librariesChanged')" />
      </AccordionSection>

      <AccordionSection :open="openSection === 'charsets'" compact @update:open="setSectionOpen('charsets', $event)">
        <template #header>
          <strong>Character sets</strong>
          <span class="accordion-meta">{{ (charSets ?? []).length }} set{{ (charSets ?? []).length === 1 ? '' : 's'
            }}</span>
        </template>
        <div class="settings-charset-library">
          <CharsetLibrary :game-id="currentGameId" :sets="charSets ?? []" :loading="charSetsLoading ?? false"
            :error="charSetsError ?? ''" :revision="charRevision" @created="emit('charsetCreated', $event)"
            @select="emit('openCharset', $event)" @deleted="emit('charsetDeleted', $event)" />
        </div>
      </AccordionSection>

      <AccordionSection :open="openSection === 'variables'" compact @update:open="setSectionOpen('variables', $event)">
        <template #header>
          <strong>Custom variables</strong>
          <span class="accordion-meta">{{ customVarTotal }} declared</span>
        </template>
        <div class="custom-type-grid">
          <article v-for="group in customVarSummary" :key="group.target" class="custom-type-card">
            <header>
              <div>
                <strong>{{ group.label }}</strong>
                <span>{{ group.categoryChoices.length }} cat · {{ group.tagChoices.length }} tags · {{
                  group.entries.length }}
                  vars</span>
              </div>
              <button type="button" class="ui-button" @click="openCustomVarsDialog(group.target)">
                Edit
              </button>
            </header>
            <div v-if="group.categoryChoices.length" class="custom-summary-list">
              <span class="custom-summary-kind">category</span>
              <span v-for="category in group.categoryChoices" :key="category" class="custom-summary-chip">
                {{ category }}
              </span>
            </div>
            <div v-if="group.tagChoices.length" class="custom-summary-list">
              <span class="custom-summary-kind">tags</span>
              <span v-for="tag in group.tagChoices" :key="tag" class="custom-summary-chip custom-summary-chip--tag">
                {{ tag }}
              </span>
            </div>
            <div v-if="group.entries.length" class="custom-summary-list">
              <span v-for="entry in group.entries" :key="entry.name" class="custom-summary-chip">
                {{ entry.name }}
                <small>{{ entry.type }}{{ entry.multiple ? '[]' : '' }}</small>
                <em v-if="entry.mandatory">required</em>
                <em v-if="entry.condition">when {{ entry.condition }}</em>
              </span>
            </div>
            <span v-else class="custom-summary-none">No variables</span>
          </article>
        </div>
      </AccordionSection>

      <AccordionSection :open="openSection === 'editor'" compact @update:open="setSectionOpen('editor', $event)">
        <template #header>
          <strong>Editor Settings</strong>
          <span class="accordion-meta">Theme, icons, text and spacing</span>
        </template>
        <div class="editor-prefs">
          <div class="editor-pref-row">
            <span class="editor-pref-label">Theme</span>
            <div class="editor-pref-options">
              <button v-for="option in [
                { id: 'dark', label: 'Dark' },
                { id: 'auto', label: 'Auto' },
                { id: 'light', label: 'Light' }
              ]" :key="option.id" type="button" class="ui-filter-button"
                :class="{ 'ui-filter-button--active': preferences.theme === option.id }"
                @click="preferences.theme = option.id as 'dark' | 'light' | 'auto'">
                {{ option.label }}
              </button>
            </div>
          </div>
          <div class="editor-pref-row">
            <span class="editor-pref-label">Icon size</span>
            <div class="editor-pref-options">
              <button
                v-for="option in [{ id: 'small', label: 'Small' }, { id: 'medium', label: 'Medium' }, { id: 'large', label: 'Large' }]"
                :key="option.id" type="button" class="ui-filter-button"
                :class="{ 'ui-filter-button--active': preferences.iconSize === option.id }"
                @click="preferences.iconSize = option.id as 'small' | 'medium' | 'large'">
                {{ option.label }}
              </button>
            </div>
          </div>
          <div class="editor-pref-row">
            <span class="editor-pref-label">Text size</span>
            <div class="editor-pref-options">
              <button
                v-for="option in [{ id: 'small', label: 'Small' }, { id: 'medium', label: 'Medium' }, { id: 'large', label: 'Large' }]"
                :key="option.id" type="button" class="ui-filter-button"
                :class="{ 'ui-filter-button--active': preferences.textSize === option.id }"
                @click="preferences.textSize = option.id as 'small' | 'medium' | 'large'">
                {{ option.label }}
              </button>
            </div>
          </div>
          <label class="editor-pref-toggle">
            <input v-model="preferences.showBarLabels" type="checkbox" />
            <span>Text under icons</span>
          </label>
          <div class="editor-pref-row">
            <span class="editor-pref-label">Layout</span>
            <div class="editor-pref-options">
              <button
                v-for="option in [{ id: 'dense', label: 'Dense' }, { id: 'medium', label: 'Medium' }, { id: 'airy', label: 'Airy' }]"
                :key="option.id" type="button" class="ui-filter-button"
                :class="{ 'ui-filter-button--active': preferences.layout === option.id }"
                @click="preferences.layout = option.id as 'dense' | 'medium' | 'airy'">
                {{ option.label }}
              </button>
            </div>
          </div>
        </div>
      </AccordionSection>
    </template>

    <GameSettingsDialog :open="gameSettingsOpen" :game="gameInfo" :maps="maps" :error="actionError"
      @cancel="gameSettingsOpen = false" @confirm="confirmGameSettings" />

    <EditorDialog
      :open="publishConfirmOpen"
      :title="isPublished ? 'Publish update?' : 'Publish game?'"
      :confirm-label="publishDialogConfirmLabel"
      :confirm-disabled="publishing"
      :cancel-label="publishing || publishFinished ? '' : 'Cancel'"
      @cancel="cancelPublishDialog"
      @confirm="confirmPublish"
    >
      <div class="publish-confirm-copy">
        <p>
          Publishing makes this game playable by players. You can still change your mind later
          with Unpublish, but published versions are permanent and may be used as a base for
          other games.
        </p>
        <p>
          Please make sure the game is suitable for the target audience and does not contain inappropriate
          offensive or illegal content.
        </p>
        <label class="publish-pegi-field">
          <span>PEGI rating</span>
          <select v-model.number="publishPegi" :disabled="publishing || publishFinished">
            <option :value="3">PEGI 3</option>
            <option :value="7">PEGI 7</option>
            <option :value="12">PEGI 12</option>
            <option :value="16">PEGI 16</option>
            <option :value="18">PEGI 18</option>
          </select>
        </label>
        <p v-if="publishing" class="publish-progress">Publishing current version…</p>
        <p v-if="publishError" class="page-error" role="alert">{{ publishError }}</p>
        <p v-else-if="publishFinished && publishNotice" class="library-state library-state--ok">
          {{ publishNotice }}
        </p>
      </div>
    </EditorDialog>

    <CustomVarsDialog :open="Boolean(customVarsTarget)" :target="customVarsTarget ?? 'item'"
      :value="customVarsTarget ? effectiveDefinitions(customVarsTarget) : []" :error="actionError"
      @cancel="customVarsTarget = null" @confirm="confirmCustomVars" />
  </section>
</template>

<style scoped>
.game-settings-page {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: var(--editor-layout-gap, 10px);
  overflow: auto;
  padding-right: 2px;
}

.game-settings-page>* {
  flex: 0 0 auto;
}

.game-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--ed-surface-2);
}

.game-head-text {
  min-width: 0;
  flex: 1;
}

.game-head h2 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(18px * var(--editor-text-scale, 1));
}

.game-head p {
  margin: 4px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.page-error {
  margin: 0;
  color: var(--ed-danger);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.page-empty {
  margin: 12px 0;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.accordion-meta {
  margin-left: 6px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.accordion-action {
  margin-left: auto;
}

.accordion-body-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.section-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.section-head h2 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(16px * var(--editor-text-scale, 1));
}

.section-head p {
  margin: 3px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.section-empty {
  margin: 2px 0;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.identity-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 5px;
  background: var(--ed-surface-0);
}

.identity-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.identity-field {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}

.identity-field>span {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.identity-field>strong {
  overflow: hidden;
  padding: 8px 9px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(13px * var(--editor-text-scale, 1));
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.identity-field--description {
  margin-top: 2px;
}

.identity-field--description p {
  margin: 0;
  min-height: 58px;
  padding: 9px 10px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1));
  line-height: 1.45;
  white-space: pre-wrap;
}

.identity-description--empty {
  color: var(--ed-text-faint) !important;
  font-style: italic;
}

.game-publish-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 4px;
  padding: 10px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 5px;
  background: var(--ed-surface-1);
}

.game-publish-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.game-publish-head strong {
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.game-publish-state {
  padding: 3px 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 999px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
  font-weight: 700;
  letter-spacing: 0.04em;
}

.game-publish-state--published {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
}

.game-publish-note {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.publish-confirm-copy {
  display: flex;
  flex-direction: column;
  gap: 10px;
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1));
  line-height: 1.45;
}

.publish-confirm-copy p {
  margin: 0;
}

.publish-pegi-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.publish-pegi-field select {
  min-height: 34px;
  padding: 0 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
}

.publish-progress {
  color: var(--ed-text-muted);
  font-style: italic;
}

.game-publish-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.game-publish-button,
.game-unpublish-button {
  min-height: 36px;
  white-space: nowrap;
}

.settings-charset-library {
  min-height: 0;
}

.settings-charset-library :deep(.charset-library) {
  height: auto;
  padding: 8px 0;
  overflow: visible;
}


.custom-type-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
  gap: 7px;
}

.custom-type-card {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 7px;
  padding: 8px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  background: var(--ed-surface-0);
}

.custom-type-card>header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.custom-type-card>header>div {
  display: flex;
  align-items: baseline;
  gap: 5px;
  min-width: 0;
}

.custom-type-card strong {
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.custom-type-card header span {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.custom-summary-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.custom-summary-kind {
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.custom-summary-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 6px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.custom-summary-chip small {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.custom-summary-chip em {
  color: var(--ed-accent);
  font-size: calc(9px * var(--editor-text-scale, 1));
  font-style: normal;
}

.custom-summary-none {
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.map-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.map-row {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 10px;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-0);
  color: var(--ed-text);
}

.map-row:hover {
  border-color: var(--ed-accent);
  background: var(--ed-surface-3);
}

.map-row--create {
  padding: 7px 9px;
  text-align: left;
  font: inherit;
  cursor: pointer;
  border-style: dashed;
}

.map-row-main {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 10px;
  padding: 7px 9px;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  font: inherit;
  cursor: pointer;
}

.map-row-settings {
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  padding: 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: #cbd8ff;
  cursor: pointer;
}

.map-row-settings:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.map-row-settings svg {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.map-row-delete {
  margin-right: 6px;
}

.map-row-thumb--create {
  color: var(--ed-accent);
  font-size: calc(28px * var(--editor-text-scale, 1));
  line-height: 1;
  font-family: ui-monospace, SFMono-Regular, monospace;
}

.map-empty--inline {
  margin: 4px 0 0;
  padding: 8px;
  text-align: center;
}

.map-row-thumb {
  display: grid;
  width: 76px;
  height: 52px;
  flex: 0 0 76px;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
}

.map-row-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  image-rendering: pixelated;
}

.map-row-text {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.map-row-text strong {
  overflow: hidden;
  color: var(--ed-accent);
  font-size: calc(13px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.map-row-text small {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.settings-link {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 8px;
  padding: 8px 10px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-0);
  color: var(--ed-text);
  text-align: left;
  cursor: pointer;
}

.settings-link:hover,
.settings-link:focus-visible {
  border-color: var(--ed-accent);
  background: var(--ed-surface-3);
  outline: none;
}

.settings-link-text {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.settings-link-text strong {
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.settings-link-text small {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.settings-link-action {
  flex: 0 0 auto;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.settings-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1450;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 78%);
}

.settings-modal {
  display: flex;
  width: min(760px, calc(100vw - 32px));
  height: min(78vh, 680px);
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-1);
  box-shadow: 0 18px 60px rgb(0 0 0 / 65%);
}

.settings-modal>header {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--ed-border);
  background: var(--ed-surface-3);
}

.settings-modal h3 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(15px * var(--editor-text-scale, 1));
}

.settings-modal-body {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

.settings-modal-body>* {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

.editor-prefs {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: var(--editor-layout-card-padding, 10px);
  border: 1px solid var(--ed-border-soft);
  border-radius: 5px;
  background: var(--ed-surface-0);
}

.editor-pref-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.editor-pref-label {
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  letter-spacing: 0.05em;
  text-transform: uppercase;
}

.editor-pref-options {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.editor-pref-toggle {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.editor-pref-toggle input {
  width: 16px;
  height: 16px;
  accent-color: var(--ed-border-accent);
}
</style>
