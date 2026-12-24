<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { CellSides, FlipMode, TileOffset } from '@/game/GameMap'
import type { TileInfo } from '@/game/tiles'
import SimpleAssetTileContent from '@/components/content/SimpleAssetTileContent.vue'
import ScriptContent from '@/components/content/ScriptContent.vue'
import NpcContent from '@/components/content/NpcContent.vue'
import AccordionSection from '@/components/AccordionSection.vue'
import AddMenu, { type AddMenuItem } from '@/components/AddMenu.vue'
import CustomDataEditor from '@/components/CustomDataEditor.vue'
import type { CustomVarDefinition } from '@/game/customVars'
import type { AssetUsage } from '@/game/codefunPng'
import RowActionButton from '@/components/RowActionButton.vue'
import TileThumb from '@/components/TileThumb.vue'
import type {
  ScriptAssetAction,
  ScriptAssetReplace,
  ScriptCompletionAsset,
  ScriptInsertFunction,
  ScriptInsertVariable,
  ScriptStringRef,
} from '@/components/scriptEditor'

type LayerKey = 'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor'
type ScriptKind = 'walk' | 'interact'
type ContentKey = LayerKey | 'walls' | ScriptKind | `npc:${string}`

interface LayerDefinition {
  key: LayerKey
  label: string
}

interface LoadedTile {
  id: string
  name: string
  url: string
  w: number
  h: number
  anim: number
  variants: number
  kind: 'ground' | 'decor'
  usages?: AssetUsage[]
}

interface LayerContent {
  kind: 'layer'
  key: LayerKey
  label: string
  assetId: string
  variant: number
  tint: string
  flip: FlipMode | null
  offset: TileOffset
}

interface WallsContent {
  kind: 'walls'
  key: 'walls'
  label: string
}

interface NpcContent {
  kind: 'npc'
  key: `npc:${string}`
  label: string
  characterId: string
  name: string
  avatar?: string
  interact: string
  movement: string
  hostile: boolean
  action: string
  engage: number
}

interface ScriptContent {
  kind: 'script'
  key: ScriptKind
  label: string
  scriptKind: ScriptKind
  preview: string
}

interface NpcChoice {
  id: string
  name: string
  avatar?: string
}

type ContentEntry = LayerContent | WallsContent | NpcContent | ScriptContent
type AddChoice =
  | { kind: 'layer'; layer: LayerDefinition }
  | { kind: 'walls' }
  | { kind: 'npc' }
  | { kind: 'script'; scriptKind: ScriptKind }
  | { kind: 'vars' }

const LAYERS: LayerDefinition[] = [
  { key: 'ground', label: 'Ground' },
  { key: 'surface', label: 'Surface' },
  { key: 'roof', label: 'Roof' },
  { key: 'decor', label: 'Decoration' },
]

const props = defineProps<{
  tileInfo: TileInfo | null
  loadedTiles: LoadedTile[]
  walk: string
  interact: string
  npcs: Array<{
    characterId: string
    name: string
    avatar?: string
    interact: string
    movement: string
    hostile: boolean
    action: string
    engage: number
  }>
  npcChoices: NpcChoice[]
  scriptAssets?: ScriptCompletionAsset[]
  scriptVariables?: ScriptInsertVariable[]
  scriptFunctions?: ScriptInsertFunction[]
  customVars?: CustomVarDefinition[]
}>()

const emit = defineEmits<{
  addLayer: [layer: LayerKey]
  changeAsset: [layer: LayerKey]
  removeLayer: [layer: LayerKey]
  tint: [layer: LayerKey, tint: string | null]
  flip: [layer: LayerKey, flip: FlipMode | null]
  offset: [layer: LayerKey, offset: TileOffset | null]
  variant: [layer: LayerKey, variant: number]
  editAsset: [assetId: string]
  sides: [sides: CellSides]
  indoor: [indoor: boolean]
  walkChange: [code: string]
  interactChange: [code: string]
  openNpc: [id: string]
  removeNpc: [characterId: string]
  assignNpc: [id: string, replaceId?: string]
  npcScripts: [slots: { interact: string; movement: string }]
  npcHostile: [hostile: boolean]
  npcEngagement: [engage: number, action: string]
  scriptAssetAction: [action: ScriptAssetAction, ref: ScriptStringRef, replace: ScriptAssetReplace]
  scriptItemAction: [ref: ScriptStringRef, replace: ScriptAssetReplace]
  testScript: [kind: 'walk' | 'interact']
  tileStartVarChange: [key: string, value: unknown]
  tileStartVarRemove: [key: string]
  tileVarChange: [key: string, value: unknown]
  tileVarRemove: [key: string]
  tileCategoryChange: [category: string | undefined]
  tileTagsChange: [tags: string[]]
  tileCustomChange: [custom: Record<string, unknown> | undefined]
  removeRuntimeDecor: []
}>()

function onScriptAssetAction(
  action: ScriptAssetAction,
  ref: ScriptStringRef,
  replace: ScriptAssetReplace,
): void {
  emit('scriptAssetAction', action, ref, replace)
}

