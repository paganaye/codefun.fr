<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { SaveView } from '@/game/api'
import { useGameData } from '@/game/gameDataContext'
import { nextItemId, type ItemDef, type ItemFile, type ItemStack } from '@/game/items'
import { defaultCustomVarsFor } from '@/game/customVars'
import { parseIconRef, type IconAsset } from '@/game/iconRef'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import UsageThumb from '@/components/UsageThumb.vue'
import ListFilter from '@/components/ListFilter.vue'
import ListEntry from '@/components/ListEntry.vue'
import { editorIconPixels } from '@/composables/useEditorPreferences'
import { useQueryFilters } from '@/composables/useQueryFilters'

const props = defineProps<{
  gameId?: string
  saveId?: string
  revision?: number
}>()

const emit = defineEmits<{
  inventoryChange: [stacks: ItemStack[]]
  openItemEditor: [id: string]
  itemDeleted: [id: string]
}>()

const gameData = useGameData()
const categoryOptions = computed(() => {
  const definitions = gameData.value?.manifest?.customVars?.item ?? defaultCustomVarsFor('item')
  const choices = definitions.find((entry) => entry.name === 'category')?.choices ?? []
  return choices.map((id) => ({ id, label: id.charAt(0).toUpperCase() + id.slice(1) }))
})

const loading = ref(true)
const error = ref('')
const file = ref<ItemFile>({ format: 'codefun-items@1', items: [] })
const iconAssets = ref<IconAsset[]>([])
const deleteTarget = ref<ItemDef | null>(null)
const gameSession = ref<SaveView | null>(null)
const inventoryCounts = ref<Map<string, number>>(new Map())
const inventoryEdit = ref<ItemDef | null>(null)
const inventoryDraft = ref('0')
const inventorySaving = ref(false)
const inventoryError = ref('')
const inventoryInput = ref<HTMLInputElement | null>(null)
const {
  q: itemSearch,
  category: itemCategory,
} = useQueryFilters('items', { q: '', category: 'all' })
const selectedItemId = ref<string | null>(null)
const listIconSize = computed(() => Math.round(editorIconPixels.value * 1.5))

const filteredItems = computed(() => {
  const search = itemSearch.value.trim().toLowerCase()
  return file.value.items
    .filter((item) => {
      if (itemCategory.value !== 'all' && (item.category ?? '') !== itemCategory.value) {
        return false
      }
      if (!search) return true
      return [item.id, item.name, item.desc, item.category, ...(item.tags ?? [])]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(search))
    })
    .sort((left, right) =>
      (left.name || left.id).localeCompare(right.name || right.id, 'fr', { sensitivity: 'base' }) ||
      left.id.localeCompare(right.id),
    )
})

function openItem(item: ItemDef): void {
  selectedItemId.value = item.id
  emit('openItemEditor', item.id)
}

function inventoryCount(itemId: string): number {
  return inventoryCounts.value.get(itemId) ?? 0
}

function openInventoryEdit(item: ItemDef): void {
  inventoryError.value = ''
  inventoryEdit.value = item
  inventoryDraft.value = String(inventoryCount(item.id))
  void nextTick(() => {
    inventoryInput.value?.focus()
    inventoryInput.value?.select()
  })
}

function closeInventoryEdit(): void {
  if (inventorySaving.value) return
  inventoryEdit.value = null
  inventoryError.value = ''
}

