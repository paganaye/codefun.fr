<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import penIcon from '@/assets/bitmap-editor/icons/tool-pen.png'
import eraserIcon from '@/assets/bitmap-editor/icons/tool-eraser.png'
import fillIcon from '@/assets/bitmap-editor/icons/tool-paint-bucket.png'
import pickerIcon from '@/assets/bitmap-editor/icons/tool-colorpicker.png'
import selectIcon from '@/assets/bitmap-editor/icons/tool-rectangle-select.png'
import {
  brushPixels,
  decodePng,
  extractCell,
  colorToInt,
  fillConnected,
  Frame,
  intAlpha,
  intToHex,
  linePixels,
  quantizeFrame,
  TILE_SIZE,
  TRANSPARENT,
  type Cell,
} from '@/bitmap/frame'
import { PALETTE_LEVELS } from '@/bitmap/palette'
import { nearestColor, quantizeHex, quantizePixels, type DitherMode } from '@/bitmap/quantize'
import { BLOB47_ORDER, fenceMaskForVariant, fenceVariantForMask } from '@/game/autotile'
import { formatIconRef, parseIconRef } from '@/game/iconRef'
import type { ItemDef, ItemFile } from '@/game/items'
import { defaultCustomVarsFor, type CustomVarOption } from '@/game/customVars'
import { collisionBoxes as boxesFromCollision, type Collision, type CollisionBox, type MapUsage } from '@/game/codefunPng'
import type { Orientation, TileCenter } from '@/game/anchor'
import { composeAppearanceFrame } from '@/game/render/three/characterFrames'
import type { NpcAppearance } from '@/game/npcs'
import { variantDisplayName } from '@/components/characterEditor'
import TileThumb from '@/components/TileThumb.vue'
import ItemFields from '@/components/ItemFields.vue'
import CustomDataEditor from '@/components/CustomDataEditor.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import EditorToolbar from '@/components/EditorToolbar.vue'
import EditorSaveAsDialog from '@/components/EditorSaveAsDialog.vue'
import AddMenu, { type AddMenuItem } from '@/components/AddMenu.vue'
import PaletteColorPanel from '@/components/PaletteColorPanel.vue'
import { saveEditorDocument } from '@/components/editorSave'
import { injectUiActive, isUiActive } from '@/components/uiActive'
import { useEditorDocumentGuard } from '@/editor/editorDocuments'
import { useGameData } from '@/game/gameDataContext'

const props = withDefaults(
  defineProps<{
  open: boolean
  initialPng?: string | null
  initialName?: string
  /** Jeu source, pour retrouver les items liés à l'image. */
  gameId?: string
  /** Asset édité, pour retrouver les items liés. */
  assetId?: string
  /** Exclusion au sol par défaut de l'asset. */
  initialCollision?: Collision | null
  /** Exclusions propres aux variantes, parallèles à `variants`. */
  initialVariantCollisions?: Collision[] | null
  kind?: 'ground' | 'decor'
  /** Sol de base : le fond doit rester opaque (pas de transparence). */
  forceOpaque?: boolean
  /** Taille d'une cellule, pour les assets multi-tuiles (ex. arbre 64×64). */
  cellWidth?: number
  cellHeight?: number
  /** Nombre de frames (horizontal) et de variantes (vertical). */
  anim?: number
  variants?: number
  /** Autotile de l'asset (`blob47` : sélecteur de voisins à la place des variantes). */
  autotile?: string
  /** Slot d'édition de l'asset (`surface`, `structure`, etc.). */
  initialLayer?: string
  /** Famille de structure (`wall`, `roof`, `door`, `window`, etc.). */
  initialRole?: string
  /** Variante à ouvrir (celle utilisée sur la case). */
  initialVariant?: number
  /** Métadonnées éditables (assets du jeu uniquement). */
  initialOrientation?: Orientation
  initialTileCenter?: TileCenter | null
  /** Tags techniques de l'asset, séparés par des virgules. */
  initialTags?: string[]
  initialCategory?: string
  initialCustom?: Record<string, unknown>
  /** L'image peut être utilisée comme tuile de carte. */
  initialMapUsage?: boolean
  /** Usages map de l'image. */
  initialMapUsages?: MapUsage[]
  /** Famille de son de pas pour un sol marchable. */
  initialWalkSound?: string
  /** Coût de passage : pilote le pathfinding et la vitesse. */
  initialWalkCost?: number
  initialFps?: number
  initialLoop?: boolean
  initialDither?: DitherMode
  initialShadow?: { asset: string; w?: number; h?: number }
  initialShoreFoam?: string
  initialVariantNames?: string[]
  /** Contexte complet pour l'aperçu animé des variantes. */
  previewAppearance?: NpcAppearance | null
  previewGameId?: string
  previewSetId?: string
  previewFolder?: string
  availableVariantNames?: string[]
  showMetadata?: boolean
  editableVariants?: boolean
  title?: string
  /** Masque les réglages de collision (édition d'une couche de personnage). */
  showCollision?: boolean
  /** Affiche le panneau Map placement des peaux (exclusion zone + tile middle). */
  showMapPlacement?: boolean
  /** Masque le champ de nom (le fichier sert d'identité). */
  showName?: boolean
  /** Précision affichée à côté des variantes (ex. arrière / avant). */
  variantHint?: string
  /** Affiche l'éditeur comme une page, sans positionnement modal. */
  embedded?: boolean
  /** Seules les images de type Other peuvent être redimensionnées. */
  resizable?: boolean
  /** Workspace tab id, used by the shared close guard. */
  tabId?: string
  /** Saves the document; the editor resets its dirty state on success. */
  saveDocument?: (payload: BitmapSavePayload, forceNew: boolean) => Promise<boolean>
  /** Autorise l'enregistrement sous un autre nom. */
  allowSaveAs?: boolean
}>(),
  {
    showCollision: true,
    showName: true,
    showMapPlacement: false,
    showMetadata: false,
    editableVariants: false,
    forceOpaque: false,
    embedded: false,
    allowSaveAs: true,
  },
)

const uiActive = injectUiActive()
const gameData = useGameData()
const rootEl = ref<HTMLElement | null>(null)

export interface BitmapSavePayload {
  png: string
  collision: Collision
  /** Vide = toutes les variantes partagent `collision`. */
  variantCollisions?: Collision[]
  name: string
  width: number
  height: number
  variants: number
  kind?: 'ground' | 'decor'
  layer?: string
  role?: string
  autotile?: string
  mapUsages?: MapUsage[]
  orientation: Orientation
  tileCenter: TileCenter
  tags: string[]
  category?: string
  custom?: Record<string, unknown>
  mapUsage?: boolean
  walkSound?: string
  walkCost?: number
  fps?: number
  loop?: boolean
  dither: DitherMode
  shadow?: { asset: string; w?: number; h?: number }
  shoreFoam?: string
  variantNames: string[]
}

const emit = defineEmits<{
  deleteImage: []
  close: []
}>()

type Tool = 'pen' | 'eraser' | 'fill' | 'picker' | 'select'

/** Boutons d'outils : icônes locales de l'éditeur bitmap. */
const TOOLS: Array<{ id: Tool; label: string; hint: string; icon: string }> = [
  { id: 'pen', label: 'Pencil', hint: 'B', icon: penIcon },
  { id: 'picker', label: 'Eyedropper', hint: 'I', icon: pickerIcon },
  { id: 'select', label: 'Select', hint: 'S', icon: selectIcon },
  { id: 'eraser', label: 'Eraser', hint: 'E', icon: eraserIcon },
  { id: 'fill', label: 'Fill', hint: 'G', icon: fillIcon },
]

/** Niveau de clarté affiché dans le disque (0 = noir, 9 = blanc). */
const paletteLevel = ref(5)

/** Taille choisie à la création ; ignorée quand on modifie un asset existant. */
const localCols = ref(1)
const localRows = ref(1)
const localCellWidth = ref<number | null>(null)
const localCellHeight = ref<number | null>(null)
const isNew = computed(() => !props.initialPng)
const canResize = computed(() => props.resizable ?? props.initialLayer === 'other')

const cellW = computed(() =>
  localCellWidth.value ??
  (isNew.value ? (props.cellWidth ?? localCols.value * TILE_SIZE) : (props.cellWidth ?? TILE_SIZE)),
)
const cellH = computed(() =>
  localCellHeight.value ??
  (isNew.value ? (props.cellHeight ?? localRows.value * TILE_SIZE) : (props.cellHeight ?? TILE_SIZE)),
)

function resizeFrame(source: Frame, width: number, height: number): Frame {
  const target = new Frame(width, height)
  const pixels = new Uint32Array(width * height)
  const copyW = Math.min(source.width, width)
  const copyH = Math.min(source.height, height)
  for (let y = 0; y < copyH; y++) {
    for (let x = 0; x < copyW; x++) {
      pixels[y * width + x] = source.pixels[y * source.width + x] ?? TRANSPARENT
    }
  }
  target.setPixels(pixels)
  return target
}

function refreshDecodeCacheFromSheet(cells: Frame[], width: number, height: number): void {
  const wide = Math.max(1, animCount.value)
  const high = Math.max(1, variantCount.value)
  const image = new ImageData(width * wide, height * high)
  cells.forEach((cell, index) => {
    const data = toImageData(cell)
    const cellX = (index % wide) * width
    const cellY = Math.floor(index / wide) * height
    for (let row = 0; row < height; row++) {
      const sourceStart = row * width * 4
      image.data.set(
        data.data.subarray(sourceStart, sourceStart + width * 4),
        ((cellY + row) * image.width + cellX) * 4,
      )
    }
  })
  decodeCache.value = image
}

function resizeImage(width: number, height: number): void {
  if (!canResize.value) return
  if (width === cellW.value && height === cellH.value) return
  commitSelection()
  const cells = currentSheet().map((cell) => resizeFrame(cell, width, height))
  localCellWidth.value = width
  localCellHeight.value = height
  localCols.value = Math.max(1, Math.round(width / TILE_SIZE))
  localRows.value = Math.max(1, Math.round(height / TILE_SIZE))
  sheet.value = cells
  frame.value = cells[layer.value] ?? cells[0]!
  tileCenter.value = {
    x: Math.min(tileCenter.value.x, width),
    y: Math.min(tileCenter.value.y, height),
  }
  refreshDecodeCacheFromSheet(cells, width, height)
  resetHistory()
  markDirty()
  void nextTick(() => {
    const canvas = canvasEl.value
    if (canvas) {
      canvas.width = width
      canvas.height = height
    }
    render()
  })
}

function openResizeDialog(): void {
  if (!canResize.value) return
  resizeWidthDraft.value = String(cellW.value)
  resizeHeightDraft.value = String(cellH.value)
  resizeDialogOpen.value = true
}

const resizeDraftInvalid = computed(() => {
  const width = Number(resizeWidthDraft.value)
  const height = Number(resizeHeightDraft.value)
  return !Number.isInteger(width) || width < 1 ||
    !Number.isInteger(height) || height < 1
})

function applyResize(): void {
  if (resizeDraftInvalid.value) return
  resizeImage(Number(resizeWidthDraft.value), Number(resizeHeightDraft.value))
  resizeDialogOpen.value = false
}

const animCount = computed(() => Math.max(1, props.anim ?? 1))
/** Variantes ajoutées (+1) ou supprimées (-1) par rapport à la planche. */
const variantDelta = ref(0)
const variantNames = ref<string[]>([])

function variantLabel(index: number): string {
  const name = variantNames.value[index]
  return name ? variantDisplayName(name) : `V${index + 1}`
}
const variantCount = computed(() => Math.max(1, (props.variants ?? 1) + variantDelta.value))
/** Variante courante : une ligne de la planche (axe Y). */
const variant = ref(0)
/** Métadonnées éditables. */
const orientation = ref<Orientation>(
  props.initialOrientation ?? (props.kind === 'ground' ? 'horizontal' : 'vertical'),
)
const tileCenter = ref<TileCenter>({ x: TILE_SIZE / 2, y: TILE_SIZE / 2 })
const tags = ref((props.initialTags ?? []).join(', '))
const category = ref(props.initialCategory ?? '')
const customData = ref<Record<string, unknown> | undefined>(
  props.initialCustom ? structuredClone(props.initialCustom) : undefined,
)
const mapUsages = ref<MapUsage[]>(
  props.initialMapUsages?.length
    ? props.initialMapUsages.map((usage) => ({ ...usage }))
    : props.initialMapUsage === false
      ? []
      : [{ type: props.kind === 'ground' ? 'ground' : 'decor' }],
)
const usedByItems = ref<ItemDef[]>([])
const itemFile = ref<ItemFile | null>(null)
const imageCustomVars = computed(() => gameData.value?.manifest?.customVars?.image ?? defaultCustomVarsFor('image'))
const imageTagList = computed(() =>
  tags.value.split(',').map((tag) => tag.trim()).filter(Boolean),
)
const itemCustomVars = computed(() => gameData.value?.manifest?.customVars?.item ?? defaultCustomVarsFor('item'))
const itemRefOptions = computed<CustomVarOption[]>(() =>
  (itemFile.value?.items ?? []).map((entry) => ({ id: entry.id, name: entry.name || entry.id })),
)
const itemCharacterOptions = computed<CustomVarOption[]>(() =>
  (gameData.value?.npcs ?? []).map((entry) => ({ id: entry.id, name: entry.name || entry.id })),
)
type UsageSection = 'bitmap' | `map:${'ground' | 'decor'}` | `item:${string}` | ''
const openSection = ref<UsageSection>('bitmap')
const deleteItemTarget = ref<ItemDef | null>(null)
let itemSaveTimer: ReturnType<typeof setTimeout> | undefined

function onUsageToggle(section: UsageSection, event: Event): void {
  const open = (event.currentTarget as HTMLDetailsElement).open
  if (open) openSection.value = section
  else if (openSection.value === section) openSection.value = ''
}

function hasMapUsage(kind: 'ground' | 'decor'): boolean {
  return mapUsages.value.some((usage) => usage.type === kind)
}

function removeMapUsage(index: number): void {
  mapUsages.value.splice(index, 1)
  openSection.value = ''
}

function addMapUsage(kind: 'ground' | 'decor'): void {
  if (!hasMapUsage(kind)) mapUsages.value.push({ type: kind })
  openSection.value = `map:${kind}`
}

function itemVariant(item: ItemDef): number {
  return parseIconRef(item.icon ?? item.id).variant
}

async function loadUsedByItems(): Promise<void> {
  if (!props.gameId || !props.assetId) {
    usedByItems.value = []
    itemFile.value = null
    return
  }
  const file = await gameData.value?.loadItemsCatalog() ?? null
  itemFile.value = file
  usedByItems.value = (file?.items ?? []).filter(
    (item) => parseIconRef(item.icon ?? item.id).id === props.assetId,
  )
}

function nextItemId(): string {
  const file = itemFile.value
  if (!file) return `${props.assetId || 'item'}_item`
  const base = `${props.assetId || 'item'}_item`
  let id = base
  let index = 2
  while (file.items.some((item) => item.id === id)) {
    id = `${base}${index}`
    index += 1
  }
  return id
}

async function addItemUsage(): Promise<void> {
  const file = itemFile.value
  if (!file || !props.assetId) return
  const id = nextItemId()
  const item: ItemDef = {
    id,
    name: `${name.value.trim() || props.assetId} item`,
    desc: '',
    category: 'material',
    tags: [],
    price: 0,
    icon: formatIconRef(props.assetId, variant.value),
  }
  const saved = await gameData.value?.saveItem(item) ?? null
  if (!saved) {
    console.warn("[items] échec de la création de l'item", id)
    return
  }
  file.items = [...file.items, saved]
  itemFile.value = file
  usedByItems.value = file.items.filter(
    (entry) => parseIconRef(entry.icon ?? entry.id).id === props.assetId,
  )
  openSection.value = `item:${id}`
}

const usageAddItems = computed<AddMenuItem[]>(() => [
  {
    id: 'ground',
    label: 'use as map floor',
    iconPaths: ['M2 12h12M3 9h10M5 6h6'],
    disabled: hasMapUsage('ground'),
  },
  {
    id: 'decor',
    label: 'use as map decoration',
    iconPaths: ['M8 2 5 7h2v3H4v4h8v-4h-3V7h2L8 2Z'],
    disabled: hasMapUsage('decor'),
  },
  {
    id: 'item',
    label: 'use as bag item',
    iconPaths: ['M5 6h6l1 7H4zM6 6V5a2 2 0 0 1 4 0v1'],
    disabled: !props.assetId || !itemFile.value,
    ...(!props.assetId ? { title: 'Save the image before adding an item' } : {}),
  },
])

function onUsageAddSelect(id: string): void {
  if (id === 'ground' || id === 'decor') addMapUsage(id)
  else if (id === 'item') void addItemUsage()
}

async function confirmDeleteItem(): Promise<void> {
  const item = deleteItemTarget.value
  const file = itemFile.value
  if (!item || !file || !props.gameId) return
  deleteItemTarget.value = null
  pendingItemIds.delete(item.id)
  const deleted = await gameData.value?.deleteItem(item.id) ?? false
  if (!deleted) {
    console.warn("[items] échec de la suppression de l'item", item.id)
    return
  }
  file.items = file.items.filter((entry) => entry.id !== item.id)
  itemFile.value = file
  usedByItems.value = file.items.filter(
    (entry) => parseIconRef(entry.icon ?? entry.id).id === props.assetId,
  )
  if (openSection.value === `item:${item.id}`) openSection.value = ''
}

const pendingItemIds = new Set<string>()

