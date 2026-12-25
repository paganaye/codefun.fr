<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AccordionSection from '@/components/AccordionSection.vue'
import CustomDataEditor from '@/components/CustomDataEditor.vue'
import ItemFields from '@/components/ItemFields.vue'
import RowActionButton from '@/components/RowActionButton.vue'
import UsageFiltersEditor from '@/components/UsageFiltersEditor.vue'
import UsagePreview from '@/components/UsagePreview.vue'
import UsageThumb from '@/components/UsageThumb.vue'
import type { GameEffectAsset } from '@/game/api'
import type { GameEffectAsset as EffectAsset } from '@/game/api'
import {
  collisionBoxes as boxesFromCollision,
  type AssetMapUsage,
  type AssetUsage,
  type Collision,
  type CollisionBox,
  type UsageFilter,
} from '@/game/codefunPng'
import type { CustomVarDefinition, CustomVarOption } from '@/game/customVars'
import { formatIconRef } from '@/game/iconRef'
import type { ItemDef } from '@/game/items'
import { resolveUsageFilterOps } from '@/game/assetUsages'
import { filterOpLabel } from '@/components/filterOps'

const props = defineProps<{
  open: boolean
  usage: AssetUsage | null
  /** Ids already used by all images and usages of the game. */
  existingUsageIds: string[]
  existingUsageNames: string[]
  imageId: string
  imageName: string
  imageUrl?: string | null
  imageWidth: number
  imageHeight: number
  animCount: number
  variantCount: number
  variant: number
  /** Definitions used for usage category, tags and custom data. */
  customDefinitions: CustomVarDefinition[]
  effects: EffectAsset[]
  items: ItemDef[]
  itemCustomVars: CustomVarDefinition[]
  itemRefOptions: CustomVarOption[]
  itemCharacterOptions: CustomVarOption[]
  itemIds: string[]
  /** False until the image exists and can own a bag item. */
  canCreateItem: boolean
  canDelete?: boolean
}>()

const emit = defineEmits<{
  cancel: []
  delete: []
  apply: [result: {
    usage: AssetUsage
    item: ItemDef | null
    itemAction: 'none' | 'create' | 'update' | 'delete'
  }]
}>()

const draft = ref<AssetUsage | null>(null)
const itemDraft = ref<ItemDef | null>(null)
const itemAction = ref<'none' | 'create' | 'update' | 'delete'>('none')
const itemDeleteArmed = ref(false)
const error = ref('')
type SectionId = 'image' | 'tags' | 'ground' | 'decor' | 'item'
const activeSection = ref<SectionId | null>('image')
const WALK_COST_OPTIONS = [
  { value: 1, label: 'Normal (1x)' },
  { value: 2, label: 'Slow (2x)' },
  { value: 4, label: 'Very slow (4x)' },
  { value: 8, label: 'Crawl (8x)' },
] as const
const walkCostCustom = ref(false)
const MAP_LABELS: Record<'ground' | 'decor', string> = {
  ground: 'Map Floor',
  decor: 'Map Decoration',
}
const collisionMode = ref<'none' | 'simple' | 'advanced'>('none')
const boxes = ref<CollisionBox[]>([])
const mapSections = computed(() => {
  const usage = draft.value
  if (!usage) return []
  const sections: Array<{ type: 'ground' | 'decor'; label: string; map: AssetMapUsage }> = []
  if (usage.ground) sections.push({ type: 'ground', label: MAP_LABELS.ground, map: usage.ground })
  if (usage.decor) sections.push({ type: 'decor', label: MAP_LABELS.decor, map: usage.decor })
  return sections
})
const activeMap = computed<AssetMapUsage | null>(() => {
  if (activeSection.value === 'ground') return draft.value?.ground ?? null
  if (activeSection.value === 'decor') return draft.value?.decor ?? null
  return null
})
const hasAllSections = computed(() =>
  Boolean(draft.value?.ground && draft.value?.decor && draft.value?.item),
)
const RECT_FIELDS = [
  { label: 'x1', index: 0, title: 'Left edge from the left' },
  { label: 'y1', index: 1, title: 'Bottom edge from the bottom' },
  { label: 'x2', index: 2, title: 'Right edge from the left' },
  { label: 'y2', index: 3, title: 'Top edge from the bottom' },
] as const