async function saveInventoryEdit(): Promise<void> {
  const item = inventoryEdit.value
  const session = gameSession.value
  if (!item || !props.saveId || !session?.player) {
    inventoryError.value = 'No active player save.'
    return
  }
  const qty = Math.floor(Number(inventoryDraft.value))
  if (!Number.isFinite(qty) || qty < 0) {
    inventoryError.value = 'Quantity must be a positive integer.'
    return
  }
  inventorySaving.value = true
  inventoryError.value = ''
  const playervars = JSON.parse(JSON.stringify(session.player.playervars))
  const current: unknown[] = Array.isArray(playervars.inventory) ? playervars.inventory : []
  const stacks = current.filter(
    (entry: unknown) =>
      !entry || typeof entry !== 'object' || (entry as { id?: unknown }).id !== item.id,
  )
  if (qty > 0) stacks.push({ id: item.id, qty })
  playervars.inventory = stacks
  const saved = await gameData.value?.patchPlayerSave(props.saveId, playervars) ?? false
  inventorySaving.value = false
  if (!saved) {
    inventoryError.value = 'Could not save inventory.'
    return
  }
  session.player.playervars = playervars
  const counts = new Map(inventoryCounts.value)
  if (qty > 0) counts.set(item.id, qty)
  else counts.delete(item.id)
  inventoryCounts.value = counts
  inventoryEdit.value = null
  emit('inventoryChange', stacks as ItemStack[])
}

function iconAssetFor(item: ItemDef): IconAsset | null {
  const ref = parseIconRef(item.icon ?? item.id)
  return iconAssets.value.find((asset) => asset.id === ref.id) ?? null
}

function iconVariantFor(item: ItemDef): number {
  return parseIconRef(item.icon ?? item.id).variant
}

function iconTintFor(item: ItemDef) {
  return iconAssetFor(item)?.colors
}

async function createItem(): Promise<void> {
  const id = nextItemId(file.value.items)
  const item: ItemDef = {
    id,
    name: 'New item',
    desc: '',
    category: categoryOptions.value[0]?.id,
    tags: [],
    price: 0,
    equipSlots: [],
  }
  const saved = await gameData.value?.saveItem(item) ?? null
  if (!saved) {
    console.error(`[items] unable to create item "${item.id}"`)
    error.value = 'Unable to create the item.'
    return
  }
  file.value.items = [...file.value.items, saved]
  selectedItemId.value = id
  emit('openItemEditor', id)
}

async function confirmDelete(): Promise<void> {
  const item = deleteTarget.value
  if (!item) return
  deleteTarget.value = null
  const deleted = await gameData.value?.deleteItem(item.id) ?? false
  if (!deleted) {
    console.error(`[items] unable to delete item "${item.id}"`)
    error.value = 'Unable to delete the item.'
    return
  }
  file.value.items = file.value.items.filter((entry) => entry.id !== item.id)
  if (selectedItemId.value === item.id) selectedItemId.value = null
  emit('itemDeleted', item.id)
}

watch(
  () => props.revision,
  async () => {
    const loaded = await gameData.value?.loadItemsCatalog() ?? null
    if (loaded) file.value = loaded
  },
)