function scheduleItemSave(item: ItemDef): void {
  pendingItemIds.add(item.id)
  clearTimeout(itemSaveTimer)
  itemSaveTimer = setTimeout(() => void flushItemSave(), 450)
}

async function flushItemSave(): Promise<void> {
  if (!itemFile.value || !props.gameId) return
  const ids = [...pendingItemIds]
  pendingItemIds.clear()
  for (const id of ids) {
    const item = itemFile.value.items.find((entry) => entry.id === id)
    if (!item) continue
    const saved = await gameData.value?.saveItem(item) ?? null
    if (!saved) {
      console.warn('[items] échec de la sauvegarde', id)
      continue
    }
    if (pendingItemIds.has(id)) continue
    const index = itemFile.value.items.findIndex((entry) => entry.id === id)
    if (index >= 0) itemFile.value.items[index] = saved
  }
  usedByItems.value = itemFile.value.items.filter(
    (entry) => parseIconRef(entry.icon ?? entry.id).id === props.assetId,
  )
}

function patchItem<K extends keyof ItemDef>(item: ItemDef, key: K, value: ItemDef[K]): void {
  if (value === undefined) delete item[key]
  else item[key] = value
  scheduleItemSave(item)
}

function onBitmapItemField(item: ItemDef, key: keyof ItemDef, value: unknown): void {
  patchItem(item, key, value as never)
}

function setItemVariant(item: ItemDef, variantNumber: number): void {
  if (!props.assetId) return
  patchItem(item, 'icon', formatIconRef(props.assetId, variantNumber))
}

function cycleItemVariant(item: ItemDef): void {
  if (variantCount.value < 2) return
  setItemVariant(item, (itemVariant(item) + 1) % variantCount.value)
}

watch(
  () => [props.open, props.assetId, props.gameId] as const,
  ([open]) => {
    if (open) void loadUsedByItems()
  },
  { immediate: true },
)
const walkSound = ref(props.initialWalkSound ?? '')
const walkCost = ref(props.initialWalkCost ?? 1)
const fps = ref(props.initialFps ?? 4)
const loop = ref(props.initialLoop ?? true)
const dither = ref<DitherMode>(props.initialDither ?? 'bayer2')
const shadowAsset = ref(props.initialShadow?.asset ?? '')
const shadowWidth = ref(props.initialShadow?.w ?? 0)
const shadowHeight = ref(props.initialShadow?.h ?? 0)
const shoreFoam = ref(props.initialShoreFoam ?? '')

/** Frame d'animation courante : une colonne de la planche (axe X). */
const animFrame = ref(0)
/** Index de la cellule courante dans `sheet` : variant × anim + frame. */
const layer = computed(() => variant.value * animCount.value + animFrame.value)

const frame = shallowRef<Frame>(Frame.empty())
/** Toutes les cellules de la planche, indexées anim + variant × anim. */
const sheet = shallowRef<Frame[]>([])
const decodeCache = shallowRef<ImageData | null>(null)
const canvasEl = ref<HTMLCanvasElement | null>(null)
const tool = ref<Tool>('pen')
const color = ref('#000000')

/** Aperçu daltonien : filtre uniquement l'affichage, jamais les pixels. */
type VisionMode = 'normal' | 'mono' | 'protan' | 'deutan' | 'tritan'
const vision = ref<VisionMode>('normal')
const VISION_MODES: Array<{ id: VisionMode; label: string; title: string }> = [
  { id: 'mono', label: 'B&W', title: 'Black and white preview (values)' },
  { id: 'protan', label: 'Protanopia', title: 'Protanopia simulation' },
  { id: 'deutan', label: 'Deuteranopia', title: 'Deuteranopia simulation' },
  { id: 'tritan', label: 'Tritanopia', title: 'Tritanopia simulation' },
]
const VISION_FILTERS: Record<VisionMode, string> = {
  normal: 'none',
  mono: 'grayscale(1)',
  protan: 'url(#vision-protan)',
  deutan: 'url(#vision-deutan)',
  tritan: 'url(#vision-tritan)',
}
const visionFilter = computed(() => VISION_FILTERS[vision.value])

function pressVision(mode: VisionMode): void {
  vision.value = mode
}

function releaseVision(): void {
  vision.value = 'normal'
}

const onionFrame = ref<number | null>(null)

function pressOnionFrame(index: number): void {
  if (animCount.value <= 1) return
  onionFrame.value = index
  render()
}

function releaseOnion(): void {
  if (onionFrame.value === null) return
  onionFrame.value = null
  render()
}
const background = ref(quantizeHex('#7ca63c'))
const size = ref(1)
const showGrid = ref(true)
const pixelSize = ref(0)
type CollisionMode = 'none' | 'simple' | 'advanced'
/** Exclusions au sol, une par variante. */
const collisions = ref<Collision[]>([])
const collisionMode = ref<CollisionMode>('none')
const collision = computed<Collision>({
  get: () => {
    if (collisionMode.value === 'none') return false
    if (collisionMode.value === 'simple') return collisions.value[0] ?? false
    return collisions.value[variant.value] ?? false
  },
  set: (next) => {
    if (collisionMode.value === 'none') return
    if (collisionMode.value === 'simple') {
      collisions.value = collisions.value.map(() => cloneCollision(next))
    } else {
      collisions.value[variant.value] = next
    }
  },
})
const name = ref('Decoration')
const loading = ref(true)
const cursor = ref<Cell | null>(null)
const canUndo = ref(false)
const canRedo = ref(false)
const {
  schedule: scheduleAutoSave,
  flush: flushAutoSave,
  cancel: cancelAutoSave,
} = useDebouncedSave({
  delay: 500,
  label: () => `image "${props.assetId || name.value || 'new'}"`,
  save: async () => {
    if (loading.value) return true
    return persistDocument(buildSavePayload(), false)
  },
})
const deleteDialogOpen = ref(false)

function markDirty(): void {
  scheduleAutoSave()
}
const resizeDialogOpen = ref(false)
const resizeWidthDraft = ref('1')
const resizeHeightDraft = ref('1')
const saveAsDialogOpen = ref(false)
const saveAsNameDraft = ref('')

let drawing = false
let lastCell: Cell | null = null
let strokeBefore: Uint32Array | null = null
let undoStack: Uint32Array[] = []
let redoStack: Uint32Array[] = []
let loadToken = 0

const title = computed(() => props.title || 'Decoration workshop')
/** Fond opaque imposé au départ (sols sans transparence). */
const forceOpaque = computed(() => props.forceOpaque ?? false)
// L'opacité n'est plus un réglage : elle dépend du type d'asset. Un sol de base
// est opaque ; un chemin, un décor ou une couche de personnage part en alpha.
const opaque = computed(() => forceOpaque.value)
const stageStyle = computed(() => {
  // La largeur est bornée pour que la hauteur ne dépasse pas 62vh/520 px,
  // y compris pour les cellules hautes (32×64 d'une couche, 32×96 d'une porte).
  const ratio = cellW.value / cellH.value
  const stageWidth = pixelSize.value > 0
    ? `min(${cellW.value * pixelSize.value}px, 100%)`
    : `min(520px, calc(62vh * ${ratio}), 100%)`
  return {
    '--grid-x': `${100 / cellW.value}%`,
    '--grid-y': `${100 / cellH.value}%`,
    '--cell-aspect': `${cellW.value} / ${cellH.value}`,
    '--stage-width': stageWidth,
  }
})

/** Une entrée par variante (axe Y de la planche). */
const variants = computed(() =>
  Array.from({ length: variantCount.value }, (_, index) => ({ index, label: `V${index + 1}` })),
)
/** Autotile blob47 : les 47 variantes se choisissent par les voisins. */
const blob47 = computed(() => props.autotile === 'blob47' && variantCount.value === 47)
/** Autotile fence16 : les 16 variantes se choisissent par les voisins cardinaux. */
const fence16 = computed(() => props.autotile === 'fence16' && variantCount.value === 16)
/** Masque de voisins de la variante courante. */
const neighborMask = computed(() =>
  fence16.value ? fenceMaskForVariant(variant.value) : BLOB47_ORDER[variant.value] ?? 0,
)

interface Neighbor {
  label: string
  bit: number
  /** Cardinaux dont dépend une diagonale ; absent pour un côté. */
  sides?: [number, number]
}

/** Grille 3×3 : NO N NE / O . E / SO S SE (bits de `blobVariant`). */
const BLOB_NEIGHBORS: Array<Neighbor | null> = [
  { label: 'NW', bit: 128, sides: [1, 8] },
  { label: 'N', bit: 1 },
  { label: 'NE', bit: 16, sides: [1, 2] },
  { label: 'W', bit: 8 },
  null,
  { label: 'E', bit: 2 },
  { label: 'SW', bit: 64, sides: [4, 8] },
  { label: 'S', bit: 4 },
  { label: 'SE', bit: 32, sides: [4, 2] },
]

/** Même grille pour les clôtures : seuls les cardinaux comptent. */
const FENCE_NEIGHBORS: Array<Neighbor | null> = [
  null,
  { label: 'N', bit: 1 },
  null,
  { label: 'W', bit: 8 },
  null,
  { label: 'E', bit: 2 },
  null,
  { label: 'S', bit: 4 },
  null,
]

const activeNeighbors = computed(() =>
  fence16.value ? FENCE_NEIGHBORS : BLOB_NEIGHBORS,
)

function neighborChecked(neighbor: Neighbor): boolean {
  return (neighborMask.value & neighbor.bit) !== 0
}

function neighborEnabled(neighbor: Neighbor): boolean {
  if (fence16.value || !neighbor.sides) return true
  const [a, b] = neighbor.sides
  return (neighborMask.value & a) !== 0 && (neighborMask.value & b) !== 0
}

/** Coche un voisin ; pour blob47 une diagonale exige ses deux côtés. */
function toggleNeighbor(neighbor: Neighbor): void {
  if (!neighborEnabled(neighbor)) return
  if (fence16.value) {
    selectVariant(fenceVariantForMask(neighborMask.value ^ neighbor.bit))
    return
  }
  let mask = neighborMask.value ^ neighbor.bit
  for (const other of BLOB_NEIGHBORS) {
    if (!other?.sides) continue
    const [a, b] = other.sides
    if ((mask & a) === 0 || (mask & b) === 0) mask &= ~other.bit
  }
  const next = BLOB47_ORDER.indexOf(mask)
  if (next >= 0) selectVariant(next)
}

/** Une entrée par frame d'animation (axe X de la planche). */
const frames = computed(() =>
  Array.from({ length: animCount.value }, (_, index) => ({ index, label: `${index + 1}` })),
)
const showPalette = computed(() => tool.value === 'pen' || tool.value === 'fill')
const showBrushSize = computed(() => tool.value === 'pen' || tool.value === 'eraser')

function samePixels(a: Uint32Array, b: Uint32Array): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

function syncHistory(): void {
  canUndo.value = undoStack.length > 0
  canRedo.value = redoStack.length > 0
}

function resetHistory(): void {
  undoStack = []
  redoStack = []
  strokeBefore = null
  syncHistory()
}

function pushUndo(snapshot: Uint32Array): void {
  undoStack.push(snapshot)
  if (undoStack.length > 60) undoStack.shift()
  redoStack = []
  markDirty()
  syncHistory()
}

function beginStroke(): void {
  strokeBefore = frame.value.getPixels()
}

function commitStroke(): void {
  if (!strokeBefore) return
  if (!samePixels(strokeBefore, frame.value.pixels)) pushUndo(strokeBefore)
  strokeBefore = null
}

// --- Sélection rectangulaire ---------------------------------------------

interface SelectionRect {
  x: number
  y: number
  w: number
  h: number
}

interface PixelBuffer {
  w: number
  h: number
  pixels: Uint32Array
}

interface ClipboardBuffer extends PixelBuffer {
  /** Position d'origine si le buffer vient d'une sélection interne. */
  x?: number
  y?: number
}

type SelectionDither = null | 'bayer2' | 'bayer3' | 'bayer4' | 'floyd' | 'nearest'

interface FloatingSelection extends SelectionRect, PixelBuffer {
  /** Buffer découpé ou collé : à estamper au commit. */
  pending: boolean
  /** Image d'avant le déplacement, pour annuler ou restaurer. */
  undoBefore: Uint32Array | null
  /** Pixels d'origine, avant transformations de prévisualisation. */
  sourcePixels: Uint32Array
  sourceW: number
  sourceH: number
  /** Version redimensionnée non transformée, base des rotations/dithers. */
  resizePixels: Uint32Array
  resizeW: number
  resizeH: number
  rotation: 0 | 90 | 180 | 270
  flipX: boolean
  flipY: boolean
  dither: SelectionDither
  invert: boolean
  grayscale: boolean
  contrast: number
  hue: number
}

const selection = shallowRef<FloatingSelection | null>(null)
const selectionReady = ref(false)
const marquee = shallowRef<SelectionRect | null>(null)
const selectionCanvas = ref<HTMLCanvasElement | null>(null)
/** Contour de sélection en pixels CSS, dessiné hors des pixels sélectionnés. */
const selectionOutline = computed(() => {
  const box = marquee.value ?? selection.value
  if (!box || box.w <= 0 || box.h <= 0) return null
  const left = (box.x / cellW.value) * 100
  const top = (box.y / cellH.value) * 100
  const right = ((box.x + box.w) / cellW.value) * 100
  const bottom = ((box.y + box.h) / cellH.value) * 100
  const width = 'var(--selection-line-width, 2px)'
  // Le cadre est agrandi de la largeur du trait, puis rogné aux bords du stage
  // pour rester visible quand la sélection couvre toute l'image.
  const outerLeft = `max(0px, calc(${left}% - ${width}))`
  const outerTop = `max(0px, calc(${top}% - ${width}))`
  return {
    left: outerLeft,
    top: outerTop,
    width: `calc(min(100%, calc(${right}% + ${width})) - ${outerLeft})`,
    height: `calc(min(100%, calc(${bottom}% + ${width})) - ${outerTop})`,
  }
})
const selectionHandleStyle = computed(() => {
  const sel = selection.value
  if (!sel) return null
  return {
    left: `${((sel.x + sel.w) / cellW.value) * 100}%`,
    top: `${((sel.y + sel.h) / cellH.value) * 100}%`,
  }
})

let clipboard: ClipboardBuffer | null = null
const hasClipboard = ref(false)
let gesture: 'marquee' | 'move' | 'resize' | null = null
let marqueeStart: Cell | null = null
let moveStart: Cell | null = null
let moveOrigin: Cell | null = null
let moveStarted = false
let marqueeDragged = false
let resizeStart: { x: number; y: number } | null = null

function rectBetween(a: Cell, b: Cell): SelectionRect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1 }
}

function pointInSelection(point: Cell): boolean {
  const sel = selection.value
  if (!sel) return false
  return point.x >= sel.x && point.y >= sel.y && point.x < sel.x + sel.w && point.y < sel.y + sel.h
}

/** Copie une zone de la frame (le hors-cadre devient transparent). */
function copyRegion(rect: SelectionRect): Uint32Array {
  const pixels = new Uint32Array(rect.w * rect.h)
  for (let row = 0; row < rect.h; row++) {
    for (let column = 0; column < rect.w; column++) {
      pixels[row * rect.w + column] = frame.value.getPixel(rect.x + column, rect.y + row)
    }
  }
  return pixels
}

function clearRegion(rect: SelectionRect): void {
  for (let row = 0; row < rect.h; row++) {
    for (let column = 0; column < rect.w; column++) {
      frame.value.setPixel(rect.x + column, rect.y + row, TRANSPARENT)
    }
  }
}

/** Estampe le buffer flottant, en le rognant au cadre. */
function stampRegion(buffer: PixelBuffer & SelectionRect): void {
  for (let row = 0; row < buffer.h; row++) {
    for (let column = 0; column < buffer.w; column++) {
      frame.value.setPixel(
        buffer.x + column,
        buffer.y + row,
        buffer.pixels[row * buffer.w + column] ?? TRANSPARENT,
      )
    }
  }
}

function createSelection(rect: SelectionRect): void {
  selectionReady.value = false
  const pixels = copyRegion(rect)
  selection.value = {
    ...rect,
    pixels,
    pending: false,
    undoBefore: null,
    sourcePixels: new Uint32Array(pixels),
    sourceW: rect.w,
    sourceH: rect.h,
    resizePixels: new Uint32Array(pixels),
    resizeW: rect.w,
    resizeH: rect.h,
    rotation: 0,
    flipX: false,
    flipY: false,
    dither: null,
    invert: false,
    grayscale: false,
    contrast: 0,
    hue: 0,
  }
}

/** Affiche le buffer flottant d'une sélection découpée/collée ; le contour est en CSS. */
function renderSelection(): void {
  const canvas = selectionCanvas.value
  if (!canvas) return
  if (canvas.width !== cellW.value || canvas.height !== cellH.value) {
    canvas.width = cellW.value
    canvas.height = cellH.value
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)

  const sel = selection.value
  if (sel?.pending) {
    const image = ctx.createImageData(canvas.width, canvas.height)
    for (let row = 0; row < sel.h; row++) {
      const y = sel.y + row
      if (y < 0 || y >= canvas.height) continue
      for (let column = 0; column < sel.w; column++) {
        const x = sel.x + column
        if (x < 0 || x >= canvas.width) continue
        const value = sel.pixels[row * sel.w + column] ?? TRANSPARENT
        const offset = (y * canvas.width + x) * 4
        image.data[offset] = value & 0xff
        image.data[offset + 1] = (value >> 8) & 0xff
        image.data[offset + 2] = (value >> 16) & 0xff
        image.data[offset + 3] = (value >>> 24) & 0xff
      }
    }
    ctx.putImageData(image, 0, 0)
  }
}