function onScriptItemAction(ref: ScriptStringRef, replace: ScriptAssetReplace): void {
  emit('scriptItemAction', ref, replace)
}

/** Accordéon : aucun contenu ouvert, ou un seul. */
const expanded = ref<ContentKey | null>(null)
const npcPickerOpen = ref(false)
const npcReplacementId = ref('')
const addedWalls = ref(false)
const addedWalk = ref(false)
const addedInteract = ref(false)
const addedTileVars = ref(false)
const newVarKey = ref('')
const newVarStartValue = ref('')
const newVarCurrentValue = ref('')
const root = ref<HTMLElement | null>(null)

const tileVars = computed(() => Object.entries(props.tileInfo?.vars ?? {}))
const showTileVars = computed(() => tileVars.value.length > 0 || addedTileVars.value)
const runtimeDecor = computed(() => {
  const info = props.tileInfo
  if (!info || (info.runtimeDecorId === undefined && info.runtimeDecorVariant === undefined)) {
    return null
  }
  const id = info.runtimeDecorId !== undefined ? info.runtimeDecorId : info.decorId
  const variant = info.runtimeDecorVariant
  return {
    id,
    label: `${id ? assetName(id) : 'None'}${variant !== undefined ? ` · V${variant + 1}` : ''}`,
  }
})

watch(
  () => `${props.tileInfo?.x ?? ''},${props.tileInfo?.y ?? ''},${props.tileInfo?.floor ?? ''}`,
  () => {
    addedWalls.value = false
    addedWalk.value = false
    addedInteract.value = false
    addedTileVars.value = false
    expanded.value = null
    npcPickerOpen.value = false
    npcReplacementId.value = ''
  },
)

function layerValue(layer: LayerKey): {
  assetId: string | null
  variant: number
  tint: string
  flip: FlipMode | null
  offset: TileOffset
} {
  const info = props.tileInfo
  if (!info) return { assetId: null, variant: 0, tint: '', flip: null, offset: {} }
  switch (layer) {
    case 'ground':
      return { assetId: info.groundId, variant: info.groundVariant, tint: info.groundTint, flip: info.groundFlip, offset: info.groundOffset }
    case 'surface':
      return { assetId: info.surfaceId, variant: info.surfaceVariant, tint: info.surfaceTint, flip: info.surfaceFlip, offset: info.surfaceOffset }
    case 'wallExt':
      return { assetId: info.wallExtId, variant: info.wallExtVariant, tint: info.wallExtTint, flip: info.wallExtFlip, offset: info.wallExtOffset }
    case 'wallInt':
      return { assetId: info.wallIntId, variant: info.wallIntVariant, tint: info.wallIntTint, flip: info.wallIntFlip, offset: info.wallIntOffset }
    case 'roof':
      return { assetId: info.roofId, variant: info.roofVariant, tint: info.roofTint, flip: info.roofFlip, offset: info.roofOffset }
    case 'decor':
      return { assetId: info.decorId, variant: info.decorVariant, tint: info.decorTint, flip: info.decorFlip, offset: info.decorOffset }
  }
}

const layerRows = computed<LayerContent[]>(() =>
  LAYERS.flatMap((layer) => {
    const value = layerValue(layer.key)
    if (!value.assetId) return []
    return [{
      kind: 'layer' as const,
      key: layer.key,
      label: layer.label,
      assetId: value.assetId,
      variant: value.variant,
      tint: value.tint,
      flip: value.flip,
      offset: value.offset,
    }]
  }),
)

const showWalls = computed(
  () =>
    addedWalls.value ||
    !!props.tileInfo?.wallExtId ||
    !!props.tileInfo?.wallIntId ||
    !!props.tileInfo?.sides.w ||
    !!props.tileInfo?.sides.e,
)
const hasNpcs = computed(() => props.npcs.length > 0)
const showWalk = computed(() => !hasNpcs.value && (addedWalk.value || props.walk.trim().length > 0))
const showInteract = computed(() => !hasNpcs.value && (addedInteract.value || props.interact.trim().length > 0))
const showScripts = computed(() => showWalk.value || showInteract.value)

const contentRows = computed<ContentEntry[]>(() => {
  const rows: ContentEntry[] = []
  for (const layer of LAYERS) {
    if (layer.key === 'roof' && showWalls.value) {
      rows.push({ kind: 'walls', key: 'walls', label: 'Wall' })
    }
    const row = layerRows.value.find((item) => item.key === layer.key)
    if (row) rows.push(row)
  }
  for (const npc of props.npcs) {
    rows.push({
      kind: 'npc',
      key: `npc:${npc.characterId}`,
      label: 'Actors',
      characterId: npc.characterId,
      name: npc.name,
      avatar: npc.avatar,
      interact: npc.interact,
      movement: npc.movement,
      hostile: npc.hostile,
      action: npc.action,
      engage: npc.engage,
    })
  }
  if (showWalk.value) {
    rows.push({ kind: 'script', key: 'walk', label: 'Walk trigger', scriptKind: 'walk', preview: props.walk })
  }
  if (showInteract.value) {
    rows.push({ kind: 'script', key: 'interact', label: 'Interact trigger', scriptKind: 'interact', preview: props.interact })
  }
  return rows
})

