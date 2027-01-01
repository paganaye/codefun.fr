<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { createGame, type GameHandle, type ScriptBreakpoint } from '@/game/game'
import MapView, { type MapGhostTile } from '@/components/MapView.vue'
import GameDebugBar from '@/components/GameDebugBar.vue'
import type { BitmapSavePayload } from '@/components/BitmapEditor.vue'
import { normalizeZzfxParams, type ZzfxSavePayload } from '@/components/zzfxEditor'
import type { GameAudioAsset, GameEffectAsset } from '@/game/api'
import type { CellData, CellSides, DzValue, FlipMode, MapData, MapLayer, TileOffset } from '@/game/GameMap'
import type { GameAsset, GameAssetKind } from '@/game/GameMap'
import { buildTiles3D, disposeTiles3D } from '@/game/render/three/tiles3d'
import { createMapPreviewRenderer as createStandaloneMapPreviewRenderer } from '@/game/mapPreviewRenderer'
import { createMapPreviewActorSync } from '@/game/mapPreviewActors'
import { createEditorOnlyGame } from '@/game/editorOnlyGame'
import { summarizeGameEffects } from '@/game/ui/screenEffects'
import { DEBUG, EDIT_FLOORS, FLOOR_HEIGHT, TILE, WALL_WIDTH } from '@/AppConsts'
import { createEditorGameProxy } from '@/game/editorGameProxy'
import type { MapDocument } from '@/game/mapDocument'
import { bootDone, bootProgress, traceBootPhase } from '@/boot'
import { activeIdentity } from '@/game/identity'
import AppBackButton from '@/components/AppBackButton.vue'
import { PAINT_CLONE_NONE, roofStampCells, shapeCells, sideRoofVariants, type PaintCloneLayer, type PaintCloneLayers, type PaintCellEdit, type PaintShape, type PaintSurface, type RoofType, type WallPaintSide } from '@/game/paint'
import { wallVariant } from '@/game/autotile'
import { editorFloor } from '@/game/editorFloor'
import type { TileInfo, GameTileSummary } from '@/game/tiles'
import type { AssetUsage, Collision } from '@/game/codefunPng'
import { resolveAnchor, type Orientation, type TileCenter } from '@/game/anchor'
import { usageMapEntries, usageRenderOps } from '@/game/assetUsages'
import type { FilterOp } from '@/game/imageFilters'
import type { CharSkinMeta } from '@/game/charSkinMeta'
import type { NpcAppearance } from '@/game/npcs'
import type { MapSettingsRequest } from '@/game/mapSettings'
import { defaultCustomVarsFor } from '@/game/customVars'
import { GameData } from '@/game/gameData'
import { withGameVersion } from '@/game/gameVersion'
import { provideGameData } from '@/game/gameDataContext'
import type { IdeLayerVisibility, MapVisibleLayer } from '@/game/ideVisibility'
import { displayName, type CharEditRequest } from '@/components/characterEditor'
import type { DitherMode } from '@/bitmap/quantize'
import { clearCharacterAssetCache } from '@/game/render/three/characterFrames'
import type { VarValue } from '@/game/variables'
import type { ItemStack } from '@/game/items'
import type { ScriptTestRequest } from '@/components/scriptEditor'
import { idePageTitle, setAppTitle } from '@/pageTitle'
import {
  buildAppUrl,
  currentRoute,
  navigate,
  parseSaveId,
  saveBasePath,
  type AppRoute,
  type IdeRoute,
  type SaveIdent,
} from '@/routing'

// Ateliers lourds : chargés seulement à leur ouverture.
const BitmapEditor = defineAsyncComponent(() => import('@/components/BitmapEditor.vue'))
const IdeWorkspace = defineAsyncComponent(() => import('@/components/IdeWorkspace.vue'))
const ideWorkspace = ref<{
  showScripts: () => void
  revealTileFunction: (tile: { x: number; y: number; floor?: number }) => Promise<void>
  showItem: (id: string) => void
  runTileScript: (kind: 'walk' | 'interact') => void
  editTileOnMap: () => void
} | null>(null)

interface ScriptSlots {
  walk: string
  interact: string
}

interface ScriptTileRef {
  x: number
  y: number
  label: string
}

const props = defineProps<{
  saveId?: string
  gameId?: string
  version?: number
}>()
const gameId = computed(() => props.gameId ?? 'g2')
const host = ref<HTMLDivElement | null>(null)

const saveIdent = computed<SaveIdent | null>(() => parseSaveId(props.saveId ?? ''))
const ideRoute = ref<IdeRoute | null>(null)
const headlessIde = ref(false)
let gameRuntimePromise: Promise<void> | null = null
let applyingRoute = false
let mapTransitionTarget: string | null = null

function isImagesIdeRoute(route: IdeRoute | null): boolean {
  return (
    route?.screen === 'image' ||
    route?.screen === 'characterLayer' ||
    (route?.screen === 'list' && route.list === 'images')
  )
}

function isPlaygroundIdeRoute(route: IdeRoute | null): boolean {
  return route?.screen === 'list' && route.list === 'playground'
}

function isMapIdeRoute(route: IdeRoute | null): boolean {
  return route?.screen === 'map' || (route?.screen === 'list' && route.list === 'maps')
}

function isCharacterIdeRoute(route: IdeRoute | null): boolean {
  return (
    route?.screen === 'character' ||
    (route?.screen === 'list' && (route.list === 'characters' || route.list === 'mobs'))
  )
}

function isItemIdeRoute(route: IdeRoute | null): boolean {
  return (
    route?.screen === 'item' ||
    (route?.screen === 'list' && route.list === 'items')
  )
}

function isAudioIdeRoute(route: IdeRoute | null): boolean {
  return (
    route?.screen === 'sound' ||
    (route?.screen === 'list' && route.list === 'music')
  )
}

function isEffectIdeRoute(route: IdeRoute | null): boolean {
  return route?.screen === 'effect' || (route?.screen === 'list' && route.list === 'effects')
}

function isScriptIdeRoute(route: IdeRoute | null): boolean {
  return route?.screen === 'gameScript' || route?.screen === 'libraryScript'
}

function isHeadlessIdeRoute(route: IdeRoute | null): boolean {
  return (
    isImagesIdeRoute(route) ||
    isMapIdeRoute(route) ||
    isCharacterIdeRoute(route) ||
    isItemIdeRoute(route) ||
    isAudioIdeRoute(route) ||
    isEffectIdeRoute(route) ||
    isScriptIdeRoute(route)
  )
}

function initialHeadlessIdeRoute(): IdeRoute | null {
  if (props.version) return null
  const route = currentRoute.value
  if (route.kind !== 'game' || route.ident.saveId !== props.saveId) return null
  return route.ide && isHeadlessIdeRoute(route.ide) ? route.ide : null
}

function navigateToFullRoute(route: IdeRoute | null): void {
  if (!saveIdent.value) return
  const target: AppRoute = {
    kind: 'game',
    ident: saveIdent.value,
    ide: route,
    ...(props.version && props.version > 0 ? { version: props.version } : {}),
  }
  window.location.href = buildAppUrl(target)
}

function createHeadlessEditorGame(store: GameData): GameHandle {
  return createEditorOnlyGame(store, () => editorDocument, {
    openDocument: (mapId) => ensureEditorDocument(mapId),
  })
}

async function preloadHeadlessImages(store: GameData): Promise<void> {
  if (preloadedImageStores.has(store)) return
  preloadedImageStores.add(store)
  const ids = store.assetManager.images.map((meta) => meta.id)
  await store.preloadCachedImages(ids)
}

function syncHeadlessImageCache(): void {
  const store = gameData.value
  if (!store || syncedImageStores.has(store)) return
  syncedImageStores.add(store)
  void (async () => {
    try {
      await preloadHeadlessImages(store)
      if (gameData.value === store) refreshGameAssets()
      const ids = store.assetManager.images.map((meta) => meta.id)
      await store.syncImages(ids)
      if (gameData.value === store) refreshGameAssets()
    } catch (error) {
      console.warn('[assets] image cache sync failed', error)
    }
  })()
}

function currentIdeLocationRoute(): IdeRoute | null {
  return ideOpen.value ? ideRoute.value ?? { screen: 'gameScript' } : null
}

function currentAppRoute(): AppRoute {
  if (!saveIdent.value) return { kind: 'menu', screen: 'welcome' }
  return {
    kind: 'game',
    ident: saveIdent.value,
    ide: currentIdeLocationRoute(),
    ...(props.version && props.version > 0 ? { version: props.version } : {}),
  }
}

/** Keeps the browser URL in sync with the current game and IDE view. */
function syncLocationUrl(options: { replace?: boolean } = {}): void {
  if (applyingRoute || !saveIdent.value) return
  navigate(currentAppRoute(), { replace: options.replace })
}

const error = ref<string | null>(null)
const audioAssets = ref<Array<Omit<GameAudioAsset, 'format'> & { url: string }>>([])
const assetEditorOpen = ref(false)
const assetEditorPng = ref<string | null>(null)
const assetEditorName = ref('Decoration')
const assetEditorCollision = ref<Collision | null>(null)
const assetEditorVariantCollisions = ref<Collision[] | null>(null)
const assetEditorId = ref<string | null>(null)
const assetEditorProposedId = ref<string | null>(null)
const assetEditorCell = ref<{
  w: number
  h: number
  anim: number
  variants: number
  variant: number
  autotile?: string
  orientation?: Orientation
  tileCenter?: TileCenter
  tags?: string[]
  mapUsage?: boolean
  usages?: AssetUsage[]
  walkSound?: string
  walkCost?: number
  fps?: number
  loop?: boolean
  dither?: DitherMode
}>({
  w: 32,
  h: 32,
  anim: 1,
  variants: 1,
  variant: 0,
})
const assetEditorKind = ref<GameAssetKind>('decor')
/** Libellé du type dans le titre (« sol », « revêtement », « décor »). */
const assetEditorLabel = ref('decoration')
/** Vrai pour un sol de base (opaque) ; faux pour un revêtement (transparent possible). */
const assetEditorForceOpaque = ref(false)
const assetEditorTarget = ref<{ x: number; y: number } | null>(null)
const charEditorOpen = ref(false)
const charEditorPng = ref<string | null>(null)
const charEditorTitle = ref('')
const charEditorVariants = ref(4)
const charEditTarget = ref<CharEditRequest | null>(null)
/** Métadonnées de la peau éditée (00Skin uniquement). */
const charSkinMeta = ref<CharSkinMeta>({})
const charEditorMapPlacement = computed(
  () => charEditTarget.value?.folder === '00Skin',
)
/** Incrémenté après une retouche pour forcer le rechargement des aperçus. */
const charRevision = ref(0)
const ideOpen = ref(false)
const floating = ref(false)
const gameplayHostAttached = ref(false)
const mapPlaygroundHostAttached = ref(false)
const debugSessionActive = ref(false)
let gameplayHostElement: HTMLElement | null = null
let mapPlaygroundHostElement: HTMLElement | null = null
const preloadedImageStores = new WeakSet<GameData>()
const syncedImageStores = new WeakSet<GameData>()
const ideMounted = ref(false)
const codeTile = ref({ x: 0, y: 0 })
const codeTileInfo = ref<TileInfo | null>(null)
const tileCustomVars = computed(() => gameData.value?.manifest?.customVars?.tile ?? defaultCustomVarsFor('tile'))
const codeTileNpcs = ref<Array<{
  characterId: string
  name: string
  avatar?: string
  interact: string
  movement: string
  hostile: boolean
  action: string
  engage: number
}>>([])
const codeScripts = ref<ScriptSlots>({ walk: '', interact: '' })
const codeStartup = ref('')
const codeMapDraft = ref('')
const ideWorkspaceRevision = ref(0)
let mapSourceDirty = false
let mapSourceApplyTimer: ReturnType<typeof setTimeout> | undefined
const codeMapError = ref<string | null>(null)
const codeGlobal = ref('')
const codeUser = ref('')
const codeGlobalError = ref<string | null>(null)
interface ScriptLogEntry {
  id: number
  level: 'info' | 'warn' | 'error'
  message: string
  time: number
}
const codeLogs = ref<ScriptLogEntry[]>([])
const scriptBreakpointPause = ref<ScriptBreakpoint | null>(null)
let nextScriptLogId = 1

function pushScriptLog(level: ScriptLogEntry['level'], message: string): void {
  codeLogs.value.push({
    id: nextScriptLogId++,
    level,
    message,
    time: Date.now(),
  })
  if (codeLogs.value.length > 200) codeLogs.value.splice(0, codeLogs.value.length - 200)
}

function clearScriptLogs(): void {
  codeLogs.value = []
}
const codeUserError = ref<string | null>(null)
const codeSourceTiles = ref<
  Array<{ x: number; y: number; floor: number; label: string; walk: boolean; interact: boolean }>
>([])
const codeTitle = ref('')
const codeMap = ref('m1')
const codeMapSpawn = ref<{ x: number; y: number; floor: number } | null>(null)
const codeMaps = ref<Array<{ id: string; name: string }>>([])
const codeScriptTiles = ref<ScriptTileRef[]>([])
const codeTitleTiles = ref<Array<{ x: number; y: number }>>([])
const codeGameTiles = ref<GameTileSummary[]>([])
const codeGameAssets = ref<GameAsset[]>([])
const codeEffects = ref<ReturnType<GameHandle['getEffectAssets']>>([])
const codeItems = ref<ReturnType<GameHandle['getScriptItems']>>([])
const codeScriptVariables = ref<ReturnType<GameHandle['getScriptVariables']>>([])
type LoadedTile = ReturnType<GameHandle['getTileCatalog']>[number]
const codeGameTilesData = ref<LoadedTile[]>([])
let game: GameHandle | null = null
let runtimeGame: GameHandle | null = null
let editorDocument: MapDocument | null = null
let stopEditorDocumentSubscription: (() => void) | null = null
const editorRevision = ref(0)
const gameData = shallowRef<GameData | null>(null)
const playerRole = ref<string | null>(null)
const playerUid = ref<string | null>(null)
provideGameData(gameData)
const pageGameName = computed(() => gameData.value?.manifest?.name?.trim() || gameId.value)
const pageTitle = computed(() => {
  if (ideOpen.value) {
    const route: IdeRoute = ideRoute.value ?? { screen: 'gameScript' }
    const mapName = route.screen === 'map'
      ? codeMaps.value.find((entry) => entry.id === route.mapId)?.name ?? ''
      : ''
    let documentName = ''
    let documentKind = ''
    if (route.screen === 'effect') {
      const effect = codeEffects.value.find((entry) => entry.id === route.effectId)
      documentName = effect?.name ?? route.effectId
      documentKind = effect?.kind === 'filter' ? 'Image filter' : 'Visual effect'
    }
    if (route.screen === 'image') {
      const tile = codeGameTilesData.value.find((entry) => entry.id === route.assetId)
      documentName = tile?.name ?? route.assetId
      documentKind = 'Image'
    }
    if (route.screen === 'item') {
      const item = codeItems.value.find((entry) => entry.id === route.itemId)
      documentName = item?.name ?? route.itemId
      documentKind = 'Item'
    }
    if (route.screen === 'sound') {
      const sound = audioAssets.value.find((entry) => entry.id === route.assetId)
      documentName = sound?.name ?? route.assetId
      documentKind = 'Sound'
    }
    return idePageTitle(route, pageGameName.value, { mapName, documentName, documentKind })
  }
  return `Play - ${pageGameName.value}`
})
watch(pageTitle, (title) => setAppTitle(title), { immediate: true })
let unmounting = false
let saveTimer: ReturnType<typeof setTimeout> | undefined
let globalSaveTimer: ReturnType<typeof setTimeout> | undefined
let userSaveTimer: ReturnType<typeof setTimeout> | undefined

/** Palettes et état du mode peinture. */
type PaintTool = 'clone' | 'ground' | 'surface' | 'decor' | 'wall' | 'roof' | 'npc' | 'elevation' | 'variables' | 'house' | 'erase'
/** Outils de la page Éditeur : peindre, lire une case, ou jouer. */
type EditTool = PaintTool | 'pipette' | 'info'

function isPaintTool(tool: EditTool): tool is PaintTool {
  return tool !== 'pipette' && tool !== 'info'
}
type PaintPaletteTile = {
  id: string
  name: string
  imageId: string
  imageName: string
  kind: 'ground' | 'decor'
  url: string
  w: number
  h: number
  anim: number
  variants: number
  layer?: string
  tags?: string[]
  autotile?: string
  role?: string
  orientation?: Orientation
  anchorX?: number
  anchorY?: number
  fps?: number
  loop?: boolean
  ops?: FilterOp[]
}
const ideScreen = ref('paint')
const paintScreen = computed(
  () =>
    ideOpen.value &&
    (ideScreen.value === 'paint' ||
      ideScreen.value === 'script' ||
      ideScreen.value === 'workspace'),
)
const paintTool = ref<EditTool>('info')
const mapPreviewScriptCells = computed(() => {
  const cells = new Map<string, { x: number; y: number }>()
  for (const tile of codeSourceTiles.value) {
    if (tile.floor === editorFloor.value && (tile.walk || tile.interact)) {
      cells.set(`${tile.x},${tile.y}`, { x: tile.x, y: tile.y })
    }
  }
  for (const tile of codeTitleTiles.value) {
    cells.set(`${tile.x},${tile.y}`, { x: tile.x, y: tile.y })
  }
  return [...cells.values()]
})

const pipetteSourceTool = ref<PaintTool>('ground')
/** Côté posé par l'outil Mur : extérieur (arête sud) ou intérieur (arête nord). */
const wallSide = ref<'ext' | 'int'>('ext')
/** Explicit preview layer visibility, edited from the paint toolbar. */
const previewLayerVisibility = reactive<Record<MapVisibleLayer, boolean>>({
  ground: true,
  surface: true,
  decor: true,
  wallInt: false,
  wallExt: false,
  roof: false,
  actors: true,
})
const previewMapLayers = computed<IdeLayerVisibility>(() => ({
  ground: previewLayerVisibility.ground,
  surface: previewLayerVisibility.surface,
  decor: previewLayerVisibility.decor,
  wallInt: previewLayerVisibility.wallInt,
  wallExt: previewLayerVisibility.wallExt,
  roof: previewLayerVisibility.roof,
  actors: previewLayerVisibility.actors,
  floors: previewLayerVisibility.ground && previewLayerVisibility.surface,
  walls: previewLayerVisibility.wallInt && previewLayerVisibility.wallExt,
  decorations: previewLayerVisibility.decor,
  roofs: previewLayerVisibility.roof,
}))
const mapPreviewLayers = computed(() =>
  ideScreen.value === 'paint' ? previewMapLayers.value : undefined,
)
/** Visibility preset applied when a paint tool becomes active. */
function previewLayersForTool(
  tool: EditTool,
  side: 'ext' | 'int',
): Partial<Record<MapVisibleLayer, boolean>> | null {
  if (tool === 'ground') {
    return { ground: true, surface: false, decor: false, wallInt: false, wallExt: false, roof: false }
  }
  if (tool === 'surface') {
    return { ground: true, surface: true, decor: false, wallInt: false, wallExt: false, roof: false }
  }
  if (tool === 'decor' || tool === 'npc') {
    return { ground: true, surface: true, decor: true, wallInt: false, wallExt: false, roof: false }
  }
  if (tool === 'wall') {
    return {
      ground: true,
      surface: true,
      decor: true,
      wallInt: true,
      wallExt: side === 'ext',
      roof: false,
    }
  }
  if (tool === 'roof') {
    return { ground: true, surface: true, decor: true, wallInt: true, wallExt: true, roof: true }
  }
  if (tool === 'erase' || tool === 'info') {
    return { ground: true, surface: true, decor: true, wallInt: true, wallExt: true, roof: true }
  }
  return null
}
watch(
  () => [paintTool.value, wallSide.value] as const,
  ([tool, side]) => {
    const preset = previewLayersForTool(tool, side)
    if (preset) Object.assign(previewLayerVisibility, preset)
  },
  { immediate: true },
)
function togglePreviewLayer(layer: MapVisibleLayer, visible: boolean): void {
  previewLayerVisibility[layer] = visible
}
/** Murs de l'étage édité visibles dans l'IDE (bouton Murs). */
const wallsVisible = ref(true)
const paintShape = ref<PaintShape>('free')
const paintTileId = ref('')
/** Variante imposée pour l'outil Sol. */
const paintVariant = ref(0)
/** Clone multi-couches : un asset et une variante par couche. */
const cloneLayers = reactive<PaintCloneLayers>({
  ground: { enabled: true, tileId: '', variant: 0, tint: null, flip: null, offset: {} },
  surface: { enabled: false, tileId: '', variant: 0, tint: null, flip: null, offset: {} },
  decor: { enabled: true, tileId: '', variant: 0, tint: null, flip: null, offset: {} },
  wallS: { enabled: false, tileId: '', variant: 0, tint: null, flip: null, offset: {} },
  wallN: { enabled: false, tileId: '', variant: 0, tint: null, flip: null, offset: {} },
  wallE: { enabled: false, tileId: '', variant: 0, flag: true },
  wallW: { enabled: false, tileId: '', variant: 0, flag: true },
  roof: { enabled: false, tileId: '', variant: 0, tint: null, flip: null, offset: {} },
  walk: { enabled: false, tileId: '', variant: 0, code: '' },
  interact: { enabled: false, tileId: '', variant: 0, code: '' },
  elevation: { enabled: false, tileId: '', variant: 0, dz: 0 },
  npc: { enabled: false, tileId: '', variant: 0, npcId: '' },
  variables: { enabled: false, tileId: '', variant: 0, data: {} },
})
/** Couches ciblées par la gomme progressive (toutes par défaut). */
const eraserLayers = reactive<Record<PaintCloneLayer, boolean>>({
  ground: true,
  surface: true,
  decor: true,
  wallS: true,
  wallN: true,
  wallE: true,
  wallW: true,
  roof: true,
  walk: true,
  interact: true,
  elevation: true,
  npc: true,
  variables: true,
})
/** Sol : efface aussi revêtement, murs, toits et décor sur les cases peintes. */

