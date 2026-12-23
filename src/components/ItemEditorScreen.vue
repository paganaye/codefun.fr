<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import { nextItemId, type ItemDef, type ItemFile } from '@/game/items'
import { defaultCustomVarsFor, type CustomVarOption } from '@/game/customVars'
import { formatIconRef, parseIconRef, type IconAsset } from '@/game/iconRef'
import EditorSaveAsDialog from '@/components/EditorSaveAsDialog.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useEditorDocumentGuard } from '@/editor/editorDocuments'
import { useGameData } from '@/game/gameDataContext'
import IconPickerDialog from '@/components/IconPickerDialog.vue'
import ItemFields from '@/components/ItemFields.vue'

const props = defineProps<{
  gameId?: string
  focusItemId?: string
  /** Workspace tab id, used by the shared close guard. */
  tabId?: string
}>()

const emit = defineEmits<{
  selectionChange: [label: string]
  selectionId: [id: string]
  openItem: [id: string]
  itemDeleted: [id: string]
  itemSaved: []
}>()

const gameData = useGameData()

const loading = ref(true)
const error = ref('')
const file = ref<ItemFile>({ format: 'codefun-items@1', items: [] })
const selectedId = ref('')
const iconAssets = ref<IconAsset[]>([])
const iconPickerOpen = ref(false)
const characterOptions = ref<CustomVarOption[]>([])
const saveAsDialogOpen = ref(false)
const saveAsNameDraft = ref('')
const deleteDialogOpen = ref(false)

const selected = computed(() => file.value.items.find((item) => item.id === selectedId.value) ?? null)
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
const selectedIconRef = computed(() => parseIconRef(selected.value?.icon ?? selected.value?.id ?? ''))
const selectedIconAsset = computed(() =>
  iconAssets.value.find((asset) => asset.id === selectedIconRef.value.id) ?? null,
)
const itemCustomVars = computed(() => gameData.value?.manifest?.customVars?.item ?? defaultCustomVarsFor('item'))
const itemOptions = computed<CustomVarOption[]>(() =>
  file.value.items.map((entry) => ({ id: entry.id, name: entry.name || entry.id })),
)

function chooseIcon(icon: string | undefined, variant = 0): void {
  iconPickerOpen.value = false
  patch('icon', icon ? formatIconRef(icon, variant) : undefined)
}

const {
  schedule: scheduleSave,
  flush: flushSave,
  cancel: cancelSave,
} = useDebouncedSave({
  delay: 450,
  label: () => selected.value ? `item "${selected.value.id}"` : 'item',
  save: async () => {
    const item = selected.value
    if (!item) return false
    const saved = await gameData.value?.saveItem(item) ?? null
    if (!saved) {
      console.error(`[autosave] item "${item.id}" failed`)
      return false
    }
    const index = file.value.items.findIndex((entry) => entry.id === saved.id)
    if (index >= 0) file.value.items[index] = saved
    return true
  },
  onSaved: () => emit('itemSaved'),
})

function openSaveAsDialog(): void {
  saveAsNameDraft.value = selected.value ? `${selected.value.name || selected.value.id} copy` : 'New item'
  saveAsDialogOpen.value = true
}

async function confirmSaveAs(): Promise<boolean> {
  const source = selected.value
  if (!source) return false
  await flushSave()
  const name = saveAsNameDraft.value.trim().slice(0, 80) || `${source.name || source.id} copy`
  const id = nextItemId(file.value.items)
  const copy: ItemDef = {
    ...JSON.parse(JSON.stringify(source)),
    id,
    name,
  }
  saveAsDialogOpen.value = false
  const saved = await gameData.value?.saveItem(copy) ?? null
  if (!saved) {
    console.error(`[autosave] item copy "${copy.id}" failed`)
    return false
  }
  file.value.items = [...file.value.items, saved]
  cancelSave()
  emit('openItem', saved.id)
  return true
}

function requestDeleteItem(): void {
  if (!selected.value) return
  deleteDialogOpen.value = true
}

async function confirmDeleteItem(): Promise<void> {
  const item = selected.value
  deleteDialogOpen.value = false
  if (!item) return
  await flushSave()
  const deleted = await gameData.value?.deleteItem(item.id) ?? false
  if (!deleted) {
    error.value = 'Unable to delete the item.'
    return
  }
  cancelSave()
  file.value.items = file.value.items.filter((entry) => entry.id !== item.id)
  emit('itemDeleted', item.id)
}

function patch<K extends keyof ItemDef>(key: K, value: ItemDef[K]): void {
  const item = selected.value
  if (!item) return
  if (value === undefined) delete item[key]
  else item[key] = value
  scheduleSave()
}

function onItemField(key: keyof ItemDef, value: unknown): void {
  patch(key, value as never)
}

function onDisplayNameInput(value: string): void {
  patch('name', value.slice(0, 80))
}