const missingChoices = computed<AddChoice[]>(() => {
  const presentLayers = new Set(layerRows.value.map((row) => row.key))
  const choices: AddChoice[] = LAYERS.filter((layer) => !presentLayers.has(layer.key)).map((layer) => ({
    kind: 'layer',
    layer,
  }))
  if (!showWalls.value) choices.push({ kind: 'walls' })
  if (!hasNpcs.value) choices.push({ kind: 'npc' })
  if (!hasNpcs.value) {
    if (!showScripts.value) {
      choices.push({ kind: 'script', scriptKind: 'walk' })
      choices.push({ kind: 'script', scriptKind: 'interact' })
    } else {
      if (!showWalk.value) choices.push({ kind: 'script', scriptKind: 'walk' })
      if (!showInteract.value) choices.push({ kind: 'script', scriptKind: 'interact' })
    }
  }
  if (!showTileVars.value) choices.push({ kind: 'vars' })
  return choices
})

function tileOf(id: string): LoadedTile | undefined {
  const direct = props.loadedTiles.find((tile) => tile.id === id)
  if (direct) return direct
  for (const tile of props.loadedTiles) {
    for (const usage of tile.usages ?? []) {
      if (usage.id === id) {
        return {
          ...tile,
          id: usage.id,
          name: usage.name,
          kind: usage.ground ? 'ground' : usage.decor ? 'decor' : tile.kind,
        }
      }
      if (usage.ground?.id === id) {
        return { ...tile, id: usage.ground.id, name: usage.name, kind: 'ground' }
      }
      if (usage.decor?.id === id) {
        return { ...tile, id: usage.decor.id, name: usage.name, kind: 'decor' }
      }
    }
  }
  return undefined
}

function assetName(id: string): string {
  return tileOf(id)?.name ?? id
}

function variantCount(id: string): number {
  return Math.max(1, tileOf(id)?.variants ?? 1)
}

function setEntryOpen(key: ContentKey, open: boolean): void {
  expanded.value = open ? key : null
}

function toggleSide(side: 'w' | 'e'): void {
  if (!props.tileInfo) return
  emit('sides', { ...props.tileInfo.sides, [side]: !props.tileInfo.sides[side] })
}

function toggleWallSide(side: 'n' | 'e' | 's' | 'w'): void {
  if (!props.tileInfo) return
  if (side === 'n') {
    if (props.tileInfo.wallIntId) emit('removeLayer', 'wallInt')
    else emit('changeAsset', 'wallInt')
    return
  }
  if (side === 's') {
    if (props.tileInfo.wallExtId) emit('removeLayer', 'wallExt')
    else emit('changeAsset', 'wallExt')
    return
  }
  toggleSide(side)
}

function wallSummary(): string {
  const sides: string[] = []
  if (props.tileInfo?.wallIntId) sides.push('North')
  if (props.tileInfo?.sides.w) sides.push('West')
  if (props.tileInfo?.sides.e) sides.push('East')
  if (props.tileInfo?.wallExtId) sides.push('South')
  if (props.tileInfo?.indoor) sides.push('Indoor')
  return sides.length ? sides.join(' · ') : 'No side'
}

function wallDetails(): Array<{ label: string; asset: string }> {
  const details: Array<{ label: string; asset: string }> = []
  if (props.tileInfo?.wallIntId) {
    details.push({ label: 'North', asset: assetName(props.tileInfo.wallIntId) })
  }
  if (props.tileInfo?.sides.w) details.push({ label: 'West', asset: 'side wall' })
  if (props.tileInfo?.sides.e) details.push({ label: 'East', asset: 'side wall' })
  if (props.tileInfo?.wallExtId) {
    details.push({ label: 'South', asset: assetName(props.tileInfo.wallExtId) })
  }
  return details
}

function addChoice(choice: AddChoice): void {
  if (choice.kind === 'layer') {
    expanded.value = choice.layer.key
    emit('addLayer', choice.layer.key)
    return
  }
  if (choice.kind === 'walls') {
    addedWalls.value = true
    expanded.value = 'walls'
    return
  }
  if (choice.kind === 'npc') {
    openNpcPicker()
    return
  }
  if (choice.kind === 'vars') {
    addedTileVars.value = true
    return
  }
  if (choice.scriptKind === 'walk') {
    addedWalk.value = true
    expanded.value = 'walk'
    return
  }
  addedInteract.value = true
  expanded.value = 'interact'
}