/** Forme du toit posé par l'outil Toit. */
const roofType = ref<RoofType>('gable')
const roofWidth = ref(5)
const roofHeight = ref(3)
/** Assets utilisés par l'outil Maison (pas encore de toit). */
const houseGroundId = ref('')
const houseGroundVariant = ref(0)
const houseOuterWallId = ref('')
const houseInnerWallId = ref('')
/** Toit posé uniquement sur la case courante, sans génération automatique. */
const houseRoofId = ref('')
let roofHover: { x: number; y: number } | null = null
/** Palette built from the complete catalog, never from loaded tiles only. */
const paintCatalog = computed<PaintPaletteTile[]>(() => {
  const effects = gameData.value?.effects ?? []
  return codeGameTilesData.value.flatMap((tile) =>
    (tile.usages ?? []).flatMap((usage) =>
      usageMapEntries(usage).map(({ type, map }) => {
        const anchor = resolveAnchor({
          orientation: map.orientation,
          tileCenter: map.tileCenter,
          kind: type,
          role: usage.role,
        })
        return {
          id: map.id,
          name: usage.name,
          imageId: tile.id,
          imageName: tile.name,
          kind: type,
          url: tile.url,
          w: tile.w,
          h: tile.h,
          anim: tile.anim,
          variants: tile.variants,
          layer: usage.layer,
          tags: usage.tags,
          autotile: usage.autotile,
          role: usage.role,
          orientation: map.orientation,
          anchorX: anchor.x,
          anchorY: anchor.y,
          fps: tile.fps,
          loop: tile.loop,
          ops: usageRenderOps(usage, effects),
        }
      }),
    ),
  )
})
/** L'outil décide de la palette : sol, revêtement autotile, ou décor de lieu. */
/** Tri alphabétique (français, accents ignorés) de la palette de peinture. */
const byName = new Intl.Collator('fr', { sensitivity: 'base' }).compare

const paintTiles = computed<PaintPaletteTile[]>(() => {
  const tool = paintTool.value
  if (!isPaintTool(tool) || tool === 'house' || tool === 'clone') return []
  if (tool === 'npc' || tool === 'elevation' || tool === 'variables') return []
  return paintCatalog.value.filter((tile) => {
    if (tool === 'surface') return tile.kind === 'ground' && tile.layer === 'surface'
    if (tool === 'ground') return tile.kind === 'ground' && tile.layer !== 'surface'
    // L'outil Décoration regroupe toute la couche décor : outdoor, indoor,
    // autres, ainsi que les éléments autotiles comme les clôtures.
    if (tool === 'decor') return tile.kind === 'decor' && tile.layer !== 'structure'
    // L'outil Mur peint les murs, et aussi ce qui se pose sur un mur : portes,
    // fenêtres et décorations murales (peintes comme des décors, devant le mur).
    if (tool === 'wall') {
      return (
        tile.kind === 'decor' &&
        tile.role === 'wall'
      )
    }
    if (tool === 'roof') return tile.kind === 'decor' && tile.role === 'roof'
    return false
  }).sort((a, b) => byName(a.name, b.name))
})
type GroundPaintState = {
  groundId: string | null
  groundVariant: number
}

/** Ground d'origine mémorisé par case tant que la peinture n'a pas été annulée. */
const groundPaintOriginals = new Map<string, GroundPaintState>()
/** Case actuellement survolée dans l'aperçu de map. */
const paintHoverCell = ref<{ x: number; y: number } | null>(null)
/** Incrémenté quand le sol change pour rafraîchir le ghost. */
const groundRevision = ref(0)

function groundPaintKey(x: number, y: number, floor: number): string {
  return `${x},${y},${floor}`
}

function sameGround(a: GroundPaintState, b: GroundPaintState): boolean {
  return a.groundId === b.groundId && a.groundVariant === b.groundVariant
}

function groundGhostTile(state: GroundPaintState): MapGhostTile | null {
  if (!state.groundId) return null
  const tile = paintCatalog.value.find((item) => item.id === state.groundId)
  if (!tile) return null
  return {
    tileId: tile.id,
    url: tile.url,
    w: tile.w,
    h: tile.h,
    anim: Math.max(1, tile.anim),
    variants: Math.max(1, tile.variants),
    variant: state.groundVariant,
    anchorX: tile.anchorX ?? 0,
    anchorY: tile.anchorY ?? 0,
    offsetY: 0,
    sceneLayer: 'ground',
  }
}

function wallVariantAt(cell: { x: number; y: number }): number {
  if (!game || paintTool.value !== 'wall') return paintVariant.value
  const selected = paintCatalog.value.find((item) => item.id === paintTileId.value)
  if (selected?.role !== 'wall') return paintVariant.value
  const hasWall = (x: number, y: number): boolean => {
    const surface = game!.getSurface({ x, y })
    const id = wallSide.value === 'int' ? surface.wallIntId : surface.wallId
    return Boolean(id && paintCatalog.value.find((item) => item.id === id)?.role === 'wall')
  }
  return wallVariant(hasWall(cell.x - 1, cell.y), hasWall(cell.x + 1, cell.y))
}

const paintGhostTile = computed<MapGhostTile | null>(() => {
  if (!paintScreen.value) return null
  if (paintTool.value === 'ground') {
    if (!paintTileId.value) return null
    const target: GroundPaintState = {
      groundId: paintTileId.value,
      groundVariant: paintVariant.value,
    }
    void groundRevision.value
    const hover = paintHoverCell.value
    if (hover && game) {
      const current = game.getSurface(hover)
      if (sameGround(current, target)) {
        const original = groundPaintOriginals.get(
          groundPaintKey(hover.x, hover.y, editorFloor.value),
        )
        return original ? groundGhostTile(original) : groundGhostTile(target)
      }
    }
    return groundGhostTile(target)
  }
  if (!paintTileId.value) return null
  if (!['surface', 'decor', 'wall'].includes(paintTool.value)) return null
  const tile = paintCatalog.value.find((item) => item.id === paintTileId.value)
  if (!tile) return null
  const wall = paintTool.value === 'wall'
  const backWall = wall && wallSide.value === 'int'
  return {
    tileId: tile.id,
    url: tile.url,
    w: tile.w,
    h: tile.h,
    anim: Math.max(1, tile.anim),
    variants: Math.max(1, tile.variants),
    variant: paintVariant.value,
    anchorX: tile.anchorX ?? 0,
    anchorY: tile.anchorY ?? 0,
    offsetY: backWall ? -(TILE - WALL_WIDTH) : 0,
    variantAt: wall && tile.role === 'wall' ? wallVariantAt : undefined,
    sideAt: wall && wallSide.value === 'int'
      ? (fx: number, fy: number) => nearestWallSide(fx, fy)
      : undefined,
    sceneLayer: paintTool.value === 'surface' ? 'surface' : undefined,
    hideLayer: wall
      ? wallSide.value === 'int'
        ? 'wallInt'
        : 'wallExt'
      : paintTool.value === 'decor'
        ? 'decor'
        : undefined,
  }
})
const paintCanUndo = ref(false)
const paintCanRedo = ref(false)

type SurfaceSnapshot = PaintSurface & { x: number; y: number }
let paintUndo: SurfaceSnapshot[][] = []
let paintRedo: SurfaceSnapshot[][] = []
let paintSnapshot = new Map<string, SurfaceSnapshot>()
let paintStroke: {
  start: { x: number; y: number }
  last: { x: number; y: number }
  erase: boolean
  wallSide: WallPaintSide
  houseCells: Map<string, { x: number; y: number }>
} | null = null
let paintPan: { x: number; y: number } | null = null

// --- Aperçu de la map (page Map) ---------------------------------------
const mapPreview = ref<InstanceType<typeof MapView> | null>(null)
const embeddedMapPreview = ref<InstanceType<typeof MapView> | null>(null)
const embeddedMapPreviewMapId = ref<string | null>(null)
const mapPreviewVisible = computed(
  () => ideOpen.value && (ideScreen.value === 'paint' || ideScreen.value === 'script'),
)

function bindMapEditorPreview(
  preview: InstanceType<typeof MapView> | null,
  mapId: string | null,
): void {
  embeddedMapPreview.value = preview
  embeddedMapPreviewMapId.value = mapId
}

function activeMapPreview(): InstanceType<typeof MapView> | null {
  if (mapPreviewVisible.value && mapPreview.value) return mapPreview.value
  if (embeddedMapPreview.value && embeddedMapPreviewMapId.value === codeMap.value) {
    return embeddedMapPreview.value
  }
  return null
}

function isWorkspaceMapPreviewEvent(event: Event): boolean {
  return event.target instanceof Element &&
    Boolean(event.target.closest('.map-preview--embedded'))
}
const mapPreviewFocused = ref(false)
const showScriptTileMenu = computed(
  () => ideScreen.value === 'script' && mapPreviewFocused.value,
)
const gameSize = ref({ width: 0, height: 0 })
const paintPreviewCells = ref<Array<{ x: number; y: number }>>([])
const paintPreviewErase = ref(false)
const roofGhostCells = ref<Array<{ x: number; y: number }>>([])

function createMapPreviewRenderer(canvas: HTMLCanvasElement) {
  return createMapPreviewRendererForMap(canvas, codeMap.value)
}

async function createMapPreviewRendererForMap(
  canvas: HTMLCanvasElement,
  mapId: string,
  mapData?: MapData,
) {
  if (game && !headlessIde.value) {
    return game.createMapPreviewRendererForMap(canvas, mapId, mapData)
  }
  const store = gameData.value
  if (!store) return null
  const document = store.getLoadedMapDocument(mapId) ?? await store.loadMapDocument(mapId)
  if (!document) return null
  const previewMap = document.map
  previewMap.setGameAssets(store.gameAssets)
  const { grounds, decors } = previewMap.collectTileIds()
  await store.ensureTilesLoaded([...new Set([...grounds, ...decors])])
  previewMap.setTileMetas(store.getTileMetas())
  const tiles3d = await buildTiles3D(store.tiles)
  const tileConsumers = new Set<{ setTiles(next: typeof tiles3d): void }>()
  const actorSync = createMapPreviewActorSync({
    map: previewMap,
    gameId: previewMap.data.game,
    getNpcType: (id) => store.npcs?.find((npc) => npc.id === id),
  })
  const renderer = createStandaloneMapPreviewRenderer(canvas, previewMap, tiles3d, {
    floor: () => editorFloor.value,
    wallsVisible: () => wallsVisible.value,
    tileConsumers,
    syncActors: actorSync.sync,
  })
  let currentTiles3d = tiles3d
  let disposed = false
  const stopTiles = store.subscribeTiles(() => {
    void (async () => {
      const next = await buildTiles3D(store.tiles)
      if (disposed) {
        disposeTiles3D(next)
        return
      }
      previewMap.setTileMetas(store.getTileMetas())
      const previous = currentTiles3d
      currentTiles3d = next
      for (const consumer of tileConsumers) consumer.setTiles(next)
      renderer.markDirty()
      disposeTiles3D(previous)
    })()
  })
  const destroy = renderer.destroy.bind(renderer)
  renderer.destroy = () => {
    disposed = true
    stopTiles()
    destroy()
    disposeTiles3D(currentTiles3d)
  }
  return renderer
}

function attachGameplay(host: HTMLElement | null): void {
  gameplayHostAttached.value = host !== null
  gameplayHostElement = host
  if (!game) return
  game.setGameplayHost(host)
  if (!host) game.setIdeOpen(ideOpen.value)
}

async function startMapPlayground(host: HTMLElement): Promise<void> {
  if (headlessIde.value) await ensureGameRuntime()
  const runtime = runtimeGame
  const target = mapPlaygroundHostElement ?? host
  if (!runtime || !target.isConnected) return
  // Attach before loading/switching the map: the runtime releases scripts
  // waiting on the IDE as soon as setGameplayHost is called, and a slow switch
  // must not leave the playground blank.
  runtime.setGameplayHost(target)
  let document = editorDocument
  if (!document && codeMap.value) document = await ensureEditorDocument(codeMap.value)
  if (document && runtime.getCurrentMap() !== document.id) {
    const spawn = document.getMapSpawn()
    await runtime.teleportToMap(document.id, spawn.x, spawn.y, spawn.floor)
  }
  const currentTarget = mapPlaygroundHostElement
  if (currentTarget && currentTarget !== target && currentTarget.isConnected) {
    runtime.setGameplayHost(currentTarget)
  }
}

function attachMapPlayground(host: HTMLElement | null): void {
  mapPlaygroundHostElement = host
  mapPlaygroundHostAttached.value = host !== null
  if (!host) {
    if (!headlessIde.value && game) {
      game.setGameplayHost(null)
      game.setIdeOpen(ideOpen.value)
    }
    return
  }
  if (!headlessIde.value) {
    if (runtimeGame) {
      void startMapPlayground(host)
      return
    }
    if (game) {
      game.setGameplayHost(host)
    }
    return
  }
  void startMapPlayground(host)
}

watch(
  [gameplayHostAttached, mapPlaygroundHostAttached, scriptBreakpointPause, ideOpen],
  () => {
    if (
      gameplayHostAttached.value ||
      mapPlaygroundHostAttached.value ||
      scriptBreakpointPause.value
    ) {
      debugSessionActive.value = true
      return
    }
    if (ideOpen.value) debugSessionActive.value = false
  },
)

function onDocumentFocusIn(event: FocusEvent): void {
  const target = event.target
  if (!(target instanceof Element)) return
  if (target.closest('.map-preview-canvas') || target.closest('.map-preview-menu')) {
    mapPreviewFocused.value = true
  } else if (target.closest('.script-source')) {
    mapPreviewFocused.value = false
  }
}

function onMapTileAction(action: 'interact' | 'walk' | 'edit'): void {
  if (action === 'edit') ideWorkspace.value?.editTileOnMap()
  else ideWorkspace.value?.runTileScript(action)
}

watch(ideScreen, () => {
  mapPreviewFocused.value = false
})

function setPaintPreview(cells: Array<{ x: number; y: number }> | null, erase: boolean): void {
  paintPreviewCells.value = cells ?? []
  paintPreviewErase.value = erase
  game?.setPaintPreview(cells, erase)
}

function setPaintGhost(
  items: Array<{ x: number; y: number; tileId: string; variant: number }> | null,
): void {
  roofGhostCells.value = (items ?? []).map((item) => ({ x: item.x, y: item.y }))
  game?.setPaintGhost(items)
}

/** Rafraîchit le brouillon généré seulement s'il n'a pas de modifications locales. */
function syncMapDraft(): void {
  if (!game || mapSourceDirty) return
  codeMapDraft.value = game.getMapSource()
}

/** Une carte rechargée depuis le serveur remplace tout l'état de l'IDE. */
function reloadIdeFromServer(): void {
  if (!game || !ideOpen.value) return
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = undefined
  }
  if (mapSourceApplyTimer) {
    clearTimeout(mapSourceApplyTimer)
    mapSourceApplyTimer = undefined
  }
  mapSourceDirty = false
  const size = game.getGameSize()
  const tile =
    codeTile.value.x >= 0 &&
    codeTile.value.y >= 0 &&
    codeTile.value.x < size.width &&
    codeTile.value.y < size.height
      ? codeTile.value
      : game.getPlayerCell()
  loadTile(tile)
  ideWorkspaceRevision.value += 1
}

function setEditorDocument(document: MapDocument | null): void {
  stopEditorDocumentSubscription?.()
  stopEditorDocumentSubscription = null
  if (editorDocument && editorDocument !== document) {
    editorDocument.setScriptCompiler(undefined)
  }
  editorDocument = document
  if (document) {
    codeMap.value = document.id
    document.setScriptCompiler(() => {
      if (ideOpen.value) runtimeGame?.setEditorMap(document.map)
    })
    stopEditorDocumentSubscription = document.subscribe(() => {
      editorRevision.value += 1
      runtimeGame?.markMapDocumentDirty()
    })
    if (ideOpen.value) runtimeGame?.setEditorMap(document.map)
  } else {
    runtimeGame?.setEditorMap(null)
  }
  editorRevision.value += 1
}

async function ensureEditorDocument(mapId: string): Promise<MapDocument | null> {
  if (editorDocument?.id === mapId) return editorDocument
  const store = gameData.value
  if (!store) return null
  const document = await store.loadMapDocument(mapId)
  if (!document) return null
  setEditorDocument(document)
  return document
}

function loadTile(tile: { x: number; y: number }): void {
  if (!game) return
  codeTile.value = tile
  gameSize.value = game.getGameSize()
  codeMap.value = editorDocument?.id ?? game.getCurrentMap()
  codeMapSpawn.value = game.getMapSpawn()
  codeMaps.value = game.getMaps()
  if (!floating.value) game.setSelectedTile(tile)
  codeTileInfo.value = game.getTileInfo(tile)
  codeTileNpcs.value = game.getTileNpcs(tile)
  codeScripts.value = game.getTileScripts(tile)
  codeStartup.value = game.getMapStartup()
  syncMapDraft()
  codeMapError.value = null
  codeGlobal.value = game.getGameScript()
  codeUser.value = game.getUserSource()
  codeGlobalError.value = game.validateGameSource(codeGlobal.value)
  codeUserError.value = null
  codeSourceTiles.value = game.getSourceTiles()
  codeTitle.value = game.getTileTitle(tile)
  codeScriptTiles.value = game.getScriptTiles()
  codeTitleTiles.value = game.getTitleTiles()
  codeGameTiles.value = game.getGameTiles()
  codeGameAssets.value = game.getGameAssets()
  codeEffects.value = game.getEffectAssets()
  codeItems.value = game.getScriptItems()
  codeScriptVariables.value = game.getScriptVariables()
  codeGameTilesData.value = game.getTileCatalog()
}

/** En PiP, le jeu pilote l'inspection de case dans l'IDE affiché en arrière-plan. */
function inspectTileFromFloatingGame(tile: { x: number; y: number; floor: number }): void {
  if (!floating.value || !ideOpen.value || !game) return
  if (ideScreen.value !== 'paint') {
    ideScreen.value = 'paint'
  }
  if (paintTool.value !== 'info') selectPaintTool('info')
  if (tile.floor !== editorFloor.value) onPaintFloor(tile.floor)
  loadTile(tile)
  void nextTick(() => mapPreview.value?.scrollToCell(tile))
}

const mapScriptSaveQueues = new Map<string, Promise<string | null>>()

/** Charge la vue source d'une carte pour un onglet de script. */
async function loadMapScriptForTab(mapId: string): Promise<string | null> {
  if (!game || !gameData.value) return null
  if (mapId === codeMap.value) return codeMapDraft.value
  const document = await gameData.value.loadMapDocument(mapId)
  if (!document) return null
  return document.getMapSource()
}

/** Enregistre la vue source d'une carte non chargée, sans changer la carte courante. */
function saveMapScriptForTab(mapId: string, source: string): Promise<string | null> {
  const previous = mapScriptSaveQueues.get(mapId) ?? Promise.resolve(null)
  const next = previous.catch(() => null).then(async () => {
    const store = gameData.value
    if (!store) return 'Unable to load this map.'
    const document = await store.loadMapDocument(mapId)
    if (!document) return 'Unable to load this map.'
    const error = document.applyMapSource(source)
    if (error) return error
    const saved = await document.saveMapNow()
    return saved ? null : 'Unable to save this map.'
  })
  mapScriptSaveQueues.set(mapId, next)
  return next
}

function flushScripts(): void {
  if (!saveTimer) return
  clearTimeout(saveTimer)
  saveTimer = undefined
  if (!game) return
  game.setTileScripts(codeTile.value, codeScripts.value)
  game.setMapStartup(codeStartup.value)
  game.setTileTitle(codeTile.value, codeTitle.value)
  codeScriptTiles.value = game.getScriptTiles()
  codeTitleTiles.value = game.getTitleTiles()
  codeSourceTiles.value = game.getSourceTiles()
  // Le source complet reflète immédiatement un script créé/supprimé par
  // les boutons Walk/Interact.
  syncMapDraft()
  codeMapError.value = null
}