watch(
  () => props.focusItemId,
  (id) => {
    if (id && file.value.items.some((item) => item.id === id)) selectedId.value = id
  },
)

onMounted(async () => {
  try {
    const [loaded, loadedIcons, npcFile] = await Promise.all([
      Promise.resolve(gameData.value?.loadItemsCatalog() ?? null),
      Promise.resolve(gameData.value?.loadItemIconAssetsData() ?? []),
      Promise.resolve(gameData.value?.loadNpcCatalog() ?? null),
    ])
    if (!loaded) {
      error.value = 'API server unavailable (missing /items route? restart pnpm dev).'
      return
    }
    file.value = loaded
    iconAssets.value = loadedIcons
    characterOptions.value = (npcFile?.npcs ?? []).map((entry) => ({
      id: entry.id,
      name: entry.name || entry.id,
    }))
    const focus = props.focusItemId
    selectedId.value = focus && loaded.items.some((item) => item.id === focus)
      ? focus
      : (loaded.items[0]?.id ?? '')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : 'Unable to load items.'
  } finally {
    loading.value = false
  }
})

useEditorDocumentGuard(
  () => props.tabId,
  {
    flush: () => flushSave(),
    discard: () => cancelSave(),
    getName: () => selected.value?.name ?? '',
    setName: (value) => onDisplayNameInput(value),
    duplicate: () => openSaveAsDialog(),
    remove: () => requestDeleteItem(),
    canDuplicate: () => Boolean(selected.value) && !loading.value && !error.value,
    canRemove: () => Boolean(selected.value) && !loading.value,
    getKind: () => 'Item',
    getIcon: () => {
      const asset = selectedIconAsset.value
      if (!asset) return null
      return {
        url: asset.url,
        tile: {
          w: asset.w,
          h: asset.h,
          anim: asset.anim,
          variants: asset.variants,
          variant: selectedIconRef.value.variant,
        },
      }
    },
    iconAction: () => {
      if (selected.value) iconPickerOpen.value = true
    },
    canUseIconAction: () => Boolean(selected.value),
  },
)
</script>

<template>
  <section class="item-editor-screen">
    <p v-if="loading" class="item-editor-state">Loading…</p>
    <p v-else-if="error" class="item-editor-state item-editor-state--error">{{ error }}</p>
    <p v-else-if="!selected" class="item-editor-state">No item selected. Create one in Items.</p>
    <div v-else class="item-editor-body">
      <button
        type="button"
        class="item-editor-change-image"
        @click="iconPickerOpen = true"
      >
        Change image
      </button>
      <div class="item-editor-fields">
        <ItemFields
          :item="selected"
          :custom-vars="itemCustomVars"
          :item-options="itemOptions"
          :character-options="characterOptions"
          @change="onItemField"
        />
      </div>
    </div>


    <EditorSaveAsDialog
      :open="saveAsDialogOpen"
      v-model="saveAsNameDraft"
      title="Duplicate item"
      @cancel="saveAsDialogOpen = false"
      @confirm="confirmSaveAs"
    />

    <IconPickerDialog
      :open="iconPickerOpen"
      :model-value="selected?.icon"
      :assets="iconAssets"
      :fallback-id="selected?.id"
      @select="chooseIcon"
      @close="iconPickerOpen = false"
    />

    <ConfirmDialog
      :open="deleteDialogOpen"
      title="Delete item"
      :message="selected ? `Delete « ${selected.name || selected.id} » from items?` : ''"
      confirm-label="Delete"
      cancel-label="Cancel"
      danger
      @confirm="confirmDeleteItem"
      @cancel="deleteDialogOpen = false"
    />
  </section>
</template>

<style scoped>
.item-editor-screen {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.item-editor-state {
  margin: 0;
  padding: 16px;
  border: 1px dashed var(--ed-border-soft);
  border-radius: 6px;
  color: var(--ed-text-muted);
  font-size: calc(13px * var(--editor-text-scale, 1));
}

.item-editor-state--error {
  border-color: var(--ed-danger-border);
  color: var(--ed-danger);
}

.item-editor-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: var(--editor-layout-page-padding, 8px) var(--editor-layout-page-padding, 8px);
}

.item-editor-identity {
  display: flex;
  align-items: center;
  gap: 10px;
}

.item-editor-identity h2 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(14px * var(--editor-text-scale, 1));
}

.item-editor-identity code {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.item-editor-icon {
  display: grid;
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  padding: 0;
  place-items: center;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-muted);
  cursor: pointer;
}

.item-editor-icon:hover {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
}

.item-editor-fields {
  padding: 12px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 5px;
  background: var(--ed-surface-2);
}


.item-editor-change-image {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ed-accent);
  font: inherit;
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-decoration: underline;
  cursor: pointer;
}

.item-editor-change-image:hover {
  color: var(--ed-text);
}
</style>