function removeContent(entry: ContentEntry): void {
  if (entry.kind === 'npc') {
    emit('removeNpc', entry.characterId)
    expanded.value = null
    return
  }
  if (entry.kind === 'layer') {
    emit('removeLayer', entry.key)
    return
  }
  if (entry.kind === 'walls') {
    addedWalls.value = false
    if (props.tileInfo?.wallExtId) emit('removeLayer', 'wallExt')
    if (props.tileInfo?.wallIntId) emit('removeLayer', 'wallInt')
    if (props.tileInfo?.sides.w || props.tileInfo?.sides.e) emit('sides', {})
    expanded.value = null
    return
  }
  if (entry.scriptKind === 'walk') {
    addedWalk.value = false
    emit('walkChange', '')
  } else {
    addedInteract.value = false
    emit('interactChange', '')
  }
  expanded.value = null
}

function scriptPreview(entry: ScriptContent): string {
  return entry.preview.trim().split('\n')[0] ?? ''
}

function changeScript(kind: ScriptKind, code: string): void {
  if (kind === 'walk') emit('walkChange', code)
  else emit('interactChange', code)
}

function choiceLabel(choice: AddChoice): string {
  if (choice.kind === 'walls') return 'Wall'
  if (choice.kind === 'npc') return 'Actors'
  if (choice.kind === 'vars') return 'Variable'
  if (choice.kind === 'script') return choice.scriptKind === 'walk' ? 'Walk trigger' : 'Interact trigger'
  return choice.layer.label
}

function choiceId(choice: AddChoice): string {
  if (choice.kind === 'layer') return `layer:${choice.layer.key}`
  if (choice.kind === 'script') return `script:${choice.scriptKind}`
  return choice.kind
}

function choiceIconPaths(choice: AddChoice): string[] {
  if (choice.kind === 'layer' && choice.layer.key === 'ground') {
    return ['M2 12h12M3 9h10M5 6h6']
  }
  if (choice.kind === 'layer' && choice.layer.key === 'surface') {
    return ['m8 2 6 3-6 3-6-3 6-3ZM2 8l6 3 6-3M2 11l6 3 6-3']
  }
  if (choice.kind === 'layer' && choice.layer.key === 'roof') {
    return ['m2 8 6-6 6 6M4 8v5h8V8']
  }
  if (choice.kind === 'layer' && choice.layer.key === 'decor') {
    return ['M8 2 5 7h2v3H4v4h8v-4h-3V7h2L8 2Z']
  }
  if (choice.kind === 'walls') {
    return ['M2 5h12v8H2zM2 8h12M6 5v3M10 8v5M6 11v2']
  }
  if (choice.kind === 'npc') {
    return ['M8 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM3 14c0-3 2.2-5 5-5s5 2 5 5']
  }
  if (choice.kind === 'script' && choice.scriptKind === 'walk') {
    return ['M5 2c1.2 0 2 .9 2 2s-.8 2-2 2-2-.9-2-2 .8-2 2-2ZM11 10c1.2 0 2 .9 2 2s-.8 2-2 2-2-.9-2-2 .8-2 2-2ZM6 5l4 5M10 5 7 10']
  }
  return ['M3 3h10v7H7l-3 3v-3H3zM6 6h4M6 8h3']
}

const addMenuItems = computed<AddMenuItem[]>(() =>
  missingChoices.value.map((choice) => ({
    id: choiceId(choice),
    label: choiceLabel(choice),
    iconPaths: choiceIconPaths(choice),
  })),
)

function onAddMenuSelect(id: string): void {
  const choice = missingChoices.value.find((entry) => choiceId(entry) === id)
  if (choice) addChoice(choice)
}

function openNpcPicker(replaceId = ''): void {
  npcReplacementId.value = replaceId
  npcPickerOpen.value = true
}

function chooseNpc(id: string): void {
  npcPickerOpen.value = false
  emit('assignNpc', id, npcReplacementId.value || undefined)
  npcReplacementId.value = ''
}

function changeNpcScript(kind: 'interact' | 'movement', code: string): void {
  const npc = props.npcs[0]
  if (!npc) return
  emit('npcScripts', {
    interact: kind === 'interact' ? code : npc.interact,
    movement: kind === 'movement' ? code : npc.movement,
  })
}

function formatVarValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value) ?? ''
}

function parseVarValue(raw: string): unknown {
  if (!raw.trim()) return null
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

function formatStartVarValue(key: string): string {
  const startVars = props.tileInfo?.startVars ?? {}
  return key in startVars ? formatVarValue(startVars[key]) : ''
}

function changeTileStartVar(key: string, event: Event): void {
  const input = event.target as HTMLInputElement
  emit('tileStartVarChange', key, parseVarValue(input.value))
}

function changeTileVar(key: string, event: Event): void {
  const input = event.target as HTMLInputElement
  emit('tileVarChange', key, parseVarValue(input.value))
}

function removeTileVar(key: string): void {
  emit('tileVarRemove', key)
}

function addTileVar(): void {
  const key = newVarKey.value.trim()
  if (!key) return
  if (newVarStartValue.value !== '') {
    emit('tileStartVarChange', key, parseVarValue(newVarStartValue.value))
  }
  if (newVarCurrentValue.value !== '') {
    emit('tileVarChange', key, parseVarValue(newVarCurrentValue.value))
  }
  newVarKey.value = ''
  newVarStartValue.value = ''
  newVarCurrentValue.value = ''
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!root.value) return
  if (event.target instanceof Node && root.value.contains(event.target)) return
  npcPickerOpen.value = false
}

onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown))
</script>

<template>
  <section ref="root" class="case-layers">
    <header class="case-layers-head">
      <div class="case-layers-title">
        <strong>Content</strong>
        <span v-if="tileInfo">Tile {{ tileInfo.x }},{{ tileInfo.y }}</span>
      </div>
      <AddMenu
        v-if="missingChoices.length"
        :items="addMenuItems"
        @select="onAddMenuSelect"
      />
      <div v-if="npcPickerOpen" class="layer-npc-picker">
        <strong>{{ npcReplacementId ? 'Replace with' : 'Add a non-player character' }}</strong>
        <button
          v-for="npc in npcChoices"
          :key="npc.id"
          type="button"
          class="layer-npc-choice"
          :disabled="npc.id === npcReplacementId"
          @click="chooseNpc(npc.id)"
        >
          <span>{{ npc.name || 'Unnamed' }}</span>
        </button>
        <p v-if="!npcChoices.length" class="layer-npc-empty">No NPC in the game.</p>
      </div>
    </header>

    <div v-if="contentRows.length" class="layer-list">
      <AccordionSection
        v-for="entry in contentRows"
        :key="entry.key"
        :open="expanded === entry.key"
        :compact="entry.kind === 'script'"
        @update:open="setEntryOpen(entry.key, $event)"
      >
        <template #header>
          <template v-if="entry.kind === 'layer'">
            <button
              v-if="tileOf(entry.assetId)"
              type="button"
              class="layer-thumb-button"
              title="Change asset"
              @click.stop="emit('changeAsset', entry.key)"
            >
              <TileThumb
                :url="tileOf(entry.assetId)!.url"
                :w="tileOf(entry.assetId)!.w"
                :h="tileOf(entry.assetId)!.h"
                :anim="Math.max(1, tileOf(entry.assetId)!.anim)"
                :variants="variantCount(entry.assetId)"
                :variant="entry.variant"
                :size="32"
                class="layer-thumb"
              />
            </button>
          </template>
          <button
            v-else-if="entry.kind === 'npc' && entry.avatar"
            type="button"
            class="layer-thumb-button npc-avatar-button"
            title="Replace this NPC"
            @click.stop="openNpcPicker(entry.characterId)"
          >
            <img class="npc-avatar" :src="entry.avatar" alt="" />
          </button>
          <span v-else class="content-icon">
            <svg v-if="entry.kind === 'walls'" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M2 5h12v8H2zM2 8h12M6 5v3M10 8v5M6 11v2" />
            </svg>
            <svg v-else-if="entry.kind === 'npc'" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM3 14c0-3 2.2-5 5-5s5 2 5 5" />
            </svg>
            <svg v-else-if="entry.kind === 'script' && entry.scriptKind === 'walk'" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M5 2c1.2 0 2 .9 2 2s-.8 2-2 2-2-.9-2-2 .8-2 2-2ZM11 10c1.2 0 2 .9 2 2s-.8 2-2 2-2-.9-2-2 .8-2 2-2ZM6 5l4 5M10 5 7 10" />
            </svg>
            <svg v-else viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 3h10v7H7l-3 3v-3H3zM6 6h4M6 8h3" />
            </svg>
          </span>

          <span class="layer-labels">
            <span v-if="entry.kind !== 'script'" class="layer-category">
              {{ entry.kind === 'layer' ? entry.label : entry.kind === 'walls' ? 'Walls' : entry.kind === 'npc' ? 'Actors' : 'Tile' }}
            </span>
            <span class="layer-asset">
              {{ entry.kind === 'layer'
                ? assetName(entry.assetId)
                : entry.kind === 'walls'
                  ? wallSummary()
                : entry.kind === 'npc'
                  ? entry.name
                    : `${entry.label}${scriptPreview(entry) ? ` · ${scriptPreview(entry)}` : ''}` }}
            </span>
          </span>

          <span class="layer-side">
            <template v-if="entry.kind === 'layer'">
              <span v-if="entry.tint" class="layer-badge" :style="{ background: entry.tint }" :title="entry.tint" />
              <span v-if="entry.flip" class="layer-badge layer-badge--flip">flip {{ entry.flip }}</span>
            </template>
            <RowActionButton
              v-if="entry.kind === 'npc'"
              title="Open the character sheet"
              @click.stop="emit('openNpc', entry.characterId)"
            >
              <svg class="layer-action-icon" viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM3 14c0-3 2.2-5 5-5s5 2 5 5" />
                <path d="M12 3h3v3M15 3l-3.5 3.5" />
              </svg>
            </RowActionButton>
            <RowActionButton
              v-if="entry.kind === 'script'"
              test
              :disabled="!(entry.scriptKind === 'walk' ? walk : interact).trim()"
              :title="`Run the ${entry.scriptKind} trigger now`"
              :aria-label="`Run the ${entry.scriptKind} trigger now`"
              @click.stop="emit('testScript', entry.scriptKind)"
            >
              ▶
            </RowActionButton>
            <RowActionButton
              danger
              :title="entry.kind === 'npc' ? 'Remove from tile' : `Remove ${entry.label.toLowerCase()}`"
              @click.stop="removeContent(entry)"
            >
              ×
            </RowActionButton>
          </span>
        </template>

        <template #default>
          <template v-if="entry.kind === 'layer'">
            <SimpleAssetTileContent
              :asset="tileOf(entry.assetId)"
              :variant="entry.variant"
              :tint="entry.tint || null"
              :flip="entry.flip"
              :offset="entry.offset"
              show-edit-asset
              @update:variant="emit('variant', entry.key, $event)"
              @update:tint="emit('tint', entry.key, $event)"
              @update:flip="emit('flip', entry.key, $event)"
              @update:offset="emit('offset', entry.key, $event)"
              @edit-asset="emit('editAsset', entry.assetId)"
            />
          </template>

          <template v-else-if="entry.kind === 'walls'">
            <div class="wall-compass">
              <button
                type="button"
                class="wall-dir wall-dir--north"
                :class="{ 'wall-dir--active': !!tileInfo?.wallIntId }"
                title="North wall: click to place or remove"
                @click="toggleWallSide('n')"
              >
                North
              </button>
              <button
                type="button"
                class="wall-dir wall-dir--west"
                :class="{ 'wall-dir--active': !!tileInfo?.sides.w }"
                title="West wall: click to enable or remove"
                @click="toggleWallSide('w')"
              >
                West
              </button>
              <button
                type="button"
                class="wall-dir wall-dir--east"
                :class="{ 'wall-dir--active': !!tileInfo?.sides.e }"
                title="East wall: click to enable or remove"
                @click="toggleWallSide('e')"
              >
                East
              </button>
              <button
                type="button"
                class="wall-dir wall-dir--south"
                :class="{ 'wall-dir--active': !!tileInfo?.wallExtId }"
                title="South wall: click to place or remove"
                @click="toggleWallSide('s')"
              >
                South
              </button>
            </div>
            <div v-if="wallDetails().length" class="wall-asset-list">
              <span v-for="detail in wallDetails()" :key="detail.label">
                {{ detail.label }} · {{ detail.asset }}
              </span>
            </div>
            <label class="layer-check wall-indoor">
              <input
                type="checkbox"
                :checked="tileInfo?.indoor"
                @change="tileInfo && emit('indoor', !tileInfo.indoor)"
              />
              Indoor
            </label>
          </template>

          <template v-else-if="entry.kind === 'npc'">
            <NpcContent
              :hostile="entry.hostile"
              :action="entry.action"
              :engage="entry.engage"
              :interact="entry.interact"
              :movement="entry.movement"
              :assets="scriptAssets"
              :variables="scriptVariables"
              :functions="scriptFunctions"
              @update:hostile="emit('npcHostile', $event)"
              @update:action="emit('npcEngagement', entry.engage, $event)"
              @update:engage="emit('npcEngagement', $event, entry.action)"
              @update:interact="changeNpcScript('interact', $event)"
              @update:movement="changeNpcScript('movement', $event)"
              @asset-action="onScriptAssetAction"
              @item-action="onScriptItemAction"
            />
          </template>

          <template v-else>
            <ScriptContent
              :value="entry.scriptKind === 'walk' ? walk : interact"
              :assets="scriptAssets"
              :variables="scriptVariables"
              :functions="scriptFunctions"
              @change="changeScript(entry.scriptKind, $event)"
              @asset-action="onScriptAssetAction"
              @item-action="onScriptItemAction"
            />
          </template>        </template>
      </AccordionSection>
    </div>

    <p v-else class="layer-empty">No content on this tile.</p>

    <div v-if="runtimeDecor" class="layer-item runtime-decor-item">
      <div class="layer-row runtime-decor-row">
        <span class="layer-chevron"></span>
        <span class="content-icon">
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 2 5 7h2v3H4v4h8v-4h-3V7h2L8 2Z" />
          </svg>
        </span>
        <span class="layer-labels">
          <span class="layer-category">Runtime decor</span>
          <span class="layer-asset">{{ runtimeDecor.label }}</span>
        </span>
        <span class="layer-side">
          <RowActionButton
            danger
            title="Remove runtime decor"
            aria-label="Remove runtime decor"
            @click.stop="emit('removeRuntimeDecor')"
          >
            ×
          </RowActionButton>
        </span>
      </div>
    </div>

    <div v-if="tileInfo" class="tile-custom-data">
      <CustomDataEditor
        :model-value="tileInfo.custom"
        :definitions="customVars ?? []"
        :context="tileInfo as unknown as Record<string, unknown>"
        :category="tileInfo.category"
        :tags="tileInfo.tags"
        @update:model-value="emit('tileCustomChange', $event)"
        @update:category="emit('tileCategoryChange', $event)"
        @update:tags="emit('tileTagsChange', $event)"
      />
    </div>

    <div v-if="showTileVars" class="tile-vars">
      <div class="tile-vars-head">
        <strong>Variables</strong>
        <span>{{ tileVars.length }}</span>
      </div>
      <div v-if="tileVars.length" class="tile-var-list">
        <div class="tile-var-header">
          <span>Variable name</span>
          <span>Start value</span>
          <span>Current value</span>
        </div>
        <div v-for="[key, value] in tileVars" :key="key" class="tile-var-row">
          <code class="tile-var-key">{{ key }}</code>
          <input
            class="tile-var-value"
            :value="formatStartVarValue(key)"
            placeholder="—"
            title="Map start value"
            @change="changeTileStartVar(key, $event)"
          />
          <span class="tile-var-current">
            <input
              class="tile-var-value"
              :value="formatVarValue(value)"
              :title="formatVarValue(value)"
              @change="changeTileVar(key, $event)"
            />
            <button type="button" class="tile-var-remove" title="Remove variable" @click="removeTileVar(key)">
              ×
            </button>
          </span>
        </div>
      </div>
      <p v-else class="tile-vars-empty">No variables on this tile.</p>
      <form class="tile-var-add" @submit.prevent="addTileVar">
        <input v-model="newVarKey" placeholder="variable name" aria-label="Variable name" />
        <input v-model="newVarStartValue" placeholder="start value" aria-label="Start value" />
        <span class="tile-var-current">
          <input v-model="newVarCurrentValue" placeholder="current value" aria-label="Current value" />
          <button type="submit" :disabled="!newVarKey.trim()">Add</button>
        </span>
      </form>
    </div>
  </section>