function scheduleScriptsSave(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flushScripts, 350)
}

function changeScripts(scripts: ScriptSlots): void {
  codeScripts.value = scripts
  // Les boutons Walk/Interact créent un script : on l'applique tout de suite
  // pour que le source soit régénéré avant de naviguer dedans.
  scheduleScriptsSave()
  flushScripts()
}

function changeStartup(code: string): void {
  codeStartup.value = code
  scheduleScriptsSave()
}

/** Applique le brouillon de carte au moteur quand il est valide. */
function applyMapSourceDraft(): boolean {
  if (!game || !mapSourceDirty) return true
  const validation = game.validateMapSource(codeMapDraft.value)
  if (validation) {
    codeMapError.value = validation
    return false
  }
  const error = game.applyMapSource(codeMapDraft.value)
  if (error) {
    codeMapError.value = error
    return false
  }
  mapSourceDirty = false
  codeMapError.value = null
  codeStartup.value = game.getMapStartup()
  codeScriptTiles.value = game.getScriptTiles()
  codeSourceTiles.value = game.getSourceTiles()
  codeTileNpcs.value = game.getTileNpcs(codeTile.value)
  codeScriptVariables.value = game.getScriptVariables()
  return true
}

/** Parse la vue carte pendant l'édition et applique dès qu'elle est valide. */
function changeMapSource(code: string): void {
  if (!game) return
  codeMapDraft.value = code
  mapSourceDirty = true
  codeMapError.value = game.validateMapSource(code)
  if (mapSourceApplyTimer) clearTimeout(mapSourceApplyTimer)
  if (codeMapError.value) return
  mapSourceApplyTimer = setTimeout(() => {
    mapSourceApplyTimer = undefined
    applyMapSourceDraft()
  }, 300)
}

/** Applique le brouillon validé au moment de quitter l'éditeur. */
function commitMapSource(): boolean {
  if (mapSourceApplyTimer) {
    clearTimeout(mapSourceApplyTimer)
    mapSourceApplyTimer = undefined
  }
  return applyMapSourceDraft()
}

function isMapDocumentDirty(mapId: string): boolean {
  return Boolean(game && mapId === game.getCurrentMap() && game.hasUnsavedMapChanges())
}

async function flushBeforePublish(): Promise<boolean> {
  flushScripts()
  if (!commitMapSource()) return false
  await flushGlobalCode()
  await flushUserCode()
  if (gameData.value && !(await gameData.value.flushMapDocuments())) return false
  return true
}

async function saveMapDocument(mapId: string): Promise<boolean> {
  if (!game) return false
  if (mapId === codeMap.value) {
    if (!commitMapSource()) return false
    flushScripts()
    return game.saveMapNow()
  }
  const store = gameData.value
  if (!store) return false
  const document = store.getLoadedMapDocument(mapId) ?? await store.loadMapDocument(mapId)
  if (!document) return false
  return document.saveMapNow()
}

function discardMapDocument(mapId: string): void {
  if (!game || mapId !== game.getCurrentMap()) return
  if (mapSourceApplyTimer) {
    clearTimeout(mapSourceApplyTimer)
    mapSourceApplyTimer = undefined
  }
  mapSourceDirty = false
  codeMapDraft.value = game.getMapSource()
  codeMapError.value = null
  game.discardMapChanges()
}

async function renameMapDocument(mapId: string, rawName: string): Promise<boolean> {
  if (!game) return false
  const name = rawName.trim().slice(0, 80)
  if (!name) {
    console.error(`[autosave] map "${mapId}" rename failed: a name is required`)
    return false
  }
  const store = gameData.value
  if (!store) {
    console.error(`[autosave] map "${mapId}" rename failed: game data unavailable`)
    return false
  }
  try {
    const source = mapId === game.getCurrentMap()
      ? store.map.toData()
      : await store.loadMapData(mapId, { fresh: true })
    if (!source) {
      console.error(`[autosave] map "${mapId}" rename failed: map unavailable`)
      return false
    }
    const updated = await game.updateMapOption({
      mapId,
      name,
      music: source.music ?? '',
      width: source.size.x,
      height: source.size.y,
      anchor: 'center',
      category: source.category,
      tags: source.tags,
      custom: source.custom,
    })
    if (!updated) {
      console.error(`[autosave] map "${mapId}" rename failed`, { name })
      return false
    }
    codeMaps.value = game.getMaps()
    return true
  } catch (error) {
    console.error(`[autosave] map "${mapId}" rename failed`, error)
    return false
  }
}

async function saveMapDocumentAs(mapId: string, name: string): Promise<string | null> {
  if (!game) return null
  if (mapId === codeMap.value) {
    if (!commitMapSource()) return null
    flushScripts()
    if (!(await game.saveMapNow())) return null
  } else {
    const document = gameData.value?.getLoadedMapDocument(mapId)
    if (document?.hasUnsavedMapChanges() && !(await document.saveMapNow())) return null
  }
  const id = await game.duplicateMapOption(mapId, name)
  if (id) codeMaps.value = game.getMaps()
  return id
}

async function deleteMapDocument(mapId: string): Promise<boolean> {
  if (!game) return false
  if (!(await game.deleteMapOption(mapId))) return false
  codeMaps.value = game.getMaps()
  return true
}

function changeGlobal(code: string): void {
  codeGlobal.value = code
  codeGlobalError.value = game?.validateGameSource(code) ?? null
  // Invalid sources are still persisted as drafts. Only the live runtime
  // script is left on the last valid version until the source compiles.
  if (!codeGlobalError.value) game?.setGameScript(code)
  if (globalSaveTimer) clearTimeout(globalSaveTimer)
  globalSaveTimer = setTimeout(() => {
    globalSaveTimer = undefined
    void game?.saveGameScript(codeGlobal.value).then((saved) => {
      if (!saved) console.error('[autosave] global script failed')
      if (game) codeScriptVariables.value = game.getScriptVariables()
    })
  }, 500)
}

async function flushGlobalCode(): Promise<void> {
  if (!globalSaveTimer) return
  clearTimeout(globalSaveTimer)
  globalSaveTimer = undefined
  await game?.saveGameScript(codeGlobal.value)
}

function changeUser(code: string): void {
  codeUser.value = code
  codeUserError.value = game?.validateUserSource(code) ?? null
  if (codeUserError.value) return
  if (userSaveTimer) clearTimeout(userSaveTimer)
  userSaveTimer = setTimeout(() => {
    userSaveTimer = undefined
    void game?.saveUserSource(codeUser.value).then((saved) => {
      if (!saved) console.error('[autosave] player script failed')
    })
  }, 500)
}

async function flushUserCode(): Promise<void> {
  if (!userSaveTimer) return
  clearTimeout(userSaveTimer)
  userSaveTimer = undefined
  await game?.saveUserSource(codeUser.value)
}

function getNpcPlacements(characterId: string): Array<{ x: number; y: number; floor: number; map: string }> {
  return game?.getNpcPlacements(characterId) ?? []
}

function getPlayerPlacement(): { x: number; y: number; floor: number; map: string } | null {
  return game?.getPlayerPlacement() ?? null
}

async function applyCurrentVariable(change: {
  namespace: 'game' | 'player' | 'map'
  name: string
  value: VarValue
  mapId?: string
}): Promise<void> {
  await game?.applyCurrentVariable(change.namespace, change.name, change.value, change.mapId)
  if (game) codeScriptVariables.value = game.getScriptVariables()
}

function applyCurrentInventory(stacks: ItemStack[]): void {
  game?.applyCurrentInventory(stacks)
  if (game) codeScriptVariables.value = game.getScriptVariables()
}

async function deleteCurrentVariable(change: {
  namespace: 'game' | 'player' | 'map'
  name: string
  mapId?: string
}): Promise<void> {
  await game?.deleteCurrentVariable(change.namespace, change.name, change.mapId)
  if (game) codeScriptVariables.value = game.getScriptVariables()
}

function changeTitle(title: string): void {
  codeTitle.value = title
  scheduleScriptsSave()
}

async function navigateCode(tile: {
  x: number
  y: number
  floor?: number
  reveal?: boolean
  map?: string
}): Promise<void> {
  if (tile.map && game && game.getCurrentMap() !== tile.map) {
    await onEditMap(tile.map)
  }
  if (!insideGame(tile)) return
  if (tile.floor !== undefined && tile.floor !== editorFloor.value) {
    if (game) game.setPaintFloor(tile.floor)
    else editorFloor.value = tile.floor
    paintUndo = []
    paintSnapshot.clear()
    paintCanUndo.value = false
    paintCanRedo.value = false
    paintRedo = []
  }
  flushScripts()
  loadTile(tile)
  if (tile.reveal) {
    void ideWorkspace.value?.revealTileFunction({ ...tile, floor: editorFloor.value })
  }
}

function refreshGameAssets(): void {
  const store = gameData.value
  if (!game) {
    if (!store) return
    codeGameTilesData.value = store.getTileCatalog()
    codeGameAssets.value = store.gameAssets
    codeGameTiles.value = []
    return
  }
  codeGameAssets.value = game.getGameAssets()
  codeGameTilesData.value = game.getTileCatalog()
  codeGameTiles.value = game.getGameTiles()
  if (codeTileInfo.value) codeTileInfo.value = game.getTileInfo(codeTile.value)
}

async function refreshAudioAssets(): Promise<void> {
  const store = gameData.value
  if (!store) return
  // L'éditeur doit pouvoir ouvrir tous les sons du jeu.
  const gameAudio = await store.loadAudioCatalog()
  const assets = gameAudio ?? store.audio
  audioAssets.value = assets.map((asset) => ({
    id: asset.id,
    name: asset.name,
    kind: asset.kind,
    volume: asset.volume,
    loop: asset.loop,
    license: asset.license,
    category: asset.category,
    tags: asset.tags,
    custom: asset.custom,
    source: asset.source,
    url: asset.source.type === 'file' || asset.source.type === 'midi'
      ? store.audioUrl(asset)
      : '',
  }))
}

function nextAudioId(kind: 'music' | 'sound'): string {
  const taken = new Set([
    ...audioAssets.value.map((asset) => asset.id),
    ...(game?.getAudioAssets() ?? []).map((asset) => asset.id),
  ])
  let index = 1
  while (taken.has(`${kind}_${index}`)) index += 1
  return `${kind}_${index}`
}

function nextEffectId(): string {
  const taken = new Set(codeEffects.value.map((effect) => effect.id))
  let index = 1
  while (taken.has(`effect_${index}`)) index += 1
  return `effect_${index}`
}

async function saveEffectAsset(input: {
  name: string
  pngDataUrl: string
  frames: number
  fps: number
  loop: boolean
  frameWidth: number
  frameHeight: number
  sound?: string
}): Promise<GameEffectAsset | null> {
  const store = gameData.value
  if (!store) return null
  const id = nextEffectId()
  const frames = Math.max(1, Math.round(input.frames))
  const fps = Math.max(1, input.fps)
  const meta: GameEffectAsset = {
    format: 'codefun-effect@1',
    id,
    name: input.name.trim().slice(0, 80) || id,
    kind: 'image',
    duration: frames / fps,
    frames,
    fps,
    loop: input.loop,
    frameWidth: Math.max(1, Math.round(input.frameWidth)),
    frameHeight: Math.max(1, Math.round(input.frameHeight)),
    ...(input.sound ? { sound: input.sound } : {}),
  }
  const saved = await store.saveEffect(meta, input.pngDataUrl)
  if (!saved) return null
  game?.registerGameEffect(saved)
  codeEffects.value = summarizeGameEffects(gameId.value, store.effects)
  return saved
}

async function saveImageAssetEffect(input: {
  name: string
  sourceAsset: string
  sourceVariant: number
  sourceVariants: number
  frames: number
  fps: number
  loop: boolean
  frameWidth: number
  frameHeight: number
  duration: number
}): Promise<GameEffectAsset | null> {
  const store = gameData.value
  if (!store) return null
  const id = nextEffectId()
  const meta: GameEffectAsset = {
    format: 'codefun-effect@1',
    id,
    name: input.name.trim().slice(0, 80) || id,
    kind: 'image',
    duration: Math.max(0.1, Number(input.duration) || 0.5),
    frames: Math.max(1, Math.round(input.frames)),
    fps: Math.max(1, Number(input.fps) || 5),
    loop: input.loop,
    frameWidth: Math.max(1, Math.round(input.frameWidth)),
    frameHeight: Math.max(1, Math.round(input.frameHeight)),
    sourceAsset: input.sourceAsset,
    sourceVariant: Math.max(0, Math.round(input.sourceVariant)),
    sourceVariants: Math.max(1, Math.round(input.sourceVariants)),
  }
  const saved = await store.saveEffect(meta)
  if (!saved) return null
  game?.registerGameEffect(saved)
  codeEffects.value = summarizeGameEffects(gameId.value, store.effects)
  return saved
}

async function saveJsEffectAsset(input: {
  name: string
  preset: string
  duration: number
  params?: Record<string, unknown>
}): Promise<GameEffectAsset | null> {
  const store = gameData.value
  if (!store) return null
  const id = nextEffectId()
  const meta: GameEffectAsset = {
    format: 'codefun-effect@1',
    id,
    name: input.name.trim().slice(0, 80) || id,
    kind: 'js',
    duration: Math.max(0.1, Number(input.duration) || 0.5),
    preset: input.preset,
    ...(input.params && Object.keys(input.params).length ? { params: { ...input.params } } : {}),
  }
  const saved = await store.saveEffect(meta)
  if (!saved) return null
  game?.registerGameEffect(saved)
  codeEffects.value = summarizeGameEffects(gameId.value, store.effects)
  return saved
}

async function saveFilterEffect(meta: GameEffectAsset): Promise<GameEffectAsset | null> {
  const store = gameData.value
  if (!store) return null
  const saved = await store.saveEffect(meta)
  if (!saved) return null
  game?.registerGameEffect(saved)
  codeEffects.value = summarizeGameEffects(gameId.value, store.effects)
  void game?.refreshUsageFilters()
  return saved
}

async function deleteFilterEffect(id: string): Promise<boolean> {
  const store = gameData.value
  if (!store) return false
  const deleted = await store.deleteEffect(id)
  if (!deleted) return false
  game?.unregisterGameEffect(id)
  codeEffects.value = summarizeGameEffects(gameId.value, store.effects)
  void game?.refreshUsageFilters()
  return true
}

async function uploadAudioAsset(input: {
  kind: 'music' | 'sound'
  name: string
  extension: string
  data: ArrayBuffer
  mime?: string
  loop?: boolean
  license?: string
}): Promise<GameAudioAsset | null> {
  const store = gameData.value
  if (!store) return null
  await refreshAudioAssets()
  const id = nextAudioId(input.kind)
  const saved = await store.uploadAudio(id, input.kind, input)
  if (!saved) return null
  await refreshAudioAssets()
  return saved
}

async function saveAudioAsset(
  payload: ZzfxSavePayload,
  assetId: string | null,
  forceNew = false,
): Promise<GameAudioAsset | null> {
  const store = gameData.value
  if (!store) return null
  if (forceNew || !assetId) await refreshAudioAssets()
  const existing = assetId
    ? audioAssets.value.find((asset) => asset.id === assetId)
    : null
  const kind = forceNew || !assetId ? payload.kind : existing?.kind ?? payload.kind
  const id = forceNew || !assetId ? nextAudioId(kind) : assetId
  const parts = payload.parts?.map((part) => normalizeZzfxParams(part))
  const meta: GameAudioAsset = {
    format: 'codefun-audio@1',
    id,
    name: payload.name.trim().slice(0, 80) || id,
    kind,
    source:
      parts && parts.length > 1
        ? { type: 'zzfx-sequence', parts }
        : { type: 'zzfx', params: normalizeZzfxParams(payload.params) },
    volume: Math.min(1, Math.max(0, payload.volume)),
    loop: payload.loop,
    license: payload.license.trim() || 'ZzFX',
    ...(payload.category ? { category: payload.category.trim() } : {}),
    ...(payload.tags?.length ? { tags: [...payload.tags] } : {}),
    ...(payload.custom && Object.keys(payload.custom).length
      ? { custom: { ...payload.custom } }
      : {}),
  }
  const saved = await store.saveAudio(meta)
  if (!saved) return null
  await refreshAudioAssets()
  return saved
}

async function deleteAudioAsset(
  kind: 'music' | 'sound',
  assetId: string,
): Promise<boolean> {
  const store = gameData.value
  if (!store) return false
  const deleted = await store.deleteAudio(kind, assetId)
  if (!deleted) return false
  await refreshAudioAssets()
  return true
}

async function refreshNpcs(): Promise<void> {
  if (!game) return
  await game.refreshNpcs()
  codeTileNpcs.value = game.getTileNpcs(codeTile.value)
}

async function assignNpcFromChoice(characterId: string): Promise<void> {
  if (!game) return
  game.setTileNpc(codeTile.value, characterId)
  await refreshNpcs()
  codeScriptTiles.value = game.getScriptTiles()
  codeSourceTiles.value = game.getSourceTiles()
  syncMapDraft()
  codeMapError.value = null
}

async function removeNpcFromTile(): Promise<void> {
  if (!game) return
  game.removeTileNpc(codeTile.value)
  await refreshNpcs()
  codeScriptTiles.value = game.getScriptTiles()
  codeSourceTiles.value = game.getSourceTiles()
  syncMapDraft()
  codeMapError.value = null
}

function changeNpcEngagement(engage: number, action: string): void {
  if (!game) return
  game.setTileNpcEngagement(codeTile.value, engage, action)
  codeTileNpcs.value = game.getTileNpcs(codeTile.value)
  codeScriptTiles.value = game.getScriptTiles()
  codeSourceTiles.value = game.getSourceTiles()
  syncMapDraft()
  codeMapError.value = null
}

function changeNpcHostile(hostile: boolean): void {
  if (!game) return
  game.setTileNpcHostile(codeTile.value, hostile)
  codeTileNpcs.value = game.getTileNpcs(codeTile.value)
  codeScriptTiles.value = game.getScriptTiles()
  codeSourceTiles.value = game.getSourceTiles()
  syncMapDraft()
  codeMapError.value = null
}

function changeNpcScripts(slots: { interact: string; movement: string }): void {
  if (!game) return
  game.setTileNpcScripts(codeTile.value, slots)
  codeTileNpcs.value = game.getTileNpcs(codeTile.value)
  codeScriptTiles.value = game.getScriptTiles()
  codeSourceTiles.value = game.getSourceTiles()
  syncMapDraft()
  codeMapError.value = null
}

function tileUrl(id: string): string | undefined {
  const imageId = gameData.value?.imageIdForUsage(id) ?? id
  return codeGameTilesData.value.find((tile) => tile.id === imageId)?.url
}

function openAssetEditor(
  target: { x: number; y: number } | null,
  asset: GameAsset | null = null,
  kind: GameAssetKind = asset?.kind ?? 'decor',
  variant = 0,
): void {
  if (!game) return
  codeGameAssets.value = game.getGameAssets()
  const count = codeGameTilesData.value.filter((tile) => tile.kind === kind).length
  const imageId = asset ? (gameData.value?.imageIdForUsage(asset.id) ?? asset.id) : null
  assetEditorKind.value = kind
  const isOverlay = Boolean(imageId && codeGameTilesData.value.find((item) => item.id === imageId)?.layer === 'surface')
  assetEditorLabel.value = isOverlay ? 'surface' : kind === 'ground' ? 'ground' : 'decoration'
  assetEditorForceOpaque.value = kind === 'ground' && !isOverlay
  assetEditorPng.value = asset ? (tileUrl(asset.id) ?? null) : null
  // Le nom ne fige pas la taille : elle se choisit dans l'éditeur.
  assetEditorName.value = asset?.name ?? `${kind === 'ground' ? 'Ground' : 'Decoration'} ${count + 1}`
  assetEditorId.value = imageId
  assetEditorProposedId.value = imageId ? null : game.nextImageId(kind)
  const tile = imageId ? codeGameTilesData.value.find((item) => item.id === imageId) : undefined
  assetEditorCollision.value = tile ? tile.collision : null
  assetEditorVariantCollisions.value = tile?.variantCollisions ?? null
  assetEditorCell.value = tile
    ? {
        w: tile.w,
        h: tile.h,
        anim: Math.max(1, tile.anim),
        variants: Math.max(1, tile.variants),
        variant,
        autotile: tile.autotile,
        orientation: tile.orientation,
        tileCenter: tile.tileCenter,
        tags: tile.tags,
        mapUsage: tile.mapUsage,
        usages: tile.usages,
        walkSound: tile.walkSound,
        walkCost: tile.walkCost ?? 1,
        fps: tile.fps,
        loop: tile.loop,
        dither: tile.dither ?? 'bayer2',
      }
    : {
        w: 32,
        h: 32,
        anim: 1,
        variants: 1,
        variant: 0,
        orientation: 'vertical',
        tileCenter: { x: TILE / 2, y: TILE / 2 },
        walkCost: 1,
        fps: 4,
        loop: true,
        dither: 'bayer2',
      }
  assetEditorTarget.value = target
  assetEditorOpen.value = true
  game.setActive(false)
  syncLocationUrl()
}