function rotateBuffer(
  pixels: Uint32Array,
  width: number,
  height: number,
  rotation: 0 | 90 | 180 | 270,
): PixelBuffer {
  if (rotation === 0) return { w: width, h: height, pixels: new Uint32Array(pixels) }
  const outW = rotation === 180 ? width : height
  const outH = rotation === 180 ? height : width
  const out = new Uint32Array(outW * outH)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = pixels[y * width + x] ?? TRANSPARENT
      let nx = x
      let ny = y
      if (rotation === 90) {
        nx = height - 1 - y
        ny = x
      } else if (rotation === 180) {
        nx = width - 1 - x
        ny = height - 1 - y
      } else {
        nx = y
        ny = width - 1 - x
      }
      out[ny * outW + nx] = value
    }
  }
  return { w: outW, h: outH, pixels: out }
}

function flipBuffer(
  pixels: Uint32Array,
  width: number,
  height: number,
  axis: 'x' | 'y',
): PixelBuffer {
  const out = new Uint32Array(pixels.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const nx = axis === 'x' ? width - 1 - x : x
      const ny = axis === 'y' ? height - 1 - y : y
      out[ny * width + nx] = pixels[y * width + x] ?? TRANSPARENT
    }
  }
  return { w: width, h: height, pixels: out }
}

function rgbToHsv(red: number, green: number, blue: number): [number, number, number] {
  const r = red / 255
  const g = green / 255
  const b = blue / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  let hue = 0
  if (delta !== 0) {
    if (max === r) hue = ((g - b) / delta) % 6
    else if (max === g) hue = (b - r) / delta + 2
    else hue = (r - g) / delta + 4
    hue /= 6
  }
  return [hue, max === 0 ? 0 : delta / max, max]
}

function hsvToRgb(hue: number, saturation: number, value: number): [number, number, number] {
  const h = ((hue % 1) + 1) % 1
  const i = Math.floor(h * 6)
  const f = h * 6 - i
  const p = value * (1 - saturation)
  const q = value * (1 - f * saturation)
  const t = value * (1 - (1 - f) * saturation)
  const [r, g, b] =
    i % 6 === 0 ? [value, t, p]
    : i % 6 === 1 ? [q, value, p]
    : i % 6 === 2 ? [p, value, t]
    : i % 6 === 3 ? [p, q, value]
    : i % 6 === 4 ? [t, p, value]
    : [value, p, q]
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)]
}

function adjustBuffer(pixels: Uint32Array, sel: FloatingSelection): void {
  const contrast = 1 + sel.contrast / 100
  for (let index = 0; index < pixels.length; index++) {
    const value = pixels[index] ?? TRANSPARENT
    const alpha = value >>> 24
    if (alpha === 0) continue
    let red = value & 0xff
    let green = (value >> 8) & 0xff
    let blue = (value >> 16) & 0xff
    if (sel.invert) {
      red = 255 - red
      green = 255 - green
      blue = 255 - blue
    }
    if (sel.grayscale) {
      const grey = Math.round(red * 0.299 + green * 0.587 + blue * 0.114)
      red = grey
      green = grey
      blue = grey
    }
    red = Math.max(0, Math.min(255, (red - 128) * contrast + 128))
    green = Math.max(0, Math.min(255, (green - 128) * contrast + 128))
    blue = Math.max(0, Math.min(255, (blue - 128) * contrast + 128))
    if (sel.hue !== 0) {
      const [h, s, v] = rgbToHsv(red, green, blue)
      ;[red, green, blue] = hsvToRgb(h + sel.hue / 360, s, v)
    }
    pixels[index] = ((alpha << 24) | (blue << 16) | (green << 8) | red) >>> 0
  }
}

function applySelectionPreview(): void {
  const sel = selection.value
  if (!sel) return
  let buffer: PixelBuffer = { w: sel.resizeW, h: sel.resizeH, pixels: sel.resizePixels }
  buffer = rotateBuffer(buffer.pixels, buffer.w, buffer.h, sel.rotation)
  if (sel.flipX) buffer = flipBuffer(buffer.pixels, buffer.w, buffer.h, 'x')
  if (sel.flipY) buffer = flipBuffer(buffer.pixels, buffer.w, buffer.h, 'y')
  const pixels = new Uint32Array(buffer.pixels)
  adjustBuffer(pixels, sel)
  if (sel.dither) quantizePixels(pixels, buffer.w, buffer.h, sel.dither as DitherMode)
  selection.value = { ...sel, x: sel.x, y: sel.y, w: buffer.w, h: buffer.h, pixels }
  render()
}

function ensureSelectionPending(): void {
  const sel = selection.value
  if (!sel || sel.pending) return
  sel.undoBefore = frame.value.getPixels()
  clearRegion(sel)
  sel.pending = true
  selectionReady.value = true
}

function rotateSelection(degrees: 90 | 180 | 270): void {
  const sel = selection.value
  if (!sel) return
  ensureSelectionPending()
  sel.rotation = ((sel.rotation + degrees) % 360) as 0 | 90 | 180 | 270
  applySelectionPreview()
}

function flipSelection(axis: 'x' | 'y'): void {
  const sel = selection.value
  if (!sel) return
  ensureSelectionPending()
  if (axis === 'x') sel.flipX = !sel.flipX
  else sel.flipY = !sel.flipY
  applySelectionPreview()
}

function ditherSelection(mode: SelectionDither): void {
  const sel = selection.value
  if (!sel) return
  ensureSelectionPending()
  sel.dither = mode
  applySelectionPreview()
}

const adjustOpen = ref(false)
const adjustInvert = ref(false)
const adjustGrayscale = ref(false)
const adjustContrast = ref(0)
const adjustHue = ref(0)

function openAdjustments(): void {
  const sel = selection.value
  if (!sel) return
  ensureSelectionPending()
  adjustInvert.value = sel.invert
  adjustGrayscale.value = sel.grayscale
  adjustContrast.value = sel.contrast
  adjustHue.value = sel.hue
  adjustOpen.value = true
}

function applyAdjustments(): void {
  const sel = selection.value
  if (!sel) return
  sel.invert = adjustInvert.value
  sel.grayscale = adjustGrayscale.value
  sel.contrast = adjustContrast.value
  sel.hue = adjustHue.value
  applySelectionPreview()
}

function commitSelection(): void {
  const sel = selection.value
  if (!sel) return
  if (sel.pending) {
    stampRegion(sel)
    if (sel.undoBefore && !samePixels(sel.undoBefore, frame.value.pixels)) {
      pushUndo(sel.undoBefore)
    }
  }
  selection.value = null
  marquee.value = null
  selectionReady.value = false
  gesture = null
  render()
}

function cancelSelection(): void {
  const sel = selection.value
  if (sel?.undoBefore) frame.value.setPixels(sel.undoBefore)
  selection.value = null
  marquee.value = null
  selectionReady.value = false
  gesture = null
  moveStarted = false
  marqueeDragged = false
  render()
}

function deleteSelection(): void {
  const sel = selection.value
  if (!sel) return
  if (sel.pending) {
    if (sel.undoBefore && !samePixels(sel.undoBefore, frame.value.pixels)) pushUndo(sel.undoBefore)
  } else {
    const before = frame.value.getPixels()
    clearRegion(sel)
    if (!samePixels(before, frame.value.pixels)) pushUndo(before)
  }
  selection.value = null
  render()
}

function copySelection(): void {
  const sel = selection.value
  if (!sel) return
  selectionReady.value = true
  clipboard = {
    w: sel.w,
    h: sel.h,
    x: sel.x,
    y: sel.y,
    pixels: new Uint32Array(sel.pixels),
  }
  hasClipboard.value = true
  void writeSystemClipboard(clipboard)
}

function startFloating(mode: 'cut' | 'copy'): void {
  const sel = selection.value
  if (!sel || sel.pending) return
  copySelection()
  const undoBefore = frame.value.getPixels()
  if (mode === 'cut') clearRegion(sel)
  selection.value = {
    ...sel,
    pending: true,
    undoBefore,
    sourcePixels: new Uint32Array(sel.pixels),
    sourceW: sel.w,
    sourceH: sel.h,
    resizePixels: new Uint32Array(sel.pixels),
    resizeW: sel.w,
    resizeH: sel.h,
    rotation: 0,
    flipX: false,
    flipY: false,
    dither: null,
    invert: false,
    grayscale: false,
    contrast: 0,
    hue: 0,
  }
  selectionReady.value = true
  render()
}

function copyFloatingToClipboard(): void {
  const sel = selection.value
  if (!sel?.pending) return
  clipboard = {
    w: sel.w,
    h: sel.h,
    x: sel.x,
    y: sel.y,
    pixels: new Uint32Array(sel.pixels),
  }
  hasClipboard.value = true
  void writeSystemClipboard(clipboard)
}

function cutFloatingToClipboard(): void {
  const sel = selection.value
  if (!sel?.pending) return
  copyFloatingToClipboard()
  if (sel.undoBefore && !samePixels(sel.undoBefore, frame.value.pixels)) {
    pushUndo(sel.undoBefore)
  }
  selection.value = null
  marquee.value = null
  selectionReady.value = false
  render()
}

function cutFromToolbar(): void {
  if (selection.value?.pending) cutFloatingToClipboard()
  else cutSelection()
}

function copyFromToolbar(): void {
  if (selection.value?.pending) copyFloatingToClipboard()
  else copySelection()
}

function duplicateSelection(): void {
  if (!selection.value) return
  if (selection.value.pending) {
    copyFloatingToClipboard()
    return
  }
  startFloating('copy')
}

function cutSelection(): void {
  const sel = selection.value
  if (!sel) return
  copySelection()
  if (sel.pending) {
    selection.value = null
    if (sel.undoBefore && !samePixels(sel.undoBefore, frame.value.pixels)) pushUndo(sel.undoBefore)
  } else {
    const before = frame.value.getPixels()
    clearRegion(sel)
    selection.value = null
    if (!samePixels(before, frame.value.pixels)) pushUndo(before)
  }
  render()
}

async function writeSystemClipboard(buffer: PixelBuffer): Promise<void> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return
  try {
    const canvas = document.createElement('canvas')
    canvas.width = buffer.w
    canvas.height = buffer.h
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const image = ctx.createImageData(buffer.w, buffer.h)
    for (let index = 0; index < buffer.pixels.length; index++) {
      const value = buffer.pixels[index] ?? TRANSPARENT
      const offset = index * 4
      image.data[offset] = value & 0xff
      image.data[offset + 1] = (value >> 8) & 0xff
      image.data[offset + 2] = (value >> 16) & 0xff
      image.data[offset + 3] = (value >>> 24) & 0xff
    }
    ctx.putImageData(image, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (blob) await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
  } catch {
    // Presse-papiers système indisponible : le presse-papiers interne reste la source.
  }
}

async function readSystemClipboard(): Promise<ClipboardBuffer | null> {
  if (!navigator.clipboard?.read) return null
  try {
    for (const item of await navigator.clipboard.read()) {
      if (!item.types.includes('image/png')) continue
      const bitmap = await createImageBitmap(await item.getType('image/png'))
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        bitmap.close()
        return null
      }
      ctx.drawImage(bitmap, 0, 0)
      bitmap.close()
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const pixels = new Uint32Array(canvas.width * canvas.height)
      for (let index = 0; index < pixels.length; index++) {
        const offset = index * 4
        pixels[index] =
          (((data[offset + 3] ?? 0) << 24) |
            ((data[offset + 2] ?? 0) << 16) |
            ((data[offset + 1] ?? 0) << 8) |
            (data[offset] ?? 0)) >>>
          0
      }
      return { w: canvas.width, h: canvas.height, pixels }
    }
  } catch {
    return null
  }
  return null
}

/** Colle sous le curseur : presse-papiers système d'abord, interne ensuite. */
async function pasteSelection(): Promise<void> {
  if (loading.value) return
  commitSelection()
  // Le presse-papiers interne garde la position d'origine. On ne consulte le
  // presse-papiers système que s'il n'y a pas de copie interne en cours.
  const data = clipboard ?? (await readSystemClipboard())
  if (!data) return
  // Un copier/coller interne conserve sa position d'origine. Un collage
  // provenant du presse-papiers système tombe sous le curseur.
  const position =
    data.x !== undefined && data.y !== undefined
      ? { x: data.x, y: data.y }
      : (cursor.value ?? { x: 0, y: 0 })
  const x = Math.min(Math.max(position.x, 0), Math.max(0, cellW.value - 1))
  const y = Math.min(Math.max(position.y, 0), Math.max(0, cellH.value - 1))
  tool.value = 'select'
  selectionReady.value = true
  selection.value = {
    x,
    y,
    w: data.w,
    h: data.h,
    pixels: new Uint32Array(data.pixels),
    pending: true,
    undoBefore: frame.value.getPixels(),
    sourcePixels: new Uint32Array(data.pixels),
    sourceW: data.w,
    sourceH: data.h,
    resizePixels: new Uint32Array(data.pixels),
    resizeW: data.w,
    resizeH: data.h,
    rotation: 0,
    flipX: false,
    flipY: false,
    dither: null,
    invert: false,
    grayscale: false,
    contrast: 0,
    hue: 0,
  }
  render()
}

function undo(): void {
  if (selection.value) cancelSelection()
  const previous = undoStack.pop()
  if (!previous) return
  redoStack.push(frame.value.getPixels())
  frame.value.setPixels(previous)
  syncHistory()
  markDirty()
  render()
}

function redo(): void {
  if (selection.value) cancelSelection()
  const next = redoStack.pop()
  if (!next) return
  undoStack.push(frame.value.getPixels())
  frame.value.setPixels(next)
  syncHistory()
  markDirty()
  render()
}

const previewFrame = ref(0)
const variantCanvases: HTMLCanvasElement[] = []
const frameCanvases: HTMLCanvasElement[] = []

function setVariantCanvas(index: number, element: Element | null): void {
  if (element instanceof HTMLCanvasElement) variantCanvases[index] = element
}

function setFrameCanvas(index: number, element: Element | null): void {
  if (element instanceof HTMLCanvasElement) frameCanvases[index] = element
}

function drawFrameThumb(canvas: HTMLCanvasElement | undefined, cell: Frame | undefined): void {
  if (!canvas || !cell) return
  if (canvas.width !== cell.width || canvas.height !== cell.height) {
    canvas.width = cell.width
    canvas.height = cell.height
  }
  const context = canvas.getContext('2d')
  if (!context) return
  context.putImageData(toImageData(cell), 0, 0)
}

function frameToCanvas(cell: Frame): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = cell.width
  canvas.height = cell.height
  const context = canvas.getContext('2d')
  if (context) context.putImageData(toImageData(cell), 0, 0)
  return canvas
}

let thumbnailToken = 0

function drawCanvasThumb(canvas: HTMLCanvasElement | undefined, image: HTMLCanvasElement): void {
  if (!canvas) return
  if (canvas.width !== image.width || canvas.height !== image.height) {
    canvas.width = image.width
    canvas.height = image.height
  }
  const context = canvas.getContext('2d')
  if (!context) return
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingEnabled = false
  context.drawImage(image, 0, 0)
}

async function drawVariantThumb(
  index: number,
  canvas: HTMLCanvasElement | undefined,
  cell: Frame,
  token: number,
): Promise<void> {
  const layerCanvas = frameToCanvas(cell)
  drawCanvasThumb(canvas, layerCanvas)
  const appearance = props.previewAppearance
  if (!appearance || !props.previewFolder) return
  try {
    const composed = await composeAppearanceFrame(appearance, props.previewGameId ?? 'demo', {
      direction: index,
      frame: previewFrame.value % animCount.value,
      override: { folder: props.previewFolder, front: layerCanvas },
      dither: false,
    })
    if (token !== thumbnailToken) return
    drawCanvasThumb(canvas, composed)
  } catch {
    // En cas d'échec, la vignette de la couche seule reste affichée.
  }
}

function renderThumbnails(): void {
  const token = ++thumbnailToken
  const cells = currentSheet()
  for (const item of variants.value) {
    const cell = cells[item.index * animCount.value + (previewFrame.value % animCount.value)]
    if (cell) void drawVariantThumb(item.index, variantCanvases[item.index], cell, token)
  }
  for (const item of frames.value) {
    drawFrameThumb(frameCanvases[item.index], cells[variant.value * animCount.value + item.index])
  }
}