</template>

<style scoped>
.case-layers {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-2);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.case-layers-head {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.layer-npc-picker {
  position: absolute;
  z-index: 30;
  top: calc(100% + 4px);
  right: 0;
  display: flex;
  flex-direction: column;
  min-width: 220px;
  max-height: 260px;
  overflow-y: auto;
  padding: 5px;
  border: 1px solid var(--ed-border-active);
  border-radius: 4px;
  background: var(--ed-surface-3);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
}

.layer-npc-picker > strong {
  padding: 4px 6px 6px;
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.layer-npc-choice {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 5px 7px;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text-soft);
  text-align: left;
  font: inherit;
  font-size: calc(12px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.layer-npc-choice:hover:not(:disabled) {
  background: var(--ed-surface-4);
}

.layer-npc-choice:disabled {
  opacity: 0.45;
  cursor: default;
}

.layer-npc-choice small {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.layer-npc-empty {
  margin: 0;
  padding: 6px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.case-layers-title {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.case-layers-title strong {
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1));
  font-weight: 600;
}

.case-layers-title span {
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.layer-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.runtime-decor-row {
  cursor: default;
}

.tile-custom-data {
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.tile-vars {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.tile-vars-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  color: var(--ed-text);
}

.tile-vars-head span {
  color: var(--ed-text-muted);
}

.tile-var-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.tile-var-header,
.tile-var-row,
.tile-var-add {
  display: grid;
  grid-template-columns: minmax(90px, 1fr) minmax(100px, 1fr) minmax(150px, 1.35fr);
  align-items: center;
  gap: 6px;
}

.tile-var-header {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.tile-var-current {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.tile-var-current input {
  flex: 1 1 auto;
  min-width: 0;
}

.tile-var-key {
  overflow: hidden;
  color: #9ee7ff;
  text-overflow: ellipsis;
}

.tile-var-value,
.tile-var-add input {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 3px 5px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-0);
  color: var(--ed-text-soft);
  font: inherit;
}

.tile-var-remove,
.tile-var-add button {
  border: 1px solid var(--ed-border-active);
  border-radius: 3px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font: inherit;
  cursor: pointer;
}

.tile-var-remove {
  width: 24px;
  height: 24px;
  padding: 0;
}

.tile-var-add button:disabled {
  opacity: 0.45;
  cursor: default;
}

.tile-vars-empty {
  margin: 0;
  color: var(--ed-text-muted);
}

.layer-item {
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 4px;
  background: var(--ed-surface-2);
  overflow: hidden;
}

.layer-item--expanded {
  border-color: var(--ed-border-active);
}

.layer-row {
  display: grid;
  grid-template-columns: 16px 34px minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  padding: 4px 6px;
  cursor: pointer;
}

.layer-row:hover {
  background: rgba(255, 255, 255, 0.035);
}

.layer-chevron {
  display: inline-block;
  color: var(--ed-text-faint);
  text-align: center;
  transition: transform 120ms ease;
}

.layer-chevron--open {
  transform: rotate(90deg);
}

.layer-thumb-button {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  padding: 0;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-1);
  cursor: pointer;
}

.layer-thumb-button:hover {
  border-color: var(--ed-link);
}

.layer-thumb {
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
}

.npc-avatar-button {
  overflow: hidden;
}

.npc-avatar {
  width: 32px;
  height: 32px;
  object-fit: cover;
  object-position: top center;
  image-rendering: pixelated;
}

.content-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-link);
}

.content-icon svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.3;
  stroke-linecap: square;
  stroke-linejoin: miter;
}

.layer-labels {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.15;
}

.layer-category {
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.layer-asset {
  overflow: hidden;
  color: var(--ed-text);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.layer-side {
  display: flex;
  align-items: center;
  justify-self: end;
  margin-left: auto;
  gap: 6px;
}

.layer-badge {
  width: 12px;
  height: 12px;
  border: 1px solid var(--ed-text-soft);
  border-radius: 2px;
}

.layer-badge--flip {
  width: auto;
  height: auto;
  padding: 0 3px;
  border-color: var(--ed-link);
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font-size: calc(9px * var(--editor-text-scale, 1));
  white-space: nowrap;
}

.layer-action-icon {
  width: 14px;
  height: 14px;
  flex: 0 0 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: square;
  stroke-linejoin: miter;
  shape-rendering: crispEdges;
}

.layer-details {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px 12px 56px;
  border-top: 1px solid var(--ed-border-soft);
  background: var(--ed-surface-2);
}

.layer-details.layer-details--script {
  padding: 6px 8px 8px;
}

.layer-form-row {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
}

.layer-form-label {
  color: var(--ed-link);
}

.layer-inline {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.layer-inline--checks {
  gap: 14px;
}

.layer-check {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.layer-offset-fields {
  gap: 6px;
}

.layer-offset-field {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.layer-offset-field input {
  width: 44px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-soft);
  font: inherit;
  padding: 2px 4px;
}

.layer-color {
  width: 34px;
  height: 22px;
  padding: 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-1);
  cursor: pointer;
}

.layer-inline-button {
  padding: 3px 6px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text-soft);
  cursor: pointer;
}

.layer-inline-button:hover {
  background: var(--ed-surface-3);
}

.layer-inline-button--active {
  border-color: var(--ed-link);
  background: var(--ed-surface-4);
  color: var(--ed-text);
}

.wall-compass {
  display: grid;
  grid-template-columns: 64px 64px 64px;
  grid-template-areas:
    '. north .'
    'west . east'
    '. south .';
  justify-content: start;
  gap: 6px;
}

.wall-dir {
  min-height: 28px;
  padding: 4px 6px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  cursor: pointer;
}

.wall-dir:hover {
  background: var(--ed-surface-3);
}

.wall-dir--active {
  border-color: var(--ed-link);
  background: var(--ed-surface-4);
  color: var(--ed-text);
}

.wall-dir--north {
  grid-area: north;
}

.wall-dir--west {
  grid-area: west;
}

.wall-dir--east {
  grid-area: east;
}

.wall-dir--south {
  grid-area: south;
}

.wall-asset-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: var(--ed-link);
}

.wall-indoor {
  padding-top: 2px;
}

.dz-corner-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 110px));
  gap: 6px 10px;
}

.dz-corner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.dz-corner input {
  width: 64px;
  padding: 2px 4px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
}

.npc-content-note {
  margin: 0;
  color: var(--ed-link);
}

.layer-elevation-value {
  min-width: 28px;
  text-align: center;
}

.layer-variant-strip {
  display: flex;
  gap: 4px;
  overflow-x: auto;
  padding: 2px;
}

.layer-variant {
  flex: 0 0 32px;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-1);
  cursor: pointer;
}