function createDecor(): void {
  flushScripts()
  openAssetEditor(codeTile.value, null, 'decor')
}

function createGround(): void {
  flushScripts()
  openAssetEditor(codeTile.value, null, 'ground')
}

/** Ouvre l'éditeur sur l'asset du jeu utilisé par la case. */
function editAssetInGame(
  id: string | null,
  target: { x: number; y: number },
  variant = 0,
): void {
  const imageId = id ? (gameData.value?.imageIdForUsage(id) ?? id) : null
  const tile = imageId ? codeGameTilesData.value.find((item) => item.id === imageId) : undefined
  if (!tile) return
  flushScripts()
  openAssetEditor(
    target,
    { id: tile.id, name: tile.name, solid: tile.solid, kind: tile.kind },
    tile.kind,
    variant,
  )
}

function editCaseGround(): void {
  editAssetInGame(
    codeTileInfo.value?.groundId ?? null,
    codeTile.value,
    codeTileInfo.value?.groundVariant ?? 0,
  )
}

function editCaseSurface(): void {
  editAssetInGame(
    codeTileInfo.value?.surfaceId ?? null,
    codeTile.value,
    codeTileInfo.value?.surfaceVariant ?? 0,
  )
}

function editCaseDecor(): void {
  editAssetInGame(
    codeTileInfo.value?.decorId ?? null,
    codeTile.value,
    codeTileInfo.value?.decorVariant ?? 0,
  )
}

async function saveGameAsset(
  payload: BitmapSavePayload,
  forceNew = false,
): Promise<boolean> {
  if (!game) {
    console.error('[autosave] image asset failed: game unavailable')
    return false
  }
  const target = assetEditorTarget.value
  const existing = assetEditorId.value
  const context = `image asset "${existing ?? (payload.name || 'new')}"`
  try {
    const saved = existing && !forceNew
      ? await game.updateGameAsset(existing, payload)
      : await game.createGameAsset({
          ...payload,
          collision: payload.kind === 'ground' ? false : payload.collision,
          kind: payload.kind ?? assetEditorKind.value,
          width: payload.width,
          height: payload.height,
        })
    if (!saved) {
      console.error(`[autosave] ${context} failed`, {
        name: payload.name,
        kind: payload.kind,
        forceNew,
      })
      return false
    }
    if (!existing || forceNew) {
      assetEditorId.value = saved.id
      assetEditorProposedId.value = null
    }
    if (target) {
      const current = game.getTileInfo(target)
      const onSameSlot =
        saved.kind === 'ground' ? current.groundId === saved.id : current.decorId === saved.id
      // Editing the ground/decor of a cell keeps the same asset in place.
      if (!onSameSlot) {
        if (saved.kind === 'ground') game.setGround(target, saved.id)
        else game.setDecor(target, saved.id)
      }
    }
    refreshGameAssets()
    if (ideOpen.value) loadTile(codeTile.value)
    return true
  } catch (error) {
    console.error(`[autosave] ${context} failed`, error)
    return false
  }
}

async function saveCharLayerDocument(payload: BitmapSavePayload): Promise<boolean> {
  const target = charEditTarget.value
  if (!target) {
    console.error('[autosave] character layer failed: no active layer')
    return false
  }
  return saveCharLayer(payload, target)
}

async function saveImageAsset(
  payload: BitmapSavePayload,
  assetId: string | null,
  forceNew = false,
): Promise<GameAsset | null> {
  const store = gameData.value
  if (!store) return null
  let saved: GameAsset | null = null
  try {
    if (game) {
      saved = assetId && !forceNew
        ? await game.updateGameAsset(assetId, payload)
        : await game.createGameAsset({
            ...payload,
            collision: payload.kind === 'ground' ? false : payload.collision,
            kind: payload.kind ?? 'decor',
            width: payload.width,
            height: payload.height,
          })
    } else {
      const input = {
        ...payload,
        collision: payload.kind === 'ground' ? false : payload.collision,
        kind: payload.kind ?? 'decor',
      }
      const result = assetId && !forceNew
        ? await store.updateImage(assetId, input)
        : await store.createImage(input)
      saved = result?.asset ?? null
    }
  } catch (error) {
    console.error('[assets] image save failed', error)
    return null
  }
  if (!saved) {
    console.error('[assets] image save failed', {
      assetId,
      forceNew,
      name: payload.name,
      kind: payload.kind,
    })
    return null
  }
  refreshGameAssets()
  if (ideOpen.value) loadTile(codeTile.value)
  return saved
}

async function deleteImageAsset(assetId: string): Promise<boolean> {
  const store = gameData.value
  if (!store) return false
  const deleted = game ? await game.deleteGameAsset(assetId) : await store.deleteAsset(assetId)
  if (!deleted) return false
  refreshGameAssets()
  if (ideOpen.value) loadTile(codeTile.value)
  return true
}

function finishAssetEditor(): void {
  // L'IDE de case reste ouvert : on lui rend le focus et on garde la case
  // éditée centrée dans la moitié visible. Ne pas appeler resume() ici,
  // sinon la caméra recentre le joueur sur la fenêtre complète.
  if (ideOpen.value) {
    syncIdeState()
  } else game?.resume()
}

function closeAssetEditor(): void {
  assetEditorOpen.value = false
  assetEditorTarget.value = null
  assetEditorId.value = null
  assetEditorProposedId.value = null
  syncLocationUrl()
  finishAssetEditor()
}

function charFileUrl(request: Pick<CharEditRequest, 'setId' | 'folder' | 'file'>, version = 0): string {
  const set = encodeURIComponent(request.setId)
  const folder = encodeURIComponent(request.folder)
  const game = encodeURIComponent(gameId.value)
  return withGameVersion(`/api/chars/${set}/${folder}/${encodeURIComponent(request.file)}?game=${game}&v=${version}`)
}

/** Ouvre l'éditeur bitmap sur la couche de personnage choisie. */
async function editCharLayer(request: CharEditRequest): Promise<void> {
  charEditTarget.value = request
  charSkinMeta.value = {}
  if (request.folder === '00Skin') {
    charSkinMeta.value = await gameData.value?.loadCharSkinMetaData(
      request.setId,
      request.folder,
      request.file,
    ) ?? {}
  }
  charEditorPng.value = charFileUrl(request, charRevision.value)
  charEditorTitle.value = `${request.label} - ${displayName(request.file)}`
  charEditorVariants.value = request.variants
  charEditorOpen.value = true
  syncLocationUrl()
}

function closeCharEditor(): void {
  charEditorOpen.value = false
  charEditTarget.value = null
  syncLocationUrl()
}

async function saveCharLayer(
  payload: {
    png: string
    collision?: Collision
    tileCenter?: TileCenter | null
    variantNames?: string[]
  },
  targetOverride?: CharEditRequest,
): Promise<boolean> {
  const target = targetOverride ?? charEditTarget.value
  if (!target) return false
  try {
    if (DEBUG.ASSETS) {
      console.log('[debug][assets] save char layer', { target, payload })
    }
    await gameData.value?.saveCharLayerFileData(target.setId, target.folder, target.file, payload.png)
    if (target.folder === '00Skin') {
      const zone = payload.collision
      const box = zone === false ? null : Array.isArray(zone) ? zone[0] ?? null : zone
      await gameData.value?.saveCharSkinMetaData(target.setId, target.folder, target.file, {
        exclusionZone: box ? { ...box } : null,
        tileCenter: payload.tileCenter ? { ...payload.tileCenter } : null,
      })
    }
    // Les frames composées et leur anchor sont en cache : une retouche de
    // skin doit les reconstruire immédiatement.
    clearCharacterAssetCache()
    try {
      const appearance = await GameData.loadPlayerAppearance()
      await game?.setPlayerAppearance(appearance)
      await game?.refreshNpcs()
    } catch (reason) {
      // La couche est déjà enregistrée. Un jeu sans charset (ou avec une
      // apparence de joueur héritée d'un autre jeu) ne doit pas faire échouer
      // la sauvegarde ni bloquer l'éditeur.
      console.warn('[personnages] rafraîchissement de l’apparence ignoré', reason)
    }
    if (!targetOverride) {
      charEditorOpen.value = false
      charEditTarget.value = null
    }
    charRevision.value += 1
    syncLocationUrl()
    return true
  } catch (reason) {
    console.error('[personnages]', reason)
    return false
  }
}

/** Enregistre une couche éditée depuis la bibliothèque de charsets. */
async function saveCharLayerFromIde(
  request: CharEditRequest,
  payload: BitmapSavePayload,
): Promise<boolean> {
  return saveCharLayer(payload, request)
}

const onPageHide = (): void => {
  flushScripts()
  void flushGlobalCode()
  void flushUserCode()
}

async function openIdeForRoute(route: IdeRoute, options: { sync?: boolean } = {}): Promise<void> {
  if (!game) return
  applyingRoute = true
  try {
    ideRoute.value = route
    if (!ideOpen.value) await openIde('workspace')
    if (!ideOpen.value) return
    await nextTick()
    ideScreen.value = 'workspace'
  } finally {
    applyingRoute = false
  }
  if (options.sync) syncLocationUrl()
}

function onIdeViewChange(route: IdeRoute): void {
  if (applyingRoute) return
  if (headlessIde.value && !isImagesIdeRoute(route)) {
    if (isPlaygroundIdeRoute(route)) {
      ideRoute.value = route
      syncLocationUrl()
      void ensureGameRuntime()
      return
    }
    if (isMapIdeRoute(route)) {
      ideRoute.value = route
      syncLocationUrl()
      void ensureHeadlessMapEditor(route)
      return
    }
    if (isCharacterIdeRoute(route)) {
      ideRoute.value = route
      syncLocationUrl()
      return
    }
    if (isItemIdeRoute(route)) {
      ideRoute.value = route
      syncLocationUrl()
      return
    }
    if (isAudioIdeRoute(route) || isEffectIdeRoute(route)) {
      ideRoute.value = route
      syncLocationUrl()
      void ensureHeadlessAudioEffects(route)
      return
    }
    if (isScriptIdeRoute(route)) {
      if (!game && gameData.value) {
        game = createHeadlessEditorGame(gameData.value)
      }
      if (game) {
        codeGlobal.value = game.getGameScript()
        codeUser.value = game.getUserSource()
        codeItems.value = game.getScriptItems()
        codeScriptVariables.value = game.getScriptVariables()
      }
      ideRoute.value = route
      syncLocationUrl()
      void ensureHeadlessWorkspaceData()
      return
    }
    navigateToFullRoute(route)
    return
  }
  if (headlessIde.value && isImagesIdeRoute(route)) syncHeadlessImageCache()
  ideRoute.value = route
  syncLocationUrl()
}

async function openIdeOnCurrentMap(): Promise<void> {
  if (!game) return
  const mapId = runtimeGame?.getCurrentMap() ?? codeMap.value
  await openIdeForRoute({ screen: 'map', mapId, view: 'design' }, { sync: true })
}

/** Applies the game route currently present in the browser URL. */
async function applyLocationRoute(ide: IdeRoute | null): Promise<void> {
  if (!game) return
  applyingRoute = true
  try {
    if (!ide) {
      if (assetEditorOpen.value) {
        assetEditorOpen.value = false
        assetEditorTarget.value = null
        assetEditorId.value = null
        finishAssetEditor()
      }
      if (charEditorOpen.value) {
        charEditorOpen.value = false
        charEditTarget.value = null
      }
      if (ideOpen.value) {
        hideIdeSurface()
      }
      ideRoute.value = null
      return
    }
    await openIdeForRoute(ide)
  } finally {
    applyingRoute = false
  }
}

function sameIdeLocation(left: IdeRoute | null, right: IdeRoute | null): boolean {
  if (left === right) return true
  if (!left || !right || left.screen !== right.screen) return false
  switch (left.screen) {
    case 'gameScript':
      return true
    case 'libraryScript':
      return right.screen === 'libraryScript' &&
        left.libraryId === right.libraryId && left.mapId === right.mapId
    case 'list':
      return right.screen === 'list' && left.list === right.list
    case 'character':
      return right.screen === 'character' &&
        left.list === right.list && left.id === right.id
    case 'item':
      return right.screen === 'item' && left.itemId === right.itemId
    case 'sound':
      return right.screen === 'sound' && left.assetId === right.assetId
    case 'characterLayer':
      return right.screen === 'characterLayer' &&
        left.setId === right.setId &&
        left.folder === right.folder &&
        left.file === right.file
    case 'map':
      return right.screen === 'map' &&
        left.mapId === right.mapId &&
        (left.view ?? 'design') === (right.view ?? 'design')
    case 'image':
      return right.screen === 'image' && left.assetId === right.assetId
    case 'effect':
      return right.screen === 'effect' && left.effectId === right.effectId
  }
}

function onRouteLocationChange(): void {
  const route = currentRoute.value
  if (route.kind !== 'game' || route.ident.saveId !== props.saveId) return
  if (sameIdeLocation(route.ide, ideRoute.value)) return
  if (headlessIde.value) {
    window.location.reload()
    return
  }
  void applyLocationRoute(route.ide)
}

watch(() => currentRoute.value, onRouteLocationChange)

async function createRuntimeGame(
  hostEl: HTMLElement,
  me: Awaited<ReturnType<typeof GameData.loadPlayerProfile>>,
  appearance: NpcAppearance,
  store?: GameData,
): Promise<GameHandle> {
  return createGame(hostEl, {
    ...(store ? { gameData: store } : {}),
    saveId: props.saveId,
    game: gameId.value,
    version: props.version,
    appearance,
    playerName: me?.name,
    musicVolume: me?.settings?.musicVolume,
    soundVolume: me?.settings?.soundVolume,
    darkenTileEdges: me?.settings?.darkenTileEdges,
    onVolumesChange: (volumes) => {
      void GameData.savePlayerProfile({ settings: volumes })
    },
    onDarkenTileEdgesChange: (enabled) => {
      void GameData.savePlayerProfile({ settings: { darkenTileEdges: enabled } })
    },
    onOpenEditor: () => {
      openAssetEditor(null, null, 'decor')
    },
    onMapReloaded: () => reloadIdeFromServer(),
    onExitToStart: backToGames,
    onOpenIde: () => {
      void openIde('paint')
    },
    onFloatingChange,
    onTileTargeted: inspectTileFromFloatingGame,
    onScriptLog: (entry) => pushScriptLog(entry.level, entry.message),
    onScriptBreakpointChange: (pause) => {
      scriptBreakpointPause.value = pause
      if (pause) {
        pushScriptLog(
          'info',
          `Paused at line ${pause.editorLine ?? pause.line}`,
        )
      }
    },
    onFatalError: (message) => {
      error.value = message
      game?.destroy()
      game = null
      runtimeGame = null
      setEditorDocument(null)
      bootDone()
    },
  })
}

async function bootHeadlessIde(route: IdeRoute): Promise<void> {
  headlessIde.value = true
  bootProgress(48, 'Loading editor…')
  try {
    const store = await traceBootPhase('Loading editor data', GameData.loadForEditor(gameId.value))
    gameData.value = store
    codeMaps.value = store.maps
    codeMap.value = store.maps[0]?.id ?? ''
    if (isImagesIdeRoute(route)) await preloadHeadlessImages(store)
    codeGameTilesData.value = store.getTileCatalog()
    codeGameAssets.value = store.gameAssets
    codeGameTiles.value = []
    codeEffects.value = []
    codeItems.value = []
    codeScriptVariables.value = []
    codeTileInfo.value = null
    codeTileNpcs.value = []
    codeScripts.value = { walk: '', interact: '' }
    codeStartup.value = ''
    codeMapDraft.value = ''
    codeGlobal.value = ''
    codeUser.value = ''
    codeSourceTiles.value = []
    codeScriptTiles.value = []
    codeTitleTiles.value = []
    codeTitle.value = ''
    codeMapSpawn.value = null
    if (isMapIdeRoute(route) || isScriptIdeRoute(route)) {
      game = createHeadlessEditorGame(store)
      const mapId = route.screen === 'map' ? route.mapId : store.maps[0]?.id
      const document = mapId ? await ensureEditorDocument(mapId) : null
      if (document) {
        await loadHeadlessScriptCatalogs()
        codeMap.value = document.id
        refreshGameAssets()
        if (route.screen === 'map' || isScriptIdeRoute(route)) {
          const spawn = document.getMapSpawn()
          loadTile({ x: spawn.x, y: spawn.y })
          loadPaintPalette()
        }
      }
    }
    if (isAudioIdeRoute(route) || isEffectIdeRoute(route)) {
      await ensureHeadlessAudioEffects(route)
    }
    ideRoute.value = route
    ideScreen.value = 'workspace'
    ideMounted.value = true
    ideOpen.value = true
    showIdeSurface()
    bootDone()
    if (isImagesIdeRoute(route)) syncHeadlessImageCache()
    await nextTick()
    restoreIdeFocus()
  } catch (reason) {
    error.value = reason instanceof Error
      ? reason.message
      : 'Unable to open the editor.'
    headlessIde.value = false
    bootDone()
  }
}

async function ensureHeadlessMapEditor(route: IdeRoute): Promise<void> {
  const store = gameData.value
  if (!store) return
  if (!game) game = createHeadlessEditorGame(store)
  const requestedMap = route.screen === 'map'
    ? route.mapId
    : (codeMap.value || store.maps[0]?.id || store.map.data.id)
  const document = requestedMap ? await ensureEditorDocument(requestedMap) : null
  if (!document) return
  await loadHeadlessScriptCatalogs()
  codeMap.value = document.id
  refreshGameAssets()
  if (route.screen === 'map') {
    const spawn = document.getMapSpawn()
    loadTile({ x: spawn.x, y: spawn.y })
    loadPaintPalette()
  }
  if (mapPlaygroundHostElement) {
    attachMapPlayground(mapPlaygroundHostElement)
  }
}

async function loadHeadlessScriptCatalogs(): Promise<void> {
  const store = gameData.value
  if (!store) return
  await Promise.all([
    store.loadItemsCatalog().catch(() => null),
    store.loadNpcCatalog().catch(() => null),
    store.loadProgram().catch(() => null),
  ])
}

async function ensureHeadlessAudioEffects(route: IdeRoute): Promise<void> {
  const store = gameData.value
  if (!store) return
  if (isEffectIdeRoute(route)) {
    await store.loadEffectsCatalog()
    codeEffects.value = summarizeGameEffects(gameId.value, store.effects)
  }
  await refreshAudioAssets()
}

async function ensureHeadlessWorkspaceData(): Promise<void> {
  const store = gameData.value
  if (!store || !game || !headlessIde.value) return
  await Promise.all([
    loadHeadlessScriptCatalogs(),
    store.loadEffectsCatalog().catch(() => null),
  ])
  if (!headlessIde.value || !game) return
  codeItems.value = game.getScriptItems()
  codeEffects.value = summarizeGameEffects(gameId.value, store.effects)
  codeScriptVariables.value = game.getScriptVariables()
}

async function ensureGameRuntime(): Promise<void> {
  if (runtimeGame || gameRuntimePromise) return gameRuntimePromise ?? undefined
  const hostEl = host.value
  if (!hostEl) return
  gameRuntimePromise = (async () => {
    try {
      if (!commitMapSource()) {
        ideWorkspace.value?.showScripts()
        return
      }
      flushScripts()
      await flushGlobalCode()
      await flushUserCode()
      const store = gameData.value ?? undefined
      if (store) await store.prepareForRuntime()
      const me = await traceBootPhase('Loading player profile', GameData.loadPlayerProfile())
      playerRole.value = me?.role ?? null
      playerUid.value = me?.uid ?? null
      const appearance = await traceBootPhase(
        'Loading character appearance',
        GameData.loadPlayerAppearance(),
      )
      const started = await traceBootPhase(
        'Starting game session',
        createRuntimeGame(hostEl, me, appearance, store),
      )
      runtimeGame = started
      gameData.value = started.getGameData()
      game = createEditorGameProxy(started, () => editorDocument)
      void refreshAudioAssets()
      loadTile(editorDocument ? codeTile.value : started.getPlayerCell())
      refreshGameAssets()
      loadPaintPalette()
      if (gameplayHostElement) started.setGameplayHost(gameplayHostElement)
      else if (mapPlaygroundHostElement?.isConnected) {
        started.setGameplayHost(mapPlaygroundHostElement)
      } else started.setIdeOpen(ideOpen.value)
      headlessIde.value = false
    } catch (reason) {
      console.error('[ide] unable to start the game runtime', reason)
      error.value = reason instanceof Error ? reason.message : 'Unable to start the game.'
    } finally {
      gameRuntimePromise = null
    }
  })()
  return gameRuntimePromise
}