function render(): void {
  const canvas = canvasEl.value
  if (!canvas) return
  const shown =
    onionFrame.value === null
      ? frame.value
      : (sheet.value[variant.value * animCount.value + onionFrame.value] ?? frame.value)
  // Le canvas peut avoir été recréé : on impose toujours la taille de la cellule.
  if (canvas.width !== shown.width || canvas.height !== shown.height) {
    canvas.width = shown.width
    canvas.height = shown.height
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const image = ctx.createImageData(shown.width, shown.height)
  const pixels = shown.pixels
  for (let i = 0; i < pixels.length; i++) {
    const value = pixels[i] ?? TRANSPARENT
    const offset = i * 4
    image.data[offset] = value & 0xff
    image.data[offset + 1] = (value >> 8) & 0xff
    image.data[offset + 2] = (value >> 16) & 0xff
    image.data[offset + 3] = (value >>> 24) & 0xff
  }
  ctx.putImageData(image, 0, 0)
  if (onionFrame.value === null) {
    renderSelection()
  } else {
    const selection = selectionCanvas.value
    const selectionContext = selection?.getContext('2d')
    if (selection && selectionContext) {
      selectionContext.clearRect(0, 0, selection.width, selection.height)
    }
  }
  renderThumbnails()
}

/** Coordonnées pixel brutes (peuvent sortir du cadre, pour déplacer une sélection). */
function pointFromEvent(event: PointerEvent): Cell | null {
  const canvas = canvasEl.value
  if (!canvas) return null
  const rect = canvas.getBoundingClientRect()
  if (!rect.width || !rect.height) return null
  return {
    x: Math.floor(((event.clientX - rect.left) / rect.width) * cellW.value),
    y: Math.floor(((event.clientY - rect.top) / rect.height) * cellH.value),
  }
}

function cellFromEvent(event: PointerEvent): Cell | null {
  const point = pointFromEvent(event)
  if (!point) return null
  if (point.x < 0 || point.y < 0 || point.x >= cellW.value || point.y >= cellH.value) return null
  return point
}

function clampCell(point: Cell): Cell {
  return {
    x: Math.min(Math.max(point.x, 0), cellW.value - 1),
    y: Math.min(Math.max(point.y, 0), cellH.value - 1),
  }
}

function paintCell(cell: Cell): void {
  if (tool.value === 'picker') {
    const value = frame.value.getPixel(cell.x, cell.y)
    if (intAlpha(value) > 0) chooseColor(intToHex(value))
    return
  }
  if (tool.value === 'fill') {
    fillConnected(frame.value, cell.x, cell.y, colorToInt(color.value))
    return
  }
  // La gomme écrit toujours du transparent ; le fond opaque n'est qu'une
  // couleur de rendu à l'enregistrement.
  const value = tool.value === 'eraser' ? TRANSPARENT : colorToInt(color.value)
  for (const pixel of brushPixels(cell.x, cell.y, size.value)) {
    frame.value.setPixel(pixel.x, pixel.y, value)
  }
}

function resamplePixels(
  source: Uint32Array,
  sourceW: number,
  sourceH: number,
  width: number,
  height: number,
): Uint32Array {
  const out = new Uint32Array(width * height)
  for (let y = 0; y < height; y++) {
    const sy = Math.min(sourceH - 1, Math.floor((y / height) * sourceH))
    for (let x = 0; x < width; x++) {
      const sx = Math.min(sourceW - 1, Math.floor((x / width) * sourceW))
      out[y * width + x] = source[sy * sourceW + sx] ?? TRANSPARENT
    }
  }
  return out
}

function applySelectionResize(width: number, height: number): void {
  const sel = selection.value
  if (!sel) return
  if (sel.pending) {
    const pixels = resamplePixels(sel.sourcePixels, sel.sourceW, sel.sourceH, width, height)
    selection.value = {
      ...sel,
      w: width,
      h: height,
      pixels,
      resizePixels: pixels,
      resizeW: width,
      resizeH: height,
      rotation: 0,
      flipX: false,
      flipY: false,
      dither: null,
      invert: false,
      grayscale: false,
      contrast: 0,
      hue: 0,
    }
  } else {
    const pixels = copyRegion({ x: sel.x, y: sel.y, w: width, h: height })
    selection.value = {
      ...sel,
      w: width,
      h: height,
      pixels,
      sourcePixels: new Uint32Array(pixels),
      sourceW: width,
      sourceH: height,
      resizePixels: new Uint32Array(pixels),
      resizeW: width,
      resizeH: height,
    }
  }
  render()
}

function onResizeStart(event: PointerEvent): void {
  const sel = selection.value
  if (!sel) return
  event.preventDefault()
  event.stopPropagation()
  ensureSelectionPending()
  gesture = 'resize'
  resizeStart = { x: sel.x, y: sel.y }
  const target = event.currentTarget as HTMLElement | null
  target?.setPointerCapture(event.pointerId)
}

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return

  if (tool.value === 'select') {
    const point = pointFromEvent(event)
    if (!point) return
    event.preventDefault()
    cursor.value = clampCell(point)
    if (selection.value && pointInSelection(point)) {
      gesture = 'move'
      moveStart = point
      moveOrigin = { x: selection.value.x, y: selection.value.y }
      moveStarted = false
    } else {
      commitSelection()
      gesture = 'marquee'
      marqueeDragged = false
      marqueeStart = clampCell(point)
      marquee.value = { x: marqueeStart.x, y: marqueeStart.y, w: 1, h: 1 }
    }
    canvasEl.value?.setPointerCapture(event.pointerId)
    render()
    return
  }

  const cell = cellFromEvent(event)
  if (!cell) return
  event.preventDefault()
  drawing = tool.value === 'pen' || tool.value === 'eraser'
  lastCell = cell
  cursor.value = cell
  beginStroke()
  paintCell(cell)
  if (!drawing) {
    commitStroke()
    lastCell = null
  }
  render()
  if (drawing) canvasEl.value?.setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent): void {
  if (gesture === 'resize') {
    const point = pointFromEvent(event)
    const sel = selection.value
    if (!point || !sel || !resizeStart) return
    const width = Math.max(1, Math.min(cellW.value - resizeStart.x, point.x - resizeStart.x + 1))
    const height = Math.max(1, Math.min(cellH.value - resizeStart.y, point.y - resizeStart.y + 1))
    applySelectionResize(width, height)
    return
  }
  if (gesture === 'marquee') {
    const point = pointFromEvent(event)
    if (!point || !marqueeStart) return
    cursor.value = clampCell(point)
    const end = clampCell(point)
    marqueeDragged = marqueeDragged || end.x !== marqueeStart.x || end.y !== marqueeStart.y
    marquee.value = rectBetween(marqueeStart, end)
    render()
    return
  }
  if (gesture === 'move') {
    const point = pointFromEvent(event)
    if (!point || !moveStart || !moveOrigin || !selection.value) return
    cursor.value = clampCell(point)
    const dx = point.x - moveStart.x
    const dy = point.y - moveStart.y
    if (!moveStarted && (dx !== 0 || dy !== 0)) {
      ensureSelectionPending()
      moveStarted = true
    }
    if (moveStarted) {
      const sel = selection.value
      if (!sel) return
      selection.value = { ...sel, x: moveOrigin.x + dx, y: moveOrigin.y + dy }
    }
    render()
    return
  }
  const cell = cellFromEvent(event)
  cursor.value = cell
  if (!drawing || !cell) return
  const start = lastCell ?? cell
  for (const pixel of linePixels(start.x, start.y, cell.x, cell.y)) paintCell(pixel)
  lastCell = cell
  render()
}

function onPointerUp(event: PointerEvent): void {
  if (gesture === 'marquee') {
    const rect = marquee.value
    marquee.value = null
    if (marqueeDragged && rect && rect.w > 0 && rect.h > 0) createSelection(rect)
    gesture = null
    marqueeStart = null
    marqueeDragged = false
    render()
    if (canvasEl.value?.hasPointerCapture(event.pointerId)) {
      canvasEl.value.releasePointerCapture(event.pointerId)
    }
    return
  }
  if (gesture === 'resize') {
    gesture = null
    resizeStart = null
    render()
    const target = event.currentTarget as HTMLElement | null
    if (target?.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId)
    return
  }
  if (gesture === 'move') {
    gesture = null
    moveStart = null
    moveOrigin = null
    moveStarted = false
    render()
    if (canvasEl.value?.hasPointerCapture(event.pointerId)) {
      canvasEl.value.releasePointerCapture(event.pointerId)
    }
    return
  }
  if (!drawing) return
  drawing = false
  lastCell = null
  commitStroke()
  render()
  if (canvasEl.value?.hasPointerCapture(event.pointerId)) {
    canvasEl.value.releasePointerCapture(event.pointerId)
  }
}

function onPointerLeave(): void {
  if (gesture) return
  cursor.value = null
}

function chooseTool(next: Tool): void {
  if (selection.value && next !== 'select') commitSelection()
  if (next !== 'select') {
    marquee.value = null
    gesture = null
  }
  tool.value = next
}

/** Recliquer sur l'outil Sélection termine la sélection et permet d'en refaire une. */
function chooseToolButton(next: Tool): void {
  if (next === 'select' && tool.value === 'select') {
    if (selection.value) commitSelection()
    else if (marquee.value) {
      marquee.value = null
      gesture = null
      render()
    }
    return
  }
  chooseTool(next)
}

/** Dernière couleur réellement cliquée (les choix auto ne l'écrasent pas). */
const lastPickedColor = ref('#000000')

function chooseColor(value: string): void {
  if (value === 'transparent') {
    color.value = value
    return
  }
  // Aucune couleur libre : tout ce qui entre (pipette comprise) est ramené
  // dans la palette de l'éditeur.
  const snapped = quantizeHex(value)
  color.value = snapped
  lastPickedColor.value = snapped
}

/** Le fond opaque des sols reste lui aussi dans la palette. */
function onBackgroundInput(event: Event): void {
  background.value = quantizeHex((event.target as HTMLInputElement).value)
}

/** Change de niveau en recalant la couleur sur la plus proche du niveau. */
function selectLevel(index: number): void {
  if (index === paletteLevel.value) return
  paletteLevel.value = index
  if (color.value === 'transparent') return
  const level = PALETTE_LEVELS[index]
  if (!level) return
  color.value = nearestColor(
    lastPickedColor.value,
    level.cells.map((cell) => cell.hex),
  )
}

function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
}

function onKeydown(event: KeyboardEvent): void {
  if (!isUiActive(uiActive)) return
  if (!rootEl.value || rootEl.value.getClientRects().length === 0) return
  if (event.key === 'Escape') {
    event.preventDefault()
    if (selection.value || marquee.value) {
      cancelSelection()
      return
    }
    cancel()
    return
  }
  if (isTextField(event.target)) return
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
    event.preventDefault()
    commitSelection()
    tool.value = 'select'
    createSelection({ x: 0, y: 0, w: cellW.value, h: cellH.value })
    render()
    return
  }
  if (event.key === 'PageUp' || event.key === 'PageDown') {
    event.preventDefault()
    const delta = event.key === 'PageUp' ? -1 : 1
    const next = Math.min(Math.max(variant.value + delta, 0), variantCount.value - 1)
    if (next !== variant.value) selectVariant(next)
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    if (event.shiftKey) redo()
    else undo()
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
    event.preventDefault()
    redo()
    return
  }
  const key = event.key.toLowerCase()
  if ((event.ctrlKey || event.metaKey) && key === 'c') {
    if (selection.value) {
      event.preventDefault()
      copyFromToolbar()
    }
    return
  }
  if ((event.ctrlKey || event.metaKey) && key === 'x') {
    if (selection.value) {
      event.preventDefault()
      cutFromToolbar()
    }
    return
  }
  if ((event.ctrlKey || event.metaKey) && key === 'v') {
    event.preventDefault()
    void pasteSelection()
    return
  }
  if (event.key === 'Enter') {
    if (selection.value) {
      event.preventDefault()
      commitSelection()
    }
    return
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (selection.value) {
      event.preventDefault()
      deleteSelection()
    }
    return
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    const delta = event.key === 'ArrowLeft' ? -1 : 1
    const next = (animFrame.value + delta + animCount.value) % animCount.value
    selectFrame(next)
    return
  }
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault()
    const current = TOOLS.findIndex((item) => item.id === tool.value)
    const delta = event.key === 'ArrowUp' ? -1 : 1
    const next = (current + delta + TOOLS.length) % TOOLS.length
    const nextTool = TOOLS[next]
    if (nextTool) chooseTool(nextTool.id)
    return
  }
  // Raccourcis outils : B crayon, I pipette, S sélection, E gomme, G remplir.
  if (key === 'b' || key === 'p') chooseTool('pen')
  else if (key === 'e') chooseTool('eraser')
  else if (key === 'g') chooseTool('fill')
  else if (key === 'i') chooseTool('picker')
  else if (key === 's' && !event.ctrlKey && !event.metaKey) chooseTool('select')
  // 1…5 : outils. Ctrl+1…4 : taille du crayon.
  else if (!event.ctrlKey && !event.metaKey && key >= '1' && key <= '5') {
    const nextTool = TOOLS[Number(key) - 1]
    if (nextTool) {
      event.preventDefault()
      chooseTool(nextTool.id)
    }
  } else if ((event.ctrlKey || event.metaKey) && key >= '1' && key <= '4') {
    event.preventDefault()
    size.value = Number(key)
  } else if (key === '[') size.value = Math.max(1, size.value - 1)
  else if (key === ']') size.value = Math.min(4, size.value + 1)
  // Clarté de la palette : - plus foncé, + plus clair.
  else if (key === '-' || key === '_')
    selectLevel(Math.max(0, paletteLevel.value - 1))
  else if (key === '+' || key === '=')
    selectLevel(Math.min(PALETTE_LEVELS.length - 1, paletteLevel.value + 1))
}

function cellAt(index: number): Frame {
  const variant = Math.floor(index / animCount.value)
  const anim = index % animCount.value
  const source = decodeCache.value
  if (!source) return new Frame(cellW.value, cellH.value)
  return extractCell(source, cellW.value, cellH.value, anim, variant)
}

async function load(): Promise<void> {
  localCellWidth.value = null
  localCellHeight.value = null
  cancelAutoSave()
  selection.value = null
  marquee.value = null
  const token = ++loadToken
  loading.value = true
  try {
    decodeCache.value = props.initialPng ? await decodePng(props.initialPng) : null
    if (token !== loadToken) return
    const count = animCount.value * variantCount.value
    const cells: Frame[] = []
    for (let index = 0; index < count; index++) {
      const cell = cellAt(index)
      // La palette est implicite : tout asset ouvert est quantifié avec tramage.
      quantizeFrame(cell, dither.value)
      cells.push(cell)
    }
    sheet.value = cells
    const initialVariant = Math.min(
      Math.max(props.initialVariant ?? 0, 0),
      Math.max(0, variantCount.value - 1),
    )
    variant.value = initialVariant
    variantNames.value = Array.from({ length: variantCount.value }, (_, index) =>
      props.initialVariantNames?.[index] ?? `V${index + 1}`,
    )
    animFrame.value = 0
    frame.value = cells[initialVariant * animCount.value]!
    name.value = props.initialName?.trim() || 'Decoration'
    const inheritedCollision = props.initialCollision
      ? cloneCollision(props.initialCollision)
      : false
    const inheritedBoxes = boxesFromCollision(inheritedCollision)
    collisionMode.value = props.initialVariantCollisions?.length || inheritedBoxes.length > 1
      ? 'advanced'
      : inheritedBoxes.length === 1
        ? 'simple'
        : 'none'
    collisions.value = Array.from({ length: variantCount.value }, (_, index) => {
      const own = props.initialVariantCollisions?.[index]
      return own !== undefined ? cloneCollision(own) : cloneCollision(inheritedCollision)
    })
    tileCenter.value = props.initialTileCenter
      ? { ...props.initialTileCenter }
      : { x: TILE_SIZE / 2, y: TILE_SIZE / 2 }
    resetHistory()
    await nextTick()
    const canvas = canvasEl.value
    if (canvas) {
      canvas.width = cellW.value
      canvas.height = cellH.value
    }
    render()
  } catch {
    if (token !== loadToken) return
    sheet.value = [new Frame(cellW.value, cellH.value)]
    frame.value = sheet.value[0]!
    resetHistory()
    await nextTick()
    const canvas = canvasEl.value
    if (canvas) {
      canvas.width = cellW.value
      canvas.height = cellH.value
    }
    render()
  } finally {
    if (token === loadToken) loading.value = false
  }
}

/** Change de variante sans toucher à la frame d'animation. */
function selectVariant(index: number): void {
  if (index === variant.value) return
  commitSelection()
  variant.value = index
  showCell()
}

/** Change de frame d'animation sans toucher à la variante. */
function selectFrame(index: number): void {
  if (index === animFrame.value) return
  commitSelection()
  animFrame.value = index
  showCell()
}

/** Ajout de variante : duplique la variante courante (sauf autotile). */
const unusedVariantNames = computed(() =>
  (props.availableVariantNames ?? []).filter((name) => !variantNames.value.includes(name)),
)
const canAddVariant = computed(
  () => (props.editableVariants ?? false) && !props.autotile,
)
const addingVariant = ref(false)
const newVariantName = ref('')
const customVariantName = ref('')

function openAddVariant(): void {
  newVariantName.value = unusedVariantNames.value[0] ?? '__custom__'
  customVariantName.value = ''
  addingVariant.value = true
}

function duplicateVariant(name?: string): void {
  if (!canAddVariant.value) return
  const current = variant.value
  const copiedCollision = cloneCollision(collision.value)
  const frames: Frame[] = []
  for (let frame = 0; frame < animCount.value; frame++) {
    const source = sheet.value[current * animCount.value + frame]
    const copy = new Frame(cellW.value, cellH.value)
    if (source) copy.setPixels(source.getPixels())
    frames.push(copy)
  }
  sheet.value = [...sheet.value, ...frames]
  const used = new Set(variantNames.value)
  const custom = customVariantName.value.trim()
  const nextName =
    (name === '__custom__' ? custom : name) ??
    props.availableVariantNames?.find((available) => !used.has(available)) ??
    `variant-${variantNames.value.length + 1}`
  if (!nextName) return
  variantNames.value = [...variantNames.value, nextName]
  collisions.value = [...collisions.value, copiedCollision]
  variantDelta.value += 1
  variant.value = variantCount.value - 1
  addingVariant.value = false
  showCell()
  markDirty()
}

/** Suppression : retire la variante courante (pixels + collision). */
const canRemoveVariant = computed(
  () => (props.editableVariants ?? false) && !props.autotile && variantCount.value > 1,
)