.layer-variant--active {
  border-color: var(--ed-link);
  box-shadow: 0 0 0 1px rgba(143, 168, 255, 0.45), 0 0 4px rgba(111, 140, 255, 0.25);
}

.layer-details-footer {
  display: flex;
  padding-top: 2px;
}

.layer-image-button {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text-soft);
  cursor: pointer;
}

.layer-image-button:hover {
  background: var(--ed-surface-3);
  color: var(--ed-text);
}

.layer-empty {
  margin: 0;
  color: var(--ed-text-faint);
}

.case-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 4px;
  background: var(--ed-surface-2);
}

.case-options-check {
  padding-left: 72px;
}

.elevation-section,
.other-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 4px;
  background: var(--ed-surface-2);
}

.elevation-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.elevation-head strong,
.other-section strong {
  color: var(--ed-text-soft);
  font-weight: 600;
}

.elevation-head span {
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.other-section {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.other-action {
  padding: 4px 8px;
  border: 1px solid var(--ed-danger-border);
  border-radius: 3px;
  background: transparent;
  color: var(--ed-danger-soft);
  cursor: pointer;
}

.other-action:hover {
  background: var(--ed-danger-bg);
}

.npc-script-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.npc-script-block > strong {
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.npc-script-block > span {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}
</style>