function cloneUsage(value: AssetUsage): AssetUsage {
  return JSON.parse(JSON.stringify(value)) as AssetUsage
}

function collisionFromBoxes(list: CollisionBox[]): Collision {
  if (!list.length) return false
  const cloned = list.map((box) => ({ ...box }))
  return cloned.length === 1 ? cloned[0]! : cloned
}

function refreshCollisionState(): void {
  const collision = activeMap.value?.collision ?? false
  boxes.value = boxesFromCollision(collision).map((box) => ({ ...box }))
  collisionMode.value = boxes.value.length > 1 ? 'advanced' : boxes.value.length ? 'simple' : 'none'
}

function defaultBox(): CollisionBox {
  return { x: 0, y: 0, w: Math.min(32, props.imageWidth), h: Math.min(32, props.imageHeight) }
}

function syncCollision(): void {
  if (!activeMap.value) return
  activeMap.value.collision = collisionFromBoxes(boxes.value)
}

function setCollisionMode(mode: 'none' | 'simple' | 'advanced'): void {
  if (mode === collisionMode.value) return
  if (mode === 'none') {
    boxes.value = []
  } else if (mode === 'simple') {
    boxes.value = boxes.value.slice(0, 1).length ? boxes.value.slice(0, 1) : [defaultBox()]
  } else if (!boxes.value.length) {
    boxes.value = [defaultBox()]
  }
  collisionMode.value = mode
  syncCollision()
}

function addBox(): void {
  if (collisionMode.value !== 'advanced') return
  boxes.value = [...boxes.value, defaultBox()]
  syncCollision()
}

function removeBox(index: number): void {
  if (collisionMode.value !== 'advanced') return
  boxes.value = boxes.value.filter((_, boxIndex) => boxIndex !== index)
  syncCollision()
}

function changeBox(index: number, field: number, event: Event): void {
  const input = event.target as HTMLInputElement
  const value = Math.round(Number(input.value))
  const next = boxes.value.map((box) => ({ ...box }))
  const box = next[index]
  if (!box || !Number.isFinite(value)) return
  const [x1, y1, x2, y2] = [box.x, box.y, box.x + box.w, box.y + box.h]
  const values = [x1, y1, x2, y2]
  values[field] = value
  if (values[2]! < values[0]!) [values[0], values[2]] = [values[2]!, values[0]!]
  if (values[3]! < values[1]!) [values[1], values[3]] = [values[3]!, values[1]!]
  box.x = Math.min(values[0]!, values[2]!)
  box.y = Math.min(values[1]!, values[3]!)
  box.w = Math.abs(values[2]! - values[0]!)
  box.h = Math.abs(values[3]! - values[1]!)
  boxes.value = next
  syncCollision()
}

const nameError = computed(() => {
  const name = draft.value?.name.trim() ?? ''
  if (!name) return 'Name is required.'
  if (props.existingUsageNames.includes(name)) return 'This usage name is already used.'
  return ''
})

const hasUse = computed(() =>
  Boolean(draft.value?.ground || draft.value?.decor || draft.value?.item),
)

const previewOps = computed(() =>
  resolveUsageFilterOps(draft.value?.filters, props.effects),
)
const previewTileCenter = computed(() =>
  activeMap.value?.tileCenter ?? { x: props.imageWidth / 2, y: props.imageHeight / 2 },
)
const previewCollision = computed(() => activeMap.value?.collision ?? false)
const previewShowBefore = computed(() => activeSection.value === 'image')
const previewOverlays = computed(() =>
  activeSection.value === 'ground' || activeSection.value === 'decor',
)