function removeVariant(): void {
  if (!canRemoveVariant.value) return
  cancelSelection()
  const current = variant.value
  const start = current * animCount.value
  sheet.value = [
    ...sheet.value.slice(0, start),
    ...sheet.value.slice(start + animCount.value),
  ]
  variantNames.value = [
    ...variantNames.value.slice(0, current),
    ...variantNames.value.slice(current + 1),
  ]
  collisions.value = [
    ...collisions.value.slice(0, current),
    ...collisions.value.slice(current + 1),
  ]
  variantDelta.value -= 1
  variant.value = Math.min(current, variantCount.value - 1)
  showCell()
  markDirty()
}

function showCell(): void {
  const next = sheet.value[layer.value]
  if (!next) return
  frame.value = next
  resetHistory()
  // Le canvas doit être redimensionné avant le rendu : les variantes d'arbre
  // font 64×64, pas 32×32.
  nextTick(() => {
    const canvas = canvasEl.value
    if (canvas && (canvas.width !== next.width || canvas.height !== next.height)) {
      canvas.width = next.width
      canvas.height = next.height
    }
    render()
  })
}

/** Sérialise l'état courant dans sheet (sans muter ce qui est déjà stocké). */
function currentSheet(): Frame[] {
  return sheet.value.map((cell, index) => (index === layer.value ? frame.value : cell))
}

function sheetToPng(cells: Frame[], background?: string): string {
  const wide = Math.max(1, animCount.value)
  const high = Math.max(1, variantCount.value)
  const canvas = document.createElement('canvas')
  canvas.width = cellW.value * wide
  canvas.height = cellH.value * high
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D indisponible')
  ctx.imageSmoothingEnabled = false
  cells.forEach((cell, index) => {
    ctx.putImageData(
      toImageData(cell, background),
      (index % wide) * cellW.value,
      Math.floor(index / wide) * cellH.value,
    )
  })
  return canvas.toDataURL('image/png')
}

function toImageData(frame: Frame, background?: string): ImageData {
  const data = new ImageData(frame.width, frame.height)
  if (!background) {
    for (let i = 0; i < frame.pixels.length; i++) {
      const value = frame.pixels[i] ?? TRANSPARENT
      data.data[i * 4] = value & 0xff
      data.data[i * 4 + 1] = (value >> 8) & 0xff
      data.data[i * 4 + 2] = (value >> 16) & 0xff
      data.data[i * 4 + 3] = (value >>> 24) & 0xff
    }
    return data
  }
  const bg = colorToInt(background)
  for (let i = 0; i < frame.pixels.length; i++) {
    const value = frame.pixels[i] ?? TRANSPARENT
    const alpha = (value >>> 24) & 0xff
    const mix = (front: number, back: number) => Math.round((front * alpha + back * (255 - alpha)) / 255)
    data.data[i * 4] = mix(value & 0xff, bg & 0xff)
    data.data[i * 4 + 1] = mix((value >> 8) & 0xff, (bg >> 8) & 0xff)
    data.data[i * 4 + 2] = mix((value >> 16) & 0xff, (bg >> 16) & 0xff)
    data.data[i * 4 + 3] = 255
  }
  return data
}

async function changeDither(mode: DitherMode): Promise<void> {
  dither.value = mode
  if (!decodeCache.value) return
  const cells: Frame[] = []
  for (let index = 0; index < animCount.value * variantCount.value; index++) {
    const cell = cellAt(index)
    quantizeFrame(cell, mode)
    cells.push(cell)
  }
  sheet.value = cells
  frame.value = cells[layer.value] ?? cells[0] ?? frame.value
  resetHistory()
  markDirty()
  await nextTick()
  render()
}

function onOrientation(event: Event): void {
  orientation.value =
    (event.target as HTMLSelectElement).value === 'horizontal' ? 'horizontal' : 'vertical'
}

function onTileCenter(axis: 'x' | 'y', event: Event): void {
  const input = event.target as HTMLInputElement
  const value = Number(input.value)
  const max = axis === 'x' ? cellW.value : cellH.value
  if (!Number.isFinite(value)) {
    input.value = String(tileCenter.value[axis])
    return
  }
  tileCenter.value = {
    ...tileCenter.value,
    [axis]: clamp(value, 0, max),
  }
}

function onImageCategory(value: string | undefined): void {
  category.value = value ?? ''
  markDirty()
}

function onImageTags(values: string[]): void {
  tags.value = values.join(', ')
  markDirty()
}

function onImageCustom(value: Record<string, unknown> | undefined): void {
  customData.value = value
  markDirty()
}

function buildSavePayload(nameOverride?: string): BitmapSavePayload {
  const trimmed = (nameOverride ?? name.value).trim().slice(0, 40) || 'Decoration'
  const sanitizedCollisions = opaque.value
    ? []
    : collisions.value.map((entry) => sanitizeCollision(entry))
  if (!opaque.value) collisions.value = sanitizedCollisions
  const emptyCollision = opaque.value || collisionMode.value === 'none'
  const variantCollisions = emptyCollision || collisionMode.value !== 'advanced'
    ? []
    : sanitizedCollisions.map((entry) => cloneCollision(entry))
  const commonCollision = emptyCollision || collisionMode.value !== 'simple'
    ? false
    : cloneCollision(sanitizedCollisions[0] ?? false)
  return {
    png: sheetToPng(currentSheet(), opaque.value ? background.value : undefined),
    collision: commonCollision,
    variantCollisions,
    name: trimmed,
    width: cellW.value,
    height: cellH.value,
    variants: variantCount.value,
    kind: mapUsages.value[0]?.type ?? (props.kind === 'ground' ? 'ground' : 'decor'),
    ...(props.initialLayer ? { layer: props.initialLayer } : {}),
    ...(props.initialRole ? { role: props.initialRole } : {}),
    ...(props.autotile ? { autotile: props.autotile } : {}),
    mapUsages: mapUsages.value.map((usage) => ({ ...usage })),
    orientation: orientation.value,
    tileCenter: {
      x: clamp(tileCenter.value.x, 0, cellW.value),
      y: clamp(tileCenter.value.y, 0, cellH.value),
    },
    tags: [...new Set(
      tags.value
        .split(',')
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean),
    )],
    ...(category.value.trim() ? { category: category.value.trim() } : {}),
    ...(customData.value && Object.keys(customData.value).length
      ? { custom: { ...customData.value } }
      : {}),
    mapUsage: mapUsages.value.length > 0,
    ...(hasMapUsage('ground') && walkSound.value ? { walkSound: walkSound.value } : {}),
    ...(mapUsages.value.length
      ? { walkCost: Math.min(1000, Math.max(1, Math.round(Number(walkCost.value) || 1))) }
      : {}),
    ...(animCount.value > 1 ? { fps: fps.value, loop: loop.value } : {}),
    dither: dither.value,
    shadow: shadowAsset.value.trim()
      ? {
          asset: shadowAsset.value.trim(),
          ...(shadowWidth.value > 0 ? { w: shadowWidth.value } : {}),
          ...(shadowHeight.value > 0 ? { h: shadowHeight.value } : {}),
        }
      : undefined,
    shoreFoam: shoreFoam.value.trim() || undefined,
    variantNames: variantNames.value,
  }
}

async function persistDocument(payload: BitmapSavePayload, forceNew: boolean): Promise<boolean> {
  return saveEditorDocument({
    saveDocument: props.saveDocument,
    payload,
    forceNew,
    label: `image "${props.assetId || payload.name || 'new'}"`,
  })
}

function openSaveAsDialog(): void {
  saveAsNameDraft.value = name.value
  saveAsDialogOpen.value = true
}

async function confirmSaveAs(): Promise<boolean> {
  if (loading.value) return false
  commitSelection()
  const trimmed = saveAsNameDraft.value.trim().slice(0, 40) || name.value.trim() || 'Decoration'
  saveAsDialogOpen.value = false
  await flushAutoSave()
  const saved = await persistDocument(buildSavePayload(trimmed), true)
  if (saved) cancelAutoSave()
  return saved
}

function requestDeleteImage(): void {
  if (!props.assetId) return
  deleteDialogOpen.value = true
}

function confirmDeleteImage(): void {
  deleteDialogOpen.value = false
  emit('deleteImage')
}

useEditorDocumentGuard(
  () => props.tabId,
  {
    flush: () => flushAutoSave(),
    discard: () => cancelAutoSave(),
    getName: () => name.value,
    setName: (value) => {
      name.value = value.slice(0, 40)
      markDirty()
    },
    duplicate: () => openSaveAsDialog(),
    remove: () => requestDeleteImage(),
    canDuplicate: () => props.allowSaveAs && !loading.value,
    canRemove: () => Boolean(props.assetId) && !loading.value,
    getKind: () => 'Image',
    getIcon: () => {
      if (!props.initialPng) return null
      return {
        url: props.initialPng,
        tile: {
          w: cellW.value,
          h: cellH.value,
          anim: animCount.value,
          variants: variantCount.value,
        },
      }
    },
  },
)

async function cancel(): Promise<void> {
  await flushAutoSave()
  emit('close')
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function cloneCollisionBox(box: CollisionBox): CollisionBox {
  return { ...box }
}

/** Ramène une boîte dans la frame ; `null` si elle n'y touche plus. */
function clampCollisionBoxToFrame(box: CollisionBox): CollisionBox | null {
  const left = Math.min(Math.max(box.x, 0), cellW.value)
  const bottom = Math.min(Math.max(box.y, 0), cellH.value)
  const right = Math.min(Math.max(box.x + box.w, 0), cellW.value)
  const top = Math.min(Math.max(box.y + box.h, 0), cellH.value)
  if (right <= left || top <= bottom) return null
  return { x: left, y: bottom, w: right - left, h: top - bottom }
}

/** Correction silencieuse avant sauvegarde : aucune collision hors image. */
function sanitizeCollision(collision: Collision): Collision {
  const boxes = boxesFromCollision(collision)
    .map(clampCollisionBoxToFrame)
    .filter((box): box is CollisionBox => box !== null)
  if (!boxes.length) return false
  return boxes.length === 1 ? boxes[0]! : boxes
}

function cloneCollision(collision: Collision): Collision {
  if (collision === false) return false
  return Array.isArray(collision)
    ? collision.map(cloneCollisionBox)
    : cloneCollisionBox(collision)
}

/** Vrai si l'asset n'a aucune collision. */
const hasCollision = computed(() => boxesFromCollision(collision.value).length > 0)

const RECT_FIELDS = [
  { key: 'x1', label: 'x1', index: 0, title: 'Left edge from the left' },
  { key: 'y1', label: 'y1', index: 1, title: 'Bottom edge from the bottom' },
  { key: 'x2', label: 'x2', index: 2, title: 'Right edge from the left' },
  { key: 'y2', label: 'y2', index: 3, title: 'Top edge from the bottom' },
] as const

function defaultCollision(): CollisionBox {
  return { x: 0, y: 0, w: Math.min(32, cellW.value), h: Math.min(32, cellH.value) }
}

const collisionBoxes = computed<CollisionBox[]>(() =>
  boxesFromCollision(collision.value),
)

function collisionFromBoxes(boxes: CollisionBox[]): Collision {
  if (!boxes.length) return false
  const cloned = boxes.map(cloneCollisionBox)
  return cloned.length === 1 ? cloned[0]! : cloned
}

/** Le calque de collision s'affiche en manipulant ses contrôles ou quand
 * la section Map Decoration est ouverte. */
const wallFocused = ref(false)
const wallHovered = ref(false)
/** Accordéon « Map placement » : les calques ne s'affichent que ouverts. */
const mapPlacementOpen = ref(false)
const wallPreview = computed(
  () =>
    (props.showMapPlacement && mapPlacementOpen.value) ||
    wallFocused.value ||
    wallHovered.value ||
    (openSection.value === 'map:decor' && props.showCollision && !opaque.value),
)

function onMapPlacementToggle(event: Event): void {
  mapPlacementOpen.value = (event.currentTarget as HTMLDetailsElement).open
}

watch(
  () => props.showMapPlacement,
  () => {
    mapPlacementOpen.value = false
  },
)

/** Guides horizontale et verticale du centre de tuile. */
const tileCenterGuidesVisible = computed(() => {
  if (props.showMapPlacement) return mapPlacementOpen.value
  return openSection.value === 'map:ground' || openSection.value === 'map:decor'
})

const tileCenterHorizontalGuide = computed(() => {
  if (!tileCenterGuidesVisible.value) return null
  const y = Math.min(cellH.value, Math.max(0, tileCenter.value.y))
  return { bottom: `${(y / Math.max(1, cellH.value)) * 100}%` }
})

const tileCenterVerticalGuide = computed(() => {
  if (!tileCenterGuidesVisible.value) return null
  const x = Math.min(cellW.value, Math.max(0, tileCenter.value.x))
  return { left: `${(x / Math.max(1, cellW.value)) * 100}%` }
})

const wallBoxes = computed(() =>
  collisionBoxes.value.map((box) => {
    // Repère bas-gauche/y vers le haut → coordonnées CSS depuis le haut.
    const top = cellH.value - box.y - box.h
    return {
      left: `${(box.x / cellW.value) * 100}%`,
      top: `${(top / cellH.value) * 100}%`,
      width: `${(box.w / cellW.value) * 100}%`,
      height: `${(box.h / cellH.value) * 100}%`,
    }
  }),
)

function setCollision(next: Collision): void {
  collision.value = next
}

function firstAvailableCollisionBox(): CollisionBox | null {
  const current = collisionBoxes.value[0]
  if (current) return cloneCollisionBox(current)
  for (const entry of collisions.value) {
    const box = boxesFromCollision(entry)[0]
    if (box) return cloneCollisionBox(box)
  }
  return null
}

/** Change le mode de collision sans conserver de mode séparé dans les données. */
function setCollisionMode(mode: CollisionMode): void {
  if (mode === collisionMode.value) return
  if (mode === 'none') {
    collisionMode.value = 'none'
    collisions.value = collisions.value.map(() => false)
    return
  }
  if (mode === 'simple') {
    const box = firstAvailableCollisionBox() ?? defaultCollision()
    collisions.value = Array.from({ length: variantCount.value }, () =>
      cloneCollisionBox(box),
    )
    collisionMode.value = 'simple'
    return
  }
  const seed = collisionMode.value === 'simple' ? cloneCollision(collision.value) : false
  collisions.value = Array.from({ length: variantCount.value }, () => cloneCollision(seed))
  collisionMode.value = 'advanced'
}

/** Utilisé par le panneau de placement des personnages, sans variantes. */
function toggleCollision(): void {
  setCollisionMode(collisionMode.value === 'none' ? 'simple' : 'none')
}

function addCollisionBox(): void {
  if (collisionMode.value !== 'advanced') return
  setCollision(collisionFromBoxes([...collisionBoxes.value, defaultCollision()]))
}

function removeCollisionBox(boxIndex: number): void {
  if (collisionMode.value !== 'advanced') return
  setCollision(
    collisionFromBoxes(collisionBoxes.value.filter((_, index) => index !== boxIndex)),
  )
}

function changeCollision(boxIndex: number, fieldIndex: number, event: Event): void {
  const input = event.target as HTMLInputElement
  const value = Math.round(Number(input.value))
  const boxes = collisionBoxes.value.map(cloneCollisionBox)
  const current = boxes[boxIndex]
  if (!current || !Number.isFinite(value)) {
    input.value = current
      ? String([current.x, current.y, current.x + current.w, current.y + current.h][fieldIndex])
      : '0'
    return
  }
  const corners = [current.x, current.y, current.x + current.w, current.y + current.h]
  const max = fieldIndex === 0 || fieldIndex === 2 ? cellW.value : cellH.value
  corners[fieldIndex] = clamp(value, 0, max)
  const x1 = Math.min(corners[0]!, corners[2]!)
  const x2 = Math.max(corners[0]!, corners[2]!)
  const y1 = Math.min(corners[1]!, corners[3]!)
  const y2 = Math.max(corners[1]!, corners[3]!)
  current.x = x1
  current.y = y1
  current.w = x2 - x1
  current.h = y2 - y1
  setCollision(collisionFromBoxes(boxes))
}

let previewTimer: ReturnType<typeof setInterval> | undefined

const paletteWidth = ref(240)
const MIN_PALETTE_WIDTH = 120
const MAX_PALETTE_WIDTH = 240
let paletteResize: { startX: number; startWidth: number; maxWidth: number } | null = null

function startPaletteResize(event: PointerEvent): void {
  if (event.button !== 0) return
  const body = (event.currentTarget as HTMLElement).parentElement
  const maxWidth = body
    ? Math.max(MIN_PALETTE_WIDTH, Math.min(MAX_PALETTE_WIDTH, body.clientWidth - 320))
    : MAX_PALETTE_WIDTH
  paletteResize = {
    startX: event.clientX,
    startWidth: paletteWidth.value,
    maxWidth,
  }
  event.preventDefault()
  window.addEventListener('pointermove', onPaletteResizeMove)
  window.addEventListener('pointerup', stopPaletteResize)
  window.addEventListener('pointercancel', stopPaletteResize)
}

function onPaletteResizeMove(event: PointerEvent): void {
  if (!paletteResize) return
  const next = paletteResize.startWidth + (event.clientX - paletteResize.startX)
  paletteWidth.value = Math.round(
    Math.min(paletteResize.maxWidth, Math.max(MIN_PALETTE_WIDTH, next)),
  )
}

function stopPaletteResize(): void {
  if (!paletteResize) return
  paletteResize = null
  window.removeEventListener('pointermove', onPaletteResizeMove)
  window.removeEventListener('pointerup', stopPaletteResize)
  window.removeEventListener('pointercancel', stopPaletteResize)
}

function stepPaletteWidth(delta: number): void {
  paletteWidth.value = Math.min(
    MAX_PALETTE_WIDTH,
    Math.max(MIN_PALETTE_WIDTH, paletteWidth.value + delta),
  )
}

const assetBodyStyle = computed(() => ({
  '--asset-left-width': `${paletteWidth.value}px`,
  '--asset-splitter-width': showPalette.value && !selection.value ? '6px' : '0px',
}))

watch(
  () => [
    name.value,
    orientation.value,
    tileCenter.value,
    tags.value,
    category.value,
    customData.value,
    mapUsages.value,
    walkSound.value,
    walkCost.value,
    fps.value,
    loop.value,
    dither.value,
    shadowAsset.value,
    shadowWidth.value,
    shadowHeight.value,
    shoreFoam.value,
    variantNames.value,
    collisions.value,
    collisionMode.value,
    localCols.value,
    localRows.value,
    localCellWidth.value,
    localCellHeight.value,
  ],
  () => {
    if (!loading.value) markDirty()
  },
  { deep: true },
)

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  previewTimer = setInterval(() => {
    if (!isUiActive(uiActive) || animCount.value <= 1) return
    previewFrame.value = (previewFrame.value + 1) % animCount.value
    renderThumbnails()
  }, 1000 / 6)
  await load()
})