onMounted(async () => {
  if (!activeIdentity()) {
    window.location.replace('/')
    return
  }
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('pointermove', onPaintPointerMove)
  window.addEventListener('pointerup', onPaintPointerUp)
  window.addEventListener('pointercancel', onPaintPointerCancel)
  window.addEventListener('keydown', onPaintKeydown)
  window.addEventListener('keydown', onCameraKeydown)
  // Capture : F9 doit marcher même quand un champ de saisie arrête la propagation.
  window.addEventListener('keydown', onOpenIdeKey, true)
  window.addEventListener('focusin', onDocumentFocusIn)
  const headlessRoute = initialHeadlessIdeRoute()
  if (headlessRoute) {
    await bootHeadlessIde(headlessRoute)
    return
  }
  const hostEl = host.value
  if (!hostEl) return
  try {
    bootProgress(48, 'Loading player…')
    const me = await traceBootPhase('Loading player profile', GameData.loadPlayerProfile())
    playerRole.value = me?.role ?? null
    playerUid.value = me?.uid ?? null
    // Pendant un HMR, le composant peut être démonté avant la fin du chargement.
    if (!hostEl.isConnected) return
    bootProgress(62, 'Creating character…')
    const appearance = await traceBootPhase('Loading character appearance', GameData.loadPlayerAppearance())
    if (!hostEl.isConnected) return
    bootProgress(88, 'Starting game…')
    runtimeGame = await traceBootPhase(
      'Starting game session',
      createRuntimeGame(hostEl, me, appearance),
    )
    gameData.value = runtimeGame?.getGameData() ?? null
    game = runtimeGame ? createEditorGameProxy(runtimeGame, () => editorDocument) : null
    void refreshAudioAssets()
    bootDone()
    const initial = currentRoute.value
    await applyLocationRoute(initial.kind === 'game' ? initial.ide : null)
  } catch (reason) {
    console.error(reason)
    error.value = reason instanceof Error
      ? reason.message
      : 'Unable to start the game (WebGL unavailable?).'
    bootDone()
  }
})

function backToGames(): void {
  window.location.href = '/'
}

let ideReturnFocus: HTMLElement | null = null
let ideToggleVersion = 0

function ideRootElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.ide-workspace')
}

function rememberIdeFocus(): void {
  const active = document.activeElement
  ideReturnFocus =
    active instanceof HTMLElement &&
    active.closest('.ide-workspace') &&
    !active.closest('.ide-play')
      ? active
      : null
}

function restoreIdeFocus(): void {
  const target =
    ideReturnFocus && ideReturnFocus.isConnected ? ideReturnFocus : ideRootElement()
  target?.focus()
}

function syncIdeState(): void {
  game?.setIdeOpen(ideOpen.value)
}

/**
 * The floating window hosts the playable game while the original page shows
 * the IDE. Leaving the floating window brings the game back and closes the IDE.
 */
function onFloatingChange(active: boolean): void {
  if (unmounting) return
  floating.value = active
  if (active) {
    game?.setSelectedTile(null)
    if (!ideOpen.value) void openIde('paint')
    else syncIdeState()
    return
  }
  if (ideOpen.value) {
    void closeCode()
    return
  }
  syncIdeState()
}

function showIdeSurface(): void {
  ideOpen.value = true
  runtimeGame?.setEditorMap(editorDocument?.map ?? null)
  syncIdeState()
  if (!floating.value) game?.setSelectedTile(codeTile.value)
  void nextTick(() => {
    if (ideOpen.value) restoreIdeFocus()
  })
}

function hideIdeSurface(): void {
  rememberIdeFocus()
  ideOpen.value = false
  runtimeGame?.setEditorMap(null)
  syncIdeState()
  game?.setSelectedTile(null)
  game?.focusCanvas()
}

/** Ouvre l'IDE (F9) sur l'écran demandé, page Éditeur par défaut. */
async function openIde(_initialScreen = 'workspace'): Promise<void> {
  if (!game) return
  if (props.version && saveIdent.value) {
    // Une version publiée est en lecture seule : l'IDE travaille toujours sur dev.
    window.location.href = `${saveBasePath(saveIdent.value)}/code`
    return
  }
  const editorMapId = runtimeGame?.getCurrentMap() ?? codeMap.value
  if (!(await ensureEditorDocument(editorMapId))) {
    window.alert('Unable to load this map.')
    return
  }
  if (!ideRoute.value) {
    ideRoute.value = { screen: 'map', mapId: editorMapId, view: 'design' }
  }
  const wasEditing = assetEditorOpen.value
  assetEditorOpen.value = false
  assetEditorTarget.value = null
  assetEditorId.value = null
  charEditorOpen.value = false
  charEditTarget.value = null
  if (wasEditing) refreshGameAssets()
  selectPaintTool('info')
  loadTile(game.getPlayerCell())
  ideScreen.value = 'workspace'
  ideMounted.value = true
  showIdeSurface()
  loadPaintPalette()
  refreshGameAssets()
  void traceBootPhase('Loading IDE asset catalog', game.loadGameCatalog()).then(() => {
    if (!game || !ideOpen.value) return
    refreshGameAssets()
    loadPaintPalette()
  })
  await nextTick()
  if (!ideOpen.value) return
  syncLocationUrl()
  restoreIdeFocus()
}

/**
 * F9 est un interrupteur : il affiche ou masque l'IDE, quel que soit l'état
 * du jeu (dialogue, inventaire, chat, pause).
 */
function toggleIdeSurface(): void {
  if (!game && !headlessIde.value) return
  if (!game) {
    void closeCode()
    return
  }
  ideToggleVersion += 1
  if (!ideOpen.value) {
    if (ideMounted.value) {
      showIdeSurface()
      syncLocationUrl()
      void traceBootPhase('Loading IDE asset catalog', game.loadGameCatalog()).then(() => {
        if (!ideOpen.value || !game?.hasAssetCatalog()) return
        refreshGameAssets()
        loadPaintPalette()
      })
    } else {
      void openIdeOnCurrentMap()
    }
    return
  }
  if (assetEditorOpen.value) closeAssetEditor()
  if (charEditorOpen.value) closeCharEditor()
  void closeCode()
}

function onOpenIdeKey(event: KeyboardEvent): void {
  if (event.code !== 'F9' || event.repeat || (!game && !headlessIde.value)) return
  event.preventDefault()
  event.stopImmediatePropagation()
  toggleIdeSurface()
}

/**
 * Change la carte éditée. L'éditeur est attaché à la fenêtre de carte : le
 * joueur reste sur sa carte et sa position n'est ni déplacée ni sauvegardée.
 */
async function onEditMap(map: string): Promise<void> {
  if (!game || map === mapTransitionTarget || map === codeMap.value) return
  const switchStart = performance.now()
  if (!commitMapSource()) {
    ideWorkspace.value?.showScripts()
    return
  }
  flushScripts()
  mapTransitionTarget = map
  try {
    if (editorDocument && editorDocument.id !== map && editorDocument.hasUnsavedMapChanges()) {
      const saved = await editorDocument.saveMapNow()
      if (!saved) {
        window.alert('Unable to save the map.')
        return
      }
    }
    const document = await ensureEditorDocument(map)
    if (!document) {
      window.alert("Unable to load this map.")
      return
    }
    game.setPaintFloor(0)
    paintUndo = []
    paintCanUndo.value = false
    paintCanRedo.value = false
    paintRedo = []
    paintSnapshot.clear()
    const spawn = document.getMapSpawn()
    loadTile({ x: spawn.x, y: spawn.y })
    loadPaintPalette()
    if (mapPlaygroundHostElement) {
      attachMapPlayground(mapPlaygroundHostElement)
    }
    syncIdeState()
    syncLocationUrl()
    if (DEBUG.MAP_LOAD_TIME) {
      console.log('[debug][map-load] editor switch', {
        map,
        totalMs: Math.round(performance.now() - switchStart),
      })
    }
  } finally {
    mapTransitionTarget = null
  }
}

/** Crée une carte vierge avec la taille choisie dans l'IDE. */
async function onCreateMap(input: { name: string; size: { x: number; y: number } }): Promise<void> {
  if (!game) return
  if (!commitMapSource()) {
    ideWorkspace.value?.showScripts()
    return
  }
  flushScripts()
  const mapId = await game.createMapOption(input)
  if (!mapId) {
    window.alert("Cannot create the map (server unavailable).")
    return
  }
  codeMaps.value = game.getMaps()
  await onEditMap(mapId)
  syncIdeState()
  syncLocationUrl()
}

/** Saves map settings and reloads the editor on the fresh server version. */
async function onUpdateMap(input: MapSettingsRequest): Promise<void> {
  if (!game) return
  if (!commitMapSource()) {
    ideWorkspace.value?.showScripts()
    return
  }
  flushScripts()
  if (!(await game.updateMapOption(input))) {
    window.alert('Cannot update the map: the server is unavailable or the map changed elsewhere.')
    return
  }
  window.location.reload()
}

/** Supprime la carte choisie après confirmation. */
async function onDeleteMap(mapId?: string): Promise<void> {
  if (!game) return
  if (!commitMapSource()) {
    ideWorkspace.value?.showScripts()
    return
  }
  const map = mapId ?? game.getCurrentMap()
  const deletingCurrent = map === game.getCurrentMap()
  flushScripts()
  if (!(await game.deleteMapOption(map))) {
    window.alert("Unable to delete this map.")
    return
  }
  codeMaps.value = game.getMaps()
  if (!deletingCurrent) return
  game.setPaintFloor(0)
  paintUndo = []
  paintCanUndo.value = false
  paintCanRedo.value = false
  paintRedo = []
  paintSnapshot.clear()
  loadTile(game.getPlayerCell())
  loadPaintPalette()
  syncIdeState()
  syncLocationUrl()
}

let previewingEffectId = ''

function previewEffect(id: string): void {
  if (previewingEffectId && previewingEffectId !== id) game?.stop(previewingEffectId)
  previewingEffectId = id
  game?.play(id)
}

function stopEffect(id: string): void {
  game?.stop(id)
  if (previewingEffectId === id) previewingEffectId = ''
}

async function testTileScript(request: ScriptTestRequest): Promise<void> {
  if (!game) return
  const label = request.kind === 'function'
    ? `${request.name}(${request.args.map((value) => JSON.stringify(value)).join(', ')})`
    : `${request.kind} at (${request.x}, ${request.y}), floor ${request.floor}`
  pushScriptLog('info', `Test ${label}`)
  // For a tile/NPC trigger, hide the IDE while the game runs,
  // unless an inline playground already displays it.
  const showInGame =
    request.kind !== 'function' && !gameplayHostAttached.value && !mapPlaygroundHostElement
  const returnToEditor = ideOpen.value
  const toggleVersion = ideToggleVersion
  if (returnToEditor && showInGame) hideIdeSurface()
  let ran = false
  try {
    if (request.kind === 'function') {
      ran = await game.testFunction(request.name, request.args)
    } else if (request.kind === 'npc-spawn' || request.kind === 'npc-interact') {
      ran = await game.testNpcScript({ x: request.x, y: request.y }, request.floor, request.kind)
    } else {
      ran = await game.testTileScript({ x: request.x, y: request.y }, request.floor, request.kind)
    }
  } finally {
    if (showInGame && returnToEditor && ideToggleVersion === toggleVersion && !ideOpen.value) {
      showIdeSurface()
    }
  }
  if (ran) pushScriptLog('info', 'Script finished.')
  else {
    const message = request.kind === 'function'
      ? `No function named ${request.name}().`
      : `No ${request.kind} trigger at (${request.x}, ${request.y}).`
    console.warn(`[script] ${message}`)
    pushScriptLog('warn', message)
  }
  if (game) codeScriptVariables.value = game.getScriptVariables()
}

function formatScriptExpressionResult(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (typeof value === 'string') return JSON.stringify(value)
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}

async function runScriptExpression(source: string): Promise<void> {
  if (!game) return
  pushScriptLog('info', `> ${source}`)
  const result = await game.runExpression(source)
  if (!result.ok) {
    pushScriptLog('error', result.error ?? 'Expression failed.')
    return
  }
  pushScriptLog('info', `= ${formatScriptExpressionResult(result.value)}`)
  if (game) codeScriptVariables.value = game.getScriptVariables()
}

function setScriptBreakpoints(points: ScriptBreakpoint[]): void {
  game?.setScriptBreakpoints(points)
}

function resumeScriptBreakpoint(): void {
  game?.resumeScriptBreakpoint()
}

function stepInScriptBreakpoint(): void {
  game?.stepInScriptBreakpoint()
}

function stepOverScriptBreakpoint(): void {
  game?.stepOverScriptBreakpoint()
}

function stopScriptBreakpoint(): void {
  game?.stopScriptBreakpoint()
}

async function closeCode(): Promise<void> {
  if (headlessIde.value) {
    await ensureGameRuntime()
    if (!runtimeGame) return
    hideIdeSurface()
    syncLocationUrl()
    return
  }
  if (!commitMapSource()) {
    ideWorkspace.value?.showScripts()
    return
  }
  flushScripts()
  await flushGlobalCode()
  await flushUserCode()
  if (previewingEffectId) stopEffect(previewingEffectId)
  hideIdeSurface()
  syncLocationUrl()
}

async function exitIdeToStart(): Promise<void> {
  if (headlessIde.value) {
    window.location.href = '/'
    return
  }
  await closeCode()
  if (!ideOpen.value) backToGames()
}

// --- Mode peinture -------------------------------------------------------
// La page Éditeur de l'IDE prend la main sur la carte : le jeu passe en
// lecture seule (le joueur ne bouge plus) pendant que le jeu continue d'animer.

function loadPaintPalette(): void {
  if (!game) return
  groundPaintOriginals.clear()
  groundRevision.value += 1
  ensureHouseAssets()
  ensureCloneAssets()
  pickDefaultTile()
}

/** Choisit des assets par défaut pour l'outil Maison s'ils n'ont pas encore été choisis. */
function ensureHouseAssets(): void {
  const tiles = paintCatalog.value
  const walls = tiles.filter((tile) => tile.kind === 'decor' && tile.role === 'wall')
  const roofs = tiles.filter((tile) => tile.kind === 'decor' && tile.role === 'roof')
  const grounds = tiles.filter((tile) => tile.kind === 'ground' && tile.layer !== 'surface')
  const ground =
    grounds.find((tile) => !/sand/i.test(`${tile.id} ${tile.name}`)) ?? grounds[0]
  if (!houseGroundId.value || !tiles.some((tile) => tile.id === houseGroundId.value)) {
    houseGroundId.value = ground?.id ?? ''
    houseGroundVariant.value = 0
  }
  if (!houseOuterWallId.value || !tiles.some((tile) => tile.id === houseOuterWallId.value)) {
    houseOuterWallId.value = walls[0]?.id ?? ''
  }
  if (!houseInnerWallId.value || !tiles.some((tile) => tile.id === houseInnerWallId.value)) {
    houseInnerWallId.value = walls[1]?.id ?? walls[0]?.id ?? ''
  }
  if (!houseRoofId.value || !tiles.some((tile) => tile.id === houseRoofId.value)) {
    houseRoofId.value = roofs[0]?.id ?? ''
  }
}

/** Choisit un asset par défaut pour chaque couche du clone. */
function ensureCloneAssets(): void {
  const tiles = paintCatalog.value
  const pick = (predicate: (tile: PaintPaletteTile) => boolean): string =>
    tiles.find(predicate)?.id ?? ''
  const wall = pick((tile) => tile.kind === 'decor' && tile.layer === 'structure' && tile.role === 'wall')
  const defaults: Partial<Record<PaintCloneLayer, string>> = {
    ground: pick((tile) => tile.kind === 'ground' && tile.layer !== 'surface'),
    surface: pick((tile) => tile.kind === 'ground' && tile.layer === 'surface'),
    decor: pick((tile) => tile.kind === 'decor' && tile.layer !== 'structure'),
    wallS: wall,
    wallN: wall,
    roof: pick((tile) => tile.kind === 'decor' && tile.role === 'roof'),
  }
  for (const layer of Object.keys(defaults) as PaintCloneLayer[]) {
    const state = cloneLayers[layer]
    if (!state.tileId || !tiles.some((tile) => tile.id === state.tileId)) {
      state.tileId = defaults[layer] ?? ''
      state.variant = 0
    }
  }
}

function changeHouseGround(id: string, variant: number): void {
  houseGroundId.value = id
  houseGroundVariant.value = variant
  const tile = paintCatalog.value.find((item) => item.id === id)
  if (tile) houseGroundVariant.value = Math.min(Math.max(variant, 0), Math.max(1, tile.variants) - 1)
}

/** Vrai si l'asset choisi dans l'outil Mur est un mur (et pas une porte/décor). */
function wallTileSelected(): boolean {
  const tile = paintTiles.value.find((item) => item.id === paintTileId.value)
  return !tile || tile.role === 'wall'
}

function pickDefaultTile(): void {
  if (!isPaintTool(paintTool.value) || paintTool.value === 'clone') return
  const tiles = paintTiles.value
  if (tiles.some((tile) => tile.id === paintTileId.value)) return
  paintTileId.value = tiles[0]?.id ?? ''
  paintVariant.value = 0
}

function selectPaintTool(tool: EditTool): void {
  groundRevision.value += 1
  if (tool === 'pipette') {
    if (isPaintTool(paintTool.value)) pipetteSourceTool.value = paintTool.value
    paintTool.value = 'pipette'
    setPaintGhost(null)
    roofHover = null
    return
  }
  if (tool === 'info') {
    paintTool.value = 'info'
    setPaintGhost(null)
    roofHover = null
    return
  }
  paintTool.value = tool
  if (tool === 'house') ensureHouseAssets()
  if (tool === 'clone') ensureCloneAssets()
  if (
    tool !== 'clone' &&
    tool !== 'ground' &&
    tool !== 'decor' &&
    tool !== 'surface' &&
    tool !== 'roof'
  ) {
    paintShape.value = 'free'
  }
  paintVariant.value = 0
  pickDefaultTile()
  setPaintGhost(null)
  roofHover = null
}

/** Charge la case active dans le multi clone pour la cloner ailleurs. */
function cloneActiveTile(): void {
  const info = codeTileInfo.value
  if (!info) return

  // Ouvre d'abord le multi clone (il initialise ses valeurs par défaut), puis
  // on remplace tout par les valeurs de la case active. Les couches absentes
  // restent vides et décochées.
  selectPaintTool('clone')

  for (const layer of Object.keys(cloneLayers) as PaintCloneLayer[]) {
    const state = cloneLayers[layer]
    state.enabled = false
    state.tileId = ''
    state.variant = 0
    state.code = ''
    state.dz = 0
    state.npcId = ''
    state.data = {}
    state.tint = null
    state.flip = null
    state.offset = {}
    state.hostile = undefined
    state.action = undefined
    state.engage = undefined
    state.interact = undefined
    state.movement = undefined
    if (layer === 'wallE' || layer === 'wallW') state.flag = true
  }

  const setAsset = (
    layer: 'ground' | 'surface' | 'decor' | 'wallS' | 'wallN' | 'roof',
    tileId: string | null,
    variant: number,
    tint: string,
    flip: FlipMode | null,
    offset: TileOffset,
  ): void => {
    if (!tileId) return
    const state = cloneLayers[layer]
    state.enabled = true
    state.tileId = tileId
    state.variant = variant
    state.tint = tint || null
    state.flip = flip ?? null
    state.offset = { ...offset }
  }

  setAsset(
    'ground',
    info.groundId,
    info.groundVariant,
    info.groundTint,
    info.groundFlip,
    info.groundOffset,
  )
  setAsset(
    'surface',
    info.surfaceId,
    info.surfaceVariant,
    info.surfaceTint,
    info.surfaceFlip,
    info.surfaceOffset,
  )
  setAsset(
    'decor',
    info.decorId,
    info.decorVariant,
    info.decorTint,
    info.decorFlip,
    info.decorOffset,
  )
  setAsset(
    'wallS',
    info.wallExtId,
    info.wallExtVariant,
    info.wallExtTint,
    info.wallExtFlip,
    info.wallExtOffset,
  )
  setAsset(
    'wallN',
    info.wallIntId,
    info.wallIntVariant,
    info.wallIntTint,
    info.wallIntFlip,
    info.wallIntOffset,
  )
  setAsset('roof', info.roofId, info.roofVariant, info.roofTint, info.roofFlip, info.roofOffset)

  if (info.sides.e === true) {
    cloneLayers.wallE.enabled = true
    cloneLayers.wallE.flag = true
  }
  if (info.sides.w === true) {
    cloneLayers.wallW.enabled = true
    cloneLayers.wallW.flag = true
  }

  const walk = info.scripts.find((entry) => entry.on === 'walk')?.code ?? ''
  if (walk) {
    cloneLayers.walk.enabled = true
    cloneLayers.walk.code = walk
  }
  const interact = info.scripts.find((entry) => entry.on === 'interact')?.code ?? ''
  if (interact) {
    cloneLayers.interact.enabled = true
    cloneLayers.interact.code = interact
  }

  if (Array.isArray(info.dzValue) || info.dzValue !== 0) {
    cloneLayers.elevation.enabled = true
    cloneLayers.elevation.dz = Array.isArray(info.dzValue)
      ? ([...info.dzValue] as DzValue)
      : info.dzValue
  }

  const npc = codeTileNpcs.value[0]
  if (npc?.characterId) {
    cloneLayers.npc.enabled = true
    cloneLayers.npc.npcId = npc.characterId
    cloneLayers.npc.hostile = npc.hostile
    cloneLayers.npc.action = npc.action
    cloneLayers.npc.engage = npc.engage
    cloneLayers.npc.interact = npc.interact
    cloneLayers.npc.movement = npc.movement
  }

  if (Object.keys(info.vars).length) {
    cloneLayers.variables.enabled = true
    cloneLayers.variables.data = { ...info.vars }
  }
}