const filterSummary = computed(() => {
  const filters = draft.value?.filters ?? []
  if (!filters.length) return []
  const labels = filters.map((filter) => {
    if ('preset' in filter) {
      return props.effects.find((effect) =>
        effect.kind === 'filter' && effect.id === filter.preset)?.name ?? filter.preset
    }
    return filterOpLabel(filter)
  })
  return [
    `${filters.length} filter${filters.length === 1 ? '' : 's'} · ${labels.join(' · ')}`,
  ]
})

const categorySummary = computed(() => {
  const category = draft.value?.category
  const tags = draft.value?.tags ?? []
  if (!category && !tags.length) return []
  return [
    `Category: ${category || 'none'} · Tags: ${tags.length ? tags.join(', ') : 'none'}`,
  ]
})

function mapSummary(type: 'ground' | 'decor', map: AssetMapUsage): string[] {
  const orientation = map.orientation ?? (type === 'ground' ? 'horizontal' : 'vertical')
  const center = map.tileCenter ?? { x: props.imageWidth / 2, y: props.imageHeight / 2 }
  const details = [
    `Walk cost: ${map.walkCost ?? 1}`,
    ...(type === 'ground' ? [`Footstep: ${map.walkSound ?? 'none'}`] : []),
    `Collision: ${map.collision ? 'yes' : 'no'}`,
  ]
  return [
    `Orientation: ${orientation} · Tile center: ${center.x}, ${center.y} · ${details.join(' · ')}`,
  ]
}

const bagItemSummary = computed(() => {
  if (!draft.value?.item) return []
  const item = itemDraft.value
  if (!item) return [draft.value.itemId ?? 'Bag item']
  return [
    `${item.name || item.id} · ${item.category ?? 'material'} · ${item.price ?? 0} gold`,
  ]
})

const itemChecked = computed({
  get: () => Boolean(draft.value?.item),
  set: (checked: boolean) => {
    const usage = draft.value
    if (!usage) return
    if (checked) activeSection.value = 'item'
    else if (activeSection.value === 'item') activeSection.value = null
    if (checked) {
      usage.item = true
      itemDeleteArmed.value = false
      if (!usage.itemId) {
        if (!props.canCreateItem) return
        const id = nextItemId()
        usage.itemId = id
        itemDraft.value = {
          id,
          name: usage.name || props.imageName || id,
          desc: '',
          category: 'material',
          tags: [],
          price: 0,
          icon: formatIconRef(usage.id, props.variant),
        }
        itemAction.value = 'create'
      } else if (!itemDraft.value) {
        const existing = props.items.find((entry) => entry.id === usage.itemId)
        if (existing) {
          itemDraft.value = JSON.parse(JSON.stringify(existing)) as ItemDef
          itemAction.value = 'update'
        } else {
          const id = nextItemId()
          usage.itemId = id
          itemDraft.value = {
            id,
            name: usage.name || props.imageName || id,
            desc: '',
            category: 'material',
            tags: [],
            price: 0,
            icon: formatIconRef(usage.id, props.variant),
          }
          itemAction.value = 'create'
        }
      }
    } else {
      usage.item = undefined
      usage.itemId = undefined
      itemDraft.value = null
      itemAction.value = itemDeleteArmed.value ? 'delete' : 'none'
      itemDeleteArmed.value = false
    }
  },
})

function nextItemId(): string {
  const usageId = draft.value?.id || props.imageId || 'item'
  const base = `${usageId}_item`.slice(0, 60)
  let id = base
  let index = 2
  while (props.itemIds.includes(id)) {
    id = `${base}_${index}`
    index += 1
  }
  return id
}

function armDeleteItem(): void {
  itemDeleteArmed.value = true
  if (draft.value) {
    draft.value.item = undefined
    draft.value.itemId = undefined
    itemDraft.value = null
    itemAction.value = 'delete'
  }
}

function onItemField(key: keyof ItemDef, value: unknown): void {
  if (!itemDraft.value) return
  ;(itemDraft.value as unknown as Record<string, unknown>)[key] = value
  if (itemAction.value === 'none') itemAction.value = 'update'
}