onBeforeUnmount(() => {
  loadToken++
  stopPaletteResize()
  if (previewTimer) clearInterval(previewTimer)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div
    ref="rootEl"
    class="asset-editor"
    :class="{ 'asset-editor--embedded': embedded }"
    :role="embedded ? undefined : 'dialog'"
    :aria-modal="embedded ? undefined : 'true'"
    :aria-label="title"
    >
    <EditorToolbar :tools-keep-key="tool">
      <template #end>
        <div class="history-row" role="group" aria-label="History">
          <button
            type="button"
            class="history-button"
            :disabled="!canUndo"
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            @click="undo"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M5.5 3 2 6.5 5.5 10" />
              <path d="M2 6.5h7a4 4 0 0 1 0 8H6" />
            </svg>
          </button>
          <button
            type="button"
            class="history-button"
            :disabled="!canRedo"
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            @click="redo"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M10.5 3 14 6.5 10.5 10" />
              <path d="M14 6.5H7a4 4 0 0 0 0 8h3" />
            </svg>
          </button>
        </div>
        <button
          v-if="!embedded"
          type="button"
          class="asset-close"
          title="Close"
          aria-label="Close"
          @click="cancel"
        >
          ×
        </button>
      </template>
      <template #tools>
        <button
          v-for="item in TOOLS"
          :key="item.id"
          type="button"
          class="ui-bar-button ui-bar-button--labeled tool-button"
          :class="{ 'tool-button--active': tool === item.id }"
          :title="`${item.label} (${item.hint})`"
          :aria-label="item.label"
          @click="chooseToolButton(item.id)"
        >
          <span
            class="tool-icon"
            :style="{ maskImage: `url(${item.icon})`, WebkitMaskImage: `url(${item.icon})` }"
            aria-hidden="true"
          />
          <span class="tool-label ui-bar-label">{{ item.label }}</span>
        </button>
      <div v-if="showBrushSize" class="asset-bar-size">
        <div class="size-picker">
          <button
            v-for="value in [1, 2, 3, 4]"
            :key="value"
            type="button"
            class="size-button"
            :class="{ 'size-button--active': size === value }"
            :title="`Size ${value} (Ctrl+${value}, [ and ])`"
            @click="size = value"
          >
            <span
              class="size-dot"
              :style="{ width: `${4 + value * 2}px`, height: `${4 + value * 2}px` }"
            />
          </button>
        </div>
      </div>
      <button
        v-if="canResize"
        type="button"
        class="ui-bar-button ui-bar-button--labeled asset-bar-action"
        title="Resize image"
        @click="openResizeDialog"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6" />
        </svg>
        <span class="ui-bar-label">Resize</span>
      </button>
      </template>
    </EditorToolbar>

    <div class="asset-body" :style="assetBodyStyle">
      <div
        v-if="showPalette && !selection"
        class="asset-splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize palette"
        :aria-valuemin="MIN_PALETTE_WIDTH"
        :aria-valuemax="MAX_PALETTE_WIDTH"
        :aria-valuenow="Math.round(paletteWidth)"
        tabindex="0"
        @pointerdown="startPaletteResize"
        @keydown.left.prevent="stepPaletteWidth(-8)"
        @keydown.right.prevent="stepPaletteWidth(8)"
      />

      <main class="asset-stage-wrap">
        <div v-if="variantCount > 1 && (blob47 || fence16)" class="layer-strip">
          <span class="layer-title">Neighbors</span>
          <div class="blob-grid" role="group" aria-label="Variant neighbors">
            <template v-for="(neighbor, index) in activeNeighbors" :key="`n-${index}`">
              <span v-if="!neighbor" class="blob-center" aria-hidden="true">
                {{ index === 4 ? '·' : '' }}
              </span>
              <button
                v-else
                type="button"
                role="checkbox"
                class="blob-check"
                :class="{
                  'blob-check--on': neighborChecked(neighbor),
                  'blob-check--off': !neighborEnabled(neighbor),
                }"
                :aria-checked="neighborChecked(neighbor)"
                :disabled="!neighborEnabled(neighbor)"
                :title="`Neighbor ${neighbor.label}`"
                @click="toggleNeighbor(neighbor)"
              >
                {{ neighbor.label }}
              </button>
            </template>
          </div>
          <span class="layer-hint">V{{ variant + 1 }}</span>
        </div>
        <div v-else-if="variantCount > 1 || canAddVariant" class="layer-strip">
          <span class="layer-title">Variants</span>
          <button
            v-for="item in variants"
            :key="`v-${item.index}`"
            type="button"
            class="layer-button"
            :class="{ 'layer-button--active': item.index === variant }"
            :title="`Variant ${item.index + 1}`"
            @click="selectVariant(item.index)"
          >
            <canvas
              :ref="(element) => setVariantCanvas(item.index, element as Element | null)"
              class="layer-button-thumb"
            />
            <span>{{ variantLabel(item.index) }}</span>
          </button>
          <button
            v-if="canRemoveVariant"
            type="button"
            class="layer-button layer-button--remove"
            title="Delete current variant"
            aria-label="Delete variant"
            @click="removeVariant"
          >
            −
          </button>
          <button
            v-if="canAddVariant"
            type="button"
            class="layer-button layer-button--add"
            title="Duplicate current variant"
            aria-label="Add variant"
            @click="openAddVariant"
          >
            +
          </button>
          <span v-if="variantHint" class="layer-hint">{{ variantHint }}</span>
        </div>
        <div v-if="animCount > 1" class="layer-strip">
          <span class="layer-title">Frames</span>
          <div v-for="item in frames" :key="`f-${item.index}`" class="frame-item">
            <button
              type="button"
              class="layer-button"
              :class="{ 'layer-button--active': item.index === animFrame }"
              :title="`Frame ${item.index + 1}`"
              @click="selectFrame(item.index)"
            >
              <canvas
                :ref="(element) => setFrameCanvas(item.index, element as Element | null)"
                class="layer-button-thumb"
              />
              <span>{{ item.label }}</span>
            </button>
            <button
              v-if="item.index !== animFrame || selection?.pending"
              type="button"
              class="frame-eye"
              title="View this frame (hold)"
              aria-label="View this frame"
              @pointerdown.prevent="pressOnionFrame(item.index)"
              @pointerup="releaseOnion"
              @pointerleave="releaseOnion"
              @pointercancel="releaseOnion"
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M1.5 8s2.2-4 6.5-4 6.5 4 6.5 4-2.2 4-6.5 4S1.5 8 1.5 8Z" />
                <circle cx="8" cy="8" r="2" />
              </svg>
            </button>
          </div>
        </div>
        <svg class="vision-filters" aria-hidden="true">
          <defs>
            <filter id="vision-protan">
              <feColorMatrix
                type="matrix"
                values="0.152286 1.052583 -0.204868 0 0
                        0.114503 0.786281 0.099216 0 0
                        -0.003882 -0.048116 1.051998 0 0
                        0 0 0 1 0"
              />
            </filter>
            <filter id="vision-deutan">
              <feColorMatrix
                type="matrix"
                values="0.367322 0.860646 -0.227968 0 0
                        0.280085 0.672501 0.047413 0 0
                        -0.011820 0.042940 0.968881 0 0
                        0 0 0 1 0"
              />
            </filter>
            <filter id="vision-tritan">
              <feColorMatrix
                type="matrix"
                values="1.255528 -0.076749 -0.178779 0 0
                        -0.078411 0.930809 0.147602 0 0
                        0.004733 0.691367 0.303900 0 0
                        0 0 0 1 0"
              />
            </filter>
          </defs>
        </svg>
        <div
          class="asset-stage"
          :class="{ 'asset-stage--opaque': opaque }"
          :style="{ ...stageStyle, '--asset-bg': background, filter: visionFilter }"
        >
          <div class="checkerboard" />
          <canvas
            ref="canvasEl"
            class="pixel-canvas"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
            @pointerleave="onPointerLeave"
            @contextmenu.prevent
          />
          <div v-if="showGrid" class="pixel-grid" />
          <canvas ref="selectionCanvas" class="selection-canvas" aria-hidden="true" />
          <div
            v-if="selectionOutline && onionFrame === null"
            class="selection-outline"
            :style="selectionOutline"
            aria-hidden="true"
          />
          <div
            v-if="selectionHandleStyle && onionFrame === null"
            class="selection-resize-handle"
            :style="selectionHandleStyle"
            title="Resize selection"
            @pointerdown="onResizeStart"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
          />
          <template v-if="wallPreview">
            <div
              v-for="(box, index) in wallBoxes"
              :key="`wall-${index}`"
              class="wall-box"
              :style="box"
            />
          </template>
          <div
            v-if="tileCenterHorizontalGuide"
            class="tile-center-guide tile-center-guide--horizontal"
            :style="tileCenterHorizontalGuide"
            aria-hidden="true"
          />
          <div
            v-if="tileCenterVerticalGuide"
            class="tile-center-guide tile-center-guide--vertical"
            :style="tileCenterVerticalGuide"
            aria-hidden="true"
          />
        </div>

        <div class="stage-footer">
          <label class="pixel-size-control">
            Pixel size
            <select v-model.number="pixelSize">
              <option :value="0">Auto</option>
              <option :value="4">4 px</option>
              <option :value="8">8 px</option>
              <option :value="12">12 px</option>
              <option :value="16">16 px</option>
            </select>
          </label>
          <button type="button" class="grid-toggle" @click="showGrid = !showGrid">
            {{ showGrid ? 'Grid ✓' : 'Grid' }}
          </button>
        </div>

        <details
          v-if="showMapPlacement"
          class="map-placement-panel"
          :open="mapPlacementOpen"
          @toggle="onMapPlacementToggle"
          @focusin="wallFocused = true"
          @focusout="wallFocused = false"
          @mouseenter="wallHovered = true"
          @mouseleave="wallHovered = false"
        >
          <summary>Map placement</summary>
          <div class="map-placement-body">
            <label class="wall-full">
              <input type="checkbox" :checked="hasCollision" @change="toggleCollision" />
              Exclusion zone
            </label>
            <div
              v-for="(box, boxIndex) in collisionBoxes"
              :key="boxIndex"
              class="wall-rect-row"
            >
              <span class="wall-rect-label">
                {{ collisionBoxes.length > 1 ? `Exclusion ${boxIndex + 1}` : 'Exclusion zone' }}
              </span>
              <div class="wall-rect-fields">
                <label
                  v-for="field in RECT_FIELDS"
                  :key="field.key"
                  class="wall-num"
                  :title="field.title"
                >
                  <span>{{ field.label }}</span>
                  <input
                    type="number"
                    min="0"
                    :max="field.index === 0 || field.index === 2 ? cellW : cellH"
                    :value="[box.x, box.y, box.x + box.w, box.y + box.h][field.index]"
                    @input="changeCollision(boxIndex, field.index, $event)"
                  />
                </label>
              </div>
              <button
                v-if="showCollision"
                type="button"
                class="wall-remove"
                title="Remove this box"
                @click="removeCollisionBox(boxIndex)"
              >
                ×
              </button>
            </div>
            <div v-if="showCollision && hasCollision" class="wall-actions">
              <button type="button" class="wall-add" @click="addCollisionBox">
                + Add box
              </button>
            </div>
            <div class="meta-field meta-field--pair">
              <label>
                Tile center X
                <input
                  type="number"
                  min="0"
                  :max="cellW"
                  step="0.5"
                  :value="tileCenter.x"
                  @input="onTileCenter('x', $event)"
                />
              </label>
              <label>
                Tile center Y
                <input
                  type="number"
                  min="0"
                  :max="cellH"
                  step="0.5"
                  :value="tileCenter.y"
                  @input="onTileCenter('y', $event)"
                />
              </label>
            </div>
          </div>
        </details>

        <div v-if="showMetadata" class="meta-panel meta-panel--custom-data">
          <CustomDataEditor
            :model-value="customData ?? null"
            :definitions="imageCustomVars"
            :context="{ name, kind, layer: initialLayer, role: initialRole, orientation }"
            :category="category"
            :tags="imageTagList"
            @update:model-value="onImageCustom"
            @update:category="onImageCategory"
            @update:tags="onImageTags"
          />
        </div>

        <div v-if="showMetadata" class="meta-panel">
          <div class="meta-panel-head">
            <span class="meta-panel-title">Usages</span>
            <AddMenu :items="usageAddItems" @select="onUsageAddSelect" />
          </div>

          <details
            class="meta-section"
            :open="openSection === 'bitmap'"
            @toggle="onUsageToggle('bitmap', $event)"
          >
            <summary>
              <span class="meta-section-icon">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12v10H2zM2 10l3-3 3 3 2-2 4 4M10 6h.01" /></svg>
              </span>
              <span class="meta-section-labels">
                <span class="meta-section-tag">BITMAP</span>
                <span class="meta-section-title">Rendering and animation</span>
              </span>
            </summary>
            <div class="meta-section-body">
              <label class="meta-field">
                Rendering
                <select :value="dither" @change="changeDither(($event.target as HTMLSelectElement).value as DitherMode)">
                  <option value="bayer2">Bayer 2×2</option>
                  <option value="bayer3">Bayer 3×3</option>
                  <option value="bayer4">Bayer 4×4</option>
                  <option value="nearest">Nearest color</option>
                  <option value="truecolor">True color</option>
                </select>
              </label>
              <template v-if="animCount > 1">
                <label class="meta-field">
                  FPS
                  <input v-model.number="fps" type="number" min="1" max="30" />
                </label>
                <label class="meta-check">
                  <input v-model="loop" type="checkbox" />
                  Loop
                </label>
              </template>
              <div class="vision-row">
                <button
                  v-for="mode in VISION_MODES"
                  :key="mode.id"
                  type="button"
                  class="vision-button"
                  :class="{ 'vision-button--active': vision === mode.id }"
                  :title="mode.title"
                  @pointerdown.prevent="pressVision(mode.id)"
                  @pointerup="releaseVision"
                  @pointerleave="releaseVision"
                  @pointercancel="releaseVision"
                >
                  {{ mode.label }}
                </button>
              </div>
            </div>
          </details>

          <details
            v-for="(usage, usageIndex) in mapUsages"
            :key="usage.type"
            class="meta-section"
            :open="openSection === ('map:' + usage.type)"
            @toggle="onUsageToggle(('map:' + usage.type) as UsageSection, $event)"
          >
            <summary>
              <span class="meta-section-icon">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 5h12v8H2zM2 8h12M6 5v3M10 8v5M6 11v2" /></svg>
              </span>
              <span class="meta-section-labels">
                <span class="meta-section-tag">MAP</span>
                <span class="meta-section-title">{{ usage.type === 'ground' ? 'Map Floor' : 'Map Decoration' }}</span>
              </span>
              <span class="meta-section-actions">
                <button
                  type="button"
                  class="usage-remove"
                  title="Remove map usage"
                  aria-label="Remove map usage"
                  @click.stop.prevent="removeMapUsage(usageIndex)"
                >
                  ×
                </button>
              </span>
            </summary>
            <div class="meta-section-body">
              <template v-if="usage.type === 'ground'">
                <label class="meta-field">
                  Footstep sound
                  <select v-model="walkSound">
                    <option value="">None</option>
                    <option value="dirt">Dirt</option>
                    <option value="stone">Stone</option>
                    <option value="water">Water</option>
                    <option value="snow">Snow</option>
                    <option value="wood">Wood</option>
                  </select>
                </label>
              </template>
              <template v-else>
                <label class="meta-field">
                  Orientation
                  <select :value="orientation" @change="onOrientation">
                    <option value="horizontal">Horizontal</option>
                    <option value="vertical">Vertical</option>
                  </select>
                </label>
                <label class="meta-field">
                  Shadow (asset)
                  <input v-model="shadowAsset" type="text" placeholder="shadow-soft" />
                </label>
                <div v-if="shadowAsset.trim()" class="meta-field meta-field--pair">
                  <label>
                    Width
                    <input v-model.number="shadowWidth" type="number" min="0" />
                  </label>
                  <label>
                    Height
                    <input v-model.number="shadowHeight" type="number" min="0" />
                  </label>
                </div>
                <label class="meta-field">
                  Shore foam (asset)
                  <input v-model="shoreFoam" type="text" placeholder="foam-soft" />
                </label>
              </template>
              <label class="meta-field">
                Path cost
                <input v-model.number="walkCost" type="number" min="1" max="1000" step="1" />
              </label>
              <div class="meta-field meta-field--pair">
                <label>
                  Tile center X
                  <input
                    type="number"
                    min="0"
                    :max="cellW"
                    step="0.5"
                    :value="tileCenter.x"
                    @input="onTileCenter('x', $event)"
                  />
                </label>
                <label>
                  Tile center Y
                  <input
                    type="number"
                    min="0"
                    :max="cellH"
                    step="0.5"
                    :value="tileCenter.y"
                    @input="onTileCenter('y', $event)"
                  />
                </label>
              </div>
              <div
                v-if="showCollision && !opaque"
                class="wall-panel"
                role="group"
                aria-label="Collision"
                @focusin="wallFocused = true"
                @focusout="wallFocused = false"
                @mouseenter="wallHovered = true"
                @mouseleave="wallHovered = false"
              >
                <span class="wall-full">
                  Ground collision
                  <span
                    v-if="collisionMode === 'advanced' && variantCount > 1"
                    class="collision-variant"
                  >
                    V{{ variant + 1 }}
                  </span>
                </span>
                <div class="collision-modes" role="radiogroup" aria-label="Ground collision">
                  <button
                    type="button"
                    role="radio"
                    :aria-checked="collisionMode === 'none'"
                    :class="{ active: collisionMode === 'none' }"
                    @click="setCollisionMode('none')"
                  >
                    None
                  </button>
                  <button
                    type="button"
                    role="radio"
                    :aria-checked="collisionMode === 'simple'"
                    :class="{ active: collisionMode === 'simple' }"
                    @click="setCollisionMode('simple')"
                  >
                    Simple
                  </button>
                  <button
                    type="button"
                    role="radio"
                    :aria-checked="collisionMode === 'advanced'"
                    :class="{ active: collisionMode === 'advanced' }"
                    @click="setCollisionMode('advanced')"
                  >
                    Advanced
                  </button>
                </div>
                <template v-if="collisionMode !== 'none'">
                  <div
                    v-for="(box, boxIndex) in collisionBoxes"
                    :key="boxIndex"
                    class="wall-rect-row"
                  >
                    <span class="wall-rect-label">
                      {{ collisionMode === 'advanced' && collisionBoxes.length > 1
                        ? `Box ${boxIndex + 1}`
                        : 'Exclusion zone' }}
                    </span>
                    <div class="wall-rect-fields">
                      <label
                        v-for="field in RECT_FIELDS"
                        :key="field.key"
                        class="wall-num"
                        :title="field.title"
                      >
                        <span>{{ field.label }}</span>
                        <input
                          type="number"
                          min="0"
                          :max="field.index === 0 || field.index === 2 ? cellW : cellH"
                          :value="[box.x, box.y, box.x + box.w, box.y + box.h][field.index]"
                          @input="changeCollision(boxIndex, field.index, $event)"
                        />
                      </label>
                    </div>
                    <button
                      v-if="collisionMode === 'advanced'"
                      type="button"
                      class="wall-remove"
                      title="Remove this box"
                      @click="removeCollisionBox(boxIndex)"
                    >
                      ×
                    </button>
                  </div>
                  <div v-if="collisionMode === 'advanced'" class="wall-actions">
                    <button type="button" class="wall-add" @click="addCollisionBox">
                      + Add box
                    </button>
                  </div>
                </template>
              </div>
            </div>
          </details>

          <details
            v-for="item in usedByItems"
            :key="item.id"
            class="meta-section usage-section"
            :open="openSection === ('item:' + item.id)"
            @toggle="onUsageToggle(('item:' + item.id) as UsageSection, $event)"
          >
            <summary>
              <button
                v-if="initialPng"
                type="button"
                class="item-variant-button"
                :title="variantCount > 1 ? 'Click to change the icon variant' : 'Item icon'"
                @click.stop.prevent="cycleItemVariant(item)"
              >
                <TileThumb
                  :url="initialPng"
                  :w="cellW"
                  :h="cellH"
                  :anim="animCount"
                  :variants="variantCount"
                  :variant="itemVariant(item)"
                  :size="32"
                />
              </button>
              <span v-else class="meta-section-icon">
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 8h6l-1 6H6L5 8zM6 8V6a2 2 0 014 0v2" /></svg>
              </span>
              <span class="meta-section-labels">
                <span class="meta-section-tag">{{ item.category ?? 'material' }}</span>
                <span class="usage-summary-title">{{ item.name || item.id }}</span>
              </span>
              <span class="meta-section-actions">
                <button
                  type="button"
                  class="usage-remove"
                  title="Delete this item"
                  aria-label="Delete this item"
                  @click.stop.prevent="deleteItemTarget = item"
                >
                  ×
                </button>
              </span>
            </summary>
            <div class="meta-section-body usage-item-body">
              <ItemFields
                :item="item"
                :custom-vars="itemCustomVars"
                :item-options="itemRefOptions"
                :character-options="itemCharacterOptions"
                @change="(key, value) => onBitmapItemField(item, key, value)"
              />
            </div>
          </details>
          <p v-if="!usedByItems.length" class="usage-empty">Not used by an inventory item.</p>
        </div>
      </main>

        <div v-if="selection || hasClipboard" class="selection-actions">
          <template v-if="!selection">
            <button type="button" @click="pasteSelection">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <rect x="3" y="3" width="10" height="11" rx="1" />
                <path d="M6 3V2h4v1M5 6h6M5 9h6M5 12h4" />
              </svg>
              Paste
            </button>
          </template>
          <template v-else-if="!selection.pending">
            <button type="button" @click="cutFromToolbar">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="4" cy="4" r="2" />
                <circle cx="4" cy="12" r="2" />
                <path d="M5.5 5.3 13 12M5.5 10.7 13 4" />
              </svg>
              Cut
            </button>
            <button type="button" @click="copyFromToolbar">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <rect x="5" y="2" width="8" height="9" rx="1" />
                <rect x="3" y="5" width="8" height="9" rx="1" />
              </svg>
              Copy
            </button>
            <button type="button" @click="duplicateSelection">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <rect x="2" y="2" width="7" height="8" rx="1" />
                <rect x="7" y="6" width="7" height="8" rx="1" />
              </svg>
              Duplicate
            </button>
          </template>
          <template v-else>
            <button type="button" @click="rotateSelection(90)">↻ 90</button>
            <button type="button" @click="rotateSelection(180)">↻ 180</button>
            <button type="button" @click="rotateSelection(270)">↺ 90</button>
            <button type="button" @click="flipSelection('x')">Flip X</button>
            <button type="button" @click="flipSelection('y')">Flip Y</button>
            <select
              class="selection-dither"
              :value="selection.dither ?? ''"
              aria-label="Selection dithering"
              @change="ditherSelection((($event.target as HTMLSelectElement).value || null) as SelectionDither)"
            >
              <option value="">No dithering</option>
              <option value="bayer2">Bayer 2×2</option>
              <option value="bayer3">Bayer 3×3</option>
              <option value="bayer4">Bayer 4×4</option>
              <option value="nearest">Nearest color</option>
              <option value="floyd">Floyd-Steinberg</option>
            </select>
            <button type="button" @click="openAdjustments">Adjust…</button>
            <button type="button" @click="commitSelection">Paste</button>
          </template>
        </div>
      <aside
        v-if="showPalette && !selection"
        class="asset-palette"
      >
        <span class="tool-caption">Color</span>
        <PaletteColorPanel
          :model-value="color"
          :level="paletteLevel"
          allow-transparent
          @update:model-value="chooseColor"
          @update:level="selectLevel"
        />
        <label v-if="opaque" class="color-input">
          <span>Background color</span>
          <input
            :value="background"
            type="color"
            title="The chosen color is snapped to the palette"
            @input="onBackgroundInput"
          />
        </label>

      </aside>
    </div>

    <div v-if="adjustOpen" class="adjust-popup" role="dialog" aria-label="Adjust selection">
        <strong>Adjust selection</strong>
        <label class="adjust-check">
          <input v-model="adjustInvert" type="checkbox" @change="applyAdjustments" />
          Invert
        </label>
        <label class="adjust-check">
          <input v-model="adjustGrayscale" type="checkbox" @change="applyAdjustments" />
          Grayscale
        </label>
        <label>
          Contrast: {{ adjustContrast }}
          <input v-model.number="adjustContrast" type="range" min="-100" max="100" @input="applyAdjustments" />
        </label>
        <label>
          Hue: {{ adjustHue }}°
          <input v-model.number="adjustHue" type="range" min="-180" max="180" @input="applyAdjustments" />
        </label>
        <div class="variant-dialog-actions">
          <button type="button" @click="adjustOpen = false">Close</button>
        </div>
    </div>

    <div v-if="addingVariant" class="variant-dialog-backdrop" @click.self="addingVariant = false">
      <section class="variant-dialog" role="dialog" aria-modal="true" aria-label="Add variant">
        <strong>Add variant</strong>
        <label>
          Name
          <select v-model="newVariantName">
            <option v-for="name in unusedVariantNames" :key="name" :value="name">
              {{ name }}
            </option>
            <option value="__custom__">Custom…</option>
          </select>
        </label>
        <label v-if="newVariantName === '__custom__'">
          Custom name
          <input v-model="customVariantName" type="text" placeholder="custom-name" />
        </label>
        <div class="variant-dialog-actions">
          <button type="button" @click="addingVariant = false">Cancel</button>
          <button type="button" @click="duplicateVariant(newVariantName)">Add</button>
        </div>
      </section>
    </div>

    <div v-if="resizeDialogOpen" class="variant-dialog-backdrop" @click.self="resizeDialogOpen = false">
      <section class="variant-dialog" role="dialog" aria-modal="true" aria-label="Resize image">
        <strong>Resize image</strong>
        <label>
          Width
          <input v-model="resizeWidthDraft" type="number" min="1" step="1" />
        </label>
        <label>
          Height
          <input v-model="resizeHeightDraft" type="number" min="1" step="1" />
        </label>
        <div class="variant-dialog-actions">
          <button type="button" @click="resizeDialogOpen = false">Cancel</button>
          <button type="button" :disabled="resizeDraftInvalid" @click="applyResize">
            Resize
          </button>
        </div>
      </section>
    </div>

  </div>

  <ConfirmDialog
    :open="Boolean(deleteItemTarget)"
    title="Supprimer l'objet ?"
    :message="deleteItemTarget ? `L'objet « ${deleteItemTarget.name || deleteItemTarget.id} » sera supprimé définitivement.` : ''"
    confirm-label="Supprimer"
    cancel-label="Annuler"
    danger
    @confirm="confirmDeleteItem"
    @cancel="deleteItemTarget = null"
  />

  <EditorSaveAsDialog
    :open="saveAsDialogOpen"
    v-model="saveAsNameDraft"
    title="Duplicate image"
    @cancel="saveAsDialogOpen = false"
    @confirm="confirmSaveAs"
  />

  <ConfirmDialog
    :open="deleteDialogOpen"
    title="Delete image"
    :message="`Delete « ${name || assetId} » from the Images library?`"
    confirm-label="Delete"
    cancel-label="Cancel"
    danger
    @confirm="confirmDeleteImage"
    @cancel="deleteDialogOpen = false"
  />
</template>

<style scoped>
.asset-editor {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  flex-direction: column;
  container-type: inline-size;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.asset-bar-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.asset-bar-button {
  padding: 7px 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-weight: 600; font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.asset-bar-button:hover {
  border-color: var(--ed-text-muted);
  background: var(--ed-button-bg);
}

.asset-bar-action {
  min-width: 44px;
  padding: 0 8px;
}

.asset-bar-action:disabled {
  cursor: wait;
}

.asset-more-button {
  min-width: 44px;
}

.asset-more-glyph {
  display: inline-flex;
  height: 22px;
  align-items: center;
  justify-content: center;
  gap: 1px;
}

.asset-more-glyph .asset-more-gear {
  width: 18px;
  height: 18px;
}

.asset-more-glyph .asset-more-chevron {
  width: 8px;
  height: 8px;
}

.asset-bar-separator {
  width: 1px;
  height: 28px;
  background: var(--ed-border-accent);
  opacity: 0.6;
}

.tool-label {
  color: inherit;
  font-size: calc(10px * var(--editor-text-scale, 1));
  line-height: 1.1;
}

.asset-bar-size {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.asset-more {
  position: relative;
}

.asset-more-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
}

.asset-more-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 41;
  display: flex;
  min-width: 160px;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-3);
  box-shadow: 0 8px 24px rgb(0 0 0 / 45%);
}

.asset-more-item {
  padding: 6px 10px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-align: left;
  cursor: pointer;
}

.asset-more-item:hover {
  background: var(--ed-button-bg);
}

.asset-more-item--danger {
  color: var(--ed-danger);
}

.asset-more-item--danger:hover {
  background: var(--ed-danger-bg);
}

.asset-more-item:disabled {
  opacity: 0.45;
  cursor: default;
}

.asset-more-item:disabled:hover {
  background: transparent;
}

.asset-heading {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 150px;
}

.asset-heading strong {
  font-size: calc(14px * var(--editor-text-scale, 1));
}

.asset-heading span {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.asset-name {
  flex: 1 1 300px;
  min-width: 0;
  padding: 6px 9px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(13px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.asset-name:focus {
  border-color: var(--ed-accent);
  outline: none;
}

.size-select {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.06em;
  white-space: nowrap;
}

.size-select select {
  padding: 4px 6px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.wall-panel {
  display: flex;
  flex: 1 1 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  padding: 6px 8px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1));
  white-space: normal;
}

.wall-full {
  flex: 1 1 100%;
}

.collision-variant {
  margin-left: 6px;
  opacity: 0.65;
  font-size: 0.9em;
}

.collision-modes {
  display: flex;
  flex: 1 1 100%;
  gap: 4px;
}

.collision-modes button {
  flex: 1 1 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font: inherit;
  padding: 3px 6px;
  cursor: pointer;
}

.collision-modes button.active {
  border-color: var(--ed-link);
  background: var(--ed-border-control);
  color: #fff;
}

.wall-rect-row {
  display: flex;
  flex: 1 1 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
}

.wall-actions {
  display: flex;
  flex: 1 1 100%;
}

.wall-add,
.wall-remove {
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font: inherit;
  cursor: pointer;
}

.wall-add {
  padding: 2px 8px;
}

.wall-remove {
  width: 22px;
  height: 22px;
  padding: 0;
  line-height: 20px;
}

.wall-rect-fields {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
}

.wall-panel label {
  display: flex;
  align-items: center;
  gap: 3px;
}

.wall-panel input[type='checkbox'] {
  accent-color: var(--ed-danger-strong);
}

.wall-panel input[type='number'] {
  width: 42px;
  padding: 3px 4px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.wall-num span {
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.asset-save {
  padding: 7px 16px;
  border: 2px solid var(--ed-accent);
  border-radius: 4px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-weight: 600; font-size: calc(13px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.asset-save:hover:not(:disabled) {
  background: var(--ed-border-accent);
}

.asset-save:disabled {
  opacity: 0.6;
  cursor: wait;
}

.asset-close {
  display: grid;
  margin-left: auto;
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  place-items: center;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(20px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.asset-close:hover {
  border-color: var(--ed-text-muted);
  background: var(--ed-button-bg);
}

.asset-body {
  --asset-left-width: 240px;
  --asset-splitter-width: 6px;
  display: grid;
  flex: 1;
  min-height: 0;
  grid-template-columns: var(--asset-left-width) var(--asset-splitter-width) minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-areas:
    'selection splitter stage'
    'palette splitter stage';
}

.asset-splitter {
  position: relative;
  grid-area: splitter;
  min-width: 0;
  cursor: col-resize;
  touch-action: none;
}

.asset-splitter::before {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 1px;
  background: var(--ed-border-soft);
  content: '';
  transform: translateX(-50%);
  transition: width 120ms ease, background-color 120ms ease;
}

.asset-splitter:hover::before,
.asset-splitter:focus-visible::before {
  width: 3px;
  background: var(--ed-accent);
}

.asset-splitter:focus-visible {
  outline: none;
}

.asset-stage-wrap {
  grid-area: stage;
}

.asset-palette {
  grid-area: palette;
}

.tool-button {
  position: relative;
  min-width: 58px;
  gap: 5px;
}

.tool-button--active {
  border-color: var(--ed-accent);
  background: var(--ed-surface-4);
  color: var(--ed-accent);
}

.tool-button:disabled {
  opacity: 0.35;
  cursor: default;
}

.tool-icon {
  display: block;
  width: calc(var(--editor-icon-size, 20px) * 1.1);
  height: calc(var(--editor-icon-size, 20px) * 1.1);
  flex: 0 0 auto;
  background-color: currentColor;
  -webkit-mask-position: center;
  mask-position: center;
  -webkit-mask-repeat: no-repeat;
  mask-repeat: no-repeat;
  -webkit-mask-size: contain;
  mask-size: contain;
}

.tool-badge {
  position: absolute;
  top: 1px;
  left: 2px;
  padding: 0 2px;
  border-radius: 2px;
  background: rgb(5 8 20 / 65%);
  color: var(--ed-text-muted);
  font-size: calc(8px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  line-height: 1.3;
  pointer-events: none;
}

.tool-button--active .tool-badge {
  color: var(--ed-accent);
}

.tool-separator {
  width: 46px;
  height: 1px;
  margin: 2px 0;
  background: var(--ed-border-soft);
}

.tool-caption {
  color: var(--ed-text-faint);
  font-size: calc(7px * var(--editor-text-scale, 1));
  letter-spacing: 0.04em;
  text-align: center;
  text-transform: uppercase;
}

.size-picker {
  display: grid;
  grid-template-columns: repeat(2, 20px);
  gap: 2px;
}

.size-button {
  display: grid;
  width: 20px;
  height: 20px;
  padding: 0;
  place-items: center;
  border: 2px solid var(--ed-border);
  background: transparent;
  cursor: pointer;
}

.size-button:hover {
  border-color: var(--ed-text-muted);
}

.size-button--active {
  border-color: var(--ed-accent);
}

.size-dot {
  display: block;
  background: var(--ed-text-soft);
}

.size-button--active .size-dot {
  background: var(--ed-accent);
}

.history-row {
  display: flex;
  gap: 2px;
}

.history-button {
  display: grid;
  width: 22px;
  height: 22px;
  padding: 0;
  place-items: center;
  border: 1px solid var(--ed-border);
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  cursor: pointer;
}

.history-button:hover:not(:disabled) {
  border-color: var(--ed-text-muted);
  color: #fff;
}

.history-button:disabled {
  opacity: 0.35;
  cursor: default;
}

.history-button svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.asset-stage-wrap {
  position: relative;
  grid-area: stage;
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  padding: 18px;
  overflow-y: auto;
  background:
    radial-gradient(circle at 50% 40%, rgb(58 90 192 / 14%), transparent 60%),
    var(--ed-surface-1);
}

.asset-stage {
  position: relative;
  width: var(--stage-width, min(62vh, 520px, 100%));
  flex-shrink: 0;
  aspect-ratio: var(--cell-aspect, 1);
  overflow: hidden;
  border: 3px solid var(--ed-border-accent);
  border-radius: 4px;
  touch-action: none;
}

.checkerboard,
.pixel-canvas,
.pixel-grid,
.selection-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.checkerboard {
  background-image:
    linear-gradient(45deg, var(--ed-border-control) 25%, transparent 25% 75%, var(--ed-border-control) 75%),
    linear-gradient(45deg, var(--ed-border-control) 25%, var(--ed-surface-2) 25% 75%, var(--ed-border-control) 75%);
  background-position: 0 0, 8px 8px;
  background-size: 16px 16px;
}

.asset-stage--opaque .checkerboard {
  background: var(--asset-bg);
}

.pixel-canvas {
  image-rendering: pixelated;
  cursor: crosshair;
}

.selection-canvas {
  image-rendering: pixelated;
  pointer-events: none;
}

.selection-outline {
  position: absolute;
  box-sizing: border-box;
  pointer-events: none;
  border: var(--selection-line-width, 2px) dashed var(--selection-line-a);
  animation: selection-line-color 1.4s ease-in-out infinite;
}

.selection-resize-handle {
  position: absolute;
  z-index: 2;
  width: 12px;
  height: 12px;
  border: 2px solid var(--ed-accent);
  border-radius: 2px;
  background: var(--ed-surface-1);
  transform: translate(-6px, -6px);
  cursor: nwse-resize;
  touch-action: none;
}

.wall-box {
  position: absolute;
  box-sizing: border-box;
  border: 1px solid rgb(255 93 93 / 75%);
  background: rgb(255 93 93 / 22%);
  pointer-events: none;
}

.tile-center-guide {
  position: absolute;
  z-index: 4;
  pointer-events: none;
  border: 0 dashed var(--ed-accent);
}

.tile-center-guide--horizontal {
  right: 0;
  left: 0;
  border-top-width: 1px;
}

.tile-center-guide--vertical {
  top: 0;
  bottom: 0;
  border-left-width: 1px;
}

.pixel-grid {
  pointer-events: none;
  background-image:
    linear-gradient(to right, rgb(232 238 255 / 18%) 1px, transparent 1px),
    linear-gradient(to bottom, rgb(232 238 255 / 18%) 1px, transparent 1px);
  background-size: var(--grid-x) var(--grid-y);
}

.layer-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  width: min(62vh, 520px, 100%);
}

.layer-title {
  margin-right: 4px;
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.frame-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.frame-eye {
  display: grid;
  width: 22px;
  height: 16px;
  padding: 0;
  place-items: center;
  border: none;
  background: transparent;
  color: var(--ed-text-faint);
  cursor: pointer;
}

.frame-eye:hover {
  color: var(--ed-accent);
}

.frame-eye svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
}

.layer-button-thumb {
  display: block;
  width: 40px;
  height: auto;
  max-width: 40px;
  max-height: 80px;
  image-rendering: pixelated;
}

.variant-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: grid;
  place-items: center;
  background: rgb(5 8 20 / 65%);
}

.adjust-popup {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 1300;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: min(320px, calc(100vw - 32px));
  padding: 14px;
  border: 2px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  box-shadow: 0 12px 36px rgb(0 0 0 / 35%);
}

.adjust-popup > strong {
  color: var(--ed-accent);
}

.adjust-popup label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
}

.adjust-popup input[type='range'] {
  width: 100%;
}

.adjust-popup .variant-dialog-actions {
  display: flex;
  justify-content: flex-end;
}

.variant-dialog {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: min(360px, calc(100vw - 32px));
  padding: 16px;
  border: 2px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  box-shadow: 0 18px 48px rgb(0 0 0 / 55%);
}

.variant-dialog > strong {
  color: var(--ed-accent);
}

.variant-dialog label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
}

.variant-dialog select,
.variant-dialog input {
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  font: inherit;
}

.variant-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.variant-dialog-actions button {
  padding: 6px 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font: inherit;
  cursor: pointer;
}

.layer-button {
  min-width: 40px;
  padding: 3px 6px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  cursor: pointer;
}

.layer-button--active {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.layer-hint {
  margin-left: auto;
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
}

.layer-button--add {
  border-style: dashed;
  color: var(--ed-accent);
}

.layer-button--remove {
  color: var(--ed-danger);
}

.layer-button--remove:hover {
  border-color: var(--ed-danger);
}


.usage-items {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.usage-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 6px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-0);
}

.usage-item-text {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 1px;
}

.usage-item-text strong {
  color: var(--ed-accent);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.usage-item-text span,
.usage-empty {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.usage-item-text code {
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
}

.usage-item-open {
  padding: 3px 6px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font: inherit;
  font-size: calc(10px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.usage-item-open:hover {
  border-color: var(--ed-accent);
}

.usage-empty {
  margin: 0;
}
.usage-section > summary > .tile-thumb {
  width: 34px;
  height: 34px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background-color: var(--ed-surface-1);
  box-sizing: border-box;
}

.item-usage-fields {
  display: grid;
  width: 100%;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px 8px;
}

.item-usage-field {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
  color: var(--ed-link);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.item-usage-field--wide {
  grid-column: 1 / -1;
}

.item-usage-field input,
.item-usage-field select,
.item-usage-field textarea {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 4px 6px;
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.item-usage-field textarea {
  resize: vertical;
}

.item-usage-checks {
  flex-direction: row;
  flex-wrap: wrap;
  gap: 10px;
  padding-top: 2px;
}

.item-variant-button {
  display: flex;
  width: 34px;
  height: 34px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-1);
  cursor: pointer;
}

.item-variant-button:hover {
  border-color: var(--ed-accent);
}

.item-variant-button .tile-thumb {
  width: 32px;
  height: 32px;
}

.usage-section > summary {
  gap: 7px;
}

.usage-summary-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usage-variant {
  color: var(--ed-text-faint);
  font-size: calc(8px * var(--editor-text-scale, 1));
  text-transform: none;
}

.usage-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-danger-soft);
  font-size: calc(16px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.usage-remove:hover {
  background: var(--ed-danger-bg);
  color: var(--ed-danger-soft);
}

.usage-item-body {
  align-items: flex-start;
}

.map-placement-panel {
  width: min(62vh, 520px, 100%);
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-2);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.map-placement-panel > summary {
  padding: 7px 10px;
  color: var(--ed-text-muted);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  cursor: pointer;
}

.map-placement-panel[open] > summary {
  border-bottom: 1px solid var(--ed-border-soft);
}

.map-placement-body {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 8px 10px 10px;
  color: var(--ed-text-muted);
}

.map-placement-body b {
  color: var(--ed-accent);
  font-weight: 600;
}

.meta-panel {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  width: min(62vh, 520px, 100%);
  padding: 8px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-2);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.meta-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 0 1px 2px;
}

.meta-panel-title {
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1));
  font-weight: 600;
}

.meta-section {
  overflow: hidden;
  border: 1px solid rgb(255 255 255 / 8%);
  border-radius: 4px;
  background: var(--ed-surface-2);
}

.meta-section[open] {
  border-color: var(--ed-border-active);
}

.meta-section > summary {
  display: grid;
  grid-template-columns: 16px 34px minmax(0, 1fr) auto;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  padding: 4px 6px;
  color: var(--ed-text-soft);
  cursor: pointer;
  user-select: none;
  list-style: none;
}

.meta-section > summary::-webkit-details-marker {
  display: none;
}

.meta-section > summary::before {
  content: '▸';
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-align: center;
  transition: transform 120ms ease;
}

.meta-section[open] > summary::before {
  transform: rotate(90deg);
}

.meta-section > summary:hover {
  background: rgb(255 255 255 / 3.5%);
}

.meta-section-icon {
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

.meta-section-icon svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.3;
  stroke-linecap: square;
  stroke-linejoin: miter;
}

.meta-section-labels {
  display: flex;
  min-width: 0;
  flex-direction: column;
  line-height: 1.15;
}

.meta-section-tag {
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.meta-section-title {
  overflow: hidden;
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta-section-actions {
  display: flex;
  align-items: center;
  justify-self: end;
  gap: 6px;
}

.meta-section-body {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  padding: 8px 8px 10px 56px;
  border-top: 1px solid var(--ed-border-soft);
  background: var(--ed-surface-2);
}

.meta-check,
.meta-field {
  display: flex;
  align-items: center;
  gap: 4px;
}

.meta-panel select,
.meta-panel input[type='number'],
.meta-panel input[type='text'] {
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  padding: 2px 4px;
}

.meta-panel input[type='number'] {
  width: 44px;
}

.meta-panel input[type='text'] {
  width: 110px;
}

.meta-field--pair {
  gap: 6px;
}

.meta-field--pair label {
  display: flex;
  align-items: center;
  gap: 4px;
}

.blob-grid {
  display: grid;
  grid-template-columns: repeat(3, 30px);
  gap: 3px;
}

.blob-check {
  padding: 3px 0;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  cursor: pointer;
}

.blob-check:hover:not(:disabled) {
  border-color: var(--ed-border-accent);
}

.blob-check--on {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.blob-check--off {
  opacity: 0.35;
  cursor: default;
}

.blob-center {
  display: grid;
  place-items: center;
  color: var(--ed-border-accent);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.selection-actions {
  display: flex;
  grid-area: selection;
  flex-wrap: wrap;
  gap: 4px;
  width: auto;
  margin: 0 8px 8px;
  padding: 6px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  background: var(--ed-surface-2);
}

.selection-dither {
  height: 24px;
  padding: 0 6px;
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.selection-actions button {
  padding: 3px 6px;
  border: 1px solid var(--ed-border);
  border-radius: 3px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  cursor: pointer;
}

.selection-actions button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.selection-actions button svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.selection-actions button:hover:not(:disabled) {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.selection-actions button:disabled {
  opacity: 0.35;
  cursor: default;
}

.vision-filters {
  position: absolute;
  width: 0;
  height: 0;
  overflow: hidden;
}

.vision-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  width: min(62vh, 520px, 100%);
}

.vision-button {
  padding: 3px 7px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.vision-button:hover {
  border-color: var(--ed-text-faint);
}

.vision-button--active {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.stage-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  width: min(520px, 100%);
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.pixel-size-control {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.pixel-size-control select {
  padding: 2px 4px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-muted);
  font: inherit;
}

.grid-toggle {
  padding: 2px 6px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-muted);
  font: inherit;
  cursor: pointer;
}

.asset-palette {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: auto;
  padding: 10px 8px;
  margin: 8px 0 8px 8px;
  border-radius: 5px;
  background: var(--ed-surface-2);
}

.swatch {
  width: 100%;
  height: 12px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 3px;
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 35%);
  cursor: pointer;
}

.swatch:hover {
  border-color: var(--ed-text-muted);
}

.swatch--active {
  border-color: var(--ed-accent);
}

.color-input {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.color-input input {
  width: 100%;
  height: 30px;
  padding: 0;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-1);
  cursor: pointer;
}



@container (max-width: 560px) {
  .asset-name {
    order: 5;
    flex-basis: 100%;
  }

  .asset-body {
    flex-direction: column;
  }

  .asset-tools {
    flex-direction: row;
    align-items: center;
    width: 100%;
    overflow-x: auto;
    border-right: 0;
    border-bottom: 1px solid var(--ed-border-soft);
  }

  .tool-caption,
  .tool-separator {
    display: none !important;
  }

  .size-picker {
    margin-left: auto;
  }

  .asset-stage-wrap {
    padding: 10px;
  }

  .layer-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  width: min(62vh, 520px, 100%);
}

.layer-title {
  margin-right: 4px;
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.frame-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.frame-eye {
  display: grid;
  width: 22px;
  height: 16px;
  padding: 0;
  place-items: center;
  border: none;
  background: transparent;
  color: var(--ed-text-faint);
  cursor: pointer;
}

.frame-eye:hover {
  color: var(--ed-accent);
}

.frame-eye svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
}

.layer-button-thumb {
  display: block;
  width: 40px;
  height: auto;
  max-width: 40px;
  max-height: 80px;
  image-rendering: pixelated;
}

.variant-add {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: 6px;
}

.variant-add input {
  width: 110px;
  height: 24px;
  padding: 0 6px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.variant-add select {
  height: 24px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.variant-add button {
  height: 24px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  cursor: pointer;
}

.layer-button {
  min-width: 40px;
  padding: 3px 6px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  cursor: pointer;
}

.layer-button--active {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.stage-footer {
    width: min(70vw, 52vh, 100%);
  }

  .color-input {
    min-width: 84px;
  }
}

@media (min-width: 700px) and (max-width: 899px) and (min-height: 700px) {
  .layer-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  width: min(62vh, 520px, 100%);
}

.layer-title {
  margin-right: 4px;
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.frame-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.frame-eye {
  display: grid;
  width: 22px;
  height: 16px;
  padding: 0;
  place-items: center;
  border: none;
  background: transparent;
  color: var(--ed-text-faint);
  cursor: pointer;
}

.frame-eye:hover {
  color: var(--ed-accent);
}

.frame-eye svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
}

.layer-button-thumb {
  display: block;
  width: 40px;
  height: auto;
  max-width: 40px;
  max-height: 80px;
  image-rendering: pixelated;
}

.variant-add {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: 6px;
}

.variant-add input {
  width: 110px;
  height: 24px;
  padding: 0 6px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.variant-add select {
  height: 24px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.variant-add button {
  height: 24px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  cursor: pointer;
}

.layer-button {
  min-width: 40px;
  padding: 3px 6px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  cursor: pointer;
}

.layer-button--active {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.stage-footer {
    width: min(34vh, 100%);
  }
}

@media (max-width: 760px) {
  .asset-heading {
    flex: 1 1 auto;
    min-width: 0;
  }

  .asset-heading strong {
    font-size: calc(13px * var(--editor-text-scale, 1));
  }

  .wall-panel {
    gap: 4px;
    font-size: calc(11px * var(--editor-text-scale, 1));
  }

  .asset-heading span {
    display: none;
  }

  .asset-save {
    padding: 6px 8px;
    font-size: calc(12px * var(--editor-text-scale, 1));
  }

  .asset-close {
    width: 28px;
    height: 28px;
    flex-basis: 28px;
    font-size: calc(18px * var(--editor-text-scale, 1));
  }

  .asset-name {
    order: 5;
    flex-basis: 100%;
  }

  .asset-body {
    flex-direction: column;
  }

  .asset-tools {
    flex-direction: row;
    align-items: center;
    width: 100%;
    overflow-x: auto;
    border-right: 0;
    border-bottom: 1px solid var(--ed-border-soft);
  }

  .tool-caption,
  .tool-separator {
    display: none;
  }

  .size-picker {
    margin-left: auto;
  }

  .asset-stage-wrap {
    padding: 10px;
  }

  .layer-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  width: min(62vh, 520px, 100%);
}

.layer-title {
  margin-right: 4px;
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.frame-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.frame-eye {
  display: grid;
  width: 22px;
  height: 16px;
  padding: 0;
  place-items: center;
  border: none;
  background: transparent;
  color: var(--ed-text-faint);
  cursor: pointer;
}

.frame-eye:hover {
  color: var(--ed-accent);
}

.frame-eye svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.4;
}

.layer-button-thumb {
  display: block;
  width: 40px;
  height: auto;
  max-width: 40px;
  max-height: 80px;
  image-rendering: pixelated;
}

.variant-add {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: 6px;
}

.variant-add input {
  width: 110px;
  height: 24px;
  padding: 0 6px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.variant-add select {
  height: 24px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.variant-add button {
  height: 24px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  cursor: pointer;
}

.layer-button {
  min-width: 40px;
  padding: 3px 6px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  cursor: pointer;
}

.layer-button--active {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.stage-footer {
    width: min(76vw, 52vh);
  }

  .color-input {
    min-width: 84px;
  }
}

.asset-editor.asset-editor--embedded {
  position: relative;
  inset: auto;
  left: auto;
  top: auto;
  z-index: auto;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--ed-embedded-page-bg, var(--ed-surface-1));
  border-left: 0;
  box-shadow: none;
}

.asset-editor--embedded .asset-stage-wrap {
  background: transparent;
}
</style>