/** Case sous un point écran : aperçu de map ou canvas du jeu selon la page. */
function pointerCellAt(clientX: number, clientY: number): { x: number; y: number } {
  if (!game) return { x: -1, y: -1 }
  const preview = activeMapPreview()
  if (preview) {
    const cell = preview.cellAtClient(clientX, clientY)
    const activeTool = paintTool.value === 'pipette' ? pipetteSourceTool.value : paintTool.value
    if (activeTool !== 'roof') return cell
    // Les toits sont dessinés à FLOOR_HEIGHT au-dessus du sol : le point
    // cliqué correspond donc à une case décalée de FLOOR_HEIGHT / TILE vers le
    // haut de l'écran.
    return { x: cell.x, y: cell.y - FLOOR_HEIGHT / TILE }
  }
  return game.cellAtClient(clientX, clientY)
}

function nearestWallSide(fx: number, fy: number): 'int' | 'e' | 'w' {
  const candidates: Array<{ side: 'int' | 'e' | 'w'; distance: number }> = [
    { side: 'int', distance: fy },
    { side: 'e', distance: 1 - fx },
    { side: 'w', distance: fx },
  ]
  const nearest = candidates.reduce((best, item) =>
    item.distance < best.distance ? item : best,
  )
  return nearest.distance <= 0.35 ? nearest.side : 'int'
}

function wallClickSide(clientX: number, clientY: number): WallPaintSide {
  if (paintTool.value !== 'wall' || wallSide.value === 'ext') return wallSide.value
  const preview = activeMapPreview()
  if (!preview) return 'int'
  const point = preview.cellPointAtClient(clientX, clientY)
  if (point.x < 0) return 'int'
  return nearestWallSide(point.fx, point.fy)
}

/** Case au centre de la moitié visible (l'IDE couvre la droite). */
function visibleCenter(): { x: number; y: number } | null {
  const preview = activeMapPreview()
  if (preview) return preview.centerCell()
  if (!game) return null
  const canvas = document.querySelector('canvas')
  if (!canvas) return null
  const rect = canvas.getBoundingClientRect()
  return pointerCellAt(rect.left + rect.width / 4, rect.top + rect.height / 2)
}

function updateRoofGhost(cell: { x: number; y: number }): void {
  if (!game) return
  roofHover = cell
  if (paintTool.value !== 'roof' || !paintTileId.value) {
    setPaintGhost(null)
    return
  }
  const cells = roofStampCells(
    roofType.value,
    cell.x,
    cell.y,
    roofWidth.value,
    roofHeight.value,
  )
  setPaintGhost(
    cells
      .filter((item) => insideGame(item))
      .map((item) => ({
        x: item.x,
        y: item.y,
        tileId: paintTileId.value,
        variant: item.variant,
      })),
  )
}

function refreshRoofGhost(): void {
  const cell = roofHover ?? visibleCenter()
  if (cell) updateRoofGhost(cell)
}

function selectPaintTile(id: string): void {
  // Choisir un asset dans un onglet arme l'outil de cet onglet.
  groundRevision.value += 1
  paintTileId.value = id
  paintVariant.value = 0
}

function setPaintVariant(variant: number): void {
  groundRevision.value += 1
  paintVariant.value = variant
}

function selectCloneAsset(layer: PaintCloneLayer, id: string, variant: number): void {
  const state = cloneLayers[layer]
  state.tileId = id
  state.variant = variant
  if (id) state.enabled = true
}

function selectCloneScript(layer: 'walk' | 'interact', code: string): void {
  cloneLayers[layer].code = code
  cloneLayers[layer].enabled = true
}

function selectCloneVariant(layer: PaintCloneLayer, variant: number): void {
  cloneLayers[layer].variant = Math.max(0, Math.round(variant))
}

function selectCloneTint(layer: PaintCloneLayer, tint: string | null): void {
  cloneLayers[layer].tint = tint
}

function selectCloneFlip(layer: PaintCloneLayer, flip: FlipMode | null): void {
  cloneLayers[layer].flip = flip
}

function selectCloneOffset(layer: PaintCloneLayer, offset: TileOffset): void {
  cloneLayers[layer].offset = { ...offset }
}

function selectCloneFlag(layer: 'wallE' | 'wallW', value: boolean): void {
  cloneLayers[layer].flag = value
  cloneLayers[layer].enabled = true
}

function selectCloneElevation(dz: DzValue): void {
  cloneLayers.elevation.dz = Array.isArray(dz) ? [...dz] as [number, number, number, number] : dz
  cloneLayers.elevation.enabled = true
}

function selectCloneNpc(characterId: string): void {
  if (cloneLayers.npc.npcId !== characterId) {
    cloneLayers.npc.hostile = undefined
    cloneLayers.npc.action = undefined
    cloneLayers.npc.engage = undefined
    cloneLayers.npc.interact = undefined
    cloneLayers.npc.movement = undefined
  }
  cloneLayers.npc.npcId = characterId
  cloneLayers.npc.enabled = true
}

function selectCloneNpcField(
  field: 'hostile' | 'action' | 'engage' | 'interact' | 'movement',
  value: unknown,
): void {
  if (field === 'hostile') cloneLayers.npc.hostile = Boolean(value)
  else if (field === 'engage') cloneLayers.npc.engage = Number(value)
  else cloneLayers.npc[field] = String(value)
}

function selectCloneVariables(data: Record<string, unknown>): void {
  cloneLayers.variables.data = { ...data }
  cloneLayers.variables.enabled = true
}

function toggleCloneLayer(layer: PaintCloneLayer, enabled: boolean): void {
  cloneLayers[layer].enabled = enabled
}

function toggleAllCloneLayers(enabled: boolean): void {
  for (const layer of Object.keys(cloneLayers) as PaintCloneLayer[]) {
    cloneLayers[layer].enabled = enabled
  }
}

function toggleEraserLayer(layer: PaintCloneLayer, enabled: boolean): void {
  eraserLayers[layer] = enabled
}

function toggleAllEraserLayers(enabled: boolean): void {
  for (const layer of Object.keys(eraserLayers) as PaintCloneLayer[]) {
    eraserLayers[layer] = enabled
  }
}

function setRoofType(type: RoofType): void {
  roofType.value = type
  if (type === 'gable') roofHeight.value = Math.max(2, roofHeight.value)
  refreshRoofGhost()
}

function setRoofWidth(width: number): void {
  roofWidth.value = Math.min(12, Math.max(1, Math.round(width)))
  refreshRoofGhost()
}

function setRoofHeight(height: number): void {
  const min = roofType.value === 'gable' ? 2 : 1
  roofHeight.value = Math.min(8, Math.max(min, Math.round(height)))
  refreshRoofGhost()
}

/** Changement de page de l'IDE : seule la page Éditeur prend la main sur la carte. */
/** Changement d'étage dans la page Éditeur. */
function onPaintFloor(floor: number): void {
  groundPaintOriginals.clear()
  groundRevision.value += 1
  if (game) game.setPaintFloor(floor)
  else editorFloor.value = Math.trunc(floor)
  paintUndo = []
  paintSnapshot.clear()
  paintCanUndo.value = false
  paintCanRedo.value = false
  paintRedo = []
  if (!game) return
  loadTile(codeTile.value)
  // La navigation d'étage ne doit pas quitter l'outil courant : on ne
  // repositionne le curseur de script que si la page Scripts est déjà ouverte.
  if (ideScreen.value === 'script') {
    void ideWorkspace.value?.revealTileFunction({ ...codeTile.value, floor })
  }
}

async function onClearMap(): Promise<void> {
  if (!window.confirm('Clear the whole map?\nAll tiles will be reset to grass.')) {
    return
  }
  game?.destroy()
  const size = game?.getGameSize() ?? { width: 48, height: 32 }
  const width = Math.max(1, size.width)
  const height = Math.max(1, size.height)
  const defaultGround =
    paintCatalog.value.find((tile) => tile.kind === 'ground' && tile.layer !== 'surface')?.id
  if (!defaultGround) {
    window.alert('No base ground available to create the map.')
    return
  }
  const cells: Record<string, CellData> = {}
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) cells[`${x},${y},0`] = { ground: defaultGround }
  }
  const mapId = game?.getCurrentMap() ?? 'm1'
  const current = await gameData.value?.loadMapData(mapId, { fresh: true })
  if (!current) {
    window.alert('Cannot save: the server is not responding.')
    return
  }
  const blank: MapData = {
    format: 'codefun-map@5',
    game: gameId.value,
    id: mapId,
    version: current.version ?? 0,
    name: 'Blank map',
    size: { x: width, y: height },
    spawn: { x: Math.floor(width / 2), y: Math.floor(height / 2), floor: 0 },
    cells,
  }
  if (!(await gameData.value?.saveMapData(blank))) {
    window.alert('Cannot save: the map was modified elsewhere or the server is not responding.')
    return
  }
  window.location.reload()
}

function toggleWalls(): void {
  wallsVisible.value = !wallsVisible.value
  game?.setIdeWallsVisible(wallsVisible.value)
}

function insideGame(cell: { x: number; y: number }): boolean {
  if (!game) return false
  const size = game.getGameSize()
  return cell.x >= 0 && cell.y >= 0 && cell.x < size.width && cell.y < size.height
}

/** Mémorise l'état d'une case avant une modification, pour l'undo. */
function rememberPaintCell(x: number, y: number): void {
  if (!game) return
  const key = `${x},${y}`
  if (paintSnapshot.has(key)) return
  paintSnapshot.set(key, { x, y, ...game.getSurface({ x, y }) })
}

function hasElevationValue(value: DzValue): boolean {
  if (typeof value === 'number') return value !== 0
  return value.some((corner) => corner !== 0)
}

/**
 * Progressive eraser: scripts/NPCs/variables, then structure (walls, roof,
 * elevation), then decor, surface, and finally ground. Each pass clears the
 * first matching stage of a cell.
 */
async function eraseCellsProgressively(targets: Array<{ x: number; y: number }>): Promise<void> {
  if (!game) return
  const masks = eraserLayers
  const scriptEntries = new Map<string, { x: number; y: number; walk?: string; interact?: string }>()
  const npcCells: Array<{ x: number; y: number }> = []
  const varCells: Array<{ x: number; y: number }> = []
  const structureEdits: PaintCellEdit[] = []
  const dzCells: Array<{ x: number; y: number }> = []
  const decorCells: Array<{ x: number; y: number }> = []
  const runtimeDecorCells: Array<{ x: number; y: number }> = []
  const surfaceCells: Array<{ x: number; y: number }> = []
  const groundClearCells: Array<{ x: number; y: number }> = []

  for (const cell of targets) {
    if (!insideGame(cell)) continue
    const surface = game.getSurface(cell)
    const info = game.getTileInfo(cell)
    const scripts = game.getTileScripts(cell)
    const npcs = game.getTileNpcs(cell)
    const clearWalk = Boolean(scripts.walk.trim()) && masks.walk
    const clearInteract = Boolean(scripts.interact.trim()) && masks.interact
    const clearNpc = npcs.length > 0 && masks.npc
    const clearVars = Object.keys(info.startVars).length > 0 && masks.variables

    if (clearWalk || clearInteract || clearNpc || clearVars) {
      rememberPaintCell(cell.x, cell.y)
      if (clearWalk || clearInteract) {
        const key = `${cell.x},${cell.y}`
        const entry = scriptEntries.get(key) ?? { x: cell.x, y: cell.y }
        if (clearWalk) entry.walk = ''
        if (clearInteract) entry.interact = ''
        scriptEntries.set(key, entry)
      }
      if (clearNpc) npcCells.push(cell)
      if (clearVars) varCells.push(cell)
      continue
    }

    const clearWallS = Boolean(surface.wallId) && masks.wallS
    const clearWallN = Boolean(surface.wallIntId) && masks.wallN
    const clearWallE = Boolean(surface.sides.e) && masks.wallE
    const clearWallW = Boolean(surface.sides.w) && masks.wallW
    const clearRoof = Boolean(surface.roofId) && masks.roof
    const clearElevation = hasElevationValue(info.dzValue) && masks.elevation
    if (clearWallS || clearWallN || clearWallE || clearWallW || clearRoof || clearElevation) {
      rememberPaintCell(cell.x, cell.y)
      const edit: PaintCellEdit = { x: cell.x, y: cell.y }
      if (clearWallS) edit.wallId = null
      if (clearWallN) edit.wallIntId = null
      if (clearRoof) edit.roofId = null
      if (clearWallE || clearWallW) {
        const sides = { ...surface.sides }
        if (clearWallE) delete sides.e
        if (clearWallW) delete sides.w
        edit.sides = sides
      }
      if (clearWallS || clearWallN || clearWallE || clearWallW || clearRoof) {
        edit.indoor = false
      }
      structureEdits.push(edit)
      if (clearElevation) dzCells.push(cell)
      continue
    }

    if ((surface.decorId || info.sourceDecorId || info.runtimeDecorId) && masks.decor) {
      rememberPaintCell(cell.x, cell.y)
      decorCells.push(cell)
      if (info.runtimeDecorId !== undefined && info.runtimeDecorId !== null) {
        runtimeDecorCells.push(cell)
      }
      continue
    }

    if (surface.surfaceId && masks.surface) {
      rememberPaintCell(cell.x, cell.y)
      surfaceCells.push(cell)
      continue
    }

    if (!surface.groundId || !masks.ground) continue
    rememberPaintCell(cell.x, cell.y)
    groundClearCells.push(cell)
  }

  if (scriptEntries.size) game.paintScripts([...scriptEntries.values()])
  if (npcCells.length) game.paintNpcs(npcCells, null)
  if (varCells.length) game.paintTileData(varCells, null)
  if (structureEdits.length) game.paintCells(structureEdits)
  if (dzCells.length) game.paintDz(dzCells, null)
  for (const cell of runtimeDecorCells) await game.removeRuntimeDecor(cell)
  if (decorCells.length) {
    game.paintCells(decorCells.map((cell) => ({
      x: cell.x,
      y: cell.y,
      decorId: null,
    })))
  }
  if (surfaceCells.length) game.paintSurface(surfaceCells, null)
  if (groundClearCells.length) {
    game.paintCells(groundClearCells.map((cell) => ({
      x: cell.x,
      y: cell.y,
      groundId: null,
    })))
  }
}

/** Recalcule les variantes de la colonne verticale du toit touché. */
function refreshRoofColumnVariants(
  origin: { x: number; y: number },
  roofId: string,
): void {
  if (!game) return
  const sameRoof = (y: number): boolean => {
    if (!insideGame({ x: origin.x, y })) return false
    return game!.getSurface({ x: origin.x, y }).roofId === roofId
  }
  if (!sameRoof(origin.y)) return
  let top = origin.y
  while (sameRoof(top + 1)) top += 1
  let bottom = origin.y
  while (sameRoof(bottom - 1)) bottom -= 1
  const ys: number[] = []
  for (let y = top; y >= bottom; y -= 1) ys.push(y)
  const variants = sideRoofVariants(ys.length)
  if (variants.length !== ys.length) return
  const edits: PaintCellEdit[] = []
  for (let index = 0; index < ys.length; index += 1) {
    const y = ys[index]!
    rememberPaintCell(origin.x, y)
    edits.push({
      x: origin.x,
      y,
      roofId,
      roofVariant: variants[index]!,
    })
  }
  game.paintCells(edits)
}

/**
 * Recalcule les murs du contour de la composante de cases `indoor` touchée.
 * Les murs nord/sud sont des couches de case, les côtés est/ouest des booléens.
 */
function finalizeHouse(
  seedCells: Map<string, { x: number; y: number }>,
  roofCell: { x: number; y: number } | null,
): void {
  if (!game || !seedCells.size) return
  const component = new Map<string, { x: number; y: number }>()
  const queue = [...seedCells.values()]
  for (let index = 0; index < queue.length; index++) {
    const cell = queue[index]!
    const key = `${cell.x},${cell.y}`
    if (component.has(key) || !insideGame(cell)) continue
    if (!game.getSurface(cell).indoor) continue
    component.set(key, { x: cell.x, y: cell.y })
    queue.push(
      { x: cell.x, y: cell.y + 1 },
      { x: cell.x, y: cell.y - 1 },
      { x: cell.x + 1, y: cell.y },
      { x: cell.x - 1, y: cell.y },
    )
  }
  if (!component.size) return

  const inHouse = (x: number, y: number): boolean => component.has(`${x},${y}`)
  const northWallAt = (x: number, y: number): boolean => inHouse(x, y) && !inHouse(x, y + 1)
  const southWallAt = (x: number, y: number): boolean => inHouse(x, y) && !inHouse(x, y - 1)

  const wallExt = houseOuterWallId.value || null
  const wallInt = houseInnerWallId.value || null
  const edits: PaintCellEdit[] = []
  for (const cell of component.values()) {
    rememberPaintCell(cell.x, cell.y)
    const north = inHouse(cell.x, cell.y + 1)
    const south = inHouse(cell.x, cell.y - 1)
    const east = inHouse(cell.x + 1, cell.y)
    const west = inHouse(cell.x - 1, cell.y)
    const edit: PaintCellEdit = {
      x: cell.x,
      y: cell.y,
      wallId: south ? null : wallExt,
      wallIntId: north ? null : wallInt,
      sides: { e: !east, w: !west },
    }
    if (!south && wallExt) {
      edit.wallVariant = wallVariant(
        southWallAt(cell.x - 1, cell.y),
        southWallAt(cell.x + 1, cell.y),
      )
    }
    if (!north && wallInt) {
      edit.wallIntVariant = wallVariant(
        northWallAt(cell.x - 1, cell.y),
        northWallAt(cell.x + 1, cell.y),
      )
    }
    if (houseRoofId.value && roofCell?.x === cell.x && roofCell.y === cell.y) {
      edit.roofId = houseRoofId.value
      edit.roofVariant = 11
    }
    edits.push(edit)
  }
  game.paintCells(edits)
  if (houseRoofId.value && roofCell) {
    refreshRoofColumnVariants(roofCell, houseRoofId.value)
  }
}