function onFilters(value: UsageFilter[]): void {
  if (draft.value) draft.value.filters = value.length ? value : undefined
}

function setSectionOpen(id: SectionId, open: boolean): void {
  if (open) {
    activeSection.value = id
    if (id === 'ground' || id === 'decor') {
      refreshCollisionState()
      walkCostCustom.value = !WALK_COST_OPTIONS.some((option) =>
        option.value === (activeMap.value?.walkCost ?? 1))
    }
  } else if (activeSection.value === id) {
    activeSection.value = null
  }
}

function nextMapId(type: 'ground' | 'decor'): string {
  const usage = draft.value
  if (!usage) return `usage_${type}`
  const taken = new Set(props.existingUsageIds.filter((id) => id !== usage.id))
  if (usage.ground) taken.add(usage.ground.id)
  if (usage.decor) taken.add(usage.decor.id)
  if (!usage.ground && !usage.decor && !taken.has(usage.id)) return usage.id
  const base = `${usage.id}_${type}`
  let id = base
  let index = 2
  while (taken.has(id)) {
    id = `${base}_${index}`
    index += 1
  }
  return id
}

function addSection(id: string): void {
  if (!draft.value) return
  if (id === 'ground' || id === 'decor') {
    const type = id
    if (draft.value[type]) return
    draft.value[type] = {
      id: nextMapId(type),
      orientation: type === 'ground' ? 'horizontal' : 'vertical',
      collision: false,
    }
    activeSection.value = type
    refreshCollisionState()
    walkCostCustom.value = false
  } else if (id === 'item') {
    itemChecked.value = true
  }
}

function removeMap(type: 'ground' | 'decor'): void {
  if (!draft.value || !draft.value[type]) return
  draft.value[type] = undefined
  if (activeSection.value === type) activeSection.value = null
}

function removeItemSection(): void {
  itemChecked.value = false
}

function setOrientation(event: Event): void {
  if (!activeMap.value) return
  activeMap.value.orientation =
    (event.target as HTMLSelectElement).value === 'horizontal' ? 'horizontal' : 'vertical'
}

const walkCostChoice = computed({
  get: () => {
    const value = activeMap.value?.walkCost ?? 1
    const preset = WALK_COST_OPTIONS.find((option) => option.value === value)
    return !walkCostCustom.value && preset ? String(preset.value) : 'custom'
  },
  set: (value: string) => {
    if (!activeMap.value) return
    if (value === 'custom') {
      walkCostCustom.value = true
      return
    }
    walkCostCustom.value = false
    activeMap.value.walkCost = Number(value)
  },
})

function updateNumber(axis: 'x' | 'y', event: Event): void {
  if (!activeMap.value) return
  const value = Number((event.target as HTMLInputElement).value)
  if (!Number.isFinite(value)) return
  activeMap.value.tileCenter = {
    x: activeMap.value.tileCenter?.x ?? props.imageWidth / 2,
    y: activeMap.value.tileCenter?.y ?? props.imageHeight / 2,
    [axis]: Math.max(0, axis === 'x' ? Math.min(props.imageWidth, value) : Math.min(props.imageHeight, value)),
  }
}

function apply(): void {
  error.value = ''
  if (!draft.value) return
  draft.value.name = draft.value.name.trim()
  if (nameError.value) {
    error.value = nameError.value
    return
  }
  if (itemDraft.value) itemDraft.value.name = draft.value.name
  if (!hasUse.value) {
    error.value = 'Choose at least a map use or a bag item.'
    return
  }
  if (draft.value.item && !draft.value.itemId) {
    error.value = 'Save the image before adding a bag item.'
    return
  }
  draft.value.filters = draft.value.filters?.filter((filter) =>
    !('preset' in filter) || Boolean(filter.preset))
  if (draft.value.filters?.length === 0) draft.value.filters = undefined
  emit('apply', {
    usage: cloneUsage(draft.value),
    item: itemDraft.value ? JSON.parse(JSON.stringify(itemDraft.value)) as ItemDef : null,
    itemAction: itemAction.value,
  })
}