onMounted(async () => {
  try {
    const [loaded, loadedIcons, game] = await Promise.all([
      Promise.resolve(gameData.value?.loadItemsCatalog() ?? null),
      Promise.resolve(gameData.value?.loadItemIconAssetsData() ?? []),
      props.saveId ? gameData.value?.loadSaveData(props.saveId) ?? Promise.resolve(null) : Promise.resolve(null),
    ])
    if (!loaded) {
      error.value = 'API server unavailable (missing /items route? restart pnpm dev).'
      return
    }
    file.value = loaded
    const rawInventory = game?.player?.playervars.inventory
    const counts = new Map<string, number>()
    if (Array.isArray(rawInventory)) {
      for (const entry of rawInventory) {
        if (!entry || typeof entry !== 'object') continue
        const id = typeof (entry as { id?: unknown }).id === 'string'
          ? (entry as { id: string }).id
          : ''
        const qty = Number((entry as { qty?: unknown }).qty)
        if (!id || !Number.isFinite(qty)) continue
        counts.set(id, (counts.get(id) ?? 0) + qty)
      }
    }
    inventoryCounts.value = counts
    gameSession.value = game
    iconAssets.value = loadedIcons
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <section class="item-editor">
    <p v-if="loading" class="item-state">Loading…</p>
    <p v-else-if="error" class="item-state item-state--error">{{ error }}</p>
    <template v-else>
      <ListFilter
        v-model="itemSearch"
        placeholder="Search"
        aria-label="Search items"
        :options="[{ id: 'all', label: 'All' }, ...categoryOptions]"
        :active="itemCategory"
        :count="filteredItems.length"
        :total="file.items.length"
        @update:active="itemCategory = $event"
      />

      <div class="item-list ui-list-grid">
        <button type="button" class="item-row item-row--create ui-list-create" @click="createItem">
          <span class="item-row-icon item-row-icon--create ui-list-create-icon">+</span>
          <span class="item-row-text ui-list-create-text">
            <strong>[New Item]</strong>
            <small>Create a new item</small>
          </span>
        </button>
        <ListEntry
          v-for="item in filteredItems"
          :key="item.id"
          :label="item.name || item.id"
          :subtitle="`${item.category || '-'} · ${item.id}`"
          :selected="selectedItemId === item.id"
          :icon-tint="iconTintFor(item)"
          deletable
          delete-title="Delete item"
          delete-label="Delete item"
          @select="openItem(item)"
          @delete="deleteTarget = item"
        >
          <template #icon>
            <UsageThumb
              v-if="iconAssetFor(item)"
              :url="iconAssetFor(item)!.url"
              :w="iconAssetFor(item)!.w"
              :h="iconAssetFor(item)!.h"
              :anim="iconAssetFor(item)!.anim"
              :variants="iconAssetFor(item)!.variants"
              :variant="iconVariantFor(item)"
              :size="listIconSize"
              :ops="iconAssetFor(item)!.ops ?? []"
            />
            <span v-else>?</span>
          </template>
          <template #actions>
            <button
              type="button"
              class="item-row-inventory"
              :class="{ 'item-row-inventory--empty': inventoryCount(item.id) === 0 }"
              :title="`Edit inventory quantity (${inventoryCount(item.id)})`"
              @click.stop="openInventoryEdit(item)"
            >
              Inv. {{ inventoryCount(item.id) }}
            </button>
          </template>
        </ListEntry>
        <p v-if="!filteredItems.length" class="item-state item-state--inline">
          No item matches this filter.
        </p>
      </div>
    </template>

    <Teleport to="body">
      <div
        v-if="inventoryEdit"
        class="inventory-popup-backdrop"
        @click.self="closeInventoryEdit"
      >
        <form class="inventory-popup" @submit.prevent="saveInventoryEdit">
          <header class="inventory-popup-head">
            <div>
              <strong>{{ inventoryEdit.name || inventoryEdit.id }}</strong>
              <code>{{ inventoryEdit.id }}</code>
            </div>
            <button
              type="button"
              class="ui-close"
              aria-label="Close"
              title="Close"
              :disabled="inventorySaving"
              @click="closeInventoryEdit"
            >
              ×
            </button>
          </header>
          <label class="inventory-popup-field">
            <span>Quantity in inventory</span>
            <input
              ref="inventoryInput"
              v-model="inventoryDraft"
              type="number"
              min="0"
              step="1"
              :disabled="inventorySaving"
              @keydown.esc.prevent="closeInventoryEdit"
            />
          </label>
          <p v-if="inventoryError" class="inventory-popup-error">{{ inventoryError }}</p>
          <div class="inventory-popup-actions">
            <button type="submit" :disabled="inventorySaving">
              {{ inventorySaving ? 'Saving…' : 'Save' }}
            </button>
            <button type="button" :disabled="inventorySaving" @click="closeInventoryEdit">
              Cancel
            </button>
          </div>
        </form>
      </div>
    </Teleport>

    <ConfirmDialog
      :open="Boolean(deleteTarget)"
      title="Delete item?"
      :message="deleteTarget ? `The item “${deleteTarget.name || deleteTarget.id}” will be permanently deleted.` : ''"
      confirm-label="Delete"
      cancel-label="Cancel"
      danger
      @confirm="confirmDelete"
      @cancel="deleteTarget = null"
    />
  </section>
</template>

<style scoped>
.item-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-height: 0;
}

.item-editor > * {
  flex: 0 0 auto;
}

.item-head,
.item-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.item-head h2 {
  margin: 0;
  font-size: calc(15px * var(--editor-text-scale, 1));
}

.item-head p {
  margin: 2px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.item-head-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.item-status {
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.item-status--saved {
  color: var(--ed-success);
}

.item-status--error {
  color: var(--ed-danger);
}

.item-state {
  margin: 0;
  color: var(--ed-text-muted);
}

.item-state--error {
  color: var(--ed-danger);
}

.item-toolbar {
  flex-wrap: wrap;
}

.item-search {
  min-width: min(280px, 100%);
  flex: 1;
  padding: 6px 8px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-0);
  color: var(--ed-text);
  font: inherit;
}

.item-search::placeholder {
  color: var(--ed-text-faint);
}

.item-search:focus {
  border-color: var(--ed-border-accent);
  outline: none;
}

.item-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.item-filters .filter-button {
  padding: 4px 8px;
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-0);
  color: var(--ed-text-muted);
  font: inherit;
  font-size: calc(11px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.item-filters .filter-button:hover,
.item-filters .filter-button--active {
  border-color: var(--ed-border-accent);
  background: var(--ed-surface-3);
  color: var(--ed-text);
}

.item-filter-count {
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  font-variant-numeric: tabular-nums;
}

.item-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 10px;
}

.item-row--create {
  width: 100%;
  color: inherit;
  font: inherit;
  text-align: left;
  border-style: dashed;
  border-color: var(--ed-border-accent);
}

.item-row-icon--create {
  color: var(--ed-accent);
  font-size: calc(20px * var(--editor-text-scale, 1));
}

.item-state--inline {
  grid-column: 1 / -1;
  margin: 4px 0 0;
  padding: 8px;
  border: 0;
  text-align: center;
}

.item-row-icon {
  display: grid;
  width: 38px;
  height: 38px;
  flex: 0 0 38px;
  padding: 0;
  place-items: center;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-text-muted);
}

.item-row-icon img {
  width: 30px;
  height: 30px;
  object-fit: contain;
  image-rendering: pixelated;
}

.item-row-text {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.item-row-text strong {
  overflow: hidden;
  color: var(--ed-accent);
  font-size: calc(13px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-row-text small {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.item-row-inventory {
  flex: 0 0 auto;
  padding: 3px 7px;
  border: 1px solid var(--ed-border);
  border-radius: 999px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: ui-monospace, SFMono-Regular, monospace;
  white-space: nowrap;
  cursor: pointer;
}

.item-row-inventory:hover {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
}

.item-row-inventory:focus-visible {
  border-color: var(--ed-accent);
  outline: 1px solid var(--ed-accent);
  outline-offset: 1px;
}

.item-row-inventory--empty {
  color: #6f7fa8;
  background: transparent;
}
</style>

<style scoped>
.inventory-popup-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2000;
  display: grid;
  place-items: center;
  background: rgba(4, 8, 24, 0.72);
}

.inventory-popup {
  width: min(340px, calc(100vw - 32px));
  padding: 14px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-3);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.55);
}

.inventory-popup-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}

.inventory-popup-head div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.inventory-popup-head strong {
  color: var(--ed-accent);
}

.inventory-popup-head code {
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.inventory-popup-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.inventory-popup-field input {
  min-height: 34px;
  padding: 0 9px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(13px * var(--editor-text-scale, 1)); font-family: ui-monospace, SFMono-Regular, monospace;
}

.inventory-popup-field input:focus {
  border-color: var(--ed-accent);
  outline: none;
}

.inventory-popup-error {
  margin: 8px 0 0;
  color: var(--ed-danger);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.inventory-popup-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 14px;
}

.inventory-popup-actions button {
  padding: 6px 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  cursor: pointer;
}

.inventory-popup-actions button[type='submit'] {
  border-color: var(--ed-accent);
  background: var(--ed-border-accent);
  color: #ffffff;
}

.inventory-popup-actions button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