/** Applique un trait sur les cases données et mémorise leur état d'avant. */
function applyStroke(cells: Array<{ x: number; y: number }>): void {
  if (!game || !paintStroke) return
  const targets: Array<{ x: number; y: number }> = []
  const seen = new Set<string>()
  for (const cell of cells) {
    if (!insideGame(cell)) continue
    const key = `${cell.x},${cell.y}`
    if (seen.has(key)) continue
    seen.add(key)
    targets.push({ x: cell.x, y: cell.y })
  }
  if (!targets.length) return
  const isHouse = paintTool.value === 'house'
  const isClone = paintTool.value === 'clone'
  const cloneHasAsset = isClone &&
    (Object.keys(cloneLayers) as PaintCloneLayer[]).some((layer) => {
      const state = cloneLayers[layer]
      if (!state.enabled) return false
      if (
        layer === 'wallE' ||
        layer === 'wallW' ||
        layer === 'walk' ||
        layer === 'interact' ||
        layer === 'elevation' ||
        layer === 'npc' ||
        layer === 'variables'
      ) {
        return true
      }
      return Boolean(state.tileId)
    })
  // Aucun asset armé (couche vide, ou « Peindre » sur une couche sans asset).
  const hasToolValue = isHouse
    ? Boolean(houseGroundId.value)
    : isClone
      ? cloneHasAsset
      : paintTool.value === 'npc'
        ? true
        : paintTool.value === 'elevation'
          ? true
          : paintTool.value === 'variables'
            ? true
            : Boolean(paintTileId.value)
  if (!paintStroke.erase && !hasToolValue) return

  if (isClone) {
    for (const cell of targets) rememberPaintCell(cell.x, cell.y)
    game.paintClone(targets, cloneLayers)
    if (cloneLayers.walk.enabled || cloneLayers.interact.enabled) {
      game.paintScripts(targets.map((cell) => ({
        x: cell.x,
        y: cell.y,
        ...(cloneLayers.walk.enabled ? { walk: cloneLayers.walk.code ?? '' } : {}),
        ...(cloneLayers.interact.enabled ? { interact: cloneLayers.interact.code ?? '' } : {}),
      })))
    }
    if (cloneLayers.elevation.enabled) {
      game.paintDz(targets, cloneLayers.elevation.dz ?? 0)
    }
    if (cloneLayers.npc.enabled) {
      game.paintNpcs(targets, cloneLayers.npc.npcId || null, {
        ...(cloneLayers.npc.hostile !== undefined ? { hostile: cloneLayers.npc.hostile } : {}),
        ...(cloneLayers.npc.action !== undefined ? { action: cloneLayers.npc.action } : {}),
        ...(cloneLayers.npc.engage !== undefined ? { engage: cloneLayers.npc.engage } : {}),
        ...(cloneLayers.npc.interact !== undefined ? { interact: cloneLayers.npc.interact } : {}),
        ...(cloneLayers.npc.movement !== undefined ? { movement: cloneLayers.npc.movement } : {}),
      })
    }
    if (cloneLayers.variables.enabled) {
      game.paintTileData(targets, cloneLayers.variables.data ?? {})
    }
  } else if (paintTool.value === 'surface') {
    // Un revêtement autotile change aussi la variante de ses 8 voisines.
    for (const cell of targets) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (insideGame({ x: cell.x + dx, y: cell.y + dy })) rememberPaintCell(cell.x + dx, cell.y + dy)
        }
      }
    }
    game.paintSurface(targets, paintStroke.erase ? null : paintTileId.value)
  } else if (paintTool.value === 'erase') {
    void eraseCellsProgressively(targets)
  } else if (paintTool.value === 'ground') {
    const erase = paintStroke.erase
    const groundId = erase ? null : paintTileId.value
    if (!erase && !groundId) return
    const floor = editorFloor.value
    const variant = paintVariant.value
    const target: GroundPaintState = {
      groundId: erase ? null : groundId,
      groundVariant: erase ? 0 : variant,
    }
    const edits: PaintCellEdit[] = []
    const restoredKeys: string[] = []
    for (const cell of targets) {
      const current = game.getSurface(cell)
      // Pendant un trait, on ne défait jamais une case déjà au bon ground.
      if (!erase && sameGround(current, target)) continue
      rememberPaintCell(cell.x, cell.y)
      if (!erase) {
        const key = groundPaintKey(cell.x, cell.y, floor)
        if (!groundPaintOriginals.has(key)) {
          groundPaintOriginals.set(key, {
            groundId: current.groundId,
            groundVariant: current.groundVariant,
          })
        } else {
          const original = groundPaintOriginals.get(key)!
          if (sameGround(target, original)) restoredKeys.push(key)
        }
      }
      edits.push({
        x: cell.x,
        y: cell.y,
        groundId,
        ...(erase ? {} : { groundVariant: variant }),
      })
    }
    if (edits.length) {
      game.paintCells(edits)
      for (const key of restoredKeys) groundPaintOriginals.delete(key)
      groundRevision.value += 1
    }
  } else if (paintTool.value === 'house') {
    if (!houseGroundId.value) return
    for (const cell of targets) {
      rememberPaintCell(cell.x, cell.y)
      paintStroke.houseCells.set(`${cell.x},${cell.y}`, { x: cell.x, y: cell.y })
    }
    game.paintCells(
      targets.map((cell) => ({
        x: cell.x,
        y: cell.y,
        groundId: houseGroundId.value,
        groundVariant: houseGroundVariant.value,
        indoor: true,
      })),
    )
  } else if (paintTool.value === 'npc') {
    const selectedId = paintStroke.erase ? null : (cloneLayers.npc.npcId || null)
    const place: Array<{ x: number; y: number }> = []
    const remove: Array<{ x: number; y: number }> = []
    for (const cell of targets) {
      rememberPaintCell(cell.x, cell.y)
      const currentId = game.getTileNpcs(cell)[0]?.characterId ?? null
      // Même acteur déjà présent : on le retire. Acteur différent : on remplace.
      if (!selectedId || currentId === selectedId) remove.push(cell)
      else place.push(cell)
    }
    if (remove.length) game.paintNpcs(remove, null)
    if (place.length) {
      game.paintNpcs(place, selectedId, {
        ...(cloneLayers.npc.hostile !== undefined ? { hostile: cloneLayers.npc.hostile } : {}),
        ...(cloneLayers.npc.action !== undefined ? { action: cloneLayers.npc.action } : {}),
        ...(cloneLayers.npc.engage !== undefined ? { engage: cloneLayers.npc.engage } : {}),
        ...(cloneLayers.npc.interact !== undefined ? { interact: cloneLayers.npc.interact } : {}),
        ...(cloneLayers.npc.movement !== undefined ? { movement: cloneLayers.npc.movement } : {}),
      })
    }
  } else if (paintTool.value === 'elevation') {
    for (const cell of targets) rememberPaintCell(cell.x, cell.y)
    game.paintDz(targets, cloneLayers.elevation.dz ?? 0)
  } else if (paintTool.value === 'variables') {
    for (const cell of targets) rememberPaintCell(cell.x, cell.y)
    game.paintTileData(targets, cloneLayers.variables.data ?? {})
  } else if (paintTool.value === 'roof') {
    const roofId = paintStroke.erase ? null : paintTileId.value
    if (!paintStroke.erase && !roofId) return
    for (const cell of targets) rememberPaintCell(cell.x, cell.y)
    const variant = paintVariant.value
    game.paintCells(
      targets.map((cell) => ({
        x: cell.x,
        y: cell.y,
        roofId,
        roofVariant: variant,
      })),
    )
    if (roofId) {
      const seenColumns = new Set<string>()
      for (const cell of targets) {
        const key = `${cell.x},${roofId}`
        if (seenColumns.has(key)) continue
        seenColumns.add(key)
        refreshRoofColumnVariants(cell, roofId)
      }
    } else {
      for (const cell of targets) {
        for (const y of [cell.y + 1, cell.y - 1]) {
          if (!insideGame({ x: cell.x, y })) continue
          const roof = game.getSurface({ x: cell.x, y }).roofId
          if (roof) refreshRoofColumnVariants({ x: cell.x, y }, roof)
        }
      }
    }
  } else if (paintTool.value === 'wall' && wallTileSelected()) {
    for (const cell of targets) {
      for (let dx = -1; dx <= 1; dx++) {
        if (insideGame({ x: cell.x + dx, y: cell.y })) rememberPaintCell(cell.x + dx, cell.y)
      }
    }
    game.paintWall(targets, paintStroke.erase ? null : paintTileId.value, paintStroke.wallSide)
  } else {
    const decorId = paintStroke.erase ? null : paintTileId.value
    if (!paintStroke.erase && !decorId) return
    const selected = paintCatalog.value.find((tile) => tile.id === decorId)
    const fence = selected?.autotile === 'fence16' || selected?.role === 'fence-deco'
    if (fence) {
      for (const cell of targets) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (insideGame({ x: cell.x + dx, y: cell.y + dy })) rememberPaintCell(cell.x + dx, cell.y + dy)
          }
        }
      }
      game.paintFence(targets, decorId)
      return
    }
    for (const cell of targets) rememberPaintCell(cell.x, cell.y)
    const variant = paintVariant.value
    const edits: PaintCellEdit[] = targets.map((cell) => ({
      x: cell.x,
      y: cell.y,
      decorId,
      decorVariant: variant,
    }))
    game.paintCells(edits)
  }
}

function endPaintStroke(save: boolean): void {
  if (game) setPaintPreview(null, false)
  const houseTile = paintTool.value === 'house' ? paintStroke?.last : null
  if (save && paintTool.value === 'house' && paintStroke?.houseCells.size) {
    finalizeHouse(paintStroke.houseCells, paintStroke.last)
  }
  if (
    save &&
    (
      paintTool.value === 'npc' ||
      (paintTool.value === 'clone' && cloneLayers.npc.enabled) ||
      (paintTool.value === 'erase' && eraserLayers.npc)
    )
  ) {
    void refreshNpcs()
  }
  if (save && paintSnapshot.size > 0) {
    pushPaintUndo([...paintSnapshot.values()])
  }
  paintSnapshot = new Map()
  paintStroke = null
  if (save && (houseTile || paintTool.value === 'clone')) loadTile(codeTile.value)
}

function pushPaintUndo(snapshot: SurfaceSnapshot[]): void {
  paintUndo.push(snapshot)
  if (paintUndo.length > 50) paintUndo.shift()
  paintCanUndo.value = true
  paintRedo = []
  paintCanRedo.value = false
}

function undoPaint(): void {
  groundPaintOriginals.clear()
  groundRevision.value += 1
  const handle = game
  if (!handle) return
  const snapshot = paintUndo.pop()
  if (!snapshot) return
  paintRedo.push(snapshot.map((cell) => ({
    x: cell.x,
    y: cell.y,
    ...handle.getSurface(cell),
  })))
  if (paintRedo.length > 50) paintRedo.shift()
  handle.paintCells(snapshot.map((cell) => ({ ...cell })))
  paintCanUndo.value = paintUndo.length > 0
  paintCanRedo.value = paintRedo.length > 0
}

function redoPaint(): void {
  groundPaintOriginals.clear()
  groundRevision.value += 1
  const handle = game
  if (!handle) return
  const snapshot = paintRedo.pop()
  if (!snapshot) return
  paintUndo.push(snapshot.map((cell) => ({
    x: cell.x,
    y: cell.y,
    ...handle.getSurface(cell),
  })))
  if (paintUndo.length > 50) paintUndo.shift()
  handle.paintCells(snapshot.map((cell) => ({ ...cell })))
  paintCanUndo.value = paintUndo.length > 0
  paintCanRedo.value = paintRedo.length > 0
}

/** Redonne le focus clavier au canvas du jeu (les champs de l'IDE le perdent). */
function focusGameArea(): void {
  game?.focusCanvas()
}

/** Déplace la case éditée (liseré jaune) d'une case. */
function moveSelection(dx: number, dy: number): void {
  const next = { x: codeTile.value.x + dx, y: codeTile.value.y + dy }
  if (!insideGame(next)) return
  loadTile(next)
  void ideWorkspace.value?.revealTileFunction({ ...next, floor: editorFloor.value })
}

/** Monte ou descend d'un étage dans la liste de l'IDE. */
function changeFloorStep(delta: number): void {
  const index = EDIT_FLOORS.findIndex((floor) => floor.value === editorFloor.value)
  if (index < 0) return
  const next = EDIT_FLOORS[index + delta]
  if (next) onPaintFloor(next.value)
}

function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'))
}

/** Prélève l'asset de la couche active sur une case, puis revient à l'outil de peinture. */
function samplePaintTile(cell: { x: number; y: number }): void {
  if (!game) return
  loadTile(cell)
  const surface = game.getSurface(cell)
  let tool = pipetteSourceTool.value
  let id: string | null = null
  let variant = 0
  if (tool === 'ground') {
    id = surface.groundId
    variant = surface.groundVariant
  } else if (tool === 'surface') {
    id = surface.surfaceId
    variant = surface.surfaceVariant
  } else if (tool === 'wall') {
    if (wallSide.value === 'int') {
      id = surface.wallIntId
      variant = surface.wallIntVariant
    } else {
      id = surface.wallId
      variant = surface.wallVariant
    }
  } else if (tool === 'roof') {
    id = surface.roofId
    variant = surface.roofVariant
  } else if (tool === 'decor') {
    id = surface.decorId
    variant = surface.decorVariant
  }
  if (!id) return
  const sourceTool = pipetteSourceTool.value
  paintTileId.value = id
  paintVariant.value = variant
  selectPaintTool(sourceTool)
  paintTileId.value = id
  paintVariant.value = variant
}

/** Assets the current tool will actually place on the map. */
function paintAssetIds(): string[] {
  const ids = new Set<string>()
  if (paintTool.value === 'house') {
    for (const id of [houseGroundId.value, houseOuterWallId.value, houseInnerWallId.value, houseRoofId.value]) {
      if (id) ids.add(id)
    }
  } else if (paintTool.value === 'clone') {
    for (const layer of Object.values(cloneLayers)) {
      if (layer.enabled && layer.tileId && layer.tileId !== PAINT_CLONE_NONE) ids.add(layer.tileId)
    }
  } else if (
    paintTool.value === 'ground' ||
    paintTool.value === 'surface' ||
    paintTool.value === 'wall' ||
    paintTool.value === 'roof' ||
    paintTool.value === 'decor'
  ) {
    if (paintTileId.value) ids.add(paintTileId.value)
  }
  return [...ids]
}

async function ensurePaintAssetsLoaded(): Promise<void> {
  if (!game) return
  const ids = paintAssetIds()
  if (!ids.length) return
  await game.ensureGameTilesLoaded(ids)
}

async function onPaintPointerDown(event: PointerEvent): Promise<void> {
  if (!paintScreen.value || !game) return
  if (ideScreen.value === 'workspace' && !isWorkspaceMapPreviewEvent(event)) return
  // Cliquer dans le jeu reprend le focus clavier aux champs de l'IDE.
  const preview = activeMapPreview()
  if (preview) preview.focus()
  else focusGameArea()
  if (event.button === 2 || event.button === 1) {
    event.preventDefault()
    paintPan = { x: event.clientX, y: event.clientY }
    return
  }
  if (event.button !== 0) return
  const cell = pointerCellAt(event.clientX, event.clientY)
  if (!insideGame(cell)) return
  event.preventDefault()
  if (ideScreen.value === 'script') {
    loadTile(cell)
    void ideWorkspace.value
      ?.revealTileFunction({ ...cell, floor: editorFloor.value })
      .then(() => {
        activeMapPreview()?.focus()
      })
    return
  }
  if (paintTool.value === 'pipette') {
    samplePaintTile(cell)
    return
  }
  if (paintTool.value === 'info') {
    loadTile(cell)
    return
  }
  await ensurePaintAssetsLoaded()
  if (!game || !paintScreen.value) return
  // Le clic bascule : sur la tuile courante, le trait entier efface.
  // L'outil Maison ajoute toujours du sol ; on l'efface avec la Gomme.
  const wallPaintSide = wallClickSide(event.clientX, event.clientY)
  const surface = game.getSurface(cell)
  const paintFloor = editorFloor.value
  const isGroundBrush =
    paintTool.value === 'ground' && paintTileId.value && paintShape.value === 'free'
  const currentGround: GroundPaintState = {
    groundId: surface.groundId,
    groundVariant: surface.groundVariant,
  }
  const targetGround: GroundPaintState = {
    groundId: paintTileId.value,
    groundVariant: paintVariant.value,
  }
  const groundKey = groundPaintKey(cell.x, cell.y, paintFloor)
  if (isGroundBrush && sameGround(currentGround, targetGround)) {
    const original = groundPaintOriginals.get(groundKey)
    if (original) {
      game.paintCells([{
        x: cell.x,
        y: cell.y,
        groundId: original.groundId,
        groundVariant: original.groundVariant,
      }])
      groundPaintOriginals.delete(groundKey)
      groundRevision.value += 1
    }
    return
  }
  const current =
    paintTool.value === 'surface'
      ? surface.surfaceId
      : paintTool.value === 'ground'
        ? surface.groundId
        : paintTool.value === 'wall'
          ? wallPaintSide === 'ext'
            ? surface.wallId
            : wallPaintSide === 'int'
              ? surface.wallIntId
              : wallPaintSide === 'e'
                ? surface.sides.e
                  ? paintTileId.value
                  : null
                : surface.sides.w
                  ? paintTileId.value
                  : null
          : paintTool.value === 'roof'
            ? surface.roofId
            : surface.decorId
  const erase =
    paintTool.value === 'erase' ||
    (!paintTileId.value &&
      (paintTool.value === 'ground' ||
        paintTool.value === 'surface' ||
        paintTool.value === 'wall' ||
        paintTool.value === 'decor' ||
        paintTool.value === 'roof')) ||
    (!['house', 'clone', 'npc', 'elevation', 'variables', 'ground'].includes(paintTool.value) &&
      current === paintTileId.value)
  paintStroke = { start: cell, last: cell, erase, wallSide: wallPaintSide, houseCells: new Map() }
  paintSnapshot = new Map()
  if (paintShape.value === 'free') applyStroke([cell])
  else setPaintPreview(shapeCells(paintShape.value, cell, cell), erase)
}

function onPaintHoverCell(cell: { x: number; y: number } | null): void {
  paintHoverCell.value = cell
}

function onPaintPointerMove(event: PointerEvent): void {
  if (!game) return
  if (paintPan) {
    const dx = paintPan.x - event.clientX
    const dy = paintPan.y - event.clientY
    const preview = activeMapPreview()
    if (preview) preview.scrollBy(dx, dy)
    else game.panBy(dx, dy)
    paintPan = { x: event.clientX, y: event.clientY }
    return
  }
  if (!paintStroke) return
  const cell = pointerCellAt(event.clientX, event.clientY)
  if (cell.x === paintStroke.last.x && cell.y === paintStroke.last.y) return
  if (paintShape.value === 'free') {
    if (!insideGame(cell)) return
    applyStroke(shapeCells('free', paintStroke.last, cell))
    paintStroke.last = cell
  } else {
    setPaintPreview(
      shapeCells(paintShape.value, paintStroke.start, cell),
      paintStroke.erase,
    )
  }
}

function onPaintPointerUp(event: PointerEvent): void {
  if (!game) return
  if (paintPan) {
    paintPan = null
    return
  }
  if (!paintStroke) return
  if (paintShape.value !== 'free') {
    const cell = pointerCellAt(event.clientX, event.clientY)
    paintStroke.last = cell
    applyStroke(shapeCells(paintShape.value, paintStroke.start, cell))
  }
  endPaintStroke(true)
}

function onPaintPointerCancel(): void {
  paintPan = null
  endPaintStroke(false)
}

function onPaintContextMenu(event: MouseEvent): void {
  if (paintScreen.value) event.preventDefault()
}

/** F7/F8 : petite rotation de la caméra pour inspecter le rendu. */
function onGameFocus(): void {
  game?.setSelectionFocus(true)
}

function onGameBlur(): void {
  game?.setSelectionFocus(false)
}

/** Défilement caméra à la flèche, en pixels du jeu. */
const PAN_STEP = 24
const PAN_KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1],
}

/** Pas de flèches quand un atelier modal est ouvert par-dessus l'IDE. */
function ideArrowsBlocked(): boolean {
  return !ideOpen.value || assetEditorOpen.value || charEditorOpen.value
}

function onCameraKeydown(event: KeyboardEvent): void {
  if (!game) return
  // F7/F8 fonctionnent dans tous les modes, y compris en Play.
  if (event.code === 'F7' || event.code === 'F8') {
    event.preventDefault()
    if (event.code === 'F7') game.rotateCamera(-Math.PI / 24)
    else game.rotateCamera(Math.PI / 24)
    return
  }
  // Flèches : défilement de la carte quand l'IDE est ouvert.
  if (ideArrowsBlocked() || isTextField(event.target)) return
  // Outil Case : les flèches déplacent la case éditée (la caméra suit), et
  // outil Jeu : les flèches font marcher le joueur.
  if (paintScreen.value && paintTool.value === 'pipette') return
  const pan = PAN_KEYS[event.key]
  if (!pan) return
  event.preventDefault()
  game.panBy(pan[0] * PAN_STEP, pan[1] * PAN_STEP)
}

function onPaintKeydown(event: KeyboardEvent): void {
  if (!paintScreen.value) return
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    if (event.shiftKey) redoPaint()
    else undoPaint()
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
    event.preventDefault()
    redoPaint()
    return
  }
  if (isTextField(event.target)) return
  // Page haut/bas change d'étage dans tous les outils d'édition, sauf en Jeu.
  if (event.key === 'PageUp' || event.key === 'PageDown') {
    event.preventDefault()
    changeFloorStep(event.key === 'PageUp' ? -1 : 1)
    return
  }
  // Pipette : les flèches déplacent la case éditée.
  if (ideScreen.value !== 'paint' || paintTool.value !== 'pipette') return
  const arrows: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, 1],
    ArrowDown: [0, -1],
  }
  const direction = arrows[event.key]
  if (direction) {
    event.preventDefault()
    moveSelection(direction[0], direction[1])
  }
}

function changeIndoor(indoor: boolean): void {
  if (!game) return
  game.setTileIndoor(codeTile.value, indoor)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
}

function changeSides(sides: CellSides): void {
  if (!game) return
  game.setTileSides(codeTile.value, sides)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
}

function changeGround(ground: string): void {
  if (!game) return
  game.setGround(codeTile.value, ground)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
  codeTileNpcs.value = game.getTileNpcs(codeTile.value)
  codeScriptTiles.value = game.getScriptTiles()
  codeGameTiles.value = game.getGameTiles()
}

function changeDecor(decor: string | null): void {
  if (!game) return
  game.setDecor(codeTile.value, decor)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
  codeScriptTiles.value = game.getScriptTiles()
  codeGameTiles.value = game.getGameTiles()
}