watch(
  () => [props.open, props.usage] as const,
  ([open, usage]) => {
    if (!open || !usage) {
      draft.value = null
      itemDraft.value = null
      itemAction.value = 'none'
      itemDeleteArmed.value = false
      error.value = ''
      activeSection.value = 'image'
      walkCostCustom.value = false
      return
    }
    draft.value = cloneUsage(usage)
    const existing = usage.itemId
      ? props.items.find((entry) => entry.id === usage.itemId)
      : null
    itemDraft.value = existing ? JSON.parse(JSON.stringify(existing)) as ItemDef : null
    itemAction.value = 'none'
    itemDeleteArmed.value = false
    error.value = ''
    activeSection.value = 'image'
    walkCostCustom.value = false
    if (draft.value.item && !existing && props.canCreateItem) {
      if (!draft.value.itemId) draft.value.itemId = nextItemId()
      itemDraft.value = {
        id: draft.value.itemId,
        name: draft.value.name || props.imageName || draft.value.itemId,
        desc: '',
        category: 'material',
        tags: [],
        price: 0,
        icon: formatIconRef(draft.value.id, props.variant),
      }
      itemAction.value = 'create'
    }
    refreshCollisionState()
  },
  { immediate: true },
)

watch(
  () => draft.value?.name,
  (name) => {
    if (!name || !draft.value?.item || !itemDraft.value) return
    if (itemDraft.value.name === name) return
    itemDraft.value.name = name
    if (itemAction.value === 'none') itemAction.value = 'update'
  },
)
</script>