function changeWallExt(wall: string | null): void {
  if (!game) return
  game.setWallExt(codeTile.value, wall)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
  codeScriptTiles.value = game.getScriptTiles()
  codeGameTiles.value = game.getGameTiles()
}

function changeRoof(roof: string | null): void {
  if (!game) return
  game.setRoof(codeTile.value, roof)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
  codeScriptTiles.value = game.getScriptTiles()
  codeGameTiles.value = game.getGameTiles()
}

function changeDz(value: DzValue | null): void {
  if (!game) return
  game.setDz(codeTile.value, value)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
}

function changeGroundVariant(variant: number): void {
  if (!game) return
  game.setGroundVariant(codeTile.value, variant)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
}

function changeDecorVariant(variant: number): void {
  if (!game) return
  game.setDecorVariant(codeTile.value, variant)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
}

function changeDecorTint(tint: string | null): void {
  if (!game) return
  game.setDecorTint(codeTile.value, tint)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
}

function changeDecorFlip(flip: 'x' | 'y' | 'xy' | null): void {
  if (!game) return
  game.setDecorFlip(codeTile.value, flip)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
}

function refreshCaseInfo(): void {
  if (!game) return
  codeTileInfo.value = game.getTileInfo(codeTile.value)
  codeScriptTiles.value = game.getScriptTiles()
  codeGameTiles.value = game.getGameTiles()
}

function changeCaseLayerTint(layer: MapLayer, tint: string | null): void {
  if (!game) return
  game.setLayerTint(codeTile.value, layer, tint)
  refreshCaseInfo()
}

function changeCaseLayerFlip(layer: MapLayer, flip: 'x' | 'y' | 'xy' | null): void {
  if (!game) return
  game.setLayerFlip(codeTile.value, layer, flip)
  refreshCaseInfo()
}

function changeCaseLayerOffset(layer: MapLayer, offset: TileOffset | null): void {
  if (!game) return
  game.setLayerOffset(codeTile.value, layer, offset)
  refreshCaseInfo()
}

function changeCaseLayerVariant(layer: MapLayer, variant: number): void {
  if (!game) return
  game.setLayerVariant(codeTile.value, layer, variant)
  refreshCaseInfo()
}

function removeCaseLayer(layer: MapLayer): void {
  if (!game) return
  game.removeLayer(codeTile.value, layer)
  refreshCaseInfo()
}

function changeTileStartVar(key: string, value: unknown): void {
  if (!game) return
  game.setTileStartData(codeTile.value, key, value)
  refreshCaseInfo()
}

function changeTileCategory(category: string | undefined): void {
  if (!game) return
  game.setTileCategory(codeTile.value, category)
  refreshCaseInfo()
}

function changeTileTags(tags: string[]): void {
  if (!game) return
  game.setTileTags(codeTile.value, tags)
  refreshCaseInfo()
}

function changeTileCustom(custom: Record<string, unknown> | undefined): void {
  if (!game) return
  game.setTileCustom(codeTile.value, custom)
  refreshCaseInfo()
}

function removeTileStartVar(key: string): void {
  if (!game) return
  game.removeTileStartData(codeTile.value, key)
  refreshCaseInfo()
}

async function changeTileVar(key: string, value: unknown): Promise<void> {
  if (!game) return
  await game.setTileData(codeTile.value, key, value)
  refreshCaseInfo()
}

async function removeTileVar(key: string): Promise<void> {
  if (!game) return
  await game.removeTileData(codeTile.value, key)
  refreshCaseInfo()
}

async function removeRuntimeDecor(): Promise<void> {
  if (!game) return
  await game.removeRuntimeDecor(codeTile.value)
  refreshCaseInfo()
}

function changeWallInt(wall: string | null): void {
  if (!game) return
  game.setWallInt(codeTile.value, wall)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
  codeGameTiles.value = game.getGameTiles()
}

function changeWallIntVariant(variant: number): void {
  if (!game) return
  game.setWallIntVariant(codeTile.value, variant)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
}

function changeWallExtVariant(variant: number): void {
  if (!game) return
  game.setWallExtVariant(codeTile.value, variant)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
}

function changeRoofVariant(variant: number): void {
  if (!game) return
  game.setRoofVariant(codeTile.value, variant)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
}

function changeCustomGround(assetId: string | null): void {
  if (!game || !assetId) return
  game.setGround(codeTile.value, assetId)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
  codeScriptTiles.value = game.getScriptTiles()
  codeGameTiles.value = game.getGameTiles()
}

function changeSurface(assetId: string | null): void {
  if (!game) return
  game.setSurface(codeTile.value, assetId)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
  codeScriptTiles.value = game.getScriptTiles()
  codeGameTiles.value = game.getGameTiles()
}

function changePlayerAppearance(appearance: NpcAppearance): void {
  void game?.setPlayerAppearance(appearance)
}

function changePlayerName(name: string): void {
  game?.setPlayerName(name)
}

function changeSurfaceVariant(variant: number): void {
  if (!game) return
  game.setSurfaceVariant(codeTile.value, variant)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
}

function changeCustomDecor(assetId: string | null): void {
  if (!game) return
  game.setDecor(codeTile.value, assetId)
  codeTileInfo.value = game.getTileInfo(codeTile.value)
  codeScriptTiles.value = game.getScriptTiles()
  codeGameTiles.value = game.getGameTiles()
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    unmounting = true
    game?.destroy()
    game = null
  })
}

onBeforeUnmount(() => {
  unmounting = true
  window.removeEventListener('pagehide', onPageHide)
  window.removeEventListener('pointermove', onPaintPointerMove)
  window.removeEventListener('pointerup', onPaintPointerUp)
  window.removeEventListener('pointercancel', onPaintPointerCancel)
  window.removeEventListener('keydown', onPaintKeydown)
  window.removeEventListener('keydown', onCameraKeydown)
  window.removeEventListener('keydown', onOpenIdeKey, true)
  window.removeEventListener('focusin', onDocumentFocusIn)
  flushScripts()
  void flushGlobalCode()
  void flushUserCode()
  game?.destroy()
  game = null
})
</script>

<template>
  <div
    ref="host"
    class="game-host"
    :class="{
      'game-host--paint': paintScreen,
      'game-host--map':
        ideOpen && (ideScreen === 'paint' || ideScreen === 'script'),
      'game-host--idle': ideOpen && !floating && !gameplayHostAttached,
    }"
    @pointerdown="onPaintPointerDown"
    @contextmenu="onPaintContextMenu"
    @focusin="onGameFocus"
    @focusout="onGameBlur"
  >
    <div v-if="error" class="game-error">
      <p>{{ error }}</p>
      <AppBackButton
        class="game-error-back"
        label="Back to the game list"
        @click="backToGames"
      />
    </div>
  </div>

  <GameDebugBar
    v-if="!ideOpen && debugSessionActive && !floating"
    :floating="true"
    :fullscreen="true"
    :paused="Boolean(scriptBreakpointPause)"
    :paused-line="scriptBreakpointPause?.editorLine ?? scriptBreakpointPause?.line ?? null"
    @resume="resumeScriptBreakpoint"
    @step-in="stepInScriptBreakpoint"
    @step-over="stepOverScriptBreakpoint"
    @stop="stopScriptBreakpoint"
    @toggle-fullscreen="toggleIdeSurface"
  />

  <MapView
    v-if="mapPreviewVisible && gameData"
    ref="mapPreview"
    :game-data="gameData"
    :player-role="playerRole ?? undefined"
    :player-uid="playerUid ?? undefined"
    :create-renderer="createMapPreviewRenderer"
    :maps="codeMaps"
    :map="codeMap"
    :map-revision="editorRevision"
    :floor="editorFloor"
    :floors="EDIT_FLOORS"
    :tiles-width="gameSize.width"
    :tiles-height="gameSize.height"
    :selected="codeTile"
    :preview-cells="paintPreviewCells"
    :preview-erase="paintPreviewErase"
    :ghost-cells="roofGhostCells"
    :ghost-tile="paintGhostTile"
    :script-cells="mapPreviewScriptCells"
    :show-tile-menu="showScriptTileMenu"
    :show-toolbar="ideScreen !== 'paint'"
    :layers="mapPreviewLayers"
    @pointerdown="onPaintPointerDown"
    @hover-cell="onPaintHoverCell"
    @contextmenu="onPaintContextMenu"
    @tile-action="onMapTileAction"
    @map-change="onEditMap"
    @floor-change="onPaintFloor"
  />

  <BitmapEditor
    v-if="assetEditorOpen"
    :open="assetEditorOpen"
    :initial-png="assetEditorPng"
    :initial-name="assetEditorName"
    :game-id="gameId"
    :asset-id="assetEditorId ?? ''"
    :proposed-id="assetEditorProposedId ?? ''"
    :initial-collision="assetEditorCollision"
    :initial-variant-collisions="assetEditorVariantCollisions"
    :kind="assetEditorKind"
    :force-opaque="assetEditorForceOpaque"
    :cell-width="assetEditorCell.w"
    :cell-height="assetEditorCell.h"
    :anim="assetEditorCell.anim"
    :variants="assetEditorCell.variants"
    :initial-variant="assetEditorCell.variant"
    :autotile="assetEditorCell.autotile"
    :initial-orientation="assetEditorCell.orientation"
    :initial-tile-center="assetEditorCell.tileCenter ?? null"
    :initial-tags="assetEditorCell.tags"
    :initial-map-usage="assetEditorCell.mapUsage"
    :initial-usages="assetEditorCell.usages"
    :initial-walk-sound="assetEditorCell.walkSound"
    :initial-walk-cost="assetEditorCell.walkCost"
    :initial-fps="assetEditorCell.fps"
    :initial-loop="assetEditorCell.loop"
    :initial-dither="assetEditorCell.dither"
    :show-metadata="true"
    :editable-variants="true"
    :allow-save-as="false"
    :save-document="saveGameAsset"
    :title="
      assetEditorId
        ? `Edit a ${assetEditorLabel}`
        : assetEditorKind === 'ground'
          ? 'New 32×32 ground'
          : 'New 32×32 decoration'
    "
    @close="closeAssetEditor"
  />

  <BitmapEditor
    v-if="charEditorOpen"
    :open="charEditorOpen"
    :initial-png="charEditorPng"
    :initial-name="charEditTarget ? displayName(charEditTarget.file) : 'Layer'"
    :cell-width="charEditTarget?.cellWidth ?? 32"
    :cell-height="charEditTarget?.cellHeight ?? 32"
    :anim="3"
    :variants="charEditorVariants"
    :initial-variant-names="charEditTarget?.variantNames"
    :available-variant-names="charEditTarget?.availableVariantNames"
    :preview-appearance="charEditTarget?.appearance"
    :preview-game-id="gameId"
    :preview-set-id="charEditTarget?.setId"
    :preview-folder="charEditTarget?.folder"
    :editable-variants="true"
    :show-collision="false"
    :show-name="false"
    :show-map-placement="charEditorMapPlacement"
    :initial-collision="charEditorMapPlacement ? charSkinMeta.exclusionZone ?? false : null"
    :initial-tile-center="charEditorMapPlacement ? charSkinMeta.tileCenter ?? null : null"
    :variant-hint="charEditTarget?.backed ? 'V1-4 back · V5-8 front' : ''"
    :allow-save-as="false"
    :save-document="saveCharLayerDocument"
    :title="charEditorTitle"
    @close="closeCharEditor"
  />

  <IdeWorkspace
    v-if="ideMounted"
    v-show="ideOpen"
    ref="ideWorkspace"
    :key="ideWorkspaceRevision"
    :visible="ideOpen"
    :headless="headlessIde"
    :tile="codeTile"
    :maps="codeMaps"
    :map="codeMap"
    :map-revision="editorRevision"
    :game-id="gameId"
    :save-id="props.saveId"
    :ide-route="ideRoute ?? undefined"
    :paint-floor="editorFloor"
    :preview-layers="previewMapLayers"
    :tile-info="codeTileInfo"
    :tile-custom-vars="tileCustomVars"
    :tile-npcs="codeTileNpcs"
    :audio-assets="audioAssets"
    :scripts="codeScripts"
    :startup="codeStartup"
    :map-source="codeMapDraft"
    :map-error="codeMapError ?? undefined"
    :global-code="codeGlobal"
    :global-error="codeGlobalError ?? undefined"
    :script-logs="codeLogs"
    :user-code="codeUser"
    :user-error="codeUserError ?? undefined"
    :source-tiles="codeSourceTiles"
    :title="codeTitle"
    :script-tiles="codeScriptTiles"
    :game-tiles="codeGameTiles"
    :save-image-asset="saveImageAsset"
    :save-char-layer="saveCharLayerFromIde"
    :delete-image-asset="deleteImageAsset"
    :save-audio-asset="saveAudioAsset"
    :upload-audio-asset="uploadAudioAsset"
    :save-effect-asset="saveEffectAsset"
    :save-image-asset-effect="saveImageAssetEffect"
    :save-js-effect-asset="saveJsEffectAsset"
    :save-filter-effect="saveFilterEffect"
    :delete-filter-effect="deleteFilterEffect"
    :is-map-dirty="isMapDocumentDirty"
    :save-map-document="saveMapDocument"
    :discard-map-document="discardMapDocument"
    :rename-map-document="renameMapDocument"
    :save-map-document-as="saveMapDocumentAs"
    :delete-map-document="deleteMapDocument"
    :delete-audio-asset="deleteAudioAsset"
    :effect-assets="codeEffects"
    :map-size="gameSize"
    :map-spawn="codeMapSpawn"
    :game-data="gameData"
    :create-map-preview-renderer="createMapPreviewRenderer"
    :create-map-preview-renderer-for-map="createMapPreviewRendererForMap"
    :attach-gameplay="attachGameplay"
    :attach-map-playground="attachMapPlayground"
    :paint-preview-cells="paintPreviewCells"
    :paint-preview-erase="paintPreviewErase"
    :roof-ghost-cells="roofGhostCells"
    :paint-ghost-tile="paintGhostTile"
    :bind-map-editor-preview="bindMapEditorPreview"
    :flush-before-publish="flushBeforePublish"
    :script-items="codeItems"
    :script-variables="codeScriptVariables"
    :loaded-tiles="codeGameTilesData"
    :paint-tiles="paintTiles"
    :paint-tool="paintTool"
    :paint-wall-side="wallSide"
    :walls-visible="wallsVisible"
    :paint-tile-id="paintTileId"
    :paint-variant="paintVariant"
    :clone-layers="cloneLayers"
    :eraser-layers="eraserLayers"
    :paint-roof-type="roofType"
    :paint-roof-width="roofWidth"
    :paint-roof-height="roofHeight"
    :house-ground-id="houseGroundId"
    :house-ground-variant="houseGroundVariant"
    :house-outer-wall-id="houseOuterWallId"
    :house-inner-wall-id="houseInnerWallId"
    :house-roof-id="houseRoofId"
    :paint-shape="paintShape"
    :paint-can-undo="paintCanUndo"
    :paint-can-redo="paintCanRedo"
    :char-revision="charRevision"
    :get-npc-placements="getNpcPlacements"
    :get-player-placement="getPlayerPlacement"
    :load-map-script="loadMapScriptForTab"
    :save-map-script="saveMapScriptForTab"
    @close="closeCode"
    @exit-to-start="exitIdeToStart"
    @map-change="onEditMap"
    @view-change="onIdeViewChange"
    @create-map="onCreateMap"
    @delete-map="onDeleteMap"
    @update-map="onUpdateMap"
    @edit-char-layer="editCharLayer"
    @player-appearance="changePlayerAppearance"
    @npcs-changed="refreshNpcs"
    @assign-npc="assignNpcFromChoice"
    @remove-npc="removeNpcFromTile"
    @npc-scripts="changeNpcScripts"
    @npc-hostile="changeNpcHostile"
    @npc-engagement="changeNpcEngagement"
    @player-name="changePlayerName"
    @effect-preview="previewEffect"
    @effect-stop="stopEffect"
    @test-script="testTileScript"
    @paint-floor="onPaintFloor"
    @paint-pointer-down="onPaintPointerDown"
    @paint-hover-cell="onPaintHoverCell"
    @paint-tool="selectPaintTool"
    @preview-layer-toggle="togglePreviewLayer"
    @clone-tile="cloneActiveTile"
    @paint-wall-side="wallSide = $event"
    @toggle-walls="toggleWalls"
    @paint-tile="selectPaintTile"
    @paint-variant="setPaintVariant"
    @paint-clone-asset="selectCloneAsset"
    @paint-clone-variant="selectCloneVariant"
    @paint-clone-tint="selectCloneTint"
    @paint-clone-flip="selectCloneFlip"
    @paint-clone-offset="selectCloneOffset"
    @paint-clone-script="selectCloneScript"
    @paint-clone-flag="selectCloneFlag"
    @paint-clone-dz="selectCloneElevation"
    @paint-clone-npc="selectCloneNpc"
    @paint-clone-npc-field="selectCloneNpcField"
    @paint-clone-vars="selectCloneVariables"
    @paint-clone-toggle="toggleCloneLayer"
    @paint-clone-toggle-all="toggleAllCloneLayers"
    @eraser-toggle="toggleEraserLayer"
    @eraser-toggle-all="toggleAllEraserLayers"
    @roof-type="setRoofType"
    @roof-width="setRoofWidth"
    @roof-height="setRoofHeight"
    @house-ground="changeHouseGround"
    @house-outer-wall="houseOuterWallId = $event"
    @house-inner-wall="houseInnerWallId = $event"
    @house-roof="houseRoofId = $event"
    @paint-shape="paintShape = $event"
    @paint-undo="undoPaint"
    @paint-redo="redoPaint"
    @change="changeScripts"
    @startup-change="changeStartup"
    @global-change="changeGlobal"
    @clear-script-logs="clearScriptLogs"
    @run-expression="runScriptExpression"
    :paused-breakpoint="scriptBreakpointPause"
    @breakpoints-change="setScriptBreakpoints"
    @resume-script="resumeScriptBreakpoint"
    @step-in-script="stepInScriptBreakpoint"
    @step-over-script="stepOverScriptBreakpoint"
    @stop-script="stopScriptBreakpoint"
    @toggle-fullscreen="toggleIdeSurface"
    @user-change="changeUser"
    @current-variable-change="applyCurrentVariable"
    @variable-delete="deleteCurrentVariable"
    @inventory-change="applyCurrentInventory"
    @map-source-change="changeMapSource"
    @title-change="changeTitle"
    @navigate="navigateCode"
    @ground="changeGround"
    @dz="changeDz"
    @decor="changeDecor"
    @wall-ext="changeWallExt"
    @roof="changeRoof"
    @ground-variant="changeGroundVariant"
    @surface="changeSurface"
    @surface-variant="changeSurfaceVariant"
    @edit-surface="editCaseSurface"
    @decor-variant="changeDecorVariant"
    @decor-tint="changeDecorTint"
    @decor-flip="changeDecorFlip"
    @layer-tint="changeCaseLayerTint"
    @layer-flip="changeCaseLayerFlip"
    @layer-offset="changeCaseLayerOffset"
    @layer-variant="changeCaseLayerVariant"
    @remove-layer="removeCaseLayer"
    @tile-start-var-change="changeTileStartVar"
    @tile-start-var-remove="removeTileStartVar"
    @tile-var-change="changeTileVar"
    @tile-var-remove="removeTileVar"
    @tile-category-change="changeTileCategory"
    @tile-tags-change="changeTileTags"
    @tile-custom-change="changeTileCustom"
    @remove-runtime-decor="removeRuntimeDecor"
    @sides="changeSides"
    @indoor="changeIndoor"
    @wall-ext-variant="changeWallExtVariant"
    @wall-int="changeWallInt"
    @wall-int-variant="changeWallIntVariant"
    @roof-variant="changeRoofVariant"
    @custom-ground="changeCustomGround"
    @custom-decor="changeCustomDecor"
    @create-ground="createGround"
    @create-decor="createDecor"
    @edit-ground="editCaseGround"
    @edit-decor="editCaseDecor"
    @clear-map="onClearMap"
  />
</template>

<style scoped>
.game-host {
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  overflow: hidden;
  background: #05050a;
}

.game-error {
  display: grid;
  gap: 20px;
  max-width: min(640px, 90vw);
  padding: 24px;
  color: #f4f0e0;
  font: 16px 'Press Start 2P', monospace;
  text-align: center;
}

.game-error p {
  margin: 0;
  line-height: 1.7;
}

.game-error-back {
  justify-self: center;
}

.game-host--idle {
  visibility: hidden;
  pointer-events: none;
}

.game-host--paint {
  cursor: crosshair;
  user-select: none;
  touch-action: none;
}

/* Page Map : le canvas se cale sur la zone gauche réservée à la map. */
.game-host--map {
  inset: var(--map-area-top, 0px) auto auto var(--map-area-left, 0px);
  width: var(--map-area-width, 100vw);
  height: var(--map-area-height, 100vh);
}

</style>