<template>
  <Teleport to="body">
    <div v-if="open && draft" class="usage-dialog-backdrop" @click.self="emit('cancel')">
      <section class="usage-dialog" role="dialog" aria-modal="true" aria-label="Image usage">
        <header class="usage-dialog-head">
          <div class="usage-dialog-head-main">
            <UsageThumb
              v-if="imageUrl"
              class="usage-dialog-head-icon"
              :url="imageUrl"
              :w="imageWidth"
              :h="imageHeight"
              :anim="animCount"
              :variants="variantCount"
              :variant="Math.min(variant, variantCount - 1)"
              :size="48"
              :ops="previewOps"
            />
            <div class="usage-dialog-head-fields">
              <h3>Image usage</h3>
              <label class="usage-field usage-dialog-name-field">
                <span>Name:</span>
                <input v-model="draft.name" type="text" maxlength="60" placeholder="Usage name" />
              </label>
              <p v-if="nameError" class="usage-error">{{ nameError }}</p>
            </div>
          </div>
          <button type="button" class="usage-dialog-close" aria-label="Close" @click="emit('cancel')">×</button>
        </header>

        <div class="usage-dialog-content">
        <div class="usage-dialog-body">
          <AccordionSection
            compact
            :open="activeSection === 'image'"
            @update:open="setSectionOpen('image', $event)"
          >
            <template #header>
              <div class="usage-section-heading">
                <strong>Filters</strong>
                <div v-if="activeSection !== 'image' && filterSummary.length" class="usage-section-summary">
                  <span v-for="(line, lineIndex) in filterSummary" :key="lineIndex">{{ line }}</span>
                </div>
              </div>
            </template>
            <UsageFiltersEditor
              :model-value="draft.filters"
              :effects="effects"
              @update:model-value="onFilters"
            />
          </AccordionSection>

          <AccordionSection
            compact
            :open="activeSection === 'tags'"
            @update:open="setSectionOpen('tags', $event)"
          >
            <template #header>
              <div class="usage-section-heading">
                <strong>Category and tags</strong>
                <div v-if="activeSection !== 'tags' && categorySummary.length" class="usage-section-summary">
                  <span v-for="(line, lineIndex) in categorySummary" :key="lineIndex">{{ line }}</span>
                </div>
              </div>
            </template>
            <CustomDataEditor
              mode="meta"
              :definitions="customDefinitions"
              :context="{ name: draft.name, kind: draft.ground ? 'ground' : draft.decor ? 'decor' : undefined, item: draft.item }"
              :item-options="itemRefOptions"
              :character-options="itemCharacterOptions"
              :category="draft.category"
              :tags="draft.tags ?? []"
              @update:category="(value) => { if (draft) draft.category = value }"
              @update:tags="(value) => { if (draft) draft.tags = value.length ? value : undefined }"
            />
          </AccordionSection>

          <template v-for="section in mapSections" :key="section.type">
            <AccordionSection
              compact
              :open="activeSection === section.type"
              @update:open="setSectionOpen(section.type, $event)"
            >
              <template #header>
                <div class="usage-section-heading">
                  <strong>{{ section.label }}</strong>
                  <div
                    v-if="activeSection !== section.type"
                    class="usage-section-summary"
                  >
                    <span v-for="(line, lineIndex) in mapSummary(section.type, section.map)" :key="lineIndex">
                      {{ line }}
                    </span>
                  </div>
                </div>
                <RowActionButton
                  danger
                  title="Remove this section"
                  aria-label="Remove this section"
                  @click.stop="removeMap(section.type)"
                >×</RowActionButton>
              </template>
            <div class="usage-grid">
              <label class="usage-field">
                <span>Orientation</span>
                <select
                  :value="section.map.orientation ?? (section.type === 'ground' ? 'horizontal' : 'vertical')"
                  @change="setOrientation"
                >
                  <option value="horizontal">Horizontal</option>
                  <option value="vertical">Vertical</option>
                </select>
              </label>
              <label class="usage-field">
                <span>Tile center X</span>
                <input
                  type="number"
                  min="0"
                  :max="imageWidth"
                  step="0.5"
                  :value="section.map.tileCenter?.x ?? imageWidth / 2"
                  @input="updateNumber('x', $event)"
                />
              </label>
              <label class="usage-field">
                <span>Tile center Y</span>
                <input
                  type="number"
                  min="0"
                  :max="imageHeight"
                  step="0.5"
                  :value="section.map.tileCenter?.y ?? imageHeight / 2"
                  @input="updateNumber('y', $event)"
                />
              </label>
              <label class="usage-field">
                <span>Walk cost</span>
                <select v-model="walkCostChoice">
                  <option
                    v-for="option in WALK_COST_OPTIONS"
                    :key="option.value"
                    :value="String(option.value)"
                  >
                    {{ option.label }}
                  </option>
                  <option value="custom">Custom...</option>
                </select>
              </label>
              <label v-if="walkCostCustom" class="usage-field">
                <span>Custom cost</span>
                <input v-model.number="section.map.walkCost" type="number" min="1" max="1000" step="1" />
              </label>
            </div>
            <p class="usage-hint">
              Movement speed is 0.75 / cost. Higher costs slow movement and make pathfinding avoid this tile.
            </p>

            <label v-if="section.type === 'ground'" class="usage-field">
              <span>Footstep sound</span>
              <select v-model="section.map.walkSound">
                <option :value="undefined">None</option>
                <option value="dirt">Dirt</option>
                <option value="stone">Stone</option>
                <option value="water">Water</option>
                <option value="snow">Snow</option>
                <option value="wood">Wood</option>
              </select>
            </label>

            <div class="usage-collision">
              <strong>Collision</strong>
              <div class="usage-collision-modes" role="radiogroup" aria-label="Collision">
                <button
                  type="button"
                  role="radio"
                  :aria-checked="collisionMode === 'none'"
                  :class="{ active: collisionMode === 'none' }"
                  @click="setCollisionMode('none')"
                >None</button>
                <button
                  type="button"
                  role="radio"
                  :aria-checked="collisionMode === 'simple'"
                  :class="{ active: collisionMode === 'simple' }"
                  @click="setCollisionMode('simple')"
                >Simple</button>
                <button
                  type="button"
                  role="radio"
                  :aria-checked="collisionMode === 'advanced'"
                  :class="{ active: collisionMode === 'advanced' }"
                  @click="setCollisionMode('advanced')"
                >Advanced</button>
              </div>
              <div v-for="(box, boxIndex) in boxes" :key="boxIndex" class="usage-collision-row">
                <span>{{ boxes.length > 1 ? `Box ${boxIndex + 1}` : 'Exclusion zone' }}</span>
                <label v-for="field in RECT_FIELDS" :key="field.label" :title="field.title">
                  {{ field.label }}
                  <input
                    type="number"
                    min="0"
                    :max="field.index === 0 || field.index === 2 ? imageWidth : imageHeight"
                    :value="[box.x, box.y, box.x + box.w, box.y + box.h][field.index]"
                    @input="changeBox(boxIndex, field.index, $event)"
                  />
                </label>
                <button
                  v-if="collisionMode === 'advanced'"
                  type="button"
                  title="Remove this box"
                  @click="removeBox(boxIndex)"
                >×</button>
              </div>
              <button v-if="collisionMode === 'advanced'" type="button" @click="addBox">+ Add box</button>
            </div>
            </AccordionSection>
          </template>

          <AccordionSection
            v-if="draft.item"
            compact
            :open="activeSection === 'item'"
            @update:open="setSectionOpen('item', $event)"
          >
            <template #header>
              <div class="usage-section-heading">
                <strong>Bag Item</strong>
                <div v-if="activeSection !== 'item' && bagItemSummary.length" class="usage-section-summary">
                  <span v-for="(line, lineIndex) in bagItemSummary" :key="lineIndex">{{ line }}</span>
                </div>
              </div>
              <RowActionButton
                danger
                title="Remove this section"
                aria-label="Remove this section"
                @click.stop="removeItemSection"
              >
                ×
              </RowActionButton>
            </template>
            <div
              v-if="draft.itemId && itemDraft && itemAction !== 'create'"
              class="usage-section-head"
            >
              <button
                type="button"
                class="usage-danger"
                @click="armDeleteItem"
              >
                Delete linked item
              </button>
            </div>
            <p v-if="itemDeleteArmed" class="usage-error">The item will be deleted when you apply.</p>
            <ItemFields
              v-if="itemDraft"
              :item="itemDraft"
              :custom-vars="itemCustomVars"
              :item-options="itemRefOptions"
              :character-options="itemCharacterOptions"
              @change="onItemField"
            />
          </AccordionSection>

          <div v-if="!hasAllSections" class="usage-add-row">
            <button
              type="button"
              class="usage-add-button"
              :disabled="Boolean(draft.ground)"
              @click="addSection('ground')"
            >
              Add Map Floor
            </button>
            <button
              type="button"
              class="usage-add-button"
              :disabled="Boolean(draft.decor)"
              @click="addSection('decor')"
            >
              Add Map Decoration
            </button>
            <button
              type="button"
              class="usage-add-button"
              :disabled="Boolean(draft.item)"
              @click="addSection('item')"
            >
              Add Bag Item
            </button>
          </div>
        </div>
        <div class="usage-dialog-preview">
          <UsagePreview
            :url="imageUrl"
            :w="imageWidth"
            :h="imageHeight"
            :anim="animCount"
            :variants="variantCount"
            :variant="variant"
            :ops="previewOps"
            :tile-center="previewTileCenter"
            :collision="previewCollision"
            :show-tile-center="previewOverlays"
            :show-collision="previewOverlays"
            :show-before="previewShowBefore"
            layout="column"
          />
        </div>
        </div>

        <p v-if="error" class="usage-error usage-dialog-error">{{ error }}</p>
        <footer class="usage-dialog-actions">
          <button
            v-if="canDelete"
            type="button"
            class="usage-dialog-delete"
            @click="emit('delete')"
          >
            Delete usage
          </button>
          <button type="button" @click="emit('cancel')">Cancel</button>
          <button type="button" class="usage-dialog-apply" @click="apply">OK</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.usage-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1600;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 48%);
  backdrop-filter: blur(2px);
}
.usage-dialog {
  display: flex;
  width: min(980px, 100%);
  max-height: min(88vh, 900px);
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-4);
  box-shadow: 0 18px 60px rgb(0 0 0 / 65%);
  color: var(--ed-text);
}
.usage-dialog-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.usage-dialog-head h3 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(17px * var(--editor-text-scale, 1));
}
.usage-dialog-head p {
  margin: 2px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}
.usage-dialog-close {
  width: 34px;
  height: 34px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: 20px;
  cursor: pointer;
}
.usage-dialog-body {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding-right: 4px;
}
.usage-dialog-body > :deep(.accordion-section),
.usage-dialog-body > .usage-add-row {
  flex: 0 0 auto;
}
.usage-dialog-content {
  display: flex;
  flex: 1 1 auto;
  gap: 16px;
  min-height: 0;
  overflow: hidden;
}
.usage-dialog-preview {
  flex: 0 0 min(360px, 40%);
  min-width: 0;
  min-height: 0;
  max-height: 100%;
  overflow-y: auto;
}
.usage-dialog-head-fields {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}
.usage-add-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.usage-add-button {
  flex: 1 1 140px;
  padding: 6px 8px;
  border: 1px dashed var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-0);
  color: var(--ed-accent);
  font: inherit;
  font-size: calc(11px * var(--editor-text-scale, 1));
  cursor: pointer;
}
.usage-add-button:hover:not(:disabled) {
  background: var(--ed-surface-2);
}
.usage-add-button:disabled {
  opacity: 0.45;
  cursor: default;
}
.usage-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.usage-dialog-actions button {
  padding: 6px 12px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  cursor: pointer;
}
.usage-dialog-apply {
  border-color: var(--ed-border-accent) !important;
  background: var(--ed-accent) !important;
  color: var(--ed-surface-0) !important;
}
.usage-dialog-delete {
  margin-right: auto;
  border-color: #b44 !important;
  color: #ff8a8a !important;
}
.usage-field {
  display: grid;
  grid-template-columns: minmax(140px, 1fr) 2fr;
  align-items: center;
  gap: 8px;
}
.usage-field input,
.usage-field select {
  min-width: 0;
  padding: 4px 6px;
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-0);
  color: var(--ed-text);
  font: inherit;
}
.usage-dialog-head .usage-dialog-name-field {
  display: flex;
  align-items: center;
  gap: 6px;
}
.usage-dialog-head .usage-dialog-name-field span {
  flex: 0 0 auto;
}
.usage-dialog-head .usage-dialog-name-field input {
  flex: 1;
  min-width: 0;
}
.usage-dialog-head-main {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.usage-section-heading {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}
.usage-section-summary {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 1px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  line-height: 1.3;
}
.usage-section-summary span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.usage-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.usage-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 6px 12px;
}
.usage-hint {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}
.usage-hint code {
  color: var(--ed-accent);
}
.usage-error {
  margin: 0;
  color: #ff8a8a;
  font-size: calc(11px * var(--editor-text-scale, 1));
}
.usage-danger {
  border: 1px solid #b44;
  border-radius: 3px;
  background: transparent;
  color: #ff8a8a;
  cursor: pointer;
  padding: 2px 6px;
}
.usage-collision {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.usage-collision-modes {
  display: flex;
  gap: 4px;
}
.usage-collision-modes button {
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  cursor: pointer;
  padding: 2px 8px;
}
.usage-collision-modes button.active {
  border-color: var(--ed-border-accent);
  background: var(--ed-surface-3);
  color: var(--ed-accent);
}
.usage-collision-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.usage-collision-row label {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}
.usage-collision-row input {
  width: 56px;
  padding: 2px 4px;
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-0);
  color: var(--ed-text);
}
.usage-error.usage-dialog-error {
  padding: 8px 10px;
  border: 1px solid var(--ed-danger-border);
  border-radius: 4px;
  background: var(--ed-danger-bg);
  color: var(--ed-danger-soft);
  font-size: calc(13px * var(--editor-text-scale, 1));
  font-weight: 600;
}
</style>
