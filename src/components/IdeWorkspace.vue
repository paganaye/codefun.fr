<script setup lang="ts">
import { ZZFX } from 'zzfx'
import { DEBUG, EDIT_FLOORS, SCREEN_VIEW_H as VIEW_H, SCREEN_VIEW_W as VIEW_W, TILE } from '@/AppConsts'
import { traceBootPhase } from '@/boot'
import { parseJs } from '@/lang/parse'

ZZFX.volume = 1
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue'
import type { CellSides, DzValue, FlipMode, TileOffset, GameAsset, MapData } from '@/game/GameMap'
import type { AssetUsage, Collision } from '@/game/codefunPng'
import type { FilterOp } from '@/game/imageFilters'
import type { ImageColors } from '@/game/imageColors'
import type { Orientation, TileCenter } from '@/game/anchor'
import type { DitherMode } from '@/bitmap/quantize'
import { type PaintCloneLayer, type PaintCloneLayerState, type PaintShape } from '@/game/paint'
import type { TileInfo, GameTileSummary } from '@/game/tiles'
import ScriptSource from '@/components/ScriptSource.vue'
import GameDebugBar from '@/components/GameDebugBar.vue'
import type { IdeListScreen, IdeRoute, MapDocumentView } from '@/routing'
import MapView from '@/components/MapView.vue'
import MiniMap from '@/components/MiniMap.vue'
import EditorToolbar from '@/components/EditorToolbar.vue'
import MapPaintToolbar from '@/components/MapPaintToolbar.vue'
import ToolbarOverflow from '@/components/ToolbarOverflow'
import MapTileInfoPanel from '@/components/MapTileInfoPanel.vue'
import type { MapGhostTile, MapViewRenderer } from '@/components/MapView.vue'
import ScriptInsertMenu from '@/components/ScriptInsertMenu.vue'
import type { BitmapSavePayload } from '@/components/BitmapEditor.vue'
import { normalizeZzfxParams, type ZzfxSavePayload } from '@/components/zzfxEditor'
import { loadGamePublication, type GameAudioAsset, type GameEffectAsset, type GamePublication } from '@/game/api'
import { MidiMusicPlayback } from '@/game/midiMusic'
import type { GameData } from '@/game/gameData'
import AudioCreateDialog from '@/components/AudioCreateDialog.vue'
import VisualEffectEditor from '@/components/VisualEffectEditor.vue'
import FilterPreviewDialog from '@/components/FilterPreviewDialog.vue'
import VisualEffectHoverPreview from '@/components/VisualEffectHoverPreview.vue'
import FilterPresetEditor from '@/components/FilterPresetEditor.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import EditorDialog from '@/components/EditorDialog.vue'
import EditorSaveAsDialog from '@/components/EditorSaveAsDialog.vue'
import {
  createEditorDocumentRegistry,
  provideEditorDocumentRegistry,
} from '@/editor/editorDocuments'
import ListFilter from '@/components/ListFilter.vue'
import ListEntry from '@/components/ListEntry.vue'
import AdminUsers from '@/components/AdminUsers.vue'
import UiBarButton from '@/components/UiBarButton.vue'
import { editorIconPixels } from '@/composables/useEditorPreferences'
import { useQueryFilters } from '@/composables/useQueryFilters'
import AssetPicker, { type AssetPickerItem } from '@/components/AssetPicker.vue'
import {
  displayName,
  layerLabel,
  SET_LABELS,
  type CharEditRequest,
} from '@/components/characterEditor'
import CharLayerThumb from '@/components/CharLayerThumb.vue'
import type { CharGeometry, CharLayer, CharSet } from '@/game/chars'
import type {
  ScriptAssetAction,
  ScriptAssetReplace,
  ScriptCompletionAsset,
  ScriptCursorInfo,
  ScriptFunctionTarget,
  ScriptInsertFunction,
  ScriptOpenOption,
  ScriptStringRef,
  ScriptTestRequest,
} from '@/components/scriptEditor'
import type { Npc, NpcAppearance } from '@/game/npcs'
import type { CharSkinMeta } from '@/game/charSkinMeta'
import { loadCharacterPortrait, loadPlayerFrames } from '@/game/render/three/characterFrames'
import type { EffectSummary } from '@/game/ui/effects/types'
import TileThumb from '@/components/TileThumb.vue'
import CustomDataEditor from '@/components/CustomDataEditor.vue'
import { UI_ACTIVE } from '@/components/uiActive'
import type { VarValue } from '@/game/variables'
import type { ItemStack } from '@/game/items'
import type { MapSettingsRequest } from '@/game/mapSettings'
import { defaultCustomVarsFor, type CustomVarDefinition } from '@/game/customVars'
import { JS_EFFECT_TEMPLATES, type JsEffectTemplate } from '@/game/ui/effects/catalog'
import type { IdeLayerVisibility, MapPaintLayer, MapVisibleLayer } from '@/game/ideVisibility'
import { buildGameSource } from '@/game/gameSource'
import { buildMapSourceView } from '@/game/mapSourceView'
import { vPopupAnchor } from '@/composables/popupAnchor'

export interface ScriptSlots {
  walk: string
  interact: string
}

export interface ScriptTileRef {
  x: number
  y: number
  label: string
}

export interface SourceTileRef {
  x: number
  y: number
  floor: number
  label: string
  walk: boolean
  interact: boolean
}

const props = defineProps<{
  /** True while the IDE is shown; false while the game canvas has the hand. */
  visible: boolean
  /** True when the IDE runs without a game runtime, for data-only screens. */
  headless?: boolean
  tile: { x: number; y: number }
  /** Cartes déclarées par le jeu, dans l'ordre du manifeste. */
  maps: Array<{ id: string; name: string }>
  /** Carte actuellement chargée dans l'éditeur. */
  map: string
  /** Route visible de l'IDE, pilotée par l'URL. */
  ideRoute?: IdeRoute
  gameId: string
  saveId?: string
  tileInfo: TileInfo | null
  tileCustomVars?: CustomVarDefinition[]
  tileNpcs: Array<{
    characterId: string
    name: string
    avatar?: string
    interact: string
    movement: string
    hostile: boolean
    action: string
    engage: number
  }>
  scripts: ScriptSlots
  /** Code startup de la carte chargée. */
  startup: string
  /** Source généré à partir du startup et de toutes les cases de la carte. */
  mapSource: string
  /** Dernière erreur de parsing de la vue carte. */
  mapError?: string
  /** Source de l'éditeur Jeu. */
  globalCode: string
  /** Erreur de l'éditeur Jeu. */
  globalError?: string
  /** Source de l'éditeur Joueur. */
  userCode: string
  /** Erreur de l'éditeur Joueur. */
  userError?: string
  /** Cases qui ont du code walk/interact dans la carte. */
  sourceTiles: SourceTileRef[]
  title: string
  scriptTiles: ScriptTileRef[]
  gameTiles: GameTileSummary[]
  saveImageAsset?: (
    payload: BitmapSavePayload,
    assetId: string | null,
    forceNew?: boolean,
  ) => Promise<GameAsset | null>
  /** Enregistre une couche de charset éditée dans la bibliothèque. */
  saveCharLayer?: (request: CharEditRequest, payload: BitmapSavePayload) => Promise<boolean>
  deleteImageAsset?: (assetId: string) => Promise<boolean>
  saveAudioAsset?: (
    payload: ZzfxSavePayload,
    assetId: string | null,
    forceNew?: boolean,
  ) => Promise<GameAudioAsset | null>
  deleteAudioAsset?: (kind: 'music' | 'sound', assetId: string) => Promise<boolean>
  saveJsEffectAsset?: (input: {
    name: string
    preset: string
    duration: number
    params?: Record<string, unknown>
  }) => Promise<GameEffectAsset | null>
  saveImageAssetEffect?: (input: {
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
  }) => Promise<GameEffectAsset | null>
  saveEffectAsset?: (input: {
    name: string
    pngDataUrl: string
    frames: number
    fps: number
    loop: boolean
    frameWidth: number
    frameHeight: number
    sound?: string
  }) => Promise<GameEffectAsset | null>
  saveFilterEffect?: (meta: GameEffectAsset) => Promise<GameEffectAsset | null>
  deleteFilterEffect?: (id: string) => Promise<boolean>
  isMapDirty?: (mapId: string) => boolean
  saveMapDocument?: (mapId: string) => Promise<boolean>
  discardMapDocument?: (mapId: string) => void
  renameMapDocument?: (mapId: string, name: string) => Promise<boolean>
  saveMapDocumentAs?: (mapId: string, name: string) => Promise<string | null>
  deleteMapDocument?: (mapId: string) => Promise<boolean>
  uploadAudioAsset?: (input: {
    kind: 'music' | 'sound'
    name: string
    extension: string
    data: ArrayBuffer
    mime?: string
    loop?: boolean
    license?: string
  }) => Promise<GameAudioAsset | null>
  effectAssets: EffectSummary[]
  scriptItems: Array<{
    id: string
    name: string
    desc: string
    category?: string
    iconUrl?: string
  }>
  /** Variables, tuiles nommées, personnages et objets insérables. */
  scriptVariables: Array<{
    value: string
    label: string
    group: string
    description?: string
    currentValue?: string
  }>
  audioAssets: Array<Omit<GameAudioAsset, 'format'> & { url: string }>
  loadedTiles: Array<{
    id: string
    name: string
    kind: 'ground' | 'decor'
    w: number
    h: number
    anim: number
    variants: number
    fps?: number
    loop?: boolean
    solid: boolean
    /** Slot d'édition de l'asset (`structure` pour murs et toits). */
    layer?: string
    autotile?: string
    /** Famille de structure : `wall` ou `roof`. */
    role?: string
    collision?: Collision
    variantCollisions?: Collision[]
    orientation?: Orientation
    tileCenter?: TileCenter
    tags?: string[]
    category?: string
    colors?: ImageColors
    custom?: Record<string, unknown>
    mapUsage?: boolean
    usages?: AssetUsage[]
    walkSound?: string
    walkCost?: number
    dither?: DitherMode
    /** URL du PNG d'origine ; la vignette est découpée en CSS. */
    url: string
  }>
  /** Palette de l'outil de peinture actif. */
  paintTiles: Array<{
    id: string
    name: string
    imageId: string
    imageName: string
    url: string
    w: number
    h: number
    anim: number
    variants: number
    kind?: 'ground' | 'decor'
    layer?: string
    autotile?: string
    /** Famille : `wall`, `roof`, `door`, `window`, `wall-deco`, `fence-deco`. */
    role?: string
    /** Tags de l'asset, choisis parmi les tags déclarés pour les images. */
    tags?: string[]
    ops?: FilterOp[]
  }>
  paintTileId: string
  /** Variante imposée pour l'outil Sol. */
  paintVariant: number
  paintTool: PaintToolId
  /** Couches et assets choisis pour l'outil Clone. */
  cloneLayers: Record<PaintCloneLayer, PaintCloneLayerState>
  eraserLayers: Record<PaintCloneLayer, boolean>
  /** Côté posé par l'outil Mur. */
  paintWallSide: 'ext' | 'int'
  /** Edited floor walls visible. */
  wallsVisible: boolean
  /** Explicit layers visible in the map editor preview. */
  previewLayers: IdeLayerVisibility
  paintShape: PaintShape
  /** Étage édité (index, -1 = sous-sol). */
  paintFloor: number
  paintCanUndo: boolean
  paintCanRedo: boolean
  paintRoofType: 'gable' | 'side'
  paintRoofWidth: number
  paintRoofHeight: number
  /** Assets choisis pour l'outil Maison. */
  houseGroundId: string
  houseGroundVariant: number
  houseOuterWallId: string
  houseInnerWallId: string
  houseRoofId: string
  /** Incrémenté après une retouche de couche, pour recharger les aperçus. */
  charRevision?: number
  /** Placements d'un personnage sur la carte chargée. */
  getNpcPlacements?: (characterId: string) => Array<{ x: number; y: number; floor: number; map: string }>
  /** Position courante du joueur. */
  getPlayerPlacement?: () => { x: number; y: number; floor: number; map: string } | null
  /** Charge la vue source d'une carte pour un onglet de script. */
  loadMapScript?: (mapId: string) => Promise<string | null>
  /** Enregistre la vue source d'une carte non chargée. Renvoie l'erreur ou null. */
  saveMapScript?: (mapId: string, source: string) => Promise<string | null>
  /** Logs runtime et diagnostics affichés dans le panneau bas de l'éditeur de scripts. */
  scriptLogs?: Array<{ id: number; level: 'info' | 'warn' | 'error'; message: string; time: number }>
  /** Couche de données unique : l'IDE ne parle ni à l'API ni à IndexedDB. */
  gameData?: GameData | null
  /** Current player role, used to show admin-only screens. */
  playerRole?: string
  /** Current player uid, used to refresh after self role changes. */
  playerUid?: string
  /** Dimensions de la carte affichée dans le panneau Map de l'éditeur de scripts. */
  mapSize?: { width: number; height: number }
  /** Case d'entrée de la carte éditée. */
  mapSpawn?: { x: number; y: number; floor: number } | null
  /** Incrémenté quand le document de la carte éditée change. */
  mapRevision?: number
  /** Crée le rendu de l'aperçu de carte intégré à l'éditeur de scripts. */
  createMapPreviewRenderer?: (
    canvas: HTMLCanvasElement,
    mapData?: MapData,
  ) => MapViewRenderer | null | Promise<MapViewRenderer | null>
  /** Crée le rendu d'une carte précise sans changer la carte courante. */
  createMapPreviewRendererForMap?: (
    canvas: HTMLCanvasElement,
    mapId: string,
    mapData?: MapData,
  ) => MapViewRenderer | null | Promise<MapViewRenderer | null>
  /** Déplace le jeu dans l’onglet Gameplay, ou le remet dans la page. */
  attachGameplay?: (host: HTMLElement | null) => void
  /** Host for the lightweight map play session. */
  attachMapPlayground?: (host: HTMLElement | null) => void
  /** Flush les sauvegardes runtime avant de figer une publication. */
  flushBeforePublish?: () => Promise<boolean>
  /** Aperçu de peinture courant, fourni par l’hôte du jeu. */
  paintPreviewCells?: Array<{ x: number; y: number }>
  paintPreviewErase?: boolean
  roofGhostCells?: Array<{ x: number; y: number }>
  /** Selected tile preview that follows the pointer over the map. */
  paintGhostTile?: MapGhostTile | null
  /** Transmet l’aperçu de map actif à l’hôte pour les interactions de peinture. */
  bindMapEditorPreview?: (
    preview: InstanceType<typeof MapView> | null,
    mapId: string | null,
  ) => void
  /** Breakpoint courant en pause, utilisé pour surligner la ligne exécutée. */
  pausedBreakpoint?: {
    key: string
    line: number
    tabId?: string
    editorLine?: number
  } | null
}>()

type LoadedTile = (typeof props.loadedTiles)[number]

type LibraryAsset =
  | {
      kind: 'image'
      key: string
      name: string
      search: string
      typePaths: string[][]
      tile: LoadedTile
    }
  | {
      kind: 'character'
      key: string
      name: string
      search: string
      typePaths: string[][]
      set: CharSet
      geometry: CharGeometry
      layer: CharLayer
      file: string
      colors?: ImageColors
    }
  | {
      kind: 'effect'
      key: string
      name: string
      search: string
      typePaths: string[][]
      effect: EffectSummary
    }
  | {
      kind: 'audio'
      key: string
      name: string
      search: string
      typePaths: string[][]
      asset: (typeof props.audioAssets)[number]
    }

type NewImagePreset = {
  kind: 'ground' | 'decor'
  name: string
  layer?: string
  role?: string
  orientation?: Orientation
  forceOpaque?: boolean
}

type NewImageType = 'ground' | 'surface' | 'decor' | 'house' | 'character' | 'other'
type NewImageDecorType = 'fence' | 'heap' | 'other'
type NewImageHouseType = 'wall' | 'roof' | 'door' | 'window' | 'other'

const NEW_IMAGE_TYPE_OPTIONS: Array<{ id: NewImageType; label: string }> = [
  { id: 'ground', label: 'Ground' },
  { id: 'surface', label: 'Surface' },
  { id: 'decor', label: 'Decor' },
  { id: 'house', label: 'House' },
  { id: 'character', label: 'Character' },
  { id: 'other', label: 'Other' },
]

const NEW_IMAGE_DECOR_OPTIONS: Array<{ id: NewImageDecorType; label: string }> = [
  { id: 'fence', label: 'Fence' },
  { id: 'heap', label: 'Heap' },
  { id: 'other', label: 'Other' },
]

const NEW_IMAGE_HOUSE_OPTIONS: Array<{ id: NewImageHouseType; label: string }> = [
  { id: 'wall', label: 'Wall' },
  { id: 'roof', label: 'Roof' },
  { id: 'door', label: 'Door' },
  { id: 'window', label: 'Window' },
  { id: 'other', label: 'Other' },
]

const NEW_IMAGE_PIXEL_SIZES = [
  { value: '32x32', label: 'Normal (32×32)' },
  { value: '32x64', label: 'Double height (32×64)' },
  { value: '64x32', label: 'Double width (64×32)' },
  { value: '64x64', label: 'Double size (64×64)' },
]

function newImageDefaultName(
  type: NewImageType,
  decorType: NewImageDecorType = 'other',
  houseType: NewImageHouseType = 'wall',
): string {
  if (type === 'ground') return 'Ground'
  if (type === 'surface') return 'Surface'
  if (type === 'character') return 'Character'
  if (type === 'other') return 'Other'
  if (type === 'decor') {
    if (decorType === 'fence') return 'Fence'
    if (decorType === 'heap') return 'Heap'
    return 'Decoration'
  }
  if (houseType === 'wall') return 'Wall'
  if (houseType === 'roof') return 'Roof'
  if (houseType === 'door') return 'Door'
  if (houseType === 'window') return 'Window'
  return 'House element'
}

type LibraryCreateAction =
  | {
      type: 'image'
      label: string
      description: string
      image: NewImagePreset
    }
  | {
      type: 'audio'
      label: string
      description: string
      soundKind: 'music' | 'sound'
      source: 'zzfx' | 'file' | null
    }
  | {
      type: 'effect'
      label: string
      description: string
      effectKind: 'js' | 'filter'
    }
  | {
      type: 'character'
      label: string
      description: string
      folder?: string
    }

function imageTypePaths(tile: LoadedTile): string[][] {
  if (tile.kind === 'ground') {
    return [
      tile.layer === 'surface'
        ? ['Images', 'Surface']
        : ['Images', 'Ground'],
    ]
  }
  if (tile.role === 'wall') return [['Images', 'House', 'Wall tile']]
  if (tile.role === 'roof') return [['Images', 'House', 'Roof tile']]
  if (tile.role === 'door') return [['Images', 'House', 'Door tile']]
  if (tile.role === 'window') return [['Images', 'House', 'Window tile']]
  const heapName = /(^|[\s_-])(heap|pile|stack|tas)([\s_-]|$)/i.test(tile.name)
  if (
    tile.role === 'heap' ||
    tile.role === 'heap-deco' ||
    (tile.role === 'fence-deco' && heapName) ||
    /(^|_)heap(_|$)/i.test(tile.id)
  ) {
    return decorTypePaths('Heap')
  }
  if (tile.role === 'fence-deco' || tile.autotile === 'fence16') {
    return decorTypePaths('Fence')
  }
  if (tile.layer === 'structure') return [['Images', 'House', 'Other']]
  // Tout ce qui n'est pas une tuile de carte utilisable (image brute, effet,
  // icône…) reste dans la catégorie fourre-tout « Other ».
  if (
    tile.role === 'effect' ||
    tile.layer === 'other' ||
    tile.mapUsage === false
  ) {
    return [['Images', 'Other']]
  }
  if (tile.kind === 'decor') {
    return decorTypePaths(
      tile.orientation === 'horizontal' ? 'Horizontal' : 'Vertical',
    )
  }
  return [['Images', 'Other']]
}

function decorTypePaths(subtype: string): string[][] {
  return [['Images', 'Decor', subtype]]
}

function effectTypePaths(effect: EffectSummary): string[][] {
  if (effect.kind === 'image') return []
  const label = effect.kind === 'filter' ? 'Image filter' : 'Visual effect'
  const paths = [['Other', 'Visual effects', label]]
  if (effect.sound) {
    const sound = props.audioAssets.find((asset) => asset.id === effect.sound)
    paths.push(
      sound
        ? ['Music & Sounds', 'Sound Effects', soundEffectLeaf(sound)]
        : ['Music & Sounds', 'Sound Effects'],
    )
  }
  return paths
}

function soundEffectLeaf(asset: (typeof props.audioAssets)[number]): 'MP3' | 'VST' {
  return asset.source.type === 'file' ? 'MP3' : 'VST'
}

function audioTypePath(asset: (typeof props.audioAssets)[number]): string[] {
  const root = ['Music & Sounds']
  if (asset.kind === 'music') {
    return [...root, 'Music', 'Music MP3']
  }
  return [...root, 'Sound Effects', soundEffectLeaf(asset)]
}

/** Case pleine d'un autotile : la 14 est le remplissage, la 0 un motif isolé. */
const FILL_VARIANT = 14

function representativeVariant(tile: LoadedTile): number {
  return tile.kind === 'ground' && tile.variants > 1
    ? Math.min(FILL_VARIANT, tile.variants - 1)
    : 0
}

const emit = defineEmits<{
  close: []
  exitToStart: []
  change: [scripts: ScriptSlots]
  startupChange: [code: string]
  globalChange: [code: string]
  userChange: [code: string]
  currentVariableChange: [change: {
    namespace: 'game' | 'player' | 'map'
    name: string
    value: VarValue
    mapId?: string
  }]
  variableDelete: [change: {
    namespace: 'game' | 'player' | 'map'
    name: string
    mapId?: string
  }]
  inventoryChange: [stacks: ItemStack[]]
  mapSourceChange: [code: string]
  mapChange: [map: string]
  createMap: [input: { name: string; size: { x: number; y: number } }]
  deleteMap: [mapId?: string]
  viewChange: [route: IdeRoute]
  updateMap: [input: MapSettingsRequest]
  titleChange: [title: string]
  navigate: [tile: { x: number; y: number; floor?: number; reveal?: boolean; map?: string }]
  ground: [ground: string]
  decor: [decor: string | null]
  wallExt: [wall: string | null]
  roof: [roof: string | null]
  groundVariant: [variant: number]
  surface: [assetId: string | null]
  surfaceVariant: [variant: number]
  editSurface: []
  decorVariant: [variant: number]
  decorTint: [tint: string | null]
  decorFlip: [flip: FlipMode | null]
  layerTint: [layer: 'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor', tint: string | null]
  layerFlip: [layer: 'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor', flip: FlipMode | null]
  layerOffset: [layer: 'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor', offset: TileOffset | null]
  layerVariant: [layer: 'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor', variant: number]
  removeLayer: [layer: 'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor']
  wallExtVariant: [variant: number]
  wallInt: [wall: string | null]
  wallIntVariant: [variant: number]
  roofVariant: [variant: number]
  sides: [sides: CellSides]
  indoor: [indoor: boolean]
  dz: [dz: DzValue | null]
  customGround: [assetId: string | null]
  customDecor: [assetId: string | null]
  createGround: []
  createDecor: []
  editGround: []
  editDecor: []
  clearMap: []
  paintTile: [id: string]
  paintVariant: [variant: number]
  paintTool: [tool: PaintToolId]
  previewLayerToggle: [layer: MapVisibleLayer, visible: boolean]
  cloneTile: []
  paintCloneAsset: [layer: PaintCloneLayer, id: string, variant: number]
  paintCloneVariant: [layer: PaintCloneLayer, variant: number]
  paintCloneTint: [layer: PaintCloneLayer, tint: string | null]
  paintCloneFlip: [layer: PaintCloneLayer, flip: FlipMode | null]
  paintCloneOffset: [layer: PaintCloneLayer, offset: TileOffset]
  paintCloneScript: [layer: 'walk' | 'interact', code: string]
  paintCloneFlag: [layer: 'wallE' | 'wallW', value: boolean]
  paintCloneDz: [dz: DzValue]
  paintCloneNpc: [characterId: string]
  paintCloneNpcField: [field: 'hostile' | 'action' | 'engage' | 'interact' | 'movement', value: unknown]
  paintCloneVars: [data: Record<string, unknown>]
  paintCloneToggle: [layer: PaintCloneLayer, enabled: boolean]
  paintCloneToggleAll: [enabled: boolean]
  eraserToggle: [layer: PaintCloneLayer, enabled: boolean]
  eraserToggleAll: [enabled: boolean]
  /** Depuis l'écran Case : peindre une couche avec l'asset affiché. */
  paintWallSide: [side: 'ext' | 'int']
  toggleWalls: []
  paintShape: [shape: PaintShape]
  paintFloor: [floor: number]
  paintUndo: []
  paintRedo: []
  paintPointerDown: [event: PointerEvent]
  paintHoverCell: [cell: { x: number; y: number } | null]
  roofType: [type: 'gable' | 'side']
  roofWidth: [width: number]
  roofHeight: [height: number]
  houseGround: [id: string, variant: number]
  houseOuterWall: [id: string]
  houseInnerWall: [id: string]
  houseRoof: [id: string]
  /** Ouvre l'éditeur bitmap sur la couche choisie. */
  editCharLayer: [request: CharEditRequest]
  playerAppearance: [appearance: NpcAppearance]
  playerName: [name: string]
  npcsChanged: []
  assignNpc: [characterId: string]
  removeNpc: []
  npcScripts: [slots: { interact: string; movement: string }]
  npcHostile: [hostile: boolean]
  npcEngagement: [engage: number, action: string]
  effectPreview: [id: string]
  effectStop: [id: string]
  testScript: [request: ScriptTestRequest]
  tileStartVarChange: [key: string, value: unknown]
  tileStartVarRemove: [key: string]
  tileVarChange: [key: string, value: unknown]
  tileVarRemove: [key: string]
  tileCategoryChange: [category: string | undefined]
  tileTagsChange: [tags: string[]]
  tileCustomChange: [custom: Record<string, unknown> | undefined]
  removeRuntimeDecor: []
  clearScriptLogs: []
  runExpression: [source: string]
  breakpointsChange: [points: Array<{
    key: string
    line: number
    tabId?: string
    editorLine?: number
  }>]
  resumeScript: []
  stepInScript: []
  stepOverScript: []
  stopScript: []
  toggleFullscreen: []
}>()

type LibraryCategory = 'images' | 'charsets' | 'audio' | 'other' | 'libraries'

provide(UI_ACTIVE, computed(() => props.visible))

const storeyMenuOpen = ref(false)
const mapLayerToolMenuOpen = ref(false)
const previewLayersMenuOpen = ref(false)
const multiToolMenuOpen = ref(false)
const shapeMenuOpen = ref(false)
const mapZoomMenuOpen = ref(false)
const tileSearch = ref('')
const tileSearchInput = ref<HTMLInputElement | null>(null)

function setTileSearchInput(element: unknown): void {
  if (element instanceof HTMLInputElement) tileSearchInput.value = element
  else if (!tileSearchInput.value?.isConnected) tileSearchInput.value = null
}
const libraryCategory = ref<LibraryCategory>('images')
const charsetLayerTarget = ref<CharEditRequest | null>(null)
const charsetLayerMeta = ref<CharSkinMeta | null>(null)
const pendingCharsetEdit = ref<{ folder: string; file: string } | null>(null)
const charsetLayerRevision = ref(0)
const focusedItemId = ref('')
const itemsRevision = ref(0)
/** PNJ à ouvrir directement depuis le panneau Contenu d'une case. */
const focusNpcId = ref('')
/** Fiches PNJ du jeu, utilisées pour placer ou remplacer un personnage. */
const gameNpcs = ref<Npc[]>([])
const npcPortraits = reactive<Record<string, string>>({})
const npcSprites = reactive<Record<string, { url: string; w: number; h: number; anchorX: number; anchorY: number }>>({})
const npcSpritesLoading = new Set<string>()

// Les pages lourdes de l'IDE ne sont chargées qu'à leur première ouverture.
const GameSettings = defineAsyncComponent(() => import('@/components/GameSettings.vue'))
const NpcEditor = defineAsyncComponent(() => import('@/components/NpcEditor.vue'))
const CharacterEditorScreen = defineAsyncComponent(() => import('@/components/CharacterEditorScreen.vue'))
const ItemEditorScreen = defineAsyncComponent(() => import('@/components/ItemEditorScreen.vue'))
const ItemEditor = defineAsyncComponent(() => import('@/components/ItemEditor.vue'))
const BitmapEditor = defineAsyncComponent(() => import('@/components/BitmapEditor.vue'))
const ZzfxEditor = defineAsyncComponent(() => import('@/components/ZzfxEditor.vue'))
const MidiEditor = defineAsyncComponent(() => import('@/components/MidiEditor.vue'))

/** Les outils de peinture forment la sous-barre de la page Map. */
const pipetteTool = computed(
  () => PAINT_TOOLS.find((item) => item.id === 'pipette') ?? null,
)
const infoTool = computed(
  () => PAINT_TOOLS.find((item) => item.id === 'info') ?? null,
)
const eraserTool = computed(
  () => PAINT_TOOLS.find((item) => item.id === 'erase') ?? null,
)
const npcTool = computed(
  () => PAINT_TOOLS.find((item) => item.id === 'npc') ?? null,
)
/** Premier drop-down : les couches peignables. */
const LAYER_TOOL_IDS: PaintToolId[] = [
  'ground',
  'surface',
  'wall',
  'roof',
  'decor',
  'npc',
  'variables',
]
/** Second drop-down : les outils composites. */
const SPECIAL_TOOL_IDS: PaintToolId[] = ['house', 'clone']
const selectedLayerToolId = ref<PaintToolId>('ground')
const selectedSpecialToolId = ref<PaintToolId>('house')
watch(
  () => props.paintTool,
  (tool) => {
    if (LAYER_TOOL_IDS.includes(tool)) selectedLayerToolId.value = tool
    else if (SPECIAL_TOOL_IDS.includes(tool)) selectedSpecialToolId.value = tool
  },
  { immediate: true },
)
/** Le mode de trait n'a de sens que pour les outils qui peignent une forme. */
const shapeApplicable = computed(
  () =>
    !['wall', 'house', 'pipette', 'info', 'npc', 'elevation', 'variables'].includes(
      props.paintTool,
    ),
)

const floors = EDIT_FLOORS

const walk = ref(props.scripts.walk)
const interact = ref(props.scripts.interact)
const startupDraft = ref(props.startup)
const globalDraft = ref(props.globalCode)
const userDraft = ref(props.userCode)
interface ScriptTab {
  id: string
  kind: 'game' | 'map' | 'library'
  mapId?: string
  label: string
  readonly?: boolean
}
function mapScriptTab(mapId: string): ScriptTab | null {
  if (!props.maps.some((entry) => entry.id === mapId)) return null
  return {
    id: `map:${mapId}`,
    kind: 'map',
    mapId,
    label: props.maps.find((entry) => entry.id === mapId)?.name ?? mapId,
  }
}

function libraryScriptTabId(libraryId: string, mapId?: string): string {
  return mapId ? `library:${libraryId}:map:${mapId}` : `library:${libraryId}:game`
}

function initialWorkspaceTabForRoute(): ScriptTab | null {
  const route = props.ideRoute
  if (route?.screen === 'gameScript') {
    return { id: 'game', kind: 'game', label: 'Game script' }
  }
  if (route?.screen === 'libraryScript') {
    return {
      id: libraryScriptTabId(route.libraryId, route.mapId),
      kind: 'library',
      label: route.mapId ? `Library map ${route.mapId}` : 'Library script',
      readonly: true,
    }
  }
  if (route?.screen === 'map') return mapScriptTab(route.mapId)
  if (!props.headless) {
    return mapScriptTab(props.maps[0]?.id ?? props.map)
  }
  return null
}

const initialWorkspaceTab = initialWorkspaceTabForRoute()
const initialWorkspaceTabId = initialWorkspaceTab?.id ?? ''
const openScriptTabs = ref<ScriptTab[]>(initialWorkspaceTab ? [initialWorkspaceTab] : [])
const activeScriptTabId = ref<string | null>(initialWorkspaceTabId || null)
const activeScriptLanguage = ref<'js' | 'python'>('js')
const scriptTabCursorOffsets = reactive<Record<string, number>>({})
type ScriptDockPanel =
  | 'commands'
  | 'logs'
  | 'gameplay'
  | 'game-characters'
  | 'game-items'
  | 'library-images'
  | 'library-audio'
  | 'library-effects'
  | 'game-settings'
type ScriptTabVisualKind =
  | 'game-script'
  | 'map-script'
  | 'library-script'
  | 'map-preview'
  | 'commands'
  | 'logs'
  | 'gameplay'
  | 'game-characters'
  | 'game-items'
  | 'library-images'
  | 'library-audio'
  | 'library-effects'
  | 'game-settings'
  | 'image-editor'
  | 'sound-editor'
interface ScriptWorkspaceSlot {
  tabs: string[]
  activeId: string | null
}
interface ScriptFloatingWindow {
  tabId: string
  x: number
  y: number
  width: number
  height: number
  z: number
}
const SCRIPT_DOCK_TITLES: Record<ScriptDockPanel, string> = {
  commands: 'Commands',
  logs: 'Logs',
  gameplay: 'Gameplay',
  'game-characters': 'Game characters',
  'game-items': 'Game items',
  'library-images': 'Images',
  'library-audio': 'Music & Sounds',
  'library-effects': 'Effects',
  'game-settings': 'Game settings',
}
const SCRIPT_PANEL_DEFAULT_SLOTS: Record<ScriptDockPanel, number> = {
  commands: 1,
  logs: 0,
  gameplay: 1,
  'game-characters': 0,
  'game-items': 0,
  'library-images': 0,
  'library-audio': 0,
  'library-effects': 0,
  'game-settings': 1,
}
const SCRIPT_TAB_ICONS: Record<ScriptTabVisualKind, string[]> = {
  'game-script': [
    'M6 4h9l3 3v13H6z',
    'M9 11h6',
    'M9 15h4',
  ],
  'map-script': [
    'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z',
    'M9 9l-2 3 2 3',
    'M13 12h4',
  ],
  'library-script': [
    'M5 4h6a2 2 0 012 2v12a2 2 0 00-2-2H5z',
    'M19 4h-6a2 2 0 00-2 2v12a2 2 0 012-2h6z',
    'M12 7v12',
  ],
  'map-preview': [
    'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z',
    'M9 3v15',
    'M15 6v15',
  ],
  commands: [
    'M4 5h16v14H4z',
    'M8 10l3 2-3 2',
    'M13 14h4',
  ],
  logs: [
    'M4 6h16',
    'M4 11h16',
    'M4 16h10',
  ],
  gameplay: [
    'M4 5h16v14H4z',
    'M8 9l7 4-7 4z',
  ],
  'game-characters': [
    'M9 11a3 3 0 100-6 3 3 0 000 6z',
    'M3 21c0-4 2.7-7 6-7s6 3 6 7',
    'M17 8a2 2 0 100-4 2 2 0 000 4z',
    'M15 14c2.6 0 5 2.2 5 5',
  ],
  'game-items': [
    'M5 8h14l-1 12H6L5 8z',
    'M9 8V6a3 3 0 016 0v2',
  ],
  'library-images': [
    'M4 5h16v14H4z',
    'M4 15l5-5 4 4 3-3 4 4',
    'M9 9.5a1 1 0 100-2 1 1 0 000 2z',
  ],
  'library-audio': [
    'M4 9h3l4-3v12l-4-3H4z',
    'M15 8a5 5 0 010 8',
    'M18 5a9 9 0 010 14',
  ],
  'library-effects': [
    'M12 3l1.7 4.3L18 9l-4.3 1.7L12 15l-1.7-4.3L6 9l4.3-1.7z',
    'M18 14l1 2.5L21.5 18 19 19l-1 2.5L17 19l-2.5-1 2.5-1.5z',
  ],
  'game-settings': [
    'M4 7h8',
    'M16 7h4',
    'M4 17h4',
    'M12 17h8',
    'M14 7a2 2 0 104 0 2 2 0 00-4 0',
    'M10 17a2 2 0 104 0 2 2 0 00-4 0',
  ],
  'image-editor': [
    'M4 5h16v14H4z',
    'M7 16l4-4 3 3 2-2 3 3',
    'M16 7l3 3-6 6H10v-3z',
  ],
  'sound-editor': [
    'M4 10v4',
    'M8 7v10',
    'M12 4v16',
    'M16 8v8',
    'M20 10v4',
  ],
}
const SCRIPT_INSERT_ICONS = {
  commands: SCRIPT_TAB_ICONS.commands,
  variables: [
    'M9 4c-2 0-3 1-3 3v2c0 1-1 2-2 3 1 1 2 2 2 3v2c0 2 1 3 3 3',
    'M15 4c2 0 3 1 3 3v2c0 1 1 2 2 3-1 1-2 2-2 3v2c0 2-1 3-3 3',
  ],
  functions: [
    'M9 5c-2 2-2 12 0 14',
    'M15 5c2 2 2 12 0 14',
    'M10 10l4 4',
    'M14 10l-4 4',
  ],
}
type LeftScreenTabId =
  | 'game-characters'
  | 'game-mobs'
  | 'game-items'
  | 'library-images'
  | 'library-audio'
  | 'library-effects'
  | 'admin'
  | 'logs'
  | 'maps'
const LEFT_SCREEN_TABS: ReadonlyArray<{
  id: LeftScreenTabId
  label: string
  iconPaths: string[]
}> = [
  { id: 'maps', label: 'Game', iconPaths: SCRIPT_TAB_ICONS['map-preview'] },
  { id: 'game-characters', label: 'Characters', iconPaths: SCRIPT_TAB_ICONS['game-characters'] },
  {
    id: 'game-mobs',
    label: 'Mobs & Extras',
    iconPaths: [
      'M6 8a6 6 0 0112 0v5a4 4 0 01-4 4h-4a4 4 0 01-4-4z',
      'M7 8L4 5',
      'M17 8l3-3',
      'M10 12v2',
      'M14 12v2',
      'M10 17h4',
    ],
  },
  { id: 'game-items', label: 'Items', iconPaths: SCRIPT_TAB_ICONS['game-items'] },
  { id: 'library-images', label: 'Images', iconPaths: SCRIPT_TAB_ICONS['library-images'] },
  { id: 'library-audio', label: 'Music', iconPaths: SCRIPT_TAB_ICONS['library-audio'] },
  { id: 'library-effects', label: 'Effects', iconPaths: SCRIPT_TAB_ICONS['library-effects'] },
  {
    id: 'admin',
    label: 'Administration',
    iconPaths: [
      'M12 3l7 3v5c0 4.4-2.9 8-7 10-4.1-2-7-5.6-7-10V6z',
      'M9 11a2 2 0 104 0 2 2 0 00-4 0z',
      'M8 17c0-1.6 1.3-2.8 3-2.8s3 1.2 3 2.8',
    ],
  },
  { id: 'logs', label: 'Playground', iconPaths: SCRIPT_TAB_ICONS['gameplay'] },
]

const isAdmin = computed(() => props.playerRole === 'admin')
const visibleLeftScreenTabs = computed(() =>
  LEFT_SCREEN_TABS.filter((screen) => screen.id !== 'admin' || isAdmin.value),
)

function isLeftScreenTabId(id: string | null): id is LeftScreenTabId {
  return id !== null && LEFT_SCREEN_TABS.some((screen) => screen.id === id)
}

const IDE_LIST_SCREEN_TABS: Record<IdeListScreen, LeftScreenTabId> = {
  maps: 'maps',
  characters: 'game-characters',
  mobs: 'game-mobs',
  items: 'game-items',
  images: 'library-images',
  music: 'library-audio',
  effects: 'library-effects',
  playground: 'logs',
  admin: 'admin',
}

const LEFT_SCREEN_IDE_LISTS: Partial<Record<LeftScreenTabId, IdeListScreen>> = {
  maps: 'maps',
  'game-characters': 'characters',
  'game-mobs': 'mobs',
  'game-items': 'items',
  'library-images': 'images',
  'library-audio': 'music',
  'library-effects': 'effects',
  logs: 'playground',
  admin: 'admin',
}

const scriptSlots = reactive<ScriptWorkspaceSlot[]>([
  { tabs: [], activeId: null },
  { tabs: initialWorkspaceTabId ? [initialWorkspaceTabId] : [], activeId: initialWorkspaceTabId || null },
  { tabs: [], activeId: null },
])
const leftSidebarOpen = ref(false)
const floatingScriptTabs = reactive<ScriptFloatingWindow[]>([])
let nextFloatingZ = 1500

const ideVisibleRoute = computed<IdeRoute>(() => {
  if (charsetLayerTarget.value) {
    const target = charsetLayerTarget.value
    return {
      screen: 'characterLayer',
      setId: target.setId,
      folder: target.folder,
      file: target.file,
    }
  }
  const active = scriptSlots[1]?.activeId ?? activeScriptTabId.value
  const leftList = leftSidebarOpen.value
    ? LEFT_SCREEN_IDE_LISTS[scriptSlots[0]?.activeId as LeftScreenTabId]
    : null
  if (active && isCharacterTabId(active)) {
    const owner = leftScreenForTab(active)
    const list = owner === 'game-mobs' ? 'mobs' : owner === 'game-characters' ? 'characters' : null
    if (list && (!leftSidebarOpen.value || leftList === list)) {
      return {
        screen: 'character',
        list,
        id: characterTabCharacterId(active),
      }
    }
  }
  if (active && isItemTabId(active)) {
    const owner = leftScreenForTab(active)
    if (owner === 'game-items' && (!leftSidebarOpen.value || leftList === 'items')) {
      return { screen: 'item', itemId: itemTabItemId(active) }
    }
  }
  if (active && isSoundTabId(active)) {
    const owner = leftScreenForTab(active)
    if (owner === 'library-audio' && (!leftSidebarOpen.value || leftList === 'music')) {
      return { screen: 'sound', assetId: soundTabAssetId(active) }
    }
  }
  if (!leftSidebarOpen && active === 'game') {
    return { screen: 'gameScript' }
  }
  if (!leftSidebarOpen && active?.startsWith('library:')) {
    const match = /^library:([^:]+):(.*)$/.exec(active)
    if (match?.[1]) {
      const target = match[2] ?? ''
      if (target === 'game') {
        return { screen: 'libraryScript', libraryId: match[1] }
      }
      if (target.startsWith('map:')) {
        return {
          screen: 'libraryScript',
          libraryId: match[1],
          mapId: target.slice(4),
        }
      }
    }
  }
  if (leftList) return { screen: 'list', list: leftList }
  if (active && isMapPreviewTabId(active)) {
    const state = mapDocumentViews[active]
    return {
      screen: 'map',
      mapId: mapPreviewMapId(active),
      view: state ? mapDocumentViewOf(state) : lastMapDocumentView.value,
    }
  }
  if (active && isVisualEffectTabId(active)) {
    return { screen: 'effect', effectId: visualEffectTabPresetId(active) }
  }
  if (active && isFilterTabId(active)) {
    return { screen: 'effect', effectId: filterTabPresetId(active) }
  }
  if (active && isImageTabId(active)) {
    return { screen: 'image', assetId: imageTabAssetId(active) }
  }
  return { screen: 'gameScript' }
})
let floatingDrag: {
  tabId: string
  pointerId: number
  startX: number
  startY: number
  originX: number
  originY: number
} | null = null
const focusedScriptSlotIndex = ref(1)
const SCRIPT_ZONE_LABELS = ['Left', 'Main', 'Bottom'] as const

interface ScriptWorkspaceContainer {
  key: string
  floating: boolean
  logicalIndex: number
  phantom: boolean
  tabIds: string[]
  activeId: string | null
  window?: ScriptFloatingWindow
}
const scriptContainers = computed<ScriptWorkspaceContainer[]>(() => {
  const containers: ScriptWorkspaceContainer[] = []
  for (let index = 0; index < scriptSlots.length; index++) {
    const slot = scriptSlots[index]
    if (!slot) continue
    if (index === 0) {
      const activeId = slot.activeId && slot.tabs.includes(slot.activeId)
        ? slot.activeId
        : slot.tabs[0] ?? null
      containers.push({
        key: 'slot-0',
        floating: false,
        logicalIndex: 0,
        phantom: false,
        tabIds: [...slot.tabs],
        activeId,
      })
      continue
    }
    if (slot.tabs.length) {
      const activeId = slot.activeId && slot.tabs.includes(slot.activeId)
        ? slot.activeId
        : slot.tabs[0] ?? null
      containers.push({
        key: `slot-${index}`,
        floating: false,
        logicalIndex: index,
        phantom: false,
        tabIds: [...slot.tabs],
        activeId,
      })
    } else if (draggedScriptTabId.value && index === 1) {
      containers.push({
        key: `slot-${index}`,
        floating: false,
        logicalIndex: index,
        phantom: true,
        tabIds: [],
        activeId: null,
      })
    }
  }
  return containers
})

const workspaceTabMenu = ref<{ tabId: string; left: number; top: number } | null>(null)
const scriptSlotAddMenu = ref<{ slotIndex: number; left: number; top: number } | null>(null)
const draggedScriptTabId = ref<string | null>(null)
const dragOverScriptTabId = ref<string | null>(null)
const dragOverScriptSlotIndex = ref<number | null>(null)
const scriptMapPreview = ref<InstanceType<typeof MapView> | null>(null)
const scriptMapMenuOpen = ref(false)
const scriptMapTileInfoOpen = ref(false)

type MapDocumentMode = 'code' | 'map'
interface MapDocumentViewState {
  mode: MapDocumentMode
  inspectMap: boolean
  playground: boolean
  codeFlex: number
  mapFlex: number
  infoFlex: number
}
const DEFAULT_MAP_DOCUMENT_VIEW: MapDocumentViewState = {
  mode: 'map',
  inspectMap: false,
  playground: false,
  codeFlex: 40,
  mapFlex: 40,
  infoFlex: 20,
}
const mapDocumentViews = reactive<Record<string, MapDocumentViewState>>({})
const lastMapDocumentView = ref<MapDocumentView>('design')
const mapNameDrafts = reactive<Record<string, string>>({})
const mapNameDirty = new Set<string>()
const mapNameSaveTimers = new Map<string, ReturnType<typeof setTimeout>>()

function mapDocumentViewOf(view: MapDocumentViewState): MapDocumentView {
  if (view.mode === 'map') return 'design'
  return view.playground ? 'test' : 'code'
}

function applyMapDocumentView(view: MapDocumentViewState, target: MapDocumentView): void {
  if (target === 'design') {
    view.mode = 'map'
    view.inspectMap = false
    view.playground = false
    return
  }
  view.mode = 'code'
  if (target === 'test') {
    view.inspectMap = false
    view.playground = true
    scriptMapTileInfoOpen.value = false
  } else {
    view.inspectMap = true
    view.playground = false
  }
}

function ensureMapDocumentView(tabId: string): MapDocumentViewState {
  let view = mapDocumentViews[tabId]
  if (!view) {
    view = { ...DEFAULT_MAP_DOCUMENT_VIEW }
    applyMapDocumentView(view, lastMapDocumentView.value)
    mapDocumentViews[tabId] = view
  }
  return view
}

function mapDocumentModeFor(tabId: string): MapDocumentMode {
  return mapDocumentViews[tabId]?.mode ?? DEFAULT_MAP_DOCUMENT_VIEW.mode
}

function setMapDocumentMode(tabId: string, mode: MapDocumentMode): void {
  if (!tabId) return
  scriptMapMenuOpen.value = false
  const view = ensureMapDocumentView(tabId)
  view.mode = mode
  lastMapDocumentView.value = mapDocumentViewOf(view)
  if (mode === 'code' && scriptTabById(tabId)) activateScriptTab(tabId)
}

function isMapDocumentInspectVisible(tabId: string): boolean {
  const view = mapDocumentViews[tabId]
  return Boolean(view && view.mode === 'code' && view.inspectMap)
}

function isMapDocumentViewActive(tabId: string, view: MapDocumentView): boolean {
  if (view === 'design') return mapDocumentModeFor(tabId) === 'map'
  if (view === 'test') return isMapDocumentPlaygroundVisible(tabId)
  return mapDocumentModeFor(tabId) === 'code' && !isMapDocumentPlaygroundVisible(tabId)
}

function isMapDocumentPlaygroundVisible(tabId: string): boolean {
  const view = mapDocumentViews[tabId]
  return Boolean(view && view.mode === 'code' && view.playground)
}

function setMapDocumentView(tabId: string, view: MapDocumentView): void {
  if (!tabId) return
  scriptMapMenuOpen.value = false
  const state = ensureMapDocumentView(tabId)
  applyMapDocumentView(state, view)
  lastMapDocumentView.value = view
  if (view === 'design') return
  if (scriptTabById(tabId)) activateScriptTab(tabId)
}

function toggleMapDocumentInspect(tabId: string): void {
  if (!tabId) return
  scriptMapMenuOpen.value = false
  const view = ensureMapDocumentView(tabId)
  view.inspectMap = !view.inspectMap
  if (view.inspectMap) view.playground = false
  lastMapDocumentView.value = mapDocumentViewOf(view)
}

function toggleMapDocumentPlayground(tabId: string): void {
  if (!tabId) return
  scriptMapMenuOpen.value = false
  const view = ensureMapDocumentView(tabId)
  view.playground = !view.playground
  if (view.playground) {
    view.inspectMap = false
    scriptMapTileInfoOpen.value = false
  }
  lastMapDocumentView.value = mapDocumentViewOf(view)
}

watch(
  () => scriptSlots[1]?.activeId,
  (tabId) => {
    if (!tabId || !isMapPreviewTabId(tabId)) return
    const view = mapDocumentViews[tabId]
    if (view) lastMapDocumentView.value = mapDocumentViewOf(view)
  },
)

const scriptPlaygroundTabs = reactive<Record<string, boolean>>({})

function isScriptPlaygroundVisible(tabId: string | null): boolean {
  if (!tabId) return false
  if (isMapPreviewTabId(tabId)) return isMapDocumentPlaygroundVisible(tabId)
  return scriptPlaygroundTabs[tabId] === true
}

function toggleScriptPlayground(tabId: string | null): void {
  if (!tabId) return
  if (isMapPreviewTabId(tabId)) {
    toggleMapDocumentPlayground(tabId)
    return
  }
  scriptPlaygroundTabs[tabId] = !scriptPlaygroundTabs[tabId]
}

function revealScriptPlayground(tabId: string | null): void {
  if (!tabId) return
  if (isMapPreviewTabId(tabId)) {
    const view = ensureMapDocumentView(tabId)
    view.mode = 'code'
    view.playground = true
    view.inspectMap = false
    return
  }
  scriptPlaygroundTabs[tabId] = true
}

watch(
  () => scriptSlots[1]?.activeId,
  () => {
    scriptMapMenuOpen.value = false
    scriptMapTileInfoOpen.value = false
  },
)

function mapDocumentPanelStyle(
  tabId: string,
  panel: MapDocumentMode | 'info',
): Record<string, string | number> {
  const view = mapDocumentViews[tabId] ?? DEFAULT_MAP_DOCUMENT_VIEW
  const grow = panel === 'code' ? view.codeFlex : panel === 'map' ? view.mapFlex : view.infoFlex
  return { flexGrow: grow, flexShrink: 1, flexBasis: '0px' }
}

function isMapDocumentTileInfoVisible(tabId: string): boolean {
  return (
    isCurrentMapTab(tabId) &&
    Boolean(props.tileInfo) &&
    (
      (mapDocumentModeFor(tabId) === 'map' &&
        (props.paintTool === 'info' || scriptMapTileInfoOpen.value)) ||
      (isMapDocumentInspectVisible(tabId) && scriptMapTileInfoOpen.value)
    )
  )
}

type MapDocumentResizeHandle = 'code-map' | 'map-info'
let mapDocumentResize: {
  tabId: string
  handle: MapDocumentResizeHandle
  pointerId: number
  startX: number
  startCode: number
  startMap: number
  startInfo: number
  containerWidth: number
} | null = null

function startMapDocumentResize(
  event: PointerEvent,
  tabId: string,
  handle: MapDocumentResizeHandle,
): void {
  if (event.button !== 0) return
  const container = event.currentTarget instanceof HTMLElement
    ? event.currentTarget.parentElement
    : null
  if (!container) return
  const width = container.getBoundingClientRect().width
  if (width <= 0) return
  event.preventDefault()
  const view = ensureMapDocumentView(tabId)
  mapDocumentResize = {
    tabId,
    handle,
    pointerId: event.pointerId,
    startX: event.clientX,
    startCode: view.codeFlex,
    startMap: view.mapFlex,
    startInfo: view.infoFlex,
    containerWidth: width,
  }
  window.addEventListener('pointermove', onMapDocumentResizeMove)
  window.addEventListener('pointerup', stopMapDocumentResize)
  window.addEventListener('pointercancel', stopMapDocumentResize)
}

function onMapDocumentResizeMove(event: PointerEvent): void {
  const resize = mapDocumentResize
  if (!resize || event.pointerId !== resize.pointerId) return
  const view = ensureMapDocumentView(resize.tabId)
  const total = resize.startCode + resize.startMap + resize.startInfo
  const delta = ((event.clientX - resize.startX) / resize.containerWidth) * total
  if (resize.handle === 'code-map') {
    const pair = resize.startCode + resize.startMap
    const code = Math.min(pair - 10, Math.max(10, resize.startCode + delta))
    view.codeFlex = code
    view.mapFlex = pair - code
    return
  }
  const pair = resize.startMap + resize.startInfo
  const map = Math.min(pair - 10, Math.max(10, resize.startMap + delta))
  view.mapFlex = map
  view.infoFlex = pair - map
}

function stopMapDocumentResize(event: PointerEvent): void {
  if (!mapDocumentResize || event.pointerId !== mapDocumentResize.pointerId) return
  mapDocumentResize = null
  window.removeEventListener('pointermove', onMapDocumentResizeMove)
  window.removeEventListener('pointerup', stopMapDocumentResize)
  window.removeEventListener('pointercancel', stopMapDocumentResize)
}
const scriptLogsOpen = ref(true)
const scriptExpressionDraft = ref('')
const scriptBreakpointLines = reactive<Record<string, number[]>>({})
const debugLogsGrow = ref(50)
let debugResize: {
  pointerId: number
  startY: number
  startGrow: number
  containerHeight: number
} | null = null

function startDebugResize(event: PointerEvent): void {
  if (event.button !== 0) return
  const container = event.currentTarget instanceof HTMLElement
    ? event.currentTarget.parentElement
    : null
  if (!container) return
  const height = container.getBoundingClientRect().height
  if (height <= 0) return
  event.preventDefault()
  debugResize = {
    pointerId: event.pointerId,
    startY: event.clientY,
    startGrow: debugLogsGrow.value,
    containerHeight: height,
  }
  window.addEventListener('pointermove', onDebugResizeMove)
  window.addEventListener('pointerup', stopDebugResize)
  window.addEventListener('pointercancel', stopDebugResize)
}

function onDebugResizeMove(event: PointerEvent): void {
  const resize = debugResize
  if (!resize || event.pointerId !== resize.pointerId) return
  const delta = ((event.clientY - resize.startY) / resize.containerHeight) * 100
  debugLogsGrow.value = Math.min(85, Math.max(15, resize.startGrow - delta))
}

function stopDebugResize(event: PointerEvent): void {
  if (!debugResize || event.pointerId !== debugResize.pointerId) return
  debugResize = null
  window.removeEventListener('pointermove', onDebugResizeMove)
  window.removeEventListener('pointerup', stopDebugResize)
  window.removeEventListener('pointercancel', stopDebugResize)
}

const mapPreviewSizes = reactive<Record<string, { width: number; height: number }>>({})
const mapPreviewSpawns = reactive<Record<string, { x: number; y: number; floor: number }>>({})
const mapPreviewLoading = reactive<Record<string, boolean>>({})
const SCRIPT_TAB_MIN_SIZES: Record<ScriptDockPanel, { width: number; height: number }> = {
  commands: { width: 220, height: 260 },
  logs: { width: 220, height: 160 },
  gameplay: { width: 480, height: 360 },
  'game-characters': { width: 420, height: 320 },
  'game-items': { width: 420, height: 320 },
  'library-images': { width: 360, height: 300 },
  'library-audio': { width: 360, height: 300 },
  'library-effects': { width: 360, height: 300 },
  'game-settings': { width: 420, height: 320 },
}
const SCRIPT_MAP_PREVIEW_MIN_SIZE = { width: 320, height: 260 }
const SCRIPT_SOURCE_MIN_SIZE = { width: 360, height: 240 }
const SCRIPT_IMAGE_EDITOR_MIN_SIZE = { width: 520, height: 420 }
const SCRIPT_SOUND_EDITOR_MIN_SIZE = { width: 460, height: 360 }
const mapScriptDrafts = reactive<Record<string, string>>({})
const mapScriptErrors = reactive<Record<string, string>>({})
const mapScriptLoading = reactive<Record<string, boolean>>({})
const mapScriptSaveTimers = new Map<string, ReturnType<typeof setTimeout>>()
const libraryScriptOptions = ref<ScriptOpenOption[]>([])
const libraryScriptSources = reactive<Record<string, string>>({})
const libraryScriptErrors = reactive<Record<string, string>>({})
const libraryScriptLoading = reactive<Record<string, boolean>>({})
let libraryScriptOptionsLoading: Promise<void> | null = null
let libraryScriptOptionsLoaded = false
/** Portée choisie : `global`, `player` ou identifiant de carte. */
const scriptSourceRef = ref<InstanceType<typeof ScriptSource> | null>(null)
const scriptSourceRefs = reactive(new Map<string, InstanceType<typeof ScriptSource>>())
const globalScriptSourceRef = computed<InstanceType<typeof ScriptSource> | null>(() =>
  activeScriptTabId.value ? scriptSourceRefs.get(activeScriptTabId.value) ?? null : null,
)
const scriptCursor = ref<ScriptCursorInfo | null>(null)
const activeScriptSourceRef = computed(() => globalScriptSourceRef.value)

function setGlobalScriptSourceRef(tabId: string | null, element: unknown): void {
  if (!tabId) return
  if (element) scriptSourceRefs.set(tabId, element as InstanceType<typeof ScriptSource>)
  else scriptSourceRefs.delete(tabId)
}

const ground = ref('')
const decor = ref('')
const openPicker = ref<'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor' | 'houseGround' | 'houseOuterWall' | 'houseInnerWall' | 'houseRoof' | 'image' | null>(null)
const paintShapes: Array<{ id: PaintShape; label: string; title: string; paths: string[] }> = [
  {
    id: 'free',
    label: 'Freehand',
    title: 'Paint with a stroke (drag)',
    paths: ['M4 16c2-6 4-6 6-1s4 5 6 0 4-5 4-5'],
  },
  {
    id: 'rect',
    label: 'Rectangle',
    title: 'Fill a rectangle',
    paths: ['M5 6h14v12H5z'],
  },
  {
    id: 'circle',
    label: 'Circle',
    title: 'Fill a circle',
    paths: ['M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z'],
  },
]
const selectedPaintShape = computed(
  () => paintShapes.find((shape) => shape.id === props.paintShape) ?? paintShapes[0]!,
)

const clonePickerLayer = ref<PaintCloneLayer | null>(null)

/**
 * Un asset dont la variante est choisie automatiquement (raccords) n'a pas de
 * sélecteur. Les portes et décors muraux, peints depuis l'outil Mur, en ont un.
 */
function autoVariant(tile: { role?: string; kind?: string; layer?: string; autotile?: string }): boolean {
  if (props.paintTool === 'clone') {
    return tile.role === 'wall'
      || tile.autotile === 'fence16'
      || (tile.kind === 'ground' && tile.layer === 'surface')
  }
  if (props.paintTool === 'surface' || props.paintTool === 'roof') return true
  if (props.paintTool === 'decor') return tile.autotile === 'fence16'
  return props.paintTool === 'wall' && tile.role === 'wall'
}

/** Accordéon des variantes : une seule tuile ouverte à la fois. */
const openTile = ref<string | null>(null)

function variantIndexes(count: number): number[] {
  return Array.from({ length: Math.max(1, count) }, (_, index) => index)
}

function addCaseLayer(layer: 'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor'): void {
  openPicker.value = layer
}

function emitLayerTint(
  layer: 'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor',
  tint: string | null,
): void {
  emit('layerTint', layer, tint)
}

function emitLayerFlip(
  layer: 'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor',
  flip: FlipMode | null,
): void {
  emit('layerFlip', layer, flip)
}

function emitLayerOffset(
  layer: 'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor',
  offset: TileOffset | null,
): void {
  emit('layerOffset', layer, offset)
}

function emitLayerVariant(
  layer: 'ground' | 'surface' | 'wallExt' | 'wallInt' | 'roof' | 'decor',
  variant: number,
): void {
  emit('layerVariant', layer, variant)
}

function choosePaintTile(tile: { id: string; variants: number; role?: string }): void {
  emit('paintTile', tile.id)
  const willOpen = !autoVariant(tile) && tile.variants > 1 && openTile.value !== tile.id
  openTile.value = willOpen ? tile.id : null
  if (willOpen) {
    // Le panneau défile : on amène les variantes dans la vue.
    void nextTick(() => {
      root.value?.querySelector('.paint-variants')?.scrollIntoView({ block: 'nearest' })
    })
  }
}

function paintThumbVariant(tile: { id: string; role?: string }): number {
  // Murs et toits n'ont pas de variante choisie : on montre une pièce représentative.
  if (autoVariant(tile)) return props.paintTool === 'wall' || props.paintTool === 'roof' ? 1 : 0
  return tile.id === props.paintTileId ? props.paintVariant : 0
}

const titleOpen = ref(false)
const root = ref<HTMLDivElement | null>(null)
const layerMenuOpen = ref(false)
const specialMenuOpen = ref(false)

/** Fenêtre de la map sur la page Map : le canvas du jeu s'y cale. */
const mapLayout = ref<HTMLElement | null>(null)
const mapArea = ref<HTMLElement | null>(null)

function setMapAreaElement(element: unknown): void {
  if (element instanceof HTMLElement) mapArea.value = element
  else if (!mapArea.value?.isConnected) mapArea.value = null
}
const mapContentPercent = ref(34)
const scriptSourcePercent = ref(66)
const tileInfoPercent = ref(32)
let resizePanel: 'map' | 'script' | 'info' = 'map'
let mapAreaObserver: ResizeObserver | undefined
let mapResizePointerId: number | null = null

const MAP_MIN_WIDTH = 160
const MAP_CONTENT_MIN_WIDTH = 200
const MAP_SPLITTER_WIDTH = 6

function syncMapArea(): void {
  const rect = mapArea.value?.getBoundingClientRect()
  if (!rect || rect.width <= 0 || rect.height <= 0) return
  const style = document.documentElement.style
  style.setProperty('--map-area-top', `${Math.round(rect.top)}px`)
  style.setProperty('--map-area-left', `${Math.round(rect.left)}px`)
  style.setProperty('--map-area-width', `${Math.round(rect.width)}px`)
  style.setProperty('--map-area-height', `${Math.round(rect.height)}px`)
}

function clampMapContentPercent(clientX: number): number {
  const target =
    resizePanel === 'map'
      ? mapContentPercent
      : resizePanel === 'script'
        ? scriptSourcePercent
        : tileInfoPercent
  const rect = mapLayout.value?.getBoundingClientRect()
  if (!rect || rect.width <= 0) return target.value
  const available = rect.width - MAP_SPLITTER_WIDTH
  const min = Math.min(MAP_CONTENT_MIN_WIDTH, available)
  const max = Math.max(min, available - Math.min(MAP_MIN_WIDTH, available))
  const contentWidth =
    resizePanel === 'info'
      ? rect.right - clientX - MAP_SPLITTER_WIDTH / 2
      : clientX - rect.left - MAP_SPLITTER_WIDTH / 2
  const clamped = Math.min(max, Math.max(min, contentWidth))
  return (clamped / rect.width) * 100
}

function onMapResizeMove(event: PointerEvent): void {
  if (resizePanel === 'map') mapContentPercent.value = clampMapContentPercent(event.clientX)
  else if (resizePanel === 'script') scriptSourcePercent.value = clampMapContentPercent(event.clientX)
  else tileInfoPercent.value = clampMapContentPercent(event.clientX)
}

function stopMapResize(event: PointerEvent): void {
  if (mapResizePointerId !== null && event.pointerId !== mapResizePointerId) return
  mapResizePointerId = null
  window.removeEventListener('pointermove', onMapResizeMove)
  window.removeEventListener('pointerup', stopMapResize)
  window.removeEventListener('pointercancel', stopMapResize)
}

watch(
  mapArea,
  (element, previous) => {
    if (previous) mapAreaObserver?.unobserve(previous)
    if (!element) return
    if (!mapAreaObserver && typeof ResizeObserver !== 'undefined') {
      mapAreaObserver = new ResizeObserver(syncMapArea)
    }
    mapAreaObserver?.observe(element)
    syncMapArea()
  },
  { flush: 'post' },
)

watch(
  () => props.scripts,
  (scripts) => {
    walk.value = scripts.walk
    interact.value = scripts.interact
  },
)

watch(
  () => props.startup,
  (value) => {
    startupDraft.value = value
  },
)

watch(
  () => props.globalCode,
  (value) => {
    globalDraft.value = value
  },
)

watch(
  () => props.userCode,
  (value) => {
    userDraft.value = value
  },
)

watch(
  () => props.tileInfo,
  (info) => {
    ground.value = info?.groundId ?? ''
    decor.value = info?.decorId ?? ''
  },
)

/** Le picker liste les assets du jeu réellement chargés. */
type PaintToolId =
  | 'pipette'
  | 'info'
  | 'clone'
  | 'ground'
  | 'surface'
  | 'decor'
  | 'wall'
  | 'roof'
  | 'npc'
  | 'elevation'
  | 'variables'
  | 'house'
  | 'erase'

/** Outils de peinture : une icône (tracés SVG 24×24) et un libellé. */
const PAINT_TOOLS: Array<{ id: PaintToolId; label: string; title: string; paths: string[] }> = [
  {
    id: 'pipette',
    label: 'Tile',
    title: 'Sample the tile under the cursor for the active paint layer',
    paths: [
      'M2 22l1-1h3l9-9',
      'M3 21v-3l9-9',
      'M15 6l3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4z',
    ],
  },
  {
    id: 'info',
    label: 'Info',
    title: 'Inspect the tile: layers, NPCs and scripts',
    paths: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M12 11v6', 'M12 7v.5'],
  },
  {
    id: 'ground',
    label: 'Ground',
    title: 'Opaque floors (grass, parquet, stone…)',
    paths: ['M4 5h16v14H4z', 'M9 12v4M13 11v5M17 12v4'],
  },
  {
    id: 'surface',
    label: 'Surface',
    title: 'Autotile surfaces (grass, dirt, water, paving…)',
    paths: ['M4 20c6-3 3-9 8-12', 'M9 21c6-3 3-9 8-12'],
  },
  {
    id: 'wall',
    label: 'Walls',
    title: 'Walls: joints are chosen automatically',
    paths: ['M3 6h18v12H3z', 'M3 10h18M3 14h18', 'M9 6v4M15 6v4', 'M6 10v4M12 10v4M18 10v4', 'M9 14v4M15 14v4'],
  },
  {
    id: 'roof',
    label: 'Roof',
    title: 'Roofs: edges are chosen automatically',
    paths: ['M3 11l9-7 9 7', 'M6 11v7h12v-7'],
  },
  {
    id: 'decor',
    label: 'Decoration',
    title: 'Decorations by tag: indoor, outdoor and other',
    paths: ['M12 3l5 6h-3l4 6H6l4-6H7z', 'M12 15v6'],
  },
  {
    id: 'npc',
    label: 'Actors',
    title: 'Place or remove actors on the map',
    paths: ['M12 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z', 'M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7'],
  },
  {
    id: 'variables',
    label: 'Variables',
    title: 'Variables attached to each painted cell',
    paths: ['M7 4H4v16h3', 'M17 4h3v16h-3', 'M10 8h4v8h-4z'],
  },
  {
    id: 'house',
    label: 'House',
    title: 'House: paint a floor shape, walls are generated around it',
    paths: ['M4 20V9l8-5 8 5v11', 'M9 20v-6h6v6', 'M4 9h16'],
  },
  {
    id: 'clone',
    label: 'Clone',
    title: 'Clone a tile by painting several layers at once',
    paths: ['M4 20l7-7 4 4-7 7H4v-4z', 'M14 6l4-4 4 4-4 4z', 'M4 4h7v7H4z'],
  },
  {
    id: 'erase',
    label: 'Eraser',
    title: 'Eraser: clears the selected layers on the current floor',
    paths: ['M7 19l-4-4 8-8 4 4-8 8z', 'M11 7l4 4'],
  },
]

function paintToolPaths(id: PaintToolId): string[] {
  return PAINT_TOOLS.find((tool) => tool.id === id)?.paths ?? []
}
const MAP_TOOL_CHOICES: Array<{
  id: string
  label: string
  title: string
  paths: string[]
  layer: MapPaintLayer | null
  tool: PaintToolId
  wallSide?: 'ext' | 'int'
  dropdown: boolean
}> = [
  {
    id: 'info',
    label: 'Info',
    title: 'Inspect the tile: layers, NPCs and scripts',
    paths: paintToolPaths('info'),
    layer: null,
    tool: 'info',
    dropdown: false,
  },
  {
    id: 'ground',
    label: 'Floor',
    title: 'Opaque floors and ground tiles',
    paths: paintToolPaths('ground'),
    layer: 'ground',
    tool: 'ground',
    dropdown: true,
  },
  {
    id: 'surface',
    label: 'Surface',
    title: 'Autotile surfaces: grass, dirt, water, paving',
    paths: paintToolPaths('surface'),
    layer: 'surface',
    tool: 'surface',
    dropdown: true,
  },
  {
    id: 'npc',
    label: 'Actor',
    title: 'Place or remove actors on the map',
    paths: paintToolPaths('npc'),
    layer: 'npc',
    tool: 'npc',
    dropdown: true,
  },
  {
    id: 'decor',
    label: 'Decor',
    title: 'Decorations: indoor, outdoor and wall decoration',
    paths: paintToolPaths('decor'),
    layer: 'decor',
    tool: 'decor',
    dropdown: true,
  },
  {
    id: 'wallInt',
    label: 'Backwall',
    title: 'Back walls, drawn on the north edge',
    paths: paintToolPaths('wall'),
    layer: 'wallInt',
    tool: 'wall',
    wallSide: 'int',
    dropdown: true,
  },
  {
    id: 'wallExt',
    label: 'Frontwall',
    title: 'Front walls, drawn on the south edge',
    paths: paintToolPaths('wall'),
    layer: 'wallExt',
    tool: 'wall',
    wallSide: 'ext',
    dropdown: true,
  },
  {
    id: 'roof',
    label: 'Roof',
    title: 'Roofs: edges are chosen automatically',
    paths: paintToolPaths('roof'),
    layer: 'roof',
    tool: 'roof',
    dropdown: true,
  },
]
const selectedMapLayer = ref<MapPaintLayer>('ground')
const mapZoom = ref(1)
const MAP_ZOOM_LEVELS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]
const activeMapToolId = computed(() => {
  const active = MAP_TOOL_CHOICES.find(
    (choice) =>
      props.paintTool === choice.tool &&
      (!choice.wallSide || props.paintWallSide === choice.wallSide),
  )
  return active?.id ?? null
})
const MULTI_TOOL_CHOICES = MAP_TOOL_CHOICES.filter((choice) => choice.dropdown).reverse()
const multiToolChoice = computed(
  () =>
    MAP_TOOL_CHOICES.find((choice) => choice.id === selectedMapLayer.value) ??
    MAP_TOOL_CHOICES.find((choice) => choice.id === 'ground')!,
)
const multiToolActive = computed(
  () =>
    activeMapToolId.value === multiToolChoice.value.id ||
    props.paintTool === 'pipette',
)
const multiToolTile = computed(
  () => {
    if (selectedMapLayer.value === 'npc') return null
    const selected =
      props.paintTiles.find((tile) => tile.id === props.paintTileId) ??
      props.loadedTiles.find((tile) => tile.id === props.paintTileId)
    if (selected) return selected
    if (props.paintTiles.length) return props.paintTiles[0] ?? null
    return (
      props.loadedTiles.find(
        (tile) => tile.kind === 'ground' && tile.layer !== 'surface',
      ) ?? null
    )
  },
)
const multiToolPortrait = computed(() => {
  const selected = props.cloneLayers.npc.npcId
  if (selected && npcPortraits[selected]) return npcPortraits[selected]
  const first = gameNpcs.value.find((npc) => Boolean(npcPortraits[npc.id]))
  return first ? npcPortraits[first.id] ?? '' : ''
})
const ghostNpcActor = computed(() => {
  if (props.paintTool !== 'npc' || !props.cloneLayers.npc.npcId) return null
  return npcSprites[props.cloneLayers.npc.npcId] ?? null
})
watch(
  () => [props.cloneLayers.npc.npcId, gameNpcs.value.length] as const,
  ([id]) => {
    if (id) void ensureNpcSprite(id)
  },
)
const activeFloorLabel = computed(
  () => floors.find((floor) => floor.value === props.paintFloor)?.label ?? String(props.paintFloor),
)

watch(
  () => [props.paintTool, props.paintWallSide] as const,
  ([tool, side]) => {
    if (tool === 'ground' || tool === 'surface' || tool === 'decor' || tool === 'roof' || tool === 'npc') {
      selectedMapLayer.value = tool
    } else if (tool === 'wall') {
      selectedMapLayer.value = side === 'int' ? 'wallInt' : 'wallExt'
    }
  },
  { immediate: true },
)

function toggleStoreyMenu(): void {
  const next = !storeyMenuOpen.value
  mapLayerToolMenuOpen.value = false
  previewLayersMenuOpen.value = false
  multiToolMenuOpen.value = false
  shapeMenuOpen.value = false
  mapZoomMenuOpen.value = false
  storeyMenuOpen.value = next
}

function clickMultiTool(): void {
  storeyMenuOpen.value = false
  previewLayersMenuOpen.value = false
  mapLayerToolMenuOpen.value = false
  shapeMenuOpen.value = false
  mapZoomMenuOpen.value = false
  if (!multiToolActive.value) {
    multiToolMenuOpen.value = false
    const choice = multiToolChoice.value
    if (choice.wallSide) emit('paintWallSide', choice.wallSide)
    emit('paintTool', choice.tool)
    return
  }
  const next = !multiToolMenuOpen.value
  multiToolMenuOpen.value = next
  if (!next) return
  tileSearch.value = ''
  void nextTick(() => tileSearchInput.value?.focus())
}

function activatePaintTool(tool: PaintToolId): void {
  storeyMenuOpen.value = false
  previewLayersMenuOpen.value = false
  multiToolMenuOpen.value = false
  mapLayerToolMenuOpen.value = false
  shapeMenuOpen.value = false
  mapZoomMenuOpen.value = false
  emit('paintTool', tool)
}

function chooseMultiTool(tool: (typeof MAP_TOOL_CHOICES)[number]): void {
  storeyMenuOpen.value = false
  previewLayersMenuOpen.value = false
  mapLayerToolMenuOpen.value = false
  shapeMenuOpen.value = false
  mapZoomMenuOpen.value = false
  tileSearch.value = ''
  if (tool.wallSide) emit('paintWallSide', tool.wallSide)
  emit('paintTool', tool.tool)
}

function togglePreviewLayersMenu(): void {
  const next = !previewLayersMenuOpen.value
  storeyMenuOpen.value = false
  mapLayerToolMenuOpen.value = false
  multiToolMenuOpen.value = false
  shapeMenuOpen.value = false
  mapZoomMenuOpen.value = false
  previewLayersMenuOpen.value = next
}

function togglePreviewLayer(layer: MapVisibleLayer, visible: boolean): void {
  emit('previewLayerToggle', layer, visible)
}

function toggleShapeMenu(): void {
  const next = !shapeMenuOpen.value
  storeyMenuOpen.value = false
  mapLayerToolMenuOpen.value = false
  previewLayersMenuOpen.value = false
  multiToolMenuOpen.value = false
  mapZoomMenuOpen.value = false
  shapeMenuOpen.value = next
}

function toggleMapZoomMenu(): void {
  const next = !mapZoomMenuOpen.value
  storeyMenuOpen.value = false
  mapLayerToolMenuOpen.value = false
  previewLayersMenuOpen.value = false
  multiToolMenuOpen.value = false
  shapeMenuOpen.value = false
  mapZoomMenuOpen.value = next
}

function chooseMapZoom(level: number): void {
  mapZoom.value = level
  mapZoomMenuOpen.value = false
}

function chooseShape(shape: { id: PaintShape }): void {
  emit('paintShape', shape.id)
  shapeMenuOpen.value = false
}

function chooseMapFloor(floor: number): void {
  emit('paintFloor', floor)
  storeyMenuOpen.value = false
}

function chooseToolMenuTile(tile: { id: string; variants: number; role?: string }): void {
  choosePaintTile(tile)
  if (autoVariant(tile) || tile.variants <= 1) multiToolMenuOpen.value = false
}

function chooseToolMenuVariant(variant: number): void {
  emit('paintVariant', variant)
  multiToolMenuOpen.value = false
}

function chooseToolMenuPipette(): void {
  mapLayerToolMenuOpen.value = false
  choosePaintTool('pipette')
}

function chooseToolMenuNpc(npc: { id: string }): void {
  mapLayerToolMenuOpen.value = false
  emit('paintCloneNpc', npc.id)
  emit('paintTool', 'npc')
}

function chooseNoToolTile(): void {
  mapLayerToolMenuOpen.value = false
  emit('paintTile', '')
}

/** Tri alphabétique (français, accents ignorés) des palettes. */
const byName = new Intl.Collator('fr', { sensitivity: 'base' }).compare

/** Palette de peinture en sections : l'outil Decor est regroupé par tags. */
const paintGroups = computed(() => {
  const tiles = props.paintTiles
  if (props.paintTool === 'decor') {
    const tags = imageTagOptions.value
    const groups = tags.map((tag) => ({
      key: tag,
      label: tagLabel(tag),
      tiles: tiles.filter((tile) => (tile.tags ?? []).includes(tag)),
    }))
    groups.push({
      key: 'other',
      label: 'Other',
      tiles: tiles.filter(
        (tile) => !tags.some((tag) => (tile.tags ?? []).includes(tag)),
      ),
    })
    return groups
      .filter((group) => group.tiles.length)
  }
  return [{ key: 'all', label: '', tiles }]
})

const filteredPaintGroups = computed(() => {
  if (selectedMapLayer.value === 'npc') return []
  const query = tileSearch.value.trim().toLowerCase()
  if (!query) return paintGroups.value
  return paintGroups.value
    .map((group) => ({
      ...group,
      tiles: group.tiles.filter((tile) =>
        tile.name.toLowerCase().includes(query) ||
        tile.imageName.toLowerCase().includes(query)),
    }))
    .filter((group) => group.tiles.length > 0)
})

const filteredNpcs = computed(() => {
  const query = tileSearch.value.trim().toLowerCase()
  const npcs = [...gameNpcs.value].sort((a, b) => byName(a.name, b.name))
  if (!query) return npcs
  return npcs.filter((npc) => npc.name.toLowerCase().includes(query))
})

const hasFilteredChoices = computed(
  () =>
    filteredPaintGroups.value.length > 0 ||
    (selectedMapLayer.value === 'npc' && filteredNpcs.value.length > 0),
)

const LIBRARY_TYPE_ORDER = [
  'Images',
  'Music & Sounds',
  'Other',
]
const LIBRARY_CATEGORY_ROOT: Record<LibraryCategory, string> = {
  libraries: 'Libraries',
  images: 'Images',
  charsets: 'Characters',
  audio: 'Music & Sounds',
  other: 'Other',
}

const LIBRARY_IMAGE_TYPE_ORDER = [
  'Ground',
  'Surface',
  'Decor',
  'House',
  'Character',
  'Other',
]
const LIBRARY_CHARACTER_TYPE_ORDER = [
  'Skin',
  'Costume',
  'Eyes',
  'Hair',
  'Hair under hat',
  'Strands',
  'Hat',
  'Glasses',
  'Cape',
  'Makeup',
  'Beard',
  'Ears',
  'Tail',
  'Item',
  'Shadow',
]
const LIBRARY_TYPE_ORDER_BY_PATH: Record<string, string[]> = {
  Images: LIBRARY_IMAGE_TYPE_ORDER,
  'Images/Character': LIBRARY_CHARACTER_TYPE_ORDER,
  'Images/Decor': [
    'All',
    'Horizontal',
    'Vertical',
    'Fence',
    'Heap',
  ],
  'Images/House': ['Wall tile', 'Roof tile', 'Door tile', 'Window tile', 'Other'],
  'Music & Sounds': ['Music', 'Sound Effects'],
  'Music & Sounds/Music': ['Music MP3'],
  'Music & Sounds/Sound Effects': ['MP3', 'VST'],
  Other: ['Visual effects'],
  'Other/Visual effects': ['Visual effect', 'Image filter'],
}

function compareLibraryTypeOption(
  left: string,
  right: string,
  depth: number,
  prefix: string[],
): number {
  if (left === 'All' || right === 'All') {
    if (left === right) return 0
    return left === 'All' ? -1 : 1
  }
  if (left === 'Other' || right === 'Other') {
    if (left === right) return 0
    return left === 'Other' ? 1 : -1
  }
  const order =
    depth === 0
      ? LIBRARY_TYPE_ORDER
      : LIBRARY_TYPE_ORDER_BY_PATH[prefix.join('/')] ?? null
  if (!order) return left.localeCompare(right, 'fr')
  const leftIndex = order.indexOf(left)
  const rightIndex = order.indexOf(right)
  return (
    (leftIndex === -1 ? order.length : leftIndex) -
    (rightIndex === -1 ? order.length : rightIndex)
  )
}

function compareLibraryTypePaths(left: string[], right: string[]): number {
  const length = Math.max(left.length, right.length)
  let prefix: string[] = []
  for (let depth = 0; depth < length; depth++) {
    const leftSegment = left[depth] ?? ''
    const rightSegment = right[depth] ?? ''
    const difference = compareLibraryTypeOption(leftSegment, rightSegment, depth, prefix)
    if (difference) return difference
    if (leftSegment) prefix = [...prefix, leftSegment]
  }
  return 0
}
const charSets = ref<CharSet[]>([])
const charSetsLoading = ref(false)
const charSetsLoaded = ref(false)
const charSetsError = ref('')
const imageLibraryAssets = computed<LibraryAsset[]>(() =>
  props.loadedTiles.map((tile) => {
    const typePaths = imageTypePaths(tile)
    return {
      kind: 'image',
      key: `image:${tile.id}`,
      name: tile.name,
      search: [
        tile.name,
        tile.id,
        'image',
        ...typePaths.flat(),
        tile.kind,
        tile.solid ? 'blocking' : 'horizontal',
        tile.layer ?? '',
        tile.role ?? '',
        ...(tile.tags ?? []),
        ...(tile.usages ?? []).flatMap((usage) => [
          usage.name,
          usage.category ?? '',
          ...(usage.tags ?? []),
        ]),
      ].join(' '),
      typePaths,
      tile,
    }
  }),
)
const characterLibraryAssets = computed<LibraryAsset[]>(() => {
  const assets: LibraryAsset[] = []
  for (const set of charSets.value) {
    const geometry = set.geometry
    if (!geometry) continue
    const setLabel = SET_LABELS[set.id] ?? set.id
    for (const layer of set.layers) {
      const layerName = layerLabel(layer.folder)
      for (const file of layer.files) {
        if (file === 'none.png') continue
        const name = displayName(file)
        const typePaths = [['Images', 'Character', layerName]]
        assets.push({
          kind: 'character',
          key: `character:${set.id}/${layer.folder}/${file}`,
          name,
          search: [
            name,
            file,
            'character',
            'charset',
            ...typePaths.flat(),
            set.id,
            setLabel,
            layer.folder,
            layerName,
          ].join(' '),
          typePaths,
          set,
          geometry,
          layer,
          file,
          colors: set.colors?.[layer.folder]?.[file],
        })
      }
    }
  }
  return assets
})
const effectLibraryAssets = computed<LibraryAsset[]>(() =>
  props.effectAssets.map((effect) => {
    const typePaths = effectTypePaths(effect)
    return {
      kind: 'effect',
      key: `effect:${effect.id}`,
      name: effect.name,
      search: [
        effect.name,
        effect.id,
        'effect',
        ...typePaths.flat(),
        effect.kind,
        effect.builtin ? 'builtin' : '',
        effect.sound ?? '',
      ].join(' '),
      typePaths,
      effect,
    }
  }),
)
const audioLibraryAssets = computed<LibraryAsset[]>(() =>
  props.audioAssets.map((asset) => {
    const typePaths = [audioTypePath(asset)]
    return {
      kind: 'audio',
      key: `audio:${asset.kind}:${asset.id}`,
      name: asset.name,
      search: [
        asset.name,
        asset.id,
        'audio',
        ...typePaths.flat(),
        asset.kind,
        audioSourceLabel(asset),
        asset.license,
      ].join(' '),
      typePaths,
      asset,
    }
  }),
)
const libraryAssets = computed<LibraryAsset[]>(() => {
  if (libraryCategory.value === 'charsets' && selectedCharsetId.value) {
    return characterLibraryAssets.value
      .filter(
        (asset): asset is Extract<LibraryAsset, { kind: 'character' }> =>
          asset.kind === 'character' && asset.set.id === selectedCharsetId.value,
      )
      .sort((left, right) => left.name.localeCompare(right.name, 'fr'))
  }
  return [
    ...imageLibraryAssets.value,
    ...characterLibraryAssets.value,
    ...effectLibraryAssets.value,
    ...audioLibraryAssets.value,
  ].sort((left, right) => {
    const type = compareLibraryTypePaths(
      left.typePaths[0] ?? [],
      right.typePaths[0] ?? [],
    )
    return type || left.name.localeCompare(right.name, 'fr')
  })
})
const isCharacterSetsSubtype = computed(
  () =>
    libraryTypePath.value[0] === 'Images' &&
    libraryTypePath.value[1] === 'Character',
)
const characterSetOptions = computed(() =>
  charSets.value
    .map((set) => ({
      id: set.id,
      label: set.name || SET_LABELS[set.id] || set.id,
    }))
    .sort((left, right) => left.label.localeCompare(right.label, 'fr')),
)
function selectCharacterSet(id: string): void {
  selectedCharsetId.value = id
  if (!isCharacterSetsSubtype.value) return
  const previousPart = libraryTypePath.value[2]
  const parts = id ? charsetPartNames(id) : []
  const part =
    previousPart && parts.includes(previousPart)
      ? previousPart
      : firstCharsetPart(id)
  libraryTypePath.value = part
    ? ['Images', 'Character', part]
    : ['Images', 'Character']
}
function isCharacterPartLevel(prefix: string[], depth: number): boolean {
  return depth === 2 && prefix[0] === 'Images' && prefix[1] === 'Character'
}
function typeChildren(prefix: string[], depth: number): string[] {
  const children = new Set<string>()
  // Les types connus existent même sans aucun asset : on doit pouvoir créer
  // le premier asset d'un type.
  const staticOptions =
    depth === 0
      ? LIBRARY_TYPE_ORDER
      : LIBRARY_TYPE_ORDER_BY_PATH[prefix.join('/')] ?? []
  for (const label of staticOptions) children.add(label)
  for (const asset of libraryAssets.value) {
    if (
      prefix[0] === 'Images' &&
      prefix[1] === 'Character' &&
      depth >= 2 &&
      selectedCharsetId.value &&
      asset.kind === 'character' &&
      asset.set.id !== selectedCharsetId.value
    ) {
      continue
    }
    for (const typePath of asset.typePaths) {
      if (!prefix.every((part, index) => typePath[index] === part)) continue
      const segment = typePath[depth]
      if (segment) children.add(segment)
    }
  }
  if (depth >= 2 && children.size > 0 && !isCharacterPartLevel(prefix, depth)) {
    children.add('All')
  }
  return [...children].sort((left, right) =>
    compareLibraryTypeOption(left, right, depth, prefix),
  )
}
const libraryTypeLevels = computed(() => {
  const levels: Array<{
    depth: number
    label: string
    options: Array<{ id: string; label: string }>
  }> = []
  let prefix: string[] = []
  for (let depth = 0; ; depth++) {
    const options = typeChildren(prefix, depth)
    if (!options.length) break
    levels.push({
      depth,
      label:
        depth === 0
          ? 'Type'
          : depth === 1
            ? 'Subtype'
            : depth === 2 &&
                prefix[0] === 'Images' &&
                prefix[1] === 'Character'
              ? 'Part'
              : `${prefix[prefix.length - 1] ?? ''} part:`,
      options: options.map((label) => ({ id: label, label })),
    })
    const selected = libraryTypePath.value[depth]
    if (!selected || !options.includes(selected)) break
    prefix = [...prefix, selected]
  }
  return levels.filter((level) => level.depth > 0)
})
const librarySubtypeLevel = computed(() =>
  libraryTypeLevels.value.find((level) => level.depth === 1) ?? null,
)
const libraryDetailLevels = computed(() =>
  libraryTypeLevels.value.filter((level) => level.depth > 1),
)
function charsetPartNames(setId: string): string[] {
  const set = charSets.value.find((entry) => entry.id === setId)
  if (!set) return []
  const present = new Set(
    set.layers.filter((layer) => layer.files.length).map((layer) => layerLabel(layer.folder)),
  )
  return LIBRARY_CHARACTER_TYPE_ORDER.filter((label) => present.has(label))
}
function firstCharsetPart(setId: string): string {
  return charsetPartNames(setId)[0] ?? ''
}
const charsetPartLevel = computed(() => {
  if (!selectedCharsetId.value) return null
  const options = charsetPartNames(selectedCharsetId.value)
  return options.length
    ? { options: options.map((label) => ({ id: label, label })) }
    : null
})
function selectCharsetPart(part: string): void {
  libraryTypePath.value = part ? ['Images', 'Character', part] : ['Images', 'Character']
}
function selectLibraryType(depth: number, value: string): void {
  const current = libraryTypePath.value[depth]
  if (current === value) {
    if (depth < 2 || value === 'All') return
    const prefix = libraryTypePath.value.slice(0, depth)
    if (isCharacterPartLevel(prefix, depth)) return
    libraryTypePath.value = [...prefix, 'All']
    return
  }
  if (depth === 1 && libraryTypePath.value[0] === 'Images') {
    if (value === 'Character') {
      const firstSet = characterSetOptions.value[0]?.id ?? ''
      selectedCharsetId.value = firstSet
      const firstPart = firstSet ? firstCharsetPart(firstSet) : ''
      libraryTypePath.value = firstPart
        ? ['Images', 'Character', firstPart]
        : ['Images', 'Character']
      return
    }
    selectedCharsetId.value = ''
  }
  const next = [...libraryTypePath.value.slice(0, depth), value]
  for (let nextDepth = depth + 1; ; nextDepth++) {
    const options = typeChildren(next, nextDepth)
    if (!options.length) break
    next.push(options[0]!)
  }
  libraryTypePath.value = next
}
function toggleLibraryTag(tag: string): void {
  libraryTagFilter.value = libraryTagFilter.value === tag ? '' : tag
}
function selectLibraryCategory(category: LibraryCategory): void {
  libraryCategory.value = category
  closeCharacterLayerEditor()
  if (category === 'libraries' || category === 'charsets') {
    libraryTypePath.value = []
    return
  }
  const root = LIBRARY_CATEGORY_ROOT[category]
  if (libraryTypePath.value[0] === root) return
  libraryTypePath.value = []
  selectLibraryType(0, root)
}

function isLibraryTabId(id: string | null): id is 'library-images' | 'library-audio' | 'library-effects' {
  return id === 'library-images' || id === 'library-audio' || id === 'library-effects'
}

function libraryCategoryForTab(id: string | null): LibraryCategory | null {
  if (id === 'library-images') return 'images'
  if (id === 'library-audio') return 'audio'
  if (id === 'library-effects') return 'other'
  return null
}

function syncLibraryTabView(id: string | null): void {
  const category = libraryCategoryForTab(id)
  if (!category) return
  const root = LIBRARY_CATEGORY_ROOT[category]
  if (libraryCategory.value === category && libraryTypePath.value[0] === root) return
  selectLibraryCategory(category)
}

const activeLibraryTabId = computed<string | null>(() => {
  const focused = scriptSlots[focusedScriptSlotIndex.value]?.activeId ?? null
  if (isLibraryTabId(focused)) return focused
  if (isLibraryTabId(activeScriptTabId.value)) return activeScriptTabId.value
  for (const slot of scriptSlots) {
    if (isLibraryTabId(slot.activeId)) return slot.activeId
  }
  const floating = [...floatingScriptTabs]
    .sort((left, right) => right.z - left.z)
    .find((entry) => isLibraryTabId(entry.tabId))
  return floating?.tabId ?? null
})
function createLibraryQueryFilters(namespace: string) {
  return useQueryFilters(namespace, {
    q: '',
    path: [] as string[],
    tag: '',
    charset: '',
  })
}
const imageLibraryFilters = createLibraryQueryFilters('images')
const musicLibraryFilters = createLibraryQueryFilters('music')
const effectLibraryFilters = createLibraryQueryFilters('effects')
const activeLibraryFilters = computed(() => {
  if (activeLibraryTabId.value === 'library-audio') return musicLibraryFilters
  if (activeLibraryTabId.value === 'library-effects') return effectLibraryFilters
  return imageLibraryFilters
})
const librarySearch = computed({
  get: () => activeLibraryFilters.value.q.value,
  set: (value: string) => {
    activeLibraryFilters.value.q.value = value
  },
})
const libraryTagFilter = computed({
  get: () => activeLibraryFilters.value.tag.value,
  set: (value: string) => {
    activeLibraryFilters.value.tag.value = value
  },
})
const libraryTypePath = computed({
  get: () => activeLibraryFilters.value.path.value,
  set: (value: string[]) => {
    activeLibraryFilters.value.path.value = value
  },
})
const selectedCharsetId = computed({
  get: () => activeLibraryFilters.value.charset.value,
  set: (value: string) => {
    activeLibraryFilters.value.charset.value = value
  },
})
watch(
  activeLibraryTabId,
  (activeId) => {
    if (activeId) syncLibraryTabView(activeId)
  },
  { immediate: true },
)
watch(
  [charSets, isCharacterSetsSubtype],
  ([sets, active]) => {
    if (!active || selectedCharsetId.value || !sets.length) return
    const firstSet = characterSetOptions.value[0]?.id
    if (firstSet) selectCharacterSet(firstSet)
  },
  { immediate: true },
)
function openCharset(id: string): void {
  selectedCharsetId.value = id
  librarySearch.value = ''
  const first = firstCharsetPart(id)
  libraryTypePath.value = first
    ? ['Images', 'Character', first]
    : ['Images', 'Character']
}
function libraryTypeLabel(asset: LibraryAsset): string {
  return asset.typePaths.map((path) => path.join(' / ')).join(' · ')
}
function charEditRequestFor(set: CharSet, layer: CharLayer, file: string): CharEditRequest {
  const clips = set.clips?.variants ?? {}
  const availableVariantNames = Object.entries(clips)
    .sort((left, right) => left[1].row - right[1].row)
    .map(([name]) => name)
  return {
    setId: set.id,
    folder: layer.folder,
    file,
    label: layerLabel(layer.folder),
    backed: layer.backed,
    variants: layer.variants,
    cellWidth: set.geometry?.from[0] ?? 32,
    cellHeight: set.geometry?.from[1] ?? 32,
    variantNames: availableVariantNames.slice(0, layer.variants),
    availableVariantNames,
  }
}
async function openCharacterLayerRoute(route: {
  setId: string
  folder: string
  file: string
}): Promise<void> {
  await loadCharacterLibrary()
  const set = charSets.value.find((entry) => entry.id === route.setId)
  const layer = set?.layers.find((entry) => entry.folder === route.folder)
  if (!set || !layer) {
    openLeftScreen('library-images')
    return
  }
  const wanted = route.file.replace(/\.(png|json)$/i, '')
  const file =
    layer.files.find((entry) => entry === route.file) ??
    layer.files.find((entry) => entry.replace(/\.(png|json)$/i, '') === wanted)
  if (!file) {
    openLeftScreen('library-images')
    return
  }
  openCharacterLayerEditor(charEditRequestFor(set, layer, file))
}
function charLayerFileUrl(request: CharEditRequest, version = 0): string {
  const set = encodeURIComponent(request.setId)
  const folder = encodeURIComponent(request.folder)
  const file = encodeURIComponent(request.file)
  const game = encodeURIComponent(props.gameId)
  return `/api/chars/${set}/${folder}/${file}?game=${game}&v=${version}`
}
const characterLayerEditorProps = computed(() => {
  const request = charsetLayerTarget.value
  if (!request) return null
  const skin = request.folder === '00Skin'
  const meta = charsetLayerMeta.value
  return {
    embedded: true,
    open: true,
    title: `${request.label} - ${displayName(request.file)}`,
    gameId: props.gameId,
    assetId: '',
    initialPng: charLayerFileUrl(request, charsetLayerRevision.value),
    initialName: displayName(request.file),
    cellWidth: request.cellWidth,
    cellHeight: request.cellHeight,
    anim: 3,
    variants: request.variants,
    initialVariantNames: request.variantNames,
    availableVariantNames: request.availableVariantNames,
    previewAppearance: request.appearance,
    previewGameId: props.gameId,
    previewSetId: request.setId,
    previewFolder: request.folder,
    editableVariants: true,
    showCollision: false,
    showName: false,
    showMapPlacement: skin,
    initialCollision: skin ? ((meta?.exclusionZone ?? false) as Collision) : null,
    initialTileCenter: skin ? (meta?.tileCenter ?? null) : null,
    variantHint: request.backed ? 'V1-4 back · V5-8 front' : '',
    allowSaveAs: false,
  }
})

async function openCharacterLayerEditor(request: CharEditRequest): Promise<void> {
  let meta: CharSkinMeta | null = null
  if (request.folder === '00Skin') {
    try {
      meta = await props.gameData?.loadCharSkinMetaData(
        request.setId,
        request.folder,
        request.file,
      ) ?? null
    } catch {
      meta = null
    }
  }
  charsetLayerMeta.value = meta
  charsetLayerTarget.value = request
  charsetLayerRevision.value += 1
}
function closeCharacterLayerEditor(): void {
  charsetLayerTarget.value = null
  charsetLayerMeta.value = null
  charsetLayerRevision.value += 1
}
async function saveCharsetLayer(
  payload: BitmapSavePayload,
  _forceNew: boolean,
): Promise<boolean> {
  const target = charsetLayerTarget.value
  if (!target || !props.saveCharLayer) {
    console.error('[autosave] character layer failed: no save handler')
    return false
  }
  try {
    const saved = await props.saveCharLayer(target, payload)
    if (!saved) {
      console.error(`[autosave] character layer "${target.file}" failed`, {
        setId: target.setId,
        folder: target.folder,
      })
      return false
    }
    return true
  } catch (error) {
    console.error(`[autosave] character layer "${target.file}" failed`, error)
    return false
  }
}
function editCharacterLayer(asset: Extract<LibraryAsset, { kind: 'character' }>): void {
  openCharacterLayerEditor(charEditRequestFor(asset.set, asset.layer, asset.file))
}
function openLibraryAsset(asset: LibraryAsset): void {
  if (asset.kind === 'image') editImageAsset(asset.tile.id)
  else if (asset.kind === 'character') editCharacterLayer(asset)
  else if (asset.kind === 'effect') {
    if (asset.effect.kind === 'js') void openVisualEffectTab(asset.effect.id)
    else if (asset.effect.kind === 'filter') void openFilterTab(asset.effect.id)
  } else if (
    asset.kind === 'audio' &&
    (asset.asset.source.type === 'zzfx' ||
      asset.asset.source.type === 'zzfx-sequence' ||
      asset.asset.source.type === 'midi')
  ) {
    editSoundAsset(asset.asset)
  }
}
const filteredLibraryAssets = computed(() => {
  const search = librarySearch.value.trim().toLowerCase()
  return libraryAssets.value
    .filter(
      (asset) =>
        (!isCharacterSetsSubtype.value ||
          (asset.kind === 'character' &&
            asset.set.id === selectedCharsetId.value)) &&
        asset.typePaths.some((typePath) =>
          libraryTypePath.value.every(
            (part, index) => part === 'All' || typePath[index] === part,
          ),
        ) &&
        (!libraryTagFilter.value ||
          (asset.kind === 'image' &&
            (asset.tile.tags ?? []).includes(libraryTagFilter.value))) &&
        (!search || asset.search.toLowerCase().includes(search)),
    )
    .sort((left, right) =>
      left.name.localeCompare(right.name, 'fr', { sensitivity: 'base' }),
    )
})
const libraryEmptyMessage = computed(() =>
  isCharacterSetsSubtype.value && !selectedCharsetId.value
    ? 'Choose a character set.'
    : 'No assets.',
)
const libraryDeleteTarget = ref<LibraryAsset | null>(null)
const libraryDeleteError = ref('')

function libraryAssetSubtitle(asset: LibraryAsset): string {
  const typeLabel = libraryTypeLabel(asset)
  if (asset.kind === 'image') {
    return asset.tile.kind === 'decor'
      ? `${typeLabel} · ${asset.tile.w}×${asset.tile.h}`
      : typeLabel
  }
  if (asset.kind === 'character') {
    return `${typeLabel} · ${SET_LABELS[asset.set.id] ?? asset.set.id} · ${layerLabel(asset.layer.folder)}`
  }
  if (asset.kind === 'effect') {
    return `${typeLabel} · ${asset.effect.kind === 'image' ? 'animated image' : 'visual effect'} · ${asset.effect.duration} s`
  }
  return `${typeLabel} · ${asset.asset.kind === 'music' ? 'music' : 'sound'} · ${audioSourceLabel(asset.asset)}`
}

function libraryAssetIconTint(asset: LibraryAsset): ImageColors | undefined {
  if (asset.kind === 'image') return asset.tile.colors
  if (asset.kind === 'character') return asset.colors
  return undefined
}

function isLibraryAssetDeletable(asset: LibraryAsset): boolean {
  if (asset.kind === 'image') return Boolean(props.deleteImageAsset)
  if (asset.kind === 'audio') {
    return Boolean(props.deleteAudioAsset) &&
      (asset.asset.source.type === 'zzfx' || asset.asset.source.type === 'zzfx-sequence')
  }
  if (asset.kind === 'effect') return Boolean(props.deleteFilterEffect)
  return false
}

function askLibraryAssetDelete(asset: LibraryAsset): void {
  if (!isLibraryAssetDeletable(asset)) return
  libraryDeleteError.value = ''
  libraryDeleteTarget.value = asset
}

async function confirmLibraryAssetDelete(): Promise<void> {
  const asset = libraryDeleteTarget.value
  libraryDeleteTarget.value = null
  if (!asset) return
  let deleted = false
  if (asset.kind === 'image' && props.deleteImageAsset) {
    const id = asset.tile.id
    deleted = await props.deleteImageAsset(id)
    if (deleted) void closeWorkspaceTab(imageTabId(id), { force: true })
  } else if (asset.kind === 'audio' && props.deleteAudioAsset) {
    const id = asset.asset.id
    deleted = await props.deleteAudioAsset(asset.asset.kind, id)
    if (deleted) {
      if (playingAudioId.value === id) {
        stopPreviewAudio()
        playingAudioId.value = ''
      }
      void closeWorkspaceTab(soundTabId(id), { force: true })
    }
  } else if (asset.kind === 'effect' && props.deleteFilterEffect) {
    const id = asset.effect.id
    deleted = await props.deleteFilterEffect(id)
    if (deleted) {
      if (previewingEffect.value?.id === id) stopPreviewEffect()
      if (asset.effect.kind === 'filter') {
        void closeWorkspaceTab(filterTabId(id), { force: true })
      } else if (asset.effect.kind === 'js') {
        void closeWorkspaceTab(visualEffectTabId(id), { force: true })
      }
    }
  }
  if (!deleted) {
    libraryDeleteError.value = 'Unable to delete this asset.'
  }
}
function imageCreateAction(
  label: string,
  description: string,
  image: NewImagePreset,
): LibraryCreateAction {
  return { type: 'image', label, description, image }
}

const libraryCreateAction = computed<LibraryCreateAction | null>(() => {
  const path = libraryTypePath.value
  if (path[0] === 'Images') {
    const subtype = path[1]
    const detail = path[2]
    if (subtype === 'Ground') {
      return imageCreateAction('New Ground', 'Create a new ground image', {
        kind: 'ground',
        name: 'Ground',
        forceOpaque: true,
      })
    }
    if (subtype === 'Surface') {
      return imageCreateAction('New Surface', 'Create a new surface image', {
        kind: 'ground',
        name: 'Surface',
        layer: 'surface',
        forceOpaque: false,
      })
    }
    if (subtype === 'Decor') {
      const preset: NewImagePreset = { kind: 'decor', name: 'Decoration' }
      let label = 'New Decor'
      let description = 'Create a new decoration image'
      if (detail === 'Horizontal') {
        preset.orientation = 'horizontal'
      } else if (detail === 'Vertical') {
        preset.orientation = 'vertical'
      } else if (detail === 'Fence') {
        preset.role = 'fence-deco'
        label = 'New fence'
        description = 'Create a new fence decoration'
      } else if (detail === 'Heap') {
        preset.role = 'heap-deco'
        label = 'New heap'
        description = 'Create a new heap decoration'
      }
      return imageCreateAction(label, description, preset)
    }
    if (subtype === 'Other') {
      return imageCreateAction('New image', 'Create a new image', {
        kind: 'decor',
        name: 'Other',
        layer: 'other',
      })
    }
    if (subtype === 'House') {
      const preset: NewImagePreset = { kind: 'decor', name: 'Wall', role: 'wall' }
      let label = 'New house part'
      if (detail === 'Wall tile') {
        preset.role = 'wall'
        preset.name = 'Wall'
        label = 'New Wall tile'
      } else if (detail === 'Roof tile') {
        preset.role = 'roof'
        preset.name = 'Roof'
        label = 'New Roof tile'
      } else if (detail === 'Door tile') {
        preset.role = 'door'
        preset.name = 'Door'
        label = 'New Door tile'
      } else if (detail === 'Window tile') {
        preset.role = 'window'
        preset.name = 'Window'
        label = 'New Window tile'
      } else if (detail === 'Other') {
        delete preset.role
        preset.layer = 'structure'
        label = 'New House element'
      }
      return imageCreateAction(
        label,
        detail === 'Other' ? 'Create a new house element' : 'Create a new house part',
        preset,
      )
    }
    if (subtype === 'Character') {
      if (!selectedCharsetId.value) return null
      let folder: string | undefined
      if (detail && detail !== 'All') {
        const selected = charSets.value.find((set) => set.id === selectedCharsetId.value)
        const folders = selected
          ? selected.layers.map((layer) => layer.folder)
          : charSets.value.flatMap((set) => set.layers.map((layer) => layer.folder))
        folder = folders.find((entry) => layerLabel(entry) === detail)
        if (!folder) {
          const allFolders = new Set(
            charSets.value.flatMap((set) => set.layers.map((layer) => layer.folder)),
          )
          folder = [...allFolders].find((entry) => layerLabel(entry) === detail)
        }
      }
      return {
        type: 'character',
        label: detail && detail !== 'All' ? `New ${detail}` : 'New Character',
        description: 'Create a new character layer',
        folder,
      }
    }
  }
  if (path[0] === 'Other' && path[1] === 'Visual effects' && path[2] === 'Visual effect') {
    return {
      type: 'effect',
      label: 'New visual effect',
      description: 'Create a JSON effect from a known script',
      effectKind: 'js',
    }
  }
  if (path[0] === 'Other' && path[1] === 'Visual effects' && path[2] === 'Image filter') {
    return {
      type: 'effect',
      label: 'New image filter',
      description: 'Create a global image filter preset',
      effectKind: 'filter',
    }
  }
  if (path[0] === 'Music & Sounds') {
    const subtype = path[1]
    const detail = path[2]
    if (subtype === 'Music') {
      // Music is file-only for now: there is no music sequencer/VST source yet.
      return {
        type: 'audio',
        label: detail === 'Music MP3' ? 'New MP3 music' : 'New music',
        description: 'Upload a music file',
        soundKind: 'music',
        source: 'file',
      }
    }
    if (subtype === 'Sound Effects') {
      if (detail === 'MP3') {
        return {
          type: 'audio',
          label: 'New MP3 sound',
          description: 'Upload a sound file',
          soundKind: 'sound',
          source: 'file',
        }
      }
      if (detail === 'VST') {
        return {
          type: 'audio',
          label: 'New VST sound',
          description: 'Create a sound effect with ZzFX',
          soundKind: 'sound',
          source: 'zzfx',
        }
      }
      return {
        type: 'audio',
        label: 'New sound',
        description: 'Create or upload a sound effect',
        soundKind: 'sound',
        source: null,
      }
    }
  }
  return null
})

function requestNewLibraryAsset(): void {
  const action = libraryCreateAction.value
  if (!action) return
  if (action.type === 'image') {
    const type = newImageTypeFromLibraryFilter()
    openNewImageDialog({
      type,
      locked: true,
      preset: action.image,
      decorType: type === 'decor' ? newImageDecorTypeFromLibraryFilter() : undefined,
      houseType: type === 'house' ? newImageHouseTypeFromLibraryFilter() : undefined,
    })
    return
  }
  if (action.type === 'audio') {
    audioCreateKind.value = action.soundKind
    audioCreateSource.value = action.source ?? 'zzfx'
    audioCreateSourceLocked.value = action.source !== null
    audioCreateDialogOpen.value = true
    return
  }
  if (action.type === 'effect') {
    if (action.effectKind === 'filter') requestNewFilter()
    else requestNewVisualEffect()
    return
  }
  if (action.type === 'character') {
    openNewImageDialog({
      type: 'character',
      locked: true,
      characterFolder: action.folder ?? '',
    })
  }
}

const characterCreateFolder = ref('')
const characterCreateSetId = ref('')

const characterSetsForFolder = computed(() =>
  charSets.value
    .filter(
      (set) =>
        (!selectedCharsetId.value || set.id === selectedCharsetId.value) &&
        set.layers.some((layer) => layer.folder === characterCreateFolder.value),
    )
    .map((set) => ({ id: set.id, label: set.name }))
    .sort((left, right) => left.label.localeCompare(right.label, 'fr')),
)

watch(characterCreateFolder, () => {
  if (!characterSetsForFolder.value.some((set) => set.id === characterCreateSetId.value)) {
    characterCreateSetId.value = characterSetsForFolder.value[0]?.id ?? ''
  }
})

let characterLibraryLoad: Promise<void> | null = null
async function loadCharacterLibrary(): Promise<void> {
  if (charSetsLoaded.value) return
  if (characterLibraryLoad) return characterLibraryLoad
  characterLibraryLoad = (async () => {
    charSetsLoading.value = true
    charSetsError.value = ''
    try {
      charSets.value =
        await traceBootPhase(
          'Loading character library',
          props.gameData?.loadCharSetsData() ?? Promise.resolve([]),
        )
      charSetsLoaded.value = true
    } catch (reason) {
      charSetsError.value =
        reason instanceof Error ? reason.message : 'Unable to load character sets.'
    } finally {
      charSetsLoading.value = false
      characterLibraryLoad = null
    }
  })()
  return characterLibraryLoad
}

watch(isCharacterSetsSubtype, (active) => {
  if (active) void loadCharacterLibrary()
}, { immediate: true })

async function onCharsetCreated(_id?: string): Promise<void> {
  props.gameData?.invalidateCharSetsData()
  charSetsLoaded.value = false
  charSets.value = []
  await loadCharacterLibrary()
}

async function onCharsetDeleted(id: string): Promise<void> {
  props.gameData?.invalidateCharSetsData()
  charSetsLoaded.value = false
  charSets.value = []
  if (selectedCharsetId.value === id) selectedCharsetId.value = ''
  await loadCharacterLibrary()
}

watch(
  [charSets, charSetsLoaded, pendingCharsetEdit, selectedCharsetId],
  ([sets, loaded, pending, setId]) => {
    if (!pending || !setId || (!loaded && !sets.length)) return
    const set = sets.find((entry) => entry.id === setId)
    const layer = set?.layers.find((entry) => entry.folder === pending.folder)
    if (!set || !layer) {
      pendingCharsetEdit.value = null
      return
    }
    const wanted = pending.file.replace(/\.(png|json)$/i, '')
    const file =
      layer.files.find((entry) => entry === pending.file) ??
      layer.files.find((entry) => entry.replace(/\.(png|json)$/i, '') === wanted)
    if (!file) {
      pendingCharsetEdit.value = null
      return
    }
    pendingCharsetEdit.value = null
    openCharacterLayerEditor(charEditRequestFor(set, layer, file))
  },
  { immediate: true },
)

watch(
  [selectedCharsetId, charSets, libraryCategory],
  ([setId, sets, category]) => {
    if (category !== 'charsets' || !setId || !sets.some((set) => set.id === setId)) return
    if (
      libraryTypePath.value[0] === 'Images' &&
      libraryTypePath.value[1] === 'Character' &&
      libraryTypePath.value[2] &&
      charsetPartNames(setId).includes(libraryTypePath.value[2]!)
    ) {
      return
    }
    const first = firstCharsetPart(setId)
    if (first) libraryTypePath.value = ['Images', 'Character', first]
  },
  { immediate: true },
)

const newImageDialogOpen = ref(false)
const imageDeleteDialogOpen = ref(false)
const imageError = ref('')
const newImageTypeDraft = ref<NewImageType>('decor')
const newImageTypeLocked = ref(false)
const newImageDecorTypeDraft = ref<NewImageDecorType>('other')
const newImageHouseTypeDraft = ref<NewImageHouseType>('wall')
const newImagePixelSizeDraft = ref('32x32')
const newImageOtherSizeModeDraft = ref<'fullscreen' | 'custom'>('fullscreen')
const newImageOtherWidthDraft = ref(String(VIEW_W))
const newImageOtherHeightDraft = ref(String(VIEW_H))
const newImageOrientationDraft = ref<Orientation>('vertical')
const newImageNameDraft = ref('Decoration')
const newImageTagsDraft = ref<string[]>([])
const newImageCustomDataDraft = ref<Record<string, unknown> | undefined>(undefined)
const newImageCharacterSetDraft = ref('')
const newImageCharacterPartDraft = ref('')
const newImageBusy = ref(false)
const newImageCreateError = ref('')
const newImageCharacterSetOptions = computed(() =>
  charSets.value
    .map((set) => ({
      id: set.id,
      label: set.name || SET_LABELS[set.id] || set.id,
    }))
    .sort((left, right) => left.label.localeCompare(right.label, 'fr')),
)
const newImageCharacterPartOptions = computed(() => {
  const set = charSets.value.find((entry) => entry.id === newImageCharacterSetDraft.value)
  if (!set) return []
  return set.layers
    .map((layer) => ({ id: layer.folder, label: layerLabel(layer.folder) }))
    .sort((left, right) => {
      const leftIndex = LIBRARY_CHARACTER_TYPE_ORDER.indexOf(left.label)
      const rightIndex = LIBRARY_CHARACTER_TYPE_ORDER.indexOf(right.label)
      return (
        (leftIndex === -1 ? LIBRARY_CHARACTER_TYPE_ORDER.length : leftIndex) -
          (rightIndex === -1 ? LIBRARY_CHARACTER_TYPE_ORDER.length : rightIndex) ||
        left.label.localeCompare(right.label, 'fr')
      )
    })
})
const showNewImageDecorSubtype = computed(() => newImageTypeDraft.value === 'decor')
const showNewImageHouseSubtype = computed(() => newImageTypeDraft.value === 'house')
const showNewImageCharacterFields = computed(() => newImageTypeDraft.value === 'character')
const showNewImageOtherSize = computed(() => newImageTypeDraft.value === 'other')
const showNewImageSize = computed(() => {
  if (newImageTypeDraft.value === 'decor') return newImageDecorTypeDraft.value === 'other'
  if (newImageTypeDraft.value === 'house') return newImageHouseTypeDraft.value === 'other'
  return false
})
const showNewImageOrientation = computed(
  () => showNewImageSize.value || showNewImageOtherSize.value,
)
const newImageDialogTitle = computed(() => {
  const type = newImageTypeDraft.value
  if (type === 'character') {
    const part = newImageCharacterPartDraft.value
    return part ? `New ${layerLabel(part)} layer` : 'New character layer'
  }
  if (type === 'other') return 'New image'
  if (type === 'ground') return 'New ground image'
  if (type === 'surface') return 'New surface image'
  if (type === 'decor') {
    if (newImageDecorTypeDraft.value === 'fence') return 'New fence image'
    if (newImageDecorTypeDraft.value === 'heap') return 'New heap image'
    return 'New decor image'
  }
  if (newImageHouseTypeDraft.value === 'wall') return 'New wall tile image'
  if (newImageHouseTypeDraft.value === 'roof') return 'New roof tile image'
  if (newImageHouseTypeDraft.value === 'door') return 'New door tile image'
  if (newImageHouseTypeDraft.value === 'window') return 'New window tile image'
  return 'New house part image'
})
const imageCustomVars = computed(() =>
  props.gameData?.manifest?.customVars?.image ?? defaultCustomVarsFor('image'),
)
const hasNewImageCustomFields = computed(() =>
  imageCustomVars.value.some((entry) => entry.name !== 'category' && entry.name !== 'tags'),
)
/** Tags proposés dans les filtres et la création : choix déclarés pour les images. */
const imageTagOptions = computed(() => {
  const definition = imageCustomVars.value.find((entry) => entry.name === 'tags')
  return [...(definition?.choices ?? [])].sort(byName)
})
function tagLabel(tag: string): string {
  return tag ? tag.charAt(0).toUpperCase() + tag.slice(1) : ''
}
const newImageCustomContext = computed(() => ({
  name: newImageNameDraft.value,
  kind: newImageTypeDraft.value === 'ground' || newImageTypeDraft.value === 'surface' ? 'ground' : 'decor',
  orientation: newImageOrientationDraft.value,
}))
function ensureNewImageCharacterDrafts(folder?: string): void {
  if (!newImageCharacterSetDraft.value || !charSets.value.some((set) => set.id === newImageCharacterSetDraft.value)) {
    newImageCharacterSetDraft.value =
      (selectedCharsetId.value && charSets.value.some((set) => set.id === selectedCharsetId.value)
        ? selectedCharsetId.value
        : newImageCharacterSetOptions.value[0]?.id) ?? ''
  }
  const parts = newImageCharacterPartOptions.value
  if (folder && parts.some((part) => part.id === folder)) {
    newImageCharacterPartDraft.value = folder
    return
  }
  if (!parts.some((part) => part.id === newImageCharacterPartDraft.value)) {
    newImageCharacterPartDraft.value = parts[0]?.id ?? ''
  }
}
function newImageTypeFromLibraryFilter(): NewImageType {
  const subtype = libraryTypePath.value[1]
  if (subtype === 'Ground') return 'ground'
  if (subtype === 'Surface') return 'surface'
  if (subtype === 'Decor') return 'decor'
  if (subtype === 'House') return 'house'
  if (subtype === 'Character') return 'character'
  if (subtype === 'Other') return 'other'
  return 'other'
}
function newImageDecorTypeFromLibraryFilter(): NewImageDecorType {
  const detail = libraryTypePath.value[2]
  if (detail === 'Fence') return 'fence'
  if (detail === 'Heap') return 'heap'
  return 'other'
}
function newImageHouseTypeFromLibraryFilter(): NewImageHouseType {
  const detail = libraryTypePath.value[2]
  if (detail === 'Wall tile') return 'wall'
  if (detail === 'Roof tile') return 'roof'
  if (detail === 'Door tile') return 'door'
  if (detail === 'Window tile') return 'window'
  if (detail === 'Other') return 'other'
  return 'wall'
}
function openNewImageDialog(options: {
  type?: NewImageType
  locked?: boolean
  preset?: NewImagePreset | null
  decorType?: NewImageDecorType
  houseType?: NewImageHouseType
  characterFolder?: string
} = {}): void {
  const type = options.type ?? newImageTypeFromLibraryFilter()
  const decorType =
    options.decorType ??
    (type === 'decor' ? newImageDecorTypeFromLibraryFilter() : 'other')
  const houseType =
    options.houseType ??
    (type === 'house' ? newImageHouseTypeFromLibraryFilter() : 'wall')
  const preset = options.preset ?? null
  newImageTypeDraft.value = type
  newImageTypeLocked.value = options.locked ?? false
  newImageDecorTypeDraft.value = decorType
  newImageHouseTypeDraft.value = houseType
  newImagePixelSizeDraft.value = '32x32'
  newImageOtherSizeModeDraft.value = 'fullscreen'
  newImageOtherWidthDraft.value = String(VIEW_W)
  newImageOtherHeightDraft.value = String(VIEW_H)
  newImageOrientationDraft.value = preset?.orientation ?? 'vertical'
  newImageNameDraft.value =
    preset?.name ?? newImageDefaultName(type, decorType, houseType)
  newImageTagsDraft.value = []
  newImageCustomDataDraft.value = undefined
  newImageCreateError.value = ''
  newImageBusy.value = false
  if (type === 'character') {
    newImageCharacterSetDraft.value =
      selectedCharsetId.value && charSets.value.some((set) => set.id === selectedCharsetId.value)
        ? selectedCharsetId.value
        : ''
    newImageCharacterPartDraft.value = ''
    ensureNewImageCharacterDrafts(options.characterFolder)
  }
  newImageDialogOpen.value = true
}
function toggleNewImageTag(tag: string): void {
  const index = newImageTagsDraft.value.indexOf(tag)
  if (index >= 0) newImageTagsDraft.value.splice(index, 1)
  else newImageTagsDraft.value.push(tag)
}
function uniqueNewCharacterFileName(setId: string, folder: string, requestedName: string): string {
  const set = charSets.value.find((entry) => entry.id === setId)
  const layer = set?.layers.find((entry) => entry.folder === folder)
  const taken = new Set(
    (layer?.files ?? []).map((file) => file.replace(/\.(png|json)$/i, '')),
  )
  const base =
    requestedName
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '') ||
    layerLabel(folder).toLowerCase().replace(/[^a-z0-9_-]+/g, '-') ||
    'new-layer'
  let candidate = base
  let index = 2
  while (taken.has(candidate)) {
    candidate = `${base}-${index}`
    index += 1
  }
  return `${candidate}.png`
}
function parsePositiveImageDimension(raw: string): number | null {
  const value = Number(raw)
  return Number.isInteger(value) && value > 0 ? value : null
}
function customOtherNewImageSize(): { width: number; height: number } | null {
  const width = parsePositiveImageDimension(newImageOtherWidthDraft.value)
  const height = parsePositiveImageDimension(newImageOtherHeightDraft.value)
  return width !== null && height !== null ? { width, height } : null
}
function validateNewImageSize(): string {
  if (
    newImageTypeDraft.value === 'other' &&
    newImageOtherSizeModeDraft.value === 'custom' &&
    !customOtherNewImageSize()
  ) {
    return 'Width and height must be positive whole numbers.'
  }
  return ''
}
function fixedNewImageSize(): { width: number; height: number } | null {
  const type = newImageTypeDraft.value
  if (type === 'ground' || type === 'surface') return { width: TILE, height: TILE }
  if (type === 'other' && newImageOtherSizeModeDraft.value === 'fullscreen') {
    return { width: VIEW_W, height: VIEW_H }
  }
  if (type === 'decor') {
    if (newImageDecorTypeDraft.value === 'fence') return { width: TILE, height: TILE }
    if (newImageDecorTypeDraft.value === 'heap') return { width: TILE, height: TILE * 2 }
    return null
  }
  if (type === 'house') {
    if (newImageHouseTypeDraft.value === 'wall') return { width: TILE, height: TILE * 2 }
    if (newImageHouseTypeDraft.value === 'roof') return { width: TILE, height: TILE }
    if (newImageHouseTypeDraft.value === 'door') return { width: TILE, height: TILE * 3 }
    if (newImageHouseTypeDraft.value === 'window') return { width: TILE, height: TILE * 3 }
    return null
  }
  return null
}
function selectedNewImageSize(): { width: number; height: number } {
  if (newImageTypeDraft.value === 'other') {
    return customOtherNewImageSize() ?? { width: VIEW_W, height: VIEW_H }
  }
  const [width, height] = newImagePixelSizeDraft.value.split('x').map(Number)
  return { width: width || TILE, height: height || TILE }
}
function buildNewImagePayload(): BitmapSavePayload {
  const type = newImageTypeDraft.value
  const fixedSize = fixedNewImageSize()
  const size = fixedSize ?? selectedNewImageSize()
  const isGround = type === 'ground' || type === 'surface'
  const name =
    newImageNameDraft.value.trim() ||
    newImageDefaultName(type, newImageDecorTypeDraft.value, newImageHouseTypeDraft.value)
  const orientation: Orientation =
    isGround
      ? 'horizontal'
      : type === 'decor' && newImageDecorTypeDraft.value === 'fence'
        ? 'vertical'
        : type === 'decor' && newImageDecorTypeDraft.value === 'heap'
          ? 'vertical'
          : type === 'house' && newImageHouseTypeDraft.value === 'roof'
            ? 'horizontal'
            : type === 'house' && newImageHouseTypeDraft.value === 'door'
              ? 'vertical'
              : type === 'house' && newImageHouseTypeDraft.value === 'window'
                ? 'vertical'
                : type === 'house' && newImageHouseTypeDraft.value === 'wall'
                  ? 'vertical'
                  : newImageOrientationDraft.value
  let layer: string | undefined
  let role: string | undefined
  let autotile: string | undefined
  let variants = 1
  if (type === 'surface') {
    layer = 'surface'
    autotile = 'blob47'
    variants = 47
  } else if (type === 'decor') {
    if (newImageDecorTypeDraft.value === 'fence') {
      role = 'fence-deco'
      autotile = 'fence16'
      variants = 16
    } else if (newImageDecorTypeDraft.value === 'heap') {
      role = 'heap-deco'
      variants = 5
    }
  } else if (type === 'house') {
    const houseType = newImageHouseTypeDraft.value
    if (houseType === 'wall') role = 'wall'
    else if (houseType === 'roof') role = 'roof'
    else if (houseType === 'door') role = 'door'
    else if (houseType === 'window') role = 'window'
    if (houseType !== 'door' && houseType !== 'window') layer = 'structure'
  } else if (type === 'other') {
    layer = 'other'
  }
  const usages: AssetUsage[] = type === 'other'
    ? []
    : [{
        id: 'new_usage',
        name,
        ...(isGround
          ? { ground: { id: 'new_usage', orientation, collision: false } }
          : { decor: { id: 'new_usage', orientation, collision: false } }),
        ...(layer ? { layer } : {}),
        ...(role ? { role } : {}),
        ...(autotile ? { autotile } : {}),
      }]
  return {
    png: blankImagePng(size.width * variants, size.height),
    collision: false,
    variantCollisions: [],
    name,
    width: size.width,
    height: size.height,
    variants,
    kind: isGround ? 'ground' : 'decor',
    usages,
    ...(newImageCustomDataDraft.value && Object.keys(newImageCustomDataDraft.value).length
      ? { custom: { ...newImageCustomDataDraft.value } }
      : {}),
    variantNames: [],
  }
}
function syncLibraryPathForCreatedImage(
  type: NewImageType,
  decorType: NewImageDecorType,
  houseType: NewImageHouseType,
  partLabel = '',
): void {
  if (type === 'ground') {
    libraryTypePath.value = ['Images', 'Ground']
  } else if (type === 'surface') {
    libraryTypePath.value = ['Images', 'Surface']
  } else if (type === 'decor') {
    if (decorType === 'fence') libraryTypePath.value = ['Images', 'Decor', 'Fence']
    else if (decorType === 'heap') libraryTypePath.value = ['Images', 'Decor', 'Heap']
    else libraryTypePath.value = ['Images', 'Decor', newImageOrientationDraft.value === 'horizontal' ? 'Horizontal' : 'Vertical']
  } else if (type === 'house') {
    const detail =
      houseType === 'wall'
        ? 'Wall tile'
        : houseType === 'roof'
          ? 'Roof tile'
          : houseType === 'door'
            ? 'Door tile'
            : houseType === 'window'
              ? 'Window tile'
              : 'Other'
    libraryTypePath.value = ['Images', 'House', detail]
  } else if (type === 'character') {
    libraryTypePath.value = partLabel
      ? ['Images', 'Character', partLabel]
      : ['Images', 'Character']
  } else {
    libraryTypePath.value = ['Images', 'Other']
  }
}
async function createNewImageFromDialog(): Promise<void> {
  if (newImageBusy.value) return
  newImageCreateError.value = ''
  const name = newImageNameDraft.value.trim()
  if (!name) {
    newImageCreateError.value = 'Name is required.'
    return
  }
  const sizeError = validateNewImageSize()
  if (sizeError) {
    newImageCreateError.value = sizeError
    return
  }
  newImageBusy.value = true
  try {
    if (newImageTypeDraft.value === 'character') {
      const setId = newImageCharacterSetDraft.value
      const folder = newImageCharacterPartDraft.value
      if (!setId || !folder) {
        newImageCreateError.value = 'Choose a character set and a part.'
        return
      }
      if (!props.gameData?.createCharLayerFileData) {
        newImageCreateError.value = 'Character creation is unavailable.'
        return
      }
      const fileName = uniqueNewCharacterFileName(setId, folder, name)
      const created = await props.gameData.createCharLayerFileData(setId, folder, fileName)
      if (!created) {
        newImageCreateError.value = 'Unable to create the character layer.'
        return
      }
      const set = charSets.value.find((entry) => entry.id === setId)
      const layer = set?.layers.find((entry) => entry.folder === folder)
      props.gameData.invalidateCharSetsData()
      charSetsLoaded.value = false
      charSets.value = []
      await loadCharacterLibrary()
      selectedCharsetId.value = setId
      syncLibraryPathForCreatedImage('character', 'other', 'wall', layerLabel(folder))
      newImageDialogOpen.value = false
      openCharacterLayerEditor({
        setId,
        folder,
        file: fileName,
        label: layerLabel(folder),
        backed: layer?.backed ?? false,
        variants: layer?.variants ?? 4,
        cellWidth: set?.geometry?.from[0] ?? TILE,
        cellHeight: set?.geometry?.from[1] ?? TILE,
      })
      return
    }
    if (!props.saveImageAsset) {
      newImageCreateError.value = 'Image creation is unavailable.'
      return
    }
    const payload = buildNewImagePayload()
    const saved = await props.saveImageAsset(payload, null, true)
    if (!saved) {
      newImageCreateError.value = 'Unable to create the image.'
      return
    }
    syncLibraryPathForCreatedImage(
      newImageTypeDraft.value,
      newImageDecorTypeDraft.value,
      newImageHouseTypeDraft.value,
    )
    newImageDialogOpen.value = false
    await nextTick()
    await openImageTab(saved.id)
  } catch (reason) {
    newImageCreateError.value =
      reason instanceof Error ? reason.message : 'Unable to create the image.'
  } finally {
    newImageBusy.value = false
  }
}

function imageEditorPropsForAsset(assetId: string) {
  const tile = props.loadedTiles.find((entry) => entry.id === assetId)
  if (!tile) {
    return {
      embedded: true,
      open: false,
      title: '',
      gameId: props.gameId,
      assetId: '',
      initialPng: null,
      initialName: '',
      kind: 'decor' as const,
    }
  }
  return {
    embedded: true,
    open: true,
    title: `Image: ${tile.name}`,
    gameId: props.gameId,
    assetId: tile.id,
    initialPng: tile.url,
    initialName: tile.name,
    initialCollision: tile.collision,
    initialVariantCollisions: tile.variantCollisions ?? null,
    kind: tile.kind,
    initialLayer: tile.layer,
    initialRole: tile.role,
    forceOpaque: tile.kind === 'ground' && tile.layer !== 'surface',
    cellWidth: tile.w,
    cellHeight: tile.h,
    anim: Math.max(1, tile.anim),
    variants: Math.max(1, tile.variants),
    autotile: tile.autotile,
    initialVariant: 0,
    initialOrientation: tile.orientation,
    initialTileCenter: tile.tileCenter,
    initialTags: tile.tags,
    initialCategory: tile.category,
    initialCustom: tile.custom,
    initialMapUsage: tile.mapUsage,
    initialUsages: tile.usages,
    initialWalkSound: tile.walkSound,
    initialWalkCost: tile.walkCost ?? 1,
    initialFps: tile.fps,
    initialLoop: tile.loop,
    initialDither: tile.dither ?? 'bayer2',
    showMetadata: true,
    editableVariants: true,
    resizable: imageTypePaths(tile).some(
      (path) => path[0] === 'Images' && path[1] === 'Other',
    ),
  }
}

async function saveImageTab(
  assetId: string,
  payload: BitmapSavePayload,
  forceNew: boolean,
): Promise<boolean> {
  if (!props.saveImageAsset) {
    console.error(`[autosave] image "${assetId}" failed: no save handler`)
    return false
  }
  try {
    const saved = await props.saveImageAsset(payload, assetId, forceNew)
    if (!saved) {
      console.error(
        `[autosave] image "${assetId}" ${forceNew ? 'save as ' : ''}failed`,
        { name: payload.name, forceNew },
      )
      return false
    }
    if (forceNew && saved.id !== assetId) {
      replaceWorkspaceTabId(imageTabId(assetId), imageTabId(saved.id))
    }
    return true
  } catch (error) {
    console.error(`[autosave] image "${assetId}" failed`, error)
    return false
  }
}

async function deleteImageTab(assetId: string): Promise<void> {
  if (!props.deleteImageAsset) return
  const deleted = await props.deleteImageAsset(assetId)
  if (deleted) void closeWorkspaceTab(imageTabId(assetId), { force: true })
  else imageError.value = 'Unable to delete this image (shared asset).'
}

function editImageAsset(id: string): void {
  if (!props.loadedTiles.some((tile) => tile.id === id)) return
  void openImageTab(id)
}

function blankImagePng(width = TILE, height = TILE): string {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas.toDataURL('image/png')
}

function onNewImageCharacterSetChange(): void {
  newImageCharacterPartDraft.value = newImageCharacterPartOptions.value[0]?.id ?? ''
}
watch(
  [newImageTypeDraft, newImageDecorTypeDraft, newImageHouseTypeDraft],
  ([type, decorType, houseType], [previousType, previousDecor, previousHouse]) => {
    if (!newImageDialogOpen.value) return
    const previousDefault = newImageDefaultName(
      previousType,
      previousDecor,
      previousHouse,
    )
    if (!newImageNameDraft.value.trim() || newImageNameDraft.value === previousDefault) {
      newImageNameDraft.value = newImageDefaultName(type, decorType, houseType)
    }
    if (type === 'character') ensureNewImageCharacterDrafts()
  },
)
watch([charSets, newImageDialogOpen, newImageTypeDraft], () => {
  if (newImageDialogOpen.value && newImageTypeDraft.value === 'character') {
    ensureNewImageCharacterDrafts()
  }
})

const newFilterNameDialogOpen = ref(false)
const newFilterNameDraft = ref('New filter')
const newVisualEffectNameDialogOpen = ref(false)
const newVisualEffectNameDraft = ref('New visual effect')
const visualEffectMetaCache = reactive<Record<string, GameEffectAsset>>({})

const audioCreateDialogOpen = ref(false)
const audioCreateKind = ref<'music' | 'sound'>('sound')
const audioCreateSource = ref<'zzfx' | 'file'>('zzfx')
const audioCreateSourceLocked = ref(false)

const soundAssetPickerOpen = ref(false)
const soundNewDialogOpen = ref(false)
const soundDeleteDialogOpen = ref(false)
const soundError = ref('')

function soundEditorPropsForAsset(assetId: string) {
  const asset = props.audioAssets.find((entry) => entry.id === assetId) ?? null
  if (!asset || (asset.source.type !== 'zzfx' && asset.source.type !== 'zzfx-sequence')) {
    return {
      assetId: '',
      initialName: '',
      initialKind: 'sound' as const,
      initialParams: normalizeZzfxParams(undefined),
      initialParts: [normalizeZzfxParams(undefined)],
      initialVolume: 1,
      initialLoop: false,
      initialLicense: 'ZzFX',
      initialCategory: '',
      initialTags: [],
      initialCustom: undefined,
      customVars: props.gameData?.manifest?.customVars?.sound ?? defaultCustomVarsFor('sound'),
    }
  }
  return {
    assetId: asset.id,
    initialName: asset.name,
    initialKind: asset.kind,
    initialParams: normalizeZzfxParams(
      asset.source.type === 'zzfx'
        ? asset.source.params
        : asset.source.parts[0],
    ),
    initialParts:
      asset.source.type === 'zzfx-sequence'
        ? asset.source.parts.map((part) => normalizeZzfxParams(part))
        : [normalizeZzfxParams(asset.source.params)],
    initialVolume: asset.volume,
    initialLoop: asset.loop,
    initialLicense: asset.license,
    initialCategory: asset.category,
    initialTags: asset.tags,
    initialCustom: asset.custom,
    customVars: props.gameData?.manifest?.customVars?.sound ?? defaultCustomVarsFor('sound'),
  }
}

async function saveSoundTab(
  assetId: string,
  payload: ZzfxSavePayload,
  forceNew: boolean,
): Promise<boolean> {
  if (!props.saveAudioAsset) {
    console.error(`[autosave] sound "${assetId}" failed: no save handler`)
    return false
  }
  try {
    const saved = await props.saveAudioAsset(payload, assetId, forceNew)
    if (!saved) {
      console.error(
        `[autosave] sound "${assetId}" ${forceNew ? 'save as ' : ''}failed`,
        { name: payload.name, forceNew },
      )
      return false
    }
    if (forceNew && saved.id !== assetId) {
      replaceWorkspaceTabId(soundTabId(assetId), soundTabId(saved.id))
    }
    return true
  } catch (error) {
    console.error(`[autosave] sound "${assetId}" failed`, error)
    return false
  }
}

async function deleteSoundTab(assetId: string): Promise<void> {
  const asset = props.audioAssets.find((entry) => entry.id === assetId)
  if (!asset || !props.deleteAudioAsset) return
  const deleted = await props.deleteAudioAsset(asset.kind, assetId)
  if (deleted) void closeWorkspaceTab(soundTabId(assetId), { force: true })
  else soundError.value = 'Unable to delete this sound.'
}

function editSoundAsset(asset: (typeof props.audioAssets)[number]): void {
  if (
    asset.source.type !== 'zzfx' &&
    asset.source.type !== 'zzfx-sequence' &&
    asset.source.type !== 'midi'
  ) {
    return
  }
  void openSoundTab(asset.id)
}

function soundTabMidiAsset(tabId: string): (typeof props.audioAssets)[number] | null {
  const asset = props.audioAssets.find((entry) => entry.id === soundTabAssetId(tabId))
  return asset?.source.type === 'midi' ? asset : null
}

function toggleSoundTabPreview(tabId: string): void {
  const asset = props.audioAssets.find((entry) => entry.id === soundTabAssetId(tabId))
  if (asset) toggleAudio(asset)
}

function closeSoundAssetPicker(): void {
  soundAssetPickerOpen.value = false
  stopPreviewAudio()
}

function createAudioFromDialog(payload: { kind: 'music' | 'sound'; name: string }): void {
  audioCreateDialogOpen.value = false
  void createNewZzfxAudio(payload.kind, payload.name)
}

async function createNewZzfxAudio(
  kind: 'music' | 'sound',
  name?: string,
): Promise<void> {
  if (!props.saveAudioAsset) return
  const saved = await props.saveAudioAsset(
    {
      name: name?.trim().slice(0, 80) || (kind === 'music' ? 'Music' : 'Sound'),
      kind,
      params: normalizeZzfxParams(undefined),
      volume: 1,
      loop: false,
      license: 'ZzFX',
    },
    null,
    true,
  )
  if (!saved) {
    soundError.value = 'Unable to create the sound.'
    return
  }
  await nextTick()
  await openSoundTab(saved.id)
}

function audioSourceLabel(asset: (typeof props.audioAssets)[number]): string {
  if (asset.source.type === 'zzfx') return 'sound'
  if (asset.source.type === 'zzfx-sequence') return 'sequence'
  return asset.kind === 'music' ? 'music' : 'sfx'
}
const playingAudioId = ref('')
const previewingEffect = ref<EffectSummary | null>(null)
const filterPreviewEffect = ref<EffectSummary | null>(null)
const filterPreviewAnchor = ref({ x: 16, y: 16 })
let filterPreviewCloseTimer: ReturnType<typeof setTimeout> | undefined
const visualEffectPreview = ref<GameEffectAsset | null>(null)
const visualEffectPreviewAnchor = ref({ x: 16, y: 16 })
let visualEffectPreviewCloseTimer: ReturnType<typeof setTimeout> | undefined
let previewAudio: HTMLAudioElement | null = null
let previewSource: AudioBufferSourceNode | null = null
let previewMidi: MidiMusicPlayback | null = null

function stopPreviewAudio(): void {
  if (previewAudio) {
    previewAudio.pause()
    try {
      previewAudio.currentTime = 0
    } catch {
      // Les métadonnées ne sont pas encore prêtes.
    }
  }
  if (previewSource) {
    try {
      previewSource.stop()
    } catch {
      // Source déjà terminée.
    }
  }
  previewSource = null
  previewMidi?.stop()
  playingAudioId.value = ''
}

function disposePreviewAudio(): void {
  stopPreviewAudio()
  previewMidi?.destroy()
  previewMidi = null
  if (!previewAudio) return
  previewAudio.onended = null
  previewAudio.removeAttribute('src')
  previewAudio.load()
  previewAudio = null
}

function stopPreviewEffect(): void {
  const effect = previewingEffect.value
  if (!effect) return
  previewingEffect.value = null
  if (effect.stoppable) emit('effectStop', effect.id)
}

function isFilterTabId(id: string | null): boolean {
  return Boolean(id?.startsWith('filter:'))
}

function filterTabId(id: string): string {
  return `filter:${id}`
}

function filterTabPresetId(tabId: string): string {
  return tabId.slice('filter:'.length)
}

function filterPresetSummary(id: string): EffectSummary | null {
  return props.effectAssets.find((effect) => effect.kind === 'filter' && effect.id === id) ?? null
}

function filterMetaFromSummary(summary: EffectSummary): GameEffectAsset {
  return {
    format: 'codefun-effect@1',
    id: summary.id,
    name: summary.name,
    kind: 'filter',
    duration: 0,
    ops: summary.ops ? summary.ops.map((op) => ({ ...op })) : [],
    ...(summary.preview ? { preview: { ...summary.preview } } : {}),
  }
}

function filterMetaForTab(tabId: string): GameEffectAsset | null {
  const summary = filterPresetSummary(filterTabPresetId(tabId))
  return summary ? filterMetaFromSummary(summary) : null
}

function isVisualEffectTabId(id: string | null): boolean {
  return Boolean(id?.startsWith('visual-effect:'))
}

function visualEffectTabId(id: string): string {
  return `visual-effect:${id}`
}

function visualEffectTabPresetId(tabId: string): string {
  return tabId.slice('visual-effect:'.length)
}

function visualEffectPresetSummary(id: string): EffectSummary | null {
  return props.effectAssets.find((effect) => effect.kind === 'js' && effect.id === id) ?? null
}

function visualEffectMetaForId(id: string): GameEffectAsset | null {
  return (
    visualEffectMetaCache[id] ??
    props.gameData?.effects.find((effect) => effect.id === id && effect.kind === 'js') ??
    null
  )
}

function visualEffectMetaForTab(tabId: string): GameEffectAsset | null {
  return visualEffectMetaForId(visualEffectTabPresetId(tabId))
}

function nextVisualEffectId(): string {
  const taken = new Set([
    ...props.effectAssets.map((effect) => effect.id),
    ...Object.keys(visualEffectMetaCache),
  ])
  let index = 1
  while (taken.has(`effect_${index}`)) index += 1
  return `effect_${index}`
}

function nextFilterId(): string {
  const taken = new Set(props.effectAssets.map((effect) => effect.id))
  for (const slot of scriptSlots) {
    for (const tabId of slot.tabs) if (isFilterTabId(tabId)) taken.add(filterTabPresetId(tabId))
  }
  for (const entry of floatingScriptTabs) {
    if (isFilterTabId(entry.tabId)) taken.add(filterTabPresetId(entry.tabId))
  }
  let index = 1
  while (taken.has(`filter_${index}`)) index += 1
  return `filter_${index}`
}

async function openFilterTab(id: string): Promise<void> {
  const tabId = filterTabId(id)
  if (findWorkspaceTabSlot(tabId) !== null) {
    activateWorkspaceTab(tabId)
    return
  }
  if (isTabFloating(tabId)) {
    focusFloatingTab(tabId)
    return
  }
  if (!(await prepareMainTab(tabId))) return
  addWorkspaceTab(tabId, 1)
}

function requestNewFilter(): void {
  newFilterNameDraft.value = 'New filter'
  newFilterNameDialogOpen.value = true
}

async function confirmNewFilter(): Promise<void> {
  const name = newFilterNameDraft.value.trim() || 'New filter'
  const id = nextFilterId()
  const meta: GameEffectAsset = {
    format: 'codefun-effect@1',
    id,
    name,
    kind: 'filter',
    duration: 0,
    ops: [{ type: 'adjust', hue: 0, saturation: 0, contrast: 0, luminance: 0 }],
  }
  const saved = await saveEffectPreset(meta)
  if (!saved) return
  newFilterNameDialogOpen.value = false
  await nextTick()
  await openFilterTab(saved.id)
}

function requestNewVisualEffect(): void {
  newVisualEffectNameDraft.value = 'New visual effect'
  newVisualEffectNameDialogOpen.value = true
}

function visualEffectDefaultParams(entry: JsEffectTemplate): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const param of entry.params) {
    if (param.defaultValue !== undefined) result[param.definition.name] = structuredClone(param.defaultValue)
  }
  return result
}

async function saveEffectPreset(meta: GameEffectAsset): Promise<GameEffectAsset | null> {
  if (!props.saveFilterEffect) return null
  return props.saveFilterEffect(meta)
}

async function saveVisualEffectPreset(meta: GameEffectAsset): Promise<GameEffectAsset | null> {
  const saved = await saveEffectPreset(meta)
  if (saved) visualEffectMetaCache[saved.id] = saved
  return saved
}

async function confirmNewVisualEffect(): Promise<void> {
  const name = newVisualEffectNameDraft.value.trim() || 'New visual effect'
  const entry = JS_EFFECT_TEMPLATES[0]
  if (!entry) return
  const id = nextVisualEffectId()
  const meta: GameEffectAsset = {
    format: 'codefun-effect@1',
    id,
    name,
    kind: 'js',
    duration: entry.duration,
    preset: entry.id,
    params: visualEffectDefaultParams(entry),
  }
  const saved = await saveVisualEffectPreset(meta)
  if (!saved) return
  newVisualEffectNameDialogOpen.value = false
  await nextTick()
  await openVisualEffectTab(saved.id)
}

async function openVisualEffectTab(id: string): Promise<void> {
  const tabId = visualEffectTabId(id)
  if (findWorkspaceTabSlot(tabId) !== null) {
    activateWorkspaceTab(tabId)
    return
  }
  if (isTabFloating(tabId)) {
    focusFloatingTab(tabId)
    return
  }
  if (!(await prepareMainTab(tabId))) return
  addWorkspaceTab(tabId, 1)
}

async function removeFilterPreset(id: string, existing: boolean): Promise<boolean> {
  if (existing) {
    if (!props.deleteFilterEffect) return false
    const deleted = await props.deleteFilterEffect(id)
    if (!deleted) {
      console.error(`[autosave] filter preset "${id}" delete failed`)
      return false
    }
  }
  const tabId = filterTabId(id)
  await closeWorkspaceTab(tabId, { force: true })
  return true
}

function cancelFilterPreviewClose(): void {
  if (filterPreviewCloseTimer) {
    clearTimeout(filterPreviewCloseTimer)
    filterPreviewCloseTimer = undefined
  }
}

function scheduleFilterPreviewClose(): void {
  cancelFilterPreviewClose()
  filterPreviewCloseTimer = setTimeout(() => {
    filterPreviewEffect.value = null
    filterPreviewCloseTimer = undefined
  }, 140)
}

function openFilterHoverPreview(effect: EffectSummary, event?: MouseEvent): void {
  cancelFilterPreviewClose()
  if (event?.currentTarget instanceof HTMLElement) {
    const rect = event.currentTarget.getBoundingClientRect()
    filterPreviewAnchor.value = {
      x: Math.round(rect.left - 330),
      y: Math.round(rect.bottom + 8),
    }
  }
  filterPreviewEffect.value = effect
}

function cancelVisualEffectPreviewClose(): void {
  if (visualEffectPreviewCloseTimer) {
    clearTimeout(visualEffectPreviewCloseTimer)
    visualEffectPreviewCloseTimer = undefined
  }
}

function scheduleVisualEffectPreviewClose(): void {
  cancelVisualEffectPreviewClose()
  visualEffectPreviewCloseTimer = setTimeout(() => {
    visualEffectPreview.value = null
    visualEffectPreviewCloseTimer = undefined
  }, 140)
}

function openVisualEffectHoverPreview(effect: EffectSummary, event?: MouseEvent): void {
  const meta = visualEffectMetaForId(effect.id)
  if (!meta) return
  cancelVisualEffectPreviewClose()
  if (event?.currentTarget instanceof HTMLElement) {
    const rect = event.currentTarget.getBoundingClientRect()
    visualEffectPreviewAnchor.value = {
      x: Math.round(rect.left - 260),
      y: Math.round(rect.bottom + 8),
    }
  }
  visualEffectPreview.value = meta
}

function playEffectPreview(effect: EffectSummary): void {
  if (effect.kind === 'filter') {
    openFilterHoverPreview(effect)
    return
  }
  if (previewingEffect.value?.id === effect.id && effect.stoppable) {
    stopPreviewEffect()
    return
  }
  stopPreviewEffect()
  previewingEffect.value = effect
  emit('effectPreview', effect.id)
}

function onEffectPreviewEnter(effect: EffectSummary, event: MouseEvent): void {
  if (effect.kind === 'filter') openFilterHoverPreview(effect, event)
  else openVisualEffectHoverPreview(effect, event)
}

function onEffectPreviewLeave(effect: EffectSummary): void {
  if (effect.kind === 'filter') scheduleFilterPreviewClose()
  else scheduleVisualEffectPreviewClose()
}

function onEffectPreviewClick(effect: EffectSummary, event: MouseEvent): void {
  if (effect.kind === 'filter') openFilterHoverPreview(effect, event)
  else openVisualEffectHoverPreview(effect, event)
}

function stopEffectPreview(effect: EffectSummary): void {
  if (previewingEffect.value?.id === effect.id) previewingEffect.value = null
  emit('effectStop', effect.id)
}

function toggleAudio(
  asset: Omit<GameAudioAsset, 'format'> & { url: string },
): void {
  if (playingAudioId.value === asset.id) {
    stopPreviewAudio()
    return
  }
  stopPreviewAudio()
  const gain = Math.min(1, Math.max(0, asset.volume))
  if (asset.source.type === 'midi') {
    const playback = (previewMidi ??= new MidiMusicPlayback())
    playingAudioId.value = asset.id
    void playback.start(asset, { gain, loop: false, url: asset.url }).then((started) => {
      if (started) return
      void playback.resume().then((resumed) => {
        if (!resumed && playingAudioId.value === asset.id) stopPreviewAudio()
      })
    })
    return
  }
  if (asset.source.type === 'zzfx' || asset.source.type === 'zzfx-sequence') {
    void ZZFX.audioContext.resume()
    let samples: Float32Array
    if (asset.source.type === 'zzfx') {
      samples = ZZFX.buildSamples(...asset.source.params)
    } else {
      const parts = asset.source.parts.map((part) => ZZFX.buildSamples(...part))
      const total = parts.reduce((sum, part) => sum + part.length, 0)
      samples = new Float32Array(total)
      let offset = 0
      for (const part of parts) {
        samples.set(part, offset)
        offset += part.length
      }
    }
    const source = ZZFX.playSamples([samples], gain)
    previewSource = source
    playingAudioId.value = asset.id
    source.addEventListener('ended', () => {
      if (previewSource === source) stopPreviewAudio()
    }, { once: true })
    return
  }
  const audio = previewAudio ?? (previewAudio = new Audio())
  audio.pause()
  if (audio.getAttribute('src') !== asset.url) audio.src = asset.url
  audio.currentTime = 0
  audio.volume = gain
  playingAudioId.value = asset.id
  audio.onended = () => {
    if (previewAudio === audio) stopPreviewAudio()
  }
  void audio.play().catch(() => {
    if (previewAudio === audio) stopPreviewAudio()
  })
}

type ScriptAssetOption = {
  id: string
  name: string
  kind: 'effect' | 'music' | 'sound'
  effect?: EffectSummary
  audio?: (typeof props.audioAssets)[number]
}

const scriptAssetPickerOpen = ref(false)
const scriptAssetPickerMode = ref<'replace' | 'insert'>('replace')
const scriptAssetPickerRef = ref<ScriptStringRef | null>(null)
const scriptAssetReplace = ref<ScriptAssetReplace | null>(null)
const scriptAssetSearch = ref('')
const scriptItemPickerOpen = ref(false)
const scriptItemPickerRef = ref<ScriptStringRef | null>(null)
const scriptItemReplace = ref<ScriptAssetReplace | null>(null)

const ITEM_CALLS = new Set(['give', 'take', 'has', 'item'])

const scriptAssetOptions = computed<ScriptAssetOption[]>(() => [
  ...props.effectAssets.map((effect) => ({
    id: effect.id,
    name: effect.name,
    kind: 'effect' as const,
    effect,
  })),
  ...props.audioAssets.map((audio) => ({
    id: audio.id,
    name: audio.name,
    kind: audio.kind,
    audio,
  })),
])

const scriptItemOptions = computed<AssetPickerItem[]>(() =>
  props.scriptItems.map((item) => ({
    id: item.id,
    name: item.name,
    kind: 'item' as const,
    iconUrl: item.iconUrl,
  })),
)

const scriptCompletionOptions = computed<ScriptCompletionAsset[]>(() => [
  ...scriptAssetOptions.value,
  ...scriptItemOptions.value.map((item) => ({
    id: item.id,
    name: item.name,
    kind: 'item' as const,
    iconUrl: item.iconUrl,
  })),
])

function parseScriptFunctions(
  code: string,
  source: 'map' | 'game',
  seen = new Set<string>(),
): ScriptInsertFunction[] {
  const functions: ScriptInsertFunction[] = []
  if (DEBUG.PARSING) {
    console.log('[debug][parse]', {
      source,
      length: code.length,
      head: code.slice(0, 160),
    })
  }
  try {
    const file = parseJs(code)
    for (const statement of file.statements) {
      if (statement.kind !== 'FunctionDeclaration' || seen.has(statement.name)) continue
      seen.add(statement.name)
      functions.push({ name: statement.name, params: statement.params, source })
    }
  } catch {
    // Le source peut être temporairement invalide pendant la frappe.
  }
  return functions
}

function mergeScriptFunctions(...lists: ScriptInsertFunction[][]): ScriptInsertFunction[] {
  const seen = new Set<string>()
  const functions: ScriptInsertFunction[] = []
  for (const list of lists) {
    for (const fn of list) {
      if (seen.has(fn.name)) continue
      seen.add(fn.name)
      functions.push(fn)
    }
  }
  return functions.sort((a, b) =>
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
  )
}

/** Functions declared by the general game scripts of the libraries. */
const libraryGameFunctions = computed<ScriptInsertFunction[]>(() => {
  const source = Object.entries(libraryScriptSources)
    .filter(([id]) => id.endsWith(':game'))
    .map(([, code]) => code)
  const seen = new Set<string>()
  const functions: ScriptInsertFunction[] = []
  for (const code of source) {
    functions.push(...parseScriptFunctions(code, 'game', seen))
  }
  return functions.sort((a, b) =>
    a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }),
  )
})

/** Fonctions disponibles dans l'éditeur de script de la carte. */
const scriptFunctions = computed<ScriptInsertFunction[]>(() => {
  return mergeScriptFunctions(
    parseScriptFunctions(props.mapSource, 'map'),
    parseScriptFunctions(props.globalCode, 'game'),
    libraryGameFunctions.value,
  )
})

/** Fonctions disponibles dans le script global du jeu. */
const globalScriptFunctions = computed<ScriptInsertFunction[]>(() =>
  mergeScriptFunctions(
    parseScriptFunctions(props.globalCode, 'game'),
    libraryGameFunctions.value,
  ),
)

const activeScriptTab = computed<ScriptTab | null>(() =>
  openScriptTabs.value.find((tab) => tab.id === activeScriptTabId.value) ?? null,
)
const workspaceTitle = computed(() => props.gameData?.manifest?.name || props.gameId)
const currentScreenTitle = computed(() => {
  if (leftSidebarOpen.value) {
    return leftScreenLabel(scriptSlots[0]?.activeId ?? null)
  }
  const tabId = scriptSlots[1]?.activeId ?? null
  return tabId ? workspaceTabLabel(tabId) : ''
})
const titleBarText = computed(() =>
  currentScreenTitle.value
    ? `${workspaceTitle.value} - ${currentScreenTitle.value}`
    : workspaceTitle.value,
)
const hasOpenWorkspaceWindows = computed(() =>
  scriptSlots.some((slot) => slot.tabs.length > 0),
)
const closeWindowTitle = computed(() => 'Close active window')
watch(activeScriptTabId, () => {
  activeScriptLanguage.value = 'js'
})

function scriptTabById(id: string | null): ScriptTab | null {
  if (!id) return null
  return openScriptTabs.value.find((tab) => tab.id === id) ?? null
}

function isSourceTabId(id: string | null): boolean {
  return scriptTabById(id) !== null
}

function scriptTabValue(tab: ScriptTab): string {
  if (tab.kind === 'game') return globalDraft.value
  if (tab.kind === 'library') return libraryScriptSources[tab.id] ?? ''
  const mapId = tab.mapId ?? ''
  return mapId === props.map ? props.mapSource : (mapScriptDrafts[mapId] ?? '')
}

function scriptTabError(tab: ScriptTab): string {
  if (tab.kind === 'game') return props.globalError ?? ''
  if (tab.kind === 'library') return libraryScriptErrors[tab.id] ?? ''
  const mapId = tab.mapId ?? ''
  return mapId === props.map ? (props.mapError ?? '') : (mapScriptErrors[mapId] ?? '')
}

function scriptTabFunctions(tab: ScriptTab): ScriptInsertFunction[] {
  if (tab.kind === 'game') return globalScriptFunctions.value
  if (tab.kind === 'library') {
    return mergeScriptFunctions(
      parseScriptFunctions(
        scriptTabValue(tab),
        tab.id.endsWith(':game') ? 'game' : 'map',
      ),
      parseScriptFunctions(props.globalCode, 'game'),
      libraryGameFunctions.value,
    )
  }
  return mergeScriptFunctions(
    parseScriptFunctions(scriptTabValue(tab), 'map'),
    parseScriptFunctions(props.globalCode, 'game'),
    libraryGameFunctions.value,
  )
}

function scriptTabLoading(tab: ScriptTab): boolean {
  if (tab.kind === 'map' && tab.mapId) return Boolean(mapScriptLoading[tab.mapId])
  if (tab.kind === 'library') return Boolean(libraryScriptLoading[tab.id])
  return false
}

function scriptTabPlaceholder(tab: ScriptTab): string {
  return scriptTabLoading(tab) ? 'Loading script…' : '...'
}

function scriptValueForId(id: string | null): string {
  const tab = scriptTabById(id)
  return tab ? scriptTabValue(tab) : ''
}

function scriptErrorForId(id: string | null): string {
  const tab = scriptTabById(id)
  return tab ? scriptTabError(tab) : ''
}

function scriptFunctionsForId(id: string | null): ScriptInsertFunction[] {
  const tab = scriptTabById(id)
  return tab ? scriptTabFunctions(tab) : []
}

function scriptReadonlyForId(id: string | null): boolean {
  return scriptTabById(id)?.kind === 'library'
}

const BREAKPOINT_TILE_FN = /^on_tile_(\d+)_(\d+)(?:_(m?\d+))?_(walk|interact)$/
const BREAKPOINT_NPC_FN = /^on_pnj_(\d+)_(\d+)(?:_(m?\d+))?_(spawn|interact)$/

function sourceLineAtOffset(source: string, offset: number): number {
  let line = 1
  const end = Math.min(source.length, Math.max(0, offset))
  for (let index = 0; index < end; index++) {
    if (source.charCodeAt(index) === 10) line += 1
  }
  return line
}

function breakpointFloor(raw: string | undefined): number {
  if (!raw) return 0
  return raw.startsWith('m') ? -Number(raw.slice(1)) : Number(raw)
}

function mapRuntimeBreakpoints(
  tabId: string,
  lines: number[],
): Array<{ key: string; line: number; tabId: string; editorLine: number }> {
  const mapId = mapPreviewMapId(tabId)
  const source = scriptValueForId(tabId)
  if (!source.trim()) return []
  let file
  try {
    file = parseJs(source)
  } catch {
    return []
  }
  let startupStartLine = 0
  for (const statement of file.statements) {
    if (statement.kind !== 'FunctionDeclaration') continue
    if (BREAKPOINT_TILE_FN.test(statement.name) || BREAKPOINT_NPC_FN.test(statement.name)) continue
    startupStartLine = sourceLineAtOffset(source, statement.span?.start ?? 0)
    break
  }
  const result: Array<{ key: string; line: number; tabId: string; editorLine: number }> = []
  for (const editorLine of lines) {
    for (const statement of file.statements) {
      if (statement.kind !== 'FunctionDeclaration') continue
      const startLine = sourceLineAtOffset(source, statement.span?.start ?? 0)
      const endLine = sourceLineAtOffset(source, Math.max(statement.span?.start ?? 0, (statement.span?.end ?? 1) - 1))
      if (editorLine < startLine || editorLine > endLine) continue
      const tile = BREAKPOINT_TILE_FN.exec(statement.name)
      const npc = BREAKPOINT_NPC_FN.exec(statement.name)
      if (!tile && !npc) {
        if (!startupStartLine) continue
        result.push({
          key: `map:${mapId}:startup`,
          line: editorLine - startupStartLine + 1,
          tabId,
          editorLine,
        })
        break
      }
      const body = statement.body
      if (!body.span) continue
      const openLine = sourceLineAtOffset(source, body.span.start)
      const closeLine = sourceLineAtOffset(source, Math.max(body.span.start, body.span.end - 1))
      if (editorLine <= openLine || editorLine >= closeLine) continue
      const innerStart = body.span.start + 1
      const inner = source.slice(innerStart, Math.max(innerStart, body.span.end - 1))
      const firstContent = inner.search(/\S/)
      if (firstContent < 0) continue
      const firstContentLine = sourceLineAtOffset(source, innerStart + firstContent)
      if (editorLine < firstContentLine) continue
      const runtimeLine = editorLine - firstContentLine + 1
      if (tile) {
        const x = Number(tile[1])
        const y = Number(tile[2])
        const floor = breakpointFloor(tile[3])
        result.push({
          key: `map:${mapId}:cell:${x},${y},${floor}:${tile[4]}`,
          line: runtimeLine,
          tabId,
          editorLine,
        })
      } else if (npc) {
        const x = Number(npc[1])
        const y = Number(npc[2])
        const floor = breakpointFloor(npc[3])
        result.push({
          key: `map:${mapId}:npc:${x},${y},${floor}:${npc[4]}`,
          line: runtimeLine,
          tabId,
          editorLine,
        })
      }
      break
    }
  }
  return result
}

function executableLinesFromJsSource(source: string): number[] {
  let file
  try {
    file = parseJs(source)
  } catch {
    return []
  }
  const lines = new Set<number>()
  const visitStatements = (statements: typeof file.statements): void => {
    for (const statement of statements) {
      if (statement.kind === 'FunctionDeclaration') {
        visitStatements(statement.body.statements)
        continue
      }
      if (
        statement.kind === 'BlankLine' ||
        statement.kind === 'BlockComment' ||
        statement.kind === 'DirectiveComment' ||
        statement.kind === 'InvalidStatement'
      ) {
        continue
      }
      if (statement.span) {
        lines.add(sourceLineAtOffset(source, statement.span.start))
      }
      if (statement.kind === 'IfStatement') {
        visitStatements(statement.consequent.statements)
        if (statement.alternate) visitStatements(statement.alternate.statements)
      } else if (statement.kind === 'WhileStatement' || statement.kind === 'ForOfStatement') {
        visitStatements(statement.body.statements)
      } else if (statement.kind === 'SwitchStatement') {
        for (const item of statement.cases) visitStatements(item.body.statements)
      } else if (statement.kind === 'BlockStatement') {
        visitStatements(statement.statements)
      }
    }
  }
  for (const statement of file.statements) {
    if (statement.kind === 'FunctionDeclaration') visitStatements(statement.body.statements)
  }
  return [...lines].sort((a, b) => a - b)
}

const scriptBreakableLines = computed<Record<string, number[]>>(() => {
  const result: Record<string, number[]> = {}
  for (const tab of openScriptTabs.value) {
    result[tab.id] = executableLinesFromJsSource(scriptValueForId(tab.id))
  }
  return result
})

function functionBodyFirstContentLine(source: string, span: { start: number; end: number }): number | null {
  const innerStart = span.start + 1
  const inner = source.slice(innerStart, Math.max(innerStart, span.end - 1))
  const firstContent = inner.search(/\S/)
  if (firstContent < 0) return null
  return sourceLineAtOffset(source, innerStart + firstContent)
}

function runtimePauseToEditor(key: string, line: number): { tabId: string; editorLine: number } | null {
  if (key === 'game') {
    return openScriptTabs.value.some((tab) => tab.id === 'game')
      ? { tabId: 'game', editorLine: line }
      : null
  }
  const startup = /^map:(.+):startup$/.exec(key)
  const cell = /^map:(.+):cell:(\d+),(\d+),(-?\d+):(walk|interact)$/.exec(key)
  const npc = /^map:(.+):npc:(\d+),(\d+),(-?\d+):(spawn|interact)$/.exec(key)
  const mapId = startup?.[1] ?? cell?.[1] ?? npc?.[1]
  if (!mapId) return null
  const tabId = `map:${mapId}`
  const source = scriptValueForId(tabId)
  if (!source.trim()) return null
  let file
  try {
    file = parseJs(source)
  } catch {
    return null
  }
  if (startup) {
    for (const statement of file.statements) {
      if (statement.kind !== 'FunctionDeclaration') continue
      if (BREAKPOINT_TILE_FN.test(statement.name) || BREAKPOINT_NPC_FN.test(statement.name)) continue
      const startLine = sourceLineAtOffset(source, statement.span?.start ?? 0)
      return { tabId, editorLine: startLine + line - 1 }
    }
    return null
  }
  for (const statement of file.statements) {
    if (statement.kind !== 'FunctionDeclaration' || !statement.body.span) continue
    if (cell) {
      const match = BREAKPOINT_TILE_FN.exec(statement.name)
      if (!match) continue
      if (
        Number(match[1]) !== Number(cell[2]) ||
        Number(match[2]) !== Number(cell[3]) ||
        breakpointFloor(match[3]) !== Number(cell[4]) ||
        match[4] !== cell[5]
      ) continue
    } else if (npc) {
      const match = BREAKPOINT_NPC_FN.exec(statement.name)
      if (!match) continue
      if (
        Number(match[1]) !== Number(npc[2]) ||
        Number(match[2]) !== Number(npc[3]) ||
        breakpointFloor(match[3]) !== Number(npc[4]) ||
        match[4] !== npc[5]
      ) continue
    } else {
      continue
    }
    const firstLine = functionBodyFirstContentLine(source, statement.body.span)
    if (firstLine === null) return null
    return { tabId, editorLine: firstLine + line - 1 }
  }
  return null
}

const resolvedPausedLocation = computed<{ tabId: string; editorLine: number } | null>(() => {
  const pause = props.pausedBreakpoint
  if (!pause) return null
  if (pause.tabId && pause.editorLine) {
    return { tabId: pause.tabId, editorLine: pause.editorLine }
  }
  return runtimePauseToEditor(pause.key, pause.line)
})

const pausedDebugLine = computed<number | null>(() => {
  const pause = props.pausedBreakpoint
  if (!pause) return null
  return resolvedPausedLocation.value?.editorLine ?? pause.editorLine ?? pause.line
})

const runtimeScriptBreakpoints = computed(() => {
  const result: Array<{
    key: string
    line: number
    tabId: string
    editorLine: number
  }> = []
  for (const [tabId, lines] of Object.entries(scriptBreakpointLines)) {
    if (!lines.length) continue
    if (tabId === 'game') {
      for (const line of lines) {
        result.push({ key: 'game', line, tabId, editorLine: line })
      }
      continue
    }
    if (isMapPreviewTabId(tabId)) {
      result.push(...mapRuntimeBreakpoints(tabId, lines))
    }
  }
  return result
})

watch(
  runtimeScriptBreakpoints,
  (points) => emit('breakpointsChange', points),
  { deep: true, immediate: true },
)

function toggleScriptBreakpoint(tabId: string, line: number): void {
  const current = scriptBreakpointLines[tabId] ?? []
  scriptBreakpointLines[tabId] = current.includes(line)
    ? current.filter((entry) => entry !== line)
    : [...current, line].sort((a, b) => a - b)
}

function pausedScriptLine(tabId: string): number | null {
  const location = resolvedPausedLocation.value
  if (!location || location.tabId !== tabId) return null
  return location.editorLine
}

function scriptPlaceholderForId(id: string | null): string {
  const tab = scriptTabById(id)
  return tab ? scriptTabPlaceholder(tab) : '...'
}

const activeScriptFunctions = computed<ScriptInsertFunction[]>(() => {
  const tab = activeScriptTab.value
  return tab ? scriptTabFunctions(tab) : []
})
const scriptOpenOptions = computed<ScriptOpenOption[]>(() => {
  const opened = new Set(openScriptTabs.value.map((tab) => tab.id))
  const options = [
    { id: 'game', label: 'Game script', group: 'Game' },
    ...props.maps.map((entry) => ({
      id: `map:${entry.id}`,
      label: entry.name,
      group: 'Maps',
    })),
    ...libraryScriptOptions.value,
  ]
  return options.map((option) => ({
    ...option,
    iconPaths: option.id === 'game'
      ? SCRIPT_TAB_ICONS['game-script']
      : option.group === 'Maps'
        ? SCRIPT_TAB_ICONS['map-preview']
        : SCRIPT_TAB_ICONS['library-script'],
    disabled: opened.has(option.id),
  }))
})
const workspaceOpenRows = computed(() => {
  const librarySections = new Map<string, {
    label: string
    entries: Array<{
      id: string
      label: string
      iconPaths?: string[]
      opened?: boolean
    }>
  }>()

  for (const option of libraryScriptOptions.value) {
    const match = /^library:([^:]+):(.*)$/.exec(option.id)
    const libraryId = match?.[1] ?? option.id
    let section = librarySections.get(libraryId)
    if (!section) {
      const libraryName = option.label.includes(' - ')
        ? option.label.split(' - ')[0]
        : option.label.split(' / ')[0]
      section = { label: libraryName ?? option.label, entries: [] }
      librarySections.set(libraryId, section)
    }
    if (option.id.endsWith(':game')) {
      section.entries.push({
        id: option.id,
        label: 'Script',
        iconPaths: SCRIPT_TAB_ICONS['library-script'],
        opened: isTabOpen(option.id),
      })
      continue
    }
    const mapName = option.label.includes(' / ')
      ? option.label.split(' / ').slice(1).join(' / ')
      : option.label
    section.entries.push({
      id: option.id,
      label: mapName,
      iconPaths: SCRIPT_TAB_ICONS['map-preview'],
      opened: isTabOpen(option.id),
    })
  }

  return [
    {
      id: 'game',
      label: 'Game',
      rightLabel: 'Maps & Scripts',
      screens: [
        { id: 'game-settings', label: 'Game settings', iconPaths: SCRIPT_TAB_ICONS['game-settings'], opened: isTabOpen('game-settings') },
      ],
      mapSections: [
        {
          entries: [
            {
              id: 'game',
              label: 'Game script',
              iconPaths: SCRIPT_TAB_ICONS['game-script'],
              opened: isTabOpen('game'),
            },
            ...props.maps.map((entry) => ({
              id: mapPreviewTabId(entry.id),
              label: entry.name,
              iconPaths: SCRIPT_TAB_ICONS['map-preview'],
              opened: isTabOpen(mapPreviewTabId(entry.id)),
            })),
          ],
        },
        ...librarySections.values(),
      ],
    },
  ]
})
const gamePublication = ref<GamePublication | null>(null)

async function refreshGamePublication(): Promise<void> {
  gamePublication.value = await loadGamePublication(props.gameId).catch(() => null)
}

watch(
  () => [props.gameId, props.gameData],
  () => void refreshGamePublication(),
  { immediate: true },
)

const gameScriptLineCount = computed(() => {
  const code = props.globalCode ?? ''
  if (!code) return 0
  return code.split(/\r\n|\r|\n/).length
})

function mapBrowserEntrySubtitle(id: string): string {
  if (id === 'game') {
    const count = gameScriptLineCount.value
    return `${count} line${count === 1 ? '' : 's'}`
  }
  if (id === 'game-settings') {
    return gamePublication.value?.published ? 'Published' : 'Unpublished'
  }
  return ''
}

function mapBrowserEntryIconPaths(id: string): string[] {
  return id === 'game-settings'
    ? SCRIPT_TAB_ICONS['game-settings']
    : SCRIPT_TAB_ICONS['game-script']
}

const { q: mapSearch } = useQueryFilters('maps', { q: '' })
const mapBrowserPreviews = ref<Record<string, MapData>>({})
const libraryMapBrowserPreviews = ref<Record<string, { map: MapData; assets: GameAsset[] }>>({})
let mapBrowserPreviewsToken = 0
let libraryMapBrowserPreviewsToken = 0
const LIBRARY_MAP_ENTRY = /^library:([^:]+):map:(.+)$/

async function refreshMapBrowserPreviews(): Promise<void> {
  const store = props.gameData
  if (!store) return
  const token = ++mapBrowserPreviewsToken
  const entries = await Promise.all(
    props.maps.map(async (entry) => [entry.id, await store.loadMapData(entry.id)] as const),
  )
  if (token !== mapBrowserPreviewsToken) return
  mapBrowserPreviews.value = Object.fromEntries(
    entries.filter((entry): entry is readonly [string, MapData] => Boolean(entry[1])),
  )
}

async function refreshLibraryMapBrowserPreviews(): Promise<void> {
  const store = props.gameData
  if (!store) return
  const token = ++libraryMapBrowserPreviewsToken
  const entries = libraryScriptOptions.value.flatMap((option) => {
    const match = LIBRARY_MAP_ENTRY.exec(option.id)
    return match ? [{ id: option.id, libraryId: match[1]!, mapId: match[2]! }] : []
  })
  const previews = await Promise.all(
    entries.map(async (entry) =>
      [entry.id, await store.loadForeignMapPreview(entry.libraryId, entry.mapId)] as const,
    ),
  )
  if (token !== libraryMapBrowserPreviewsToken) return
  libraryMapBrowserPreviews.value = Object.fromEntries(
    previews.filter(
      (entry): entry is readonly [string, { map: MapData; assets: GameAsset[] }] => Boolean(entry[1]),
    ),
  )
}

function mapBrowserPreviewsFor(id: string): MapData | null {
  if (!isMapPreviewTabId(id)) return null
  return mapBrowserPreviews.value[mapPreviewMapId(id)] ?? null
}

function isLibraryMapEntry(id: string): boolean {
  return LIBRARY_MAP_ENTRY.test(id)
}

function libraryMapBrowserPreviewFor(id: string): { map: MapData; assets: GameAsset[] } | null {
  return libraryMapBrowserPreviews.value[id] ?? null
}

watch(
  [
    () => props.gameData,
    () => props.maps.map((entry) => `${entry.id}:${entry.name}`).join('|'),
  ],
  () => void refreshMapBrowserPreviews(),
  { immediate: true },
)
watch(
  [
    () => props.gameData,
    () => libraryScriptOptions.value.map((entry) => entry.id).join('|'),
  ],
  () => void refreshLibraryMapBrowserPreviews(),
  { immediate: true },
)
watch(() => props.mapRevision, () => void refreshMapBrowserPreviews())

const libraryListIconSize = computed(() => Math.round(editorIconPixels.value * 1.5))
const mapBrowserSections = computed(() => {
  const sections = workspaceOpenRows.value[0]?.mapSections ?? []
  const gameEntries = sections[0]?.entries ?? []
  const libraries = sections.slice(1).map((section, index) => {
    const label = 'label' in section ? section.label : undefined
    return {
      key: label ?? `library-${index}`,
      label: label ?? `Library ${index + 1}`,
      entries: section.entries.map((entry) => ({
        ...entry,
        label: entry.id.endsWith(':game') ? 'Main script' : entry.label,
      })),
    }
  })
  return [
    {
      key: 'game',
      label: '',
      entries: [
        {
          id: 'game-settings',
          label: 'Settings',
          iconPaths: SCRIPT_TAB_ICONS['game-settings'],
          opened: isTabOpen('game-settings'),
        },
        ...gameEntries.filter((entry) => entry.id === 'game'),
      ],
    },
    {
      key: 'maps',
      label: 'Maps',
      entries: gameEntries.filter((entry) => entry.id !== 'game'),
    },
    ...libraries,
  ]
})
const mapBrowserEntryTotal = computed(() =>
  mapBrowserSections.value.reduce((total, section) => total + section.entries.length, 0),
)
const filteredMapBrowserSections = computed(() => {
  const query = mapSearch.value.trim().toLowerCase()
  if (!query) return mapBrowserSections.value
  return mapBrowserSections.value
    .map((section) => {
      if (section.label.toLowerCase().includes(query)) return section
      return {
        ...section,
        entries: section.entries.filter((entry) =>
          entry.label.toLowerCase().includes(query),
        ),
      }
    })
    .filter((section) => section.entries.length > 0 || section.key === 'maps')
})
const filteredMapBrowserEntryCount = computed(() =>
  filteredMapBrowserSections.value.reduce((total, section) => total + section.entries.length, 0),
)

function isMapBrowserEntryActive(id: string): boolean {
  return id === mapPreviewTabId(props.map) || id === activeScriptTabId.value
}

async function ensureMapScriptLoaded(mapId: string): Promise<void> {
  if (mapId === props.map || mapScriptDrafts[mapId] !== undefined || mapScriptLoading[mapId]) {
    return
  }
  if (!props.loadMapScript) {
    mapScriptErrors[mapId] = 'Unable to load this map.'
    return
  }
  mapScriptLoading[mapId] = true
  mapScriptErrors[mapId] = ''
  try {
    const source = await props.loadMapScript(mapId)
    if (source === null) {
      mapScriptErrors[mapId] = 'Unable to load this map.'
      return
    }
    mapScriptDrafts[mapId] = source
  } catch {
    mapScriptErrors[mapId] = 'Unable to load this map.'
  } finally {
    mapScriptLoading[mapId] = false
  }
}

async function loadLibraryScriptOptions(): Promise<void> {
  if (libraryScriptOptionsLoaded) return
  if (libraryScriptOptionsLoading) return libraryScriptOptionsLoading
  libraryScriptOptionsLoading = (async () => {
    try {
      const [program, games] = await Promise.all([
        props.gameData?.loadProgram() ?? Promise.resolve(null),
        props.gameData?.listGames() ?? Promise.resolve([]),
      ])
      if (!program) return
      const gamesById = new Map(games.map((game) => [game.id, game]))
      const options: ScriptOpenOption[] = []
      for (const [worldId, world] of Object.entries(program.worlds)) {
        if (worldId === program.root) continue
        const meta = gamesById.get(worldId)
        const libraryName = meta?.name ?? worldId
        const gameScriptId = `library:${worldId}:game`
        libraryScriptSources[gameScriptId] = buildGameSource(
          world.gamevars,
          world.script.join('\n'),
        )
        options.push({
          id: gameScriptId,
          label: `${libraryName} - Main script`,
          group: 'Libraries',
        })
        for (const map of meta?.maps ?? []) {
          options.push({
            id: `library:${worldId}:map:${map.id}`,
            label: `${map.name}`,
            group: 'Libraries',
          })
        }
      }
      libraryScriptOptions.value = options
      libraryScriptOptionsLoaded = true
    } catch {
      libraryScriptOptions.value = []
    } finally {
      libraryScriptOptionsLoading = null
    }
  })()
  return libraryScriptOptionsLoading
}

async function refreshLibraryScriptOptions(): Promise<void> {
  if (libraryScriptOptionsLoading) await libraryScriptOptionsLoading
  libraryScriptOptionsLoaded = false
  await loadLibraryScriptOptions()
}

function onLibrariesChanged(): void {
  void refreshLibraryScriptOptions()
}

async function ensureLibraryScriptLoaded(tab: ScriptTab): Promise<void> {
  if (libraryScriptSources[tab.id] !== undefined || libraryScriptLoading[tab.id]) return
  const match = /^library:([^:]+):map:(.+)$/.exec(tab.id)
  if (!match) return
  const [, libraryId, mapId] = match
  libraryScriptLoading[tab.id] = true
  libraryScriptErrors[tab.id] = ''
  try {
    const loadedMap = await props.gameData?.loadForeignMap(libraryId!, mapId!)
    if (!loadedMap) {
      libraryScriptErrors[tab.id] = 'Unable to load this library script.'
      return
    }
    libraryScriptSources[tab.id] = buildMapSourceView(loadedMap)
  } catch {
    libraryScriptErrors[tab.id] = 'Unable to load this library script.'
  } finally {
    libraryScriptLoading[tab.id] = false
  }
}

function ensureScriptTabLoaded(tab: ScriptTab): void {
  if (tab.kind === 'map' && tab.mapId) {
    void ensureMapScriptLoaded(tab.mapId)
    void ensureMapPreviewLoaded(tab.mapId)
  } else if (tab.kind === 'library') {
    void ensureLibraryScriptLoaded(tab)
  } else if (tab.kind === 'game') {
    void loadLibraryScriptOptions()
  }
}

function findWorkspaceTabSlot(tabId: string): number | null {
  for (let index = 0; index < scriptSlots.length; index++) {
    if (scriptSlots[index]?.tabs.includes(tabId)) return index
  }
  return null
}

function preferredWorkspaceSlot(): number {
  return 1
}

function displayedLogicalSlotForTab(tabId: string): number | null {
  return findWorkspaceTabSlot(tabId)
}

function removeWorkspaceTab(tabId: string): void {
  for (const slot of scriptSlots) {
    const index = slot.tabs.indexOf(tabId)
    if (index < 0) continue
    slot.tabs.splice(index, 1)
    if (slot.activeId === tabId) {
      slot.activeId = slot.tabs[index] ?? slot.tabs[index - 1] ?? null
    }
  }
}

async function prepareMainTab(tabId: string): Promise<boolean> {
  const current = scriptSlots[1]?.activeId ?? scriptSlots[1]?.tabs[0] ?? null
  if (!current || current === tabId) return true
  await flushEditorDocument(current)
  editorDocuments.remove(current)
  performCloseWorkspaceTab(current)
  return true
}

function addWorkspaceTab(tabId: string, slotIndex = preferredWorkspaceSlot()): number {
  const existing = findWorkspaceTabSlot(tabId)
  if (existing !== null) {
    scriptSlots[existing]!.activeId = tabId
    focusedScriptSlotIndex.value = existing
    return existing
  }
  const requestedIndex = Math.max(0, Math.min(slotIndex, scriptSlots.length - 1))
  const targetIndex = requestedIndex === 0 && !isLeftScreenTabId(tabId) ? 1 : requestedIndex
  const target = scriptSlots[targetIndex]!
  target.tabs.push(tabId)
  target.activeId = tabId
  focusedScriptSlotIndex.value = targetIndex
  if (targetIndex === 1) leftSidebarOpen.value = false
  return targetIndex
}

function activateWorkspaceTab(tabId: string): void {
  const origin = findWorkspaceTabSlot(tabId)
  if (origin === null) {
    if (isTabFloating(tabId)) focusFloatingTab(tabId)
    return
  }
  if (origin === 0 && !isLeftScreenTabId(tabId)) {
    removeWorkspaceTab(tabId)
    addWorkspaceTab(tabId, 1)
    return
  }
  scriptSlots[origin]!.activeId = tabId
  focusedScriptSlotIndex.value = origin
  if (origin === 1) leftSidebarOpen.value = false
}

function onScriptTabCursor(tabId: string | null, info: ScriptCursorInfo): void {
  if (tabId && isSourceTabId(tabId)) {
    activeScriptTabId.value = tabId
    scriptTabCursorOffsets[tabId] = info.offset
  }
  scriptCursor.value = info
}

async function openScriptTab(id: string, slotIndex = 1): Promise<boolean> {
  const existingSlot = findWorkspaceTabSlot(id)
  if (existingSlot !== null) {
    activateWorkspaceTab(id)
    const existing = scriptTabById(id)
    if (existing) {
      activeScriptTabId.value = existing.id
      ensureScriptTabLoaded(existing)
      if (existing.kind === 'map' && existing.mapId) {
        emitMapEditorFocus(existing.mapId)
        void ensureMapPreviewLoaded(existing.mapId)
      }
    }
    return true
  }
  if (slotIndex === 1 && !(await prepareMainTab(id))) return false
  let tab = openScriptTabs.value.find((entry) => entry.id === id)
  if (!tab) {
    if (id === 'game') {
      tab = { id, kind: 'game', label: 'Game script' }
    } else if (id.startsWith('library:')) {
      const option = scriptOpenOptions.value.find((entry) => entry.id === id)
      tab = {
        id,
        kind: 'library',
        label: option?.label ?? id,
        readonly: true,
      }
      if (id.endsWith(':game')) void loadLibraryScriptOptions()
    } else {
      const mapId = id.startsWith('map:') ? id.slice(4) : id
      tab = {
        id: `map:${mapId}`,
        kind: 'map',
        mapId,
        label: props.maps.find((entry) => entry.id === mapId)?.name ?? mapId,
      }
    }
    openScriptTabs.value.push(tab)
  }
  addWorkspaceTab(tab.id, slotIndex)
  activeScriptTabId.value = tab.id
  ensureScriptTabLoaded(tab)
  if (tab.kind === 'map' && tab.mapId) {
    emitMapEditorFocus(tab.mapId)
    void ensureMapPreviewLoaded(tab.mapId)
  }
  return true
}

function activateScriptTab(id: string): void {
  activeScriptTabId.value = id
  const tab = openScriptTabs.value.find((entry) => entry.id === id)
  if (tab) ensureScriptTabLoaded(tab)
}

function closeScriptTab(id: string): void {
  const index = openScriptTabs.value.findIndex((entry) => entry.id === id)
  if (index < 0) return
  openScriptTabs.value.splice(index, 1)
  removeWorkspaceTab(id)
  removeFloatingTab(id)
  if (activeScriptTabId.value !== id) return
  const next = openScriptTabs.value[index] ?? openScriptTabs.value[index - 1] ?? null
  activeScriptTabId.value = next?.id ?? null
  if (next) {
    ensureScriptTabLoaded(next)
    activateWorkspaceTab(next.id)
  }
}

function scheduleMapScriptSave(mapId: string): void {
  const pending = mapScriptSaveTimers.get(mapId)
  if (pending) clearTimeout(pending)
  const timer = setTimeout(() => {
    mapScriptSaveTimers.delete(mapId)
    void flushMapScriptSave(mapId)
  }, 500)
  mapScriptSaveTimers.set(mapId, timer)
}

async function flushMapScriptSave(mapId: string): Promise<void> {
  const save = props.saveMapScript
  if (!save) return
  const source = mapScriptDrafts[mapId] ?? ''
  const error = await save(mapId, source)
  if (mapScriptDrafts[mapId] !== source) {
    scheduleMapScriptSave(mapId)
    return
  }
  mapScriptErrors[mapId] = error ?? ''
  if (error) console.error(`[autosave] map script "${mapId}" failed`, error)
}

function onScriptTabChange(tab: ScriptTab, value: string): void {
  if (tab.readonly) return
  if (tab.kind === 'game') {
    onGlobal(value)
    return
  }
  const mapId = tab.mapId ?? ''
  if (mapId === props.map) {
    emit('mapSourceChange', value)
    return
  }
  mapScriptDrafts[mapId] = value
  mapScriptErrors[mapId] = ''
  scheduleMapScriptSave(mapId)
}

function onScriptTabChangeById(id: string | null, value: string): void {
  const tab = scriptTabById(id)
  if (tab) onScriptTabChange(tab, value)
}

function goToScriptErrorForId(id: string | null): void {
  const tab = scriptTabById(id)
  if (!tab) return
  const match = /(?:ligne|line)\s+(\d+)/i.exec(scriptTabError(tab))
  if (!match) return
  scriptSourceRefs.get(tab.id)?.goToLine(Number(match[1]))
}

function insertIntoActiveScript(code: string): void {
  const sourceRef = globalScriptSourceRef.value
  if (sourceRef) {
    sourceRef.insertText(code)
    return
  }
  const tab = activeScriptTab.value
  if (!tab || tab.readonly) return
  const value = scriptTabValue(tab)
  const offset = Math.max(0, Math.min(scriptTabCursorOffsets[tab.id] ?? value.length, value.length))
  scriptTabCursorOffsets[tab.id] = offset + code.length
  onScriptTabChange(tab, `${value.slice(0, offset)}${code}${value.slice(offset)}`)
}

function isMapPreviewTabId(id: string | null): boolean {
  return Boolean(id?.startsWith('map:'))
}

function mapPreviewMapId(tabId: string): string {
  return tabId.slice('map:'.length)
}

function mapPreviewTabId(mapId: string): string {
  return `map:${mapId}`
}

function isImageTabId(id: string | null): boolean {
  return Boolean(id?.startsWith('image:'))
}

function imageTabAssetId(tabId: string): string {
  return tabId.slice('image:'.length)
}

function imageTabId(assetId: string): string {
  return `image:${assetId}`
}

function itemTabId(itemId: string): string {
  return `item:${itemId}`
}

function isItemTabId(id: string | null): boolean {
  return Boolean(id?.startsWith('item:'))
}

function itemTabItemId(tabId: string): string {
  return tabId.slice('item:'.length)
}

function characterTabId(characterId: string): string {
  return `character:${characterId}`
}

function isCharacterTabId(id: string | null): boolean {
  return Boolean(id?.startsWith('character:'))
}

function characterTabCharacterId(tabId: string): string {
  return tabId.slice('character:'.length)
}

function isSoundTabId(id: string | null): boolean {
  return Boolean(id?.startsWith('sound:'))
}

function isDetailDocumentTab(id: string | null): boolean {
  return (
    isItemTabId(id) ||
    isCharacterTabId(id) ||
    isFilterTabId(id) ||
    isVisualEffectTabId(id) ||
    isImageTabId(id) ||
    isSoundTabId(id)
  )
}

function soundTabAssetId(tabId: string): string {
  return tabId.slice('sound:'.length)
}

function soundTabId(assetId: string): string {
  return `sound:${assetId}`
}

function isScriptDockPanelId(id: string): id is ScriptDockPanel {
  return Object.prototype.hasOwnProperty.call(SCRIPT_DOCK_TITLES, id)
}

function workspaceTabLabel(tabId: string): string {
  if (tabId === 'maps') return 'Game'
  if (tabId === 'game-mobs') return 'Mobs & Extras'
  if (tabId === 'admin') return 'Administration'
  if (tabId === 'logs') {
    const count = props.scriptLogs?.length ?? 0
    return count ? `Logs (${count})` : 'Logs'
  }
  if (isMapPreviewTabId(tabId)) {
    const mapId = mapPreviewMapId(tabId)
    return mapNameFor(mapId)
  }
  if (isImageTabId(tabId)) {
    const assetId = imageTabAssetId(tabId)
    return props.loadedTiles.find((tile) => tile.id === assetId)?.name ?? assetId
  }
  if (isSoundTabId(tabId)) {
    const assetId = soundTabAssetId(tabId)
    return props.audioAssets.find((asset) => asset.id === assetId)?.name ?? assetId
  }
  if (isFilterTabId(tabId)) {
    const id = filterTabPresetId(tabId)
    return filterPresetSummary(id)?.name ?? 'New filter'
  }
  if (isVisualEffectTabId(tabId)) {
    const id = visualEffectTabPresetId(tabId)
    return (
      visualEffectMetaCache[id]?.name ??
      props.gameData?.effects.find((effect) => effect.id === id)?.name ??
      visualEffectPresetSummary(id)?.name ??
      'Visual effect'
    )
  }
  if (isItemTabId(tabId)) {
    const itemId = itemTabItemId(tabId)
    return props.scriptItems.find((item) => item.id === itemId)?.name ?? itemId
  }
  if (isCharacterTabId(tabId)) {
    const characterId = characterTabCharacterId(tabId)
    const name = gameNpcs.value.find((npc) => npc.id === characterId)?.name ?? characterId
    return name ? `Character ${name}` : 'Character'
  }
  const sourceTab = scriptTabById(tabId)
  if (sourceTab) return sourceTab.label
  return isScriptDockPanelId(tabId) ? SCRIPT_DOCK_TITLES[tabId] : tabId
}

const editorDocuments = createEditorDocumentRegistry()
provideEditorDocumentRegistry(editorDocuments)

const titleNameEditing = ref(false)
const titleNameDraft = ref('')
const titleNameInput = ref<HTMLInputElement | null>(null)
const titleActionsOpen = ref(false)
const titleActionsRef = ref<HTMLElement | null>(null)

const activeDocumentTabId = computed(() =>
  leftSidebarOpen.value ? null : activeWorkspaceTabId(),
)
const activeDocumentGuard = computed(() => {
  const tabId = activeDocumentTabId.value
  return tabId ? editorDocuments.get(tabId) ?? null : null
})
const activeDocumentName = computed(() => {
  const guard = activeDocumentGuard.value
  return guard?.getName ? guard.getName() : null
})
const activeDocumentKind = computed(() => {
  const guardKind = activeDocumentGuard.value?.getKind?.()
  if (guardKind) return guardKind
  const tabId = activeDocumentTabId.value
  if (!tabId) return ''
  if (isMapPreviewTabId(tabId)) return 'Map'
  if (isImageTabId(tabId)) return 'Image'
  if (isSoundTabId(tabId)) {
    const asset = props.audioAssets.find((entry) => entry.id === soundTabAssetId(tabId))
    return asset?.kind === 'music' ? 'Music' : 'Sound'
  }
  if (isFilterTabId(tabId)) return 'Image filter'
  if (isVisualEffectTabId(tabId)) return 'Visual effect'
  if (isItemTabId(tabId)) return 'Item'
  if (isCharacterTabId(tabId)) return 'Character'
  if (isSourceTabId(tabId)) return 'Script'
  return ''
})

function standardIconForKind(kind: string): string[] {
  switch (kind) {
    case 'Game':
      return SCRIPT_TAB_ICONS['game-script']
    case 'Map':
      return SCRIPT_TAB_ICONS['map-preview']
    case 'Characters':
    case 'Character':
      return SCRIPT_TAB_ICONS['game-characters']
    case 'Mobs':
    case 'Mob':
      return LEFT_SCREEN_TABS.find((screen) => screen.id === 'game-mobs')?.iconPaths ??
        SCRIPT_TAB_ICONS['game-characters']
    case 'Items':
    case 'Item':
      return SCRIPT_TAB_ICONS['game-items']
    case 'Images':
    case 'Image':
      return SCRIPT_TAB_ICONS['library-images']
    case 'Music':
    case 'Sound':
      return SCRIPT_TAB_ICONS['library-audio']
    case 'Effects':
    case 'Effect':
      return SCRIPT_TAB_ICONS['library-effects']
    case 'Playground':
      return SCRIPT_TAB_ICONS['gameplay']
    case 'Script':
      return SCRIPT_TAB_ICONS['game-script']
    default:
      return SCRIPT_TAB_ICONS['game-script']
  }
}

const activeLeftScreen = computed(() =>
  leftSidebarOpen.value
    ? LEFT_SCREEN_TABS.find((screen) => screen.id === scriptSlots[0]?.activeId) ?? null
    : null,
)

/** Left navigation entry that owns the active document, if any. */
function leftScreenForTab(tabId: string | null): LeftScreenTabId | null {
  if (!tabId) return null
  if (
    tabId === 'maps' ||
    tabId === 'game' ||
    tabId === 'game-settings' ||
    isMapPreviewTabId(tabId)
  ) {
    return 'maps'
  }
  if (isCharacterTabId(tabId)) {
    const npc = gameNpcs.value.find((entry) => entry.id === characterTabCharacterId(tabId))
    return npc?.kind === 'npc' ? 'game-mobs' : 'game-characters'
  }
  if (isItemTabId(tabId)) return 'game-items'
  if (isSourceTabId(tabId)) return 'maps'
  if (isImageTabId(tabId)) return 'library-images'
  if (isSoundTabId(tabId)) return 'library-audio'
  if (isFilterTabId(tabId) || isVisualEffectTabId(tabId)) return 'library-effects'
  if (tabId === 'logs' || tabId === 'gameplay') return 'logs'
  if (isLeftScreenTabId(tabId)) return tabId
  return null
}

const activeDocumentLeftScreen = computed<LeftScreenTabId | null>(() => {
  if (leftSidebarOpen.value) return null
  return leftScreenForTab(activeWorkspaceTabId())
})
const activeDocumentIcon = computed(() => activeDocumentGuard.value?.getIcon?.() ?? null)
const titleIconActionAvailable = computed(() => {
  const guard = activeDocumentGuard.value
  return Boolean(guard?.iconAction && (guard.canUseIconAction?.() ?? true))
})
const titleContextStandardIcon = computed(() => {
  if (activeLeftScreen.value) return activeLeftScreen.value.iconPaths
  return standardIconForKind(activeDocumentKind.value || 'Game')
})

function runTitleIconAction(): void {
  if (!titleIconActionAvailable.value) return
  activeDocumentGuard.value?.iconAction?.()
}
const documentTitleEditable = computed(() => Boolean(activeDocumentGuard.value?.setName))
const activeDocumentCanDuplicate = computed(() => {
  const guard = activeDocumentGuard.value
  return Boolean(guard?.duplicate && (guard.canDuplicate?.() ?? true))
})
const activeDocumentCanRemove = computed(() => {
  const guard = activeDocumentGuard.value
  return Boolean(guard?.remove && (guard.canRemove?.() ?? true))
})
const hasActiveDocumentActions = computed(() =>
  activeDocumentCanDuplicate.value || activeDocumentCanRemove.value,
)

function toggleTitleActions(): void {
  if (!hasActiveDocumentActions.value) return
  titleActionsOpen.value = !titleActionsOpen.value
}

function duplicateActiveDocument(): void {
  titleActionsOpen.value = false
  activeDocumentGuard.value?.duplicate?.()
}

function removeActiveDocument(): void {
  titleActionsOpen.value = false
  activeDocumentGuard.value?.remove?.()
}

function closeTitleActionsOnPointerDown(event: PointerEvent): void {
  if (!(event.target instanceof Node)) return
  if (titleActionsRef.value && !titleActionsRef.value.contains(event.target)) {
    titleActionsOpen.value = false
  }
}

function closeTitleActionsOnKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') titleActionsOpen.value = false
}

function startTitleRename(): void {
  if (!documentTitleEditable.value || activeDocumentName.value === null) return
  titleNameDraft.value = activeDocumentName.value
  titleNameEditing.value = true
  void nextTick(() => {
    titleNameInput.value?.focus()
    titleNameInput.value?.select()
  })
}

function cancelTitleRename(): void {
  titleNameEditing.value = false
  titleNameDraft.value = ''
}

async function commitTitleRename(): Promise<void> {
  if (!titleNameEditing.value) return
  titleNameEditing.value = false
  const tabId = activeDocumentTabId.value
  const guard = tabId ? editorDocuments.get(tabId) : null
  const name = titleNameDraft.value.trim()
  if (!tabId || !guard?.setName || !name) return
  if (name === (guard.getName?.() ?? '')) return
  guard.setName(name)
  await flushEditorDocument(tabId)
}

watch(activeDocumentTabId, () => {
  if (titleNameEditing.value) cancelTitleRename()
  titleActionsOpen.value = false
})

async function flushBeforePublication(): Promise<boolean> {
  const editorsOk = await editorDocuments.flushAll()
  if (!editorsOk) return false
  if (props.flushBeforePublish) return props.flushBeforePublish()
  return true
}
const editorFlushes = new Map<string, Promise<boolean>>()

/** Flushes a tab's autosave without asking the user anything. */
async function flushEditorDocument(tabId: string): Promise<boolean> {
  const existing = editorFlushes.get(tabId)
  if (existing) return existing
  const guard = editorDocuments.get(tabId)
  if (!guard) return true
  const task = (async () => {
    try {
      const flushed = await guard.flush()
      if (!flushed) {
        console.error(`[autosave] failed to flush tab "${workspaceTabLabel(tabId)}"`)
      }
      return flushed
    } catch (error) {
      console.error(`[autosave] failed to flush tab "${workspaceTabLabel(tabId)}"`, error)
      return false
    } finally {
      editorFlushes.delete(tabId)
    }
  })()
  editorFlushes.set(tabId, task)
  return task
}

// Switching the active tab of a slot unmounts the previous editor, so its
// pending autosave is flushed before the switch is applied. No prompt is shown.
const pendingActiveTabGuards = new Map<
  number,
  { from: string; to: string | null }
>()
watch(
  () => scriptSlots.map((slot) => slot.activeId),
  (next, previous) => {
    const changes: Array<{ index: number; from: string; to: string | null }> = []
    for (let index = 0; index < next.length; index++) {
      const from = previous?.[index] ?? null
      const to = next[index] ?? null
      if (from === to) continue
      const pending = pendingActiveTabGuards.get(index)
      if (pending) {
        if (from === pending.to && to === pending.from) continue
        if (from === pending.from && to === pending.to) {
          pendingActiveTabGuards.delete(index)
          continue
        }
        pendingActiveTabGuards.delete(index)
      }
      if (!from || !editorDocuments.get(from)) continue
      changes.push({ index, from, to })
      pendingActiveTabGuards.set(index, { from, to })
      scriptSlots[index]!.activeId = from
    }
    if (!changes.length) return
    void (async () => {
      for (const change of changes) {
        await flushEditorDocument(change.from)
        const pending = pendingActiveTabGuards.get(change.index)
        if (
          !pending ||
          pending.from !== change.from ||
          pending.to !== change.to
        ) {
          continue
        }
        if (!isMapPreviewTabId(change.from)) editorDocuments.remove(change.from)
        if (scriptSlots[change.index]?.activeId !== change.from) {
          pendingActiveTabGuards.delete(change.index)
          continue
        }
        scriptSlots[change.index]!.activeId = change.to
      }
    })()
  },
)

const mapDocumentGuards = new Map<string, () => void>()
watch(
  () => [
    ...scriptSlots.flatMap((slot) => slot.tabs),
    ...floatingScriptTabs.map((entry) => entry.tabId),
  ].filter(isMapPreviewTabId),
  (tabIds) => {
    const present = new Set(tabIds)
    for (const [tabId, unregister] of [...mapDocumentGuards]) {
      if (present.has(tabId)) continue
      unregister()
      mapDocumentGuards.delete(tabId)
    }
    for (const tabId of present) {
      if (mapDocumentGuards.has(tabId)) continue
      const mapId = mapPreviewMapId(tabId)
      mapDocumentGuards.set(
        tabId,
        editorDocuments.register(tabId, {
          flush: async () => {
            const nameSaved = await flushMapNameSave(mapId)
            if (mapId !== props.map) return nameSaved
            return nameSaved && Boolean(await props.saveMapDocument?.(mapId))
          },
          discard: () => {
            clearMapNameTimer(mapId)
            mapNameDirty.delete(mapId)
            if (mapId === props.map) props.discardMapDocument?.(mapId)
          },
          getName: () => mapNameFor(mapId),
          setName: (value) => onMapNameInput(mapId, value),
          duplicate: () => openMapSaveAsDialog(mapId),
          remove: () => requestDeleteCurrentMap(mapId),
          canDuplicate: () => true,
          canRemove: () => props.maps.length > 1,
          getKind: () => 'Map',
        }),
      )
    }
  },
  { immediate: true },
)

function isTabFloating(tabId: string): boolean {
  return floatingScriptTabs.some((entry) => entry.tabId === tabId)
}

function isScriptPanelOpen(panel: ScriptDockPanel): boolean {
  return findWorkspaceTabSlot(panel) !== null || isTabFloating(panel)
}

function isTabOpen(tabId: string): boolean {
  return findWorkspaceTabSlot(tabId) !== null || isTabFloating(tabId)
}

function scriptTabMinSize(tabId: string): { width: number; height: number } {
  if (isMapPreviewTabId(tabId)) return SCRIPT_MAP_PREVIEW_MIN_SIZE
  if (isImageTabId(tabId)) return SCRIPT_IMAGE_EDITOR_MIN_SIZE
  if (isSoundTabId(tabId)) return SCRIPT_SOUND_EDITOR_MIN_SIZE
  if (isFilterTabId(tabId) || isVisualEffectTabId(tabId)) return SCRIPT_IMAGE_EDITOR_MIN_SIZE
  if (isItemTabId(tabId) || isCharacterTabId(tabId)) return SCRIPT_IMAGE_EDITOR_MIN_SIZE
  if (isScriptDockPanelId(tabId)) return SCRIPT_TAB_MIN_SIZES[tabId]
  return SCRIPT_SOURCE_MIN_SIZE
}

function scriptSlotContentStyle(tabId: string | null): Record<string, string> {
  if (!tabId) return {}
  if (isLeftScreenTabId(tabId)) return { minWidth: '0px', minHeight: '0px' }
  // Le gameplay se met à l'échelle de la zone disponible : pas de taille
  // minimale qui forcerait des barres de défilement dans la zone.
  if (tabId === 'gameplay') return { minWidth: '0px', minHeight: '0px' }
  const size = scriptTabMinSize(tabId)
  return {
    minWidth: `${size.width}px`,
    minHeight: `${size.height}px`,
  }
}

function scriptContainerStyle(container: ScriptWorkspaceContainer): Record<string, string> {
  if (container.floating && container.window) {
    return {
      position: 'fixed',
      left: `${container.window.x}px`,
      top: `${container.window.y}px`,
      width: `${container.window.width}px`,
      height: `${container.window.height}px`,
      zIndex: String(container.window.z),
    }
  }
  return {}
}

function onContainerDragOver(event: DragEvent, container: ScriptWorkspaceContainer): void {
  if (container.logicalIndex === 0) return
  if (!container.floating) onScriptSlotDragOver(event, container.logicalIndex)
}

function onContainerDrop(event: DragEvent, container: ScriptWorkspaceContainer): void {
  if (container.logicalIndex === 0) return
  if (!container.floating) onScriptSlotDrop(event, container.logicalIndex)
}

function createPreviewRendererForTab(
  tabId: string,
  canvas: HTMLCanvasElement,
  mapData: MapData,
): MapViewRenderer | null | Promise<MapViewRenderer | null> {
  const mapId = mapPreviewMapId(tabId)
  if (mapId === props.map) return props.createMapPreviewRenderer?.(canvas, mapData) ?? null
  return props.createMapPreviewRendererForMap?.(canvas, mapId, mapData) ?? null
}

let gameplayHostElement: HTMLElement | null = null
function setGameplayHost(element: unknown): void {
  const next = element instanceof HTMLElement ? element : null
  if (next) {
    if (next === gameplayHostElement) return
    gameplayHostElement = next
    props.attachGameplay?.(next)
    return
  }
  if (!gameplayHostElement) return
  gameplayHostElement = null
  void nextTick(() => {
    if (!gameplayHostElement) props.attachGameplay?.(null)
  })
}

let mapPlaygroundHostElement: HTMLElement | null = null
function setMapPlaygroundHost(element: unknown): void {
  const next = element instanceof HTMLElement ? element : null
  if (next) {
    if (next === mapPlaygroundHostElement) return
    mapPlaygroundHostElement = next
    props.attachMapPlayground?.(next)
    return
  }
  if (!mapPlaygroundHostElement) return
  mapPlaygroundHostElement = null
  void nextTick(() => {
    if (!mapPlaygroundHostElement) props.attachMapPlayground?.(null)
  })
}

function removeFloatingTab(tabId: string): void {
  const index = floatingScriptTabs.findIndex((entry) => entry.tabId === tabId)
  if (index >= 0) floatingScriptTabs.splice(index, 1)
}

function focusFloatingTab(tabId: string): void {
  const entry = floatingScriptTabs.find((item) => item.tabId === tabId)
  if (entry) entry.z = ++nextFloatingZ
  if (isLibraryTabId(tabId)) syncLibraryTabView(tabId)
  if (isMapPreviewTabId(tabId)) emitMapEditorFocus(mapPreviewMapId(tabId))
}

function onFloatingDragMove(event: PointerEvent): void {
  if (!floatingDrag || event.pointerId !== floatingDrag.pointerId) return
  const entry = floatingScriptTabs.find((item) => item.tabId === floatingDrag?.tabId)
  if (!entry) return
  entry.x = Math.max(0, Math.min(
    window.innerWidth - entry.width,
    floatingDrag.originX + event.clientX - floatingDrag.startX,
  ))
  entry.y = Math.max(0, Math.min(
    window.innerHeight - entry.height,
    floatingDrag.originY + event.clientY - floatingDrag.startY,
  ))
}

function stopFloatingDrag(event: PointerEvent): void {
  if (!floatingDrag || event.pointerId !== floatingDrag.pointerId) return
  floatingDrag = null
  window.removeEventListener('pointermove', onFloatingDragMove)
  window.removeEventListener('pointerup', stopFloatingDrag)
  window.removeEventListener('pointercancel', stopFloatingDrag)
}

async function openScriptToolTab(
  panel: ScriptDockPanel,
  slotIndex = SCRIPT_PANEL_DEFAULT_SLOTS[panel],
): Promise<void> {
  if (panel === 'game-settings') void loadCharacterLibrary()
  const slot = findWorkspaceTabSlot(panel)
  if (slot !== null) {
    activateWorkspaceTab(panel)
    return
  }
  if (isTabFloating(panel)) {
    focusFloatingTab(panel)
    return
  }
  if (slotIndex !== 0 && !(await prepareMainTab(panel))) return
  addWorkspaceTab(panel, slotIndex)
}

function openLeftScreen(id: LeftScreenTabId): void {
  if (charsetLayerTarget.value) closeCharacterLayerEditor()
  const currentSlot = findWorkspaceTabSlot(id)
  if (currentSlot !== null && currentSlot !== 0) removeWorkspaceTab(id)
  if (isTabFloating(id)) removeFloatingTab(id)
  if (!isScriptDockPanelId(id)) {
    if (findWorkspaceTabSlot(id) === null) addWorkspaceTab(id, 0)
    else activateWorkspaceTab(id)
  } else {
    void openScriptToolTab(id, 0)
  }
  leftSidebarOpen.value = true
}

function toggleLeftScreen(id: LeftScreenTabId): void {
  if (leftSidebarOpen.value && scriptSlots[0]?.activeId === id) {
    leftSidebarOpen.value = false
    return
  }
  openLeftScreen(id)
}

function leftScreenLabel(tabId: string | null): string {
  return LEFT_SCREEN_TABS.find((screen) => screen.id === tabId)?.label ?? ''
}

async function dockScriptPanel(
  panel: ScriptDockPanel,
  slotIndex = SCRIPT_PANEL_DEFAULT_SLOTS[panel],
): Promise<void> {
  removeFloatingTab(panel)
  removeWorkspaceTab(panel)
  const requestedIndex = Math.max(0, Math.min(slotIndex, scriptSlots.length - 1))
  const targetIndex = requestedIndex === 0 && !isLeftScreenTabId(panel) ? 1 : requestedIndex
  if (targetIndex === 1 && !(await prepareMainTab(panel))) return
  scriptSlots[targetIndex]!.tabs.push(panel)
  const visibleIndex = displayedLogicalSlotForTab(panel) ?? targetIndex
  scriptSlots[visibleIndex]!.activeId = panel
  focusedScriptSlotIndex.value = visibleIndex
}

function undockScriptPanel(panel: ScriptDockPanel): void {
  removeWorkspaceTab(panel)
  removeFloatingTab(panel)
}

function toggleScriptDock(menu: 'commands' | 'variables'): void {
  if (menu !== 'commands') return
  if (isScriptPanelOpen(menu)) {
    undockScriptPanel(menu)
    return
  }
  void dockScriptPanel(menu)
}

async function ensureMapPreviewLoaded(mapId: string): Promise<void> {
  if (mapId === props.map) {
    if (props.mapSize) mapPreviewSizes[mapId] = { ...props.mapSize }
    if (props.mapSpawn) mapPreviewSpawns[mapId] = { ...props.mapSpawn }
    return
  }
  if (mapPreviewSizes[mapId] || mapPreviewLoading[mapId]) return
  mapPreviewLoading[mapId] = true
  try {
    const loadedMap = await props.gameData?.loadMapData(mapId)
    if (loadedMap?.size) {
      mapPreviewSizes[mapId] = {
        width: loadedMap.size.x,
        height: loadedMap.size.y,
      }
    }
    if (loadedMap?.spawn) mapPreviewSpawns[mapId] = { ...loadedMap.spawn }
  } catch {
    // Keep the fallback size when the map cannot be loaded.
  } finally {
    mapPreviewLoading[mapId] = false
  }
}

function mapPreviewSizeForId(mapId: string): { width: number; height: number } {
  return mapPreviewSizes[mapId]
    ?? (mapId === props.map ? props.mapSize ?? scriptMapSize.value : { width: 48, height: 32 })
}

function mapPreviewSpawnForId(mapId: string): { x: number; y: number; floor: number } | null {
  if (mapId === props.map && props.mapSpawn) return props.mapSpawn
  return mapPreviewSpawns[mapId] ?? null
}

function emitMapEditorFocus(mapId: string): void {
  if (mapId !== props.map) emit('mapChange', mapId)
}

/** Attache l'éditeur à la fenêtre de carte active (ou visible à défaut). */
function attachActiveMapEditor(): void {
  const candidates = [
    scriptSlots[focusedScriptSlotIndex.value]?.activeId ?? null,
    ...scriptSlots.map((slot) => slot.activeId),
    ...floatingScriptTabs.map((entry) => entry.tabId),
  ]
  for (const tabId of candidates) {
    if (!tabId || !isMapPreviewTabId(tabId)) continue
    emitMapEditorFocus(mapPreviewMapId(tabId))
    return
  }
}

const mapSaveAsDialogOpen = ref(false)
const mapSaveAsNameDraft = ref('')
const mapSaveAsMapId = ref('')
const mapDeleteDialogOpen = ref(false)
const mapDeleteMapId = ref('')
const newMapDialogOpen = ref(false)
const newMapSizeDraft = ref({ x: 24, y: 18 })
const gameMapDeleteTarget = ref<{ id: string; name: string } | null>(null)

function mapNameFor(mapId: string): string {
  return mapNameDrafts[mapId] ?? props.maps.find((entry) => entry.id === mapId)?.name ?? mapId
}

function clearMapNameTimer(mapId: string): void {
  const pending = mapNameSaveTimers.get(mapId)
  if (!pending) return
  clearTimeout(pending)
  mapNameSaveTimers.delete(mapId)
}

function onMapNameInput(mapId: string, value: string): void {
  mapNameDrafts[mapId] = value.slice(0, 80)
  mapNameDirty.add(mapId)
  clearMapNameTimer(mapId)
  const timer = setTimeout(() => {
    mapNameSaveTimers.delete(mapId)
    void flushMapNameSave(mapId)
  }, 500)
  mapNameSaveTimers.set(mapId, timer)
}

async function flushMapNameSave(mapId: string): Promise<boolean> {
  clearMapNameTimer(mapId)
  if (!mapNameDirty.has(mapId)) return true
  const draft = mapNameDrafts[mapId] ?? mapNameFor(mapId)
  const name = draft.trim().slice(0, 80)
  if (!name) {
    console.error(`[autosave] map "${mapId}" rename failed: a name is required`)
    return false
  }
  if (!props.renameMapDocument) {
    console.error(`[autosave] map "${mapId}" rename failed: no save handler`)
    return false
  }
  try {
    const saved = await props.renameMapDocument(mapId, name)
    if (!saved) {
      console.error(`[autosave] map "${mapId}" rename failed`, { name })
      return false
    }
    if ((mapNameDrafts[mapId] ?? '').trim() === name) {
      mapNameDrafts[mapId] = name
      mapNameDirty.delete(mapId)
    }
    return true
  } catch (error) {
    console.error(`[autosave] map "${mapId}" rename failed`, error)
    return false
  }
}

watch(
  () => props.maps.map((entry) => `${entry.id}:${entry.name}`).join('|'),
  () => {
    for (const mapId of Object.keys(mapNameDrafts)) {
      if (!mapNameDirty.has(mapId)) delete mapNameDrafts[mapId]
    }
  },
)

function isCurrentMapTab(tabId: string | null): boolean {
  return mapPreviewMapId(tabId || '') === props.map
}

function focusMapTab(tabId: string | null): void {
  const mapId = mapPreviewMapId(tabId || '')
  if (mapId && mapId !== props.map) emitMapEditorFocus(mapId)
}

function openMapSaveAsDialog(mapId: string): void {
  mapSaveAsMapId.value = mapId
  mapSaveAsNameDraft.value = `${mapNameFor(mapId)} copy`
  mapSaveAsDialogOpen.value = true
}

async function confirmMapSaveAs(): Promise<boolean> {
  if (!props.saveMapDocumentAs) return false
  const mapId = mapSaveAsMapId.value
  const name = mapSaveAsNameDraft.value.trim() || `${mapNameFor(mapId)} copy`
  mapSaveAsDialogOpen.value = false
  await flushMapNameSave(mapId)
  const newId = await props.saveMapDocumentAs(mapId, name)
  if (!newId) {
    console.error(`[autosave] map "${mapId}" duplicate failed`, { name })
    return false
  }
  await openMapPreview(newId)
  return true
}

function requestDeleteCurrentMap(mapId: string): void {
  mapDeleteMapId.value = mapId
  mapDeleteDialogOpen.value = true
}

async function confirmDeleteCurrentMap(): Promise<void> {
  mapDeleteDialogOpen.value = false
  if (!props.deleteMapDocument) return
  const mapId = mapDeleteMapId.value
  const deleted = await props.deleteMapDocument(mapId)
  if (!deleted) {
    console.error(`[autosave] map "${mapId}" delete failed`)
    return
  }
  await closeWorkspaceTab(mapPreviewTabId(mapId), { force: true })
}

function openNewMapDialog(): void {
  newMapSizeDraft.value = { x: 24, y: 18 }
  newMapDialogOpen.value = true
}

function createNewMapFromDialog(): void {
  const name = `Map ${props.maps.length + 1}`
  newMapDialogOpen.value = false
  emit('createMap', {
    name,
    size: {
      x: Math.max(1, Math.min(256, Math.round(newMapSizeDraft.value.x) || 24)),
      y: Math.max(1, Math.min(256, Math.round(newMapSizeDraft.value.y) || 18)),
    },
  })
}

function isGameMapBrowserEntry(id: string): boolean {
  return isMapPreviewTabId(id)
}

function askDeleteGameMap(entry: { id: string; label: string }): void {
  if (props.maps.length <= 1) return
  gameMapDeleteTarget.value = { id: mapPreviewMapId(entry.id), name: entry.label }
}

function confirmDeleteGameMap(): void {
  const target = gameMapDeleteTarget.value
  gameMapDeleteTarget.value = null
  if (target) emit('deleteMap', target.id)
}

async function openMapPreview(
  mapId: string,
  slotIndex = 1,
  view?: MapDocumentView,
): Promise<boolean> {
  const inheritedView = view ?? lastMapDocumentView.value
  const opened = await openScriptTab(mapPreviewTabId(mapId), slotIndex)
  if (!opened) return false
  setMapDocumentView(mapPreviewTabId(mapId), inheritedView)
  void ensureMapPreviewLoaded(mapId)
  return true
}

async function openWorkspaceMenuTab(id: string, targetSlot?: number): Promise<void> {
  if (isLeftScreenTabId(id)) {
    openLeftScreen(id)
    return
  }
  if (isMapPreviewTabId(id)) {
    await openMapPreview(mapPreviewMapId(id), targetSlot ?? 1)
    return
  }
  if (id === 'game' || (id.startsWith('library:') && id.endsWith(':game'))) {
    await openScriptTab(id, targetSlot ?? 1)
    return
  }
  if (isScriptDockPanelId(id)) {
    await openScriptToolTab(id, targetSlot)
    return
  }
  await openScriptTab(id, targetSlot ?? 1)
}

async function openMapBrowserEntry(id: string): Promise<void> {
  if (!isMapPreviewTabId(id)) {
    await openWorkspaceMenuTab(id)
    return
  }
  await openMapPreview(mapPreviewMapId(id))
}

async function openImageTab(assetId: string): Promise<void> {
  const tabId = imageTabId(assetId)
  leftSidebarOpen.value = false
  if (findWorkspaceTabSlot(tabId) !== null) {
    activateWorkspaceTab(tabId)
    return
  }
  if (isTabFloating(tabId)) {
    focusFloatingTab(tabId)
    return
  }
  if (!(await prepareMainTab(tabId))) return
  addWorkspaceTab(tabId, 1)
}

async function openSoundTab(assetId: string): Promise<void> {
  const tabId = soundTabId(assetId)
  if (findWorkspaceTabSlot(tabId) !== null) {
    activateWorkspaceTab(tabId)
    return
  }
  if (isTabFloating(tabId)) {
    focusFloatingTab(tabId)
    return
  }
  if (!(await prepareMainTab(tabId))) return
  addWorkspaceTab(tabId, 1)
}

function imageTabAssetExists(tabId: string | null): boolean {
  return isImageTabId(tabId) && props.loadedTiles.some((tile) => tile.id === imageTabAssetId(tabId!))
}

function soundTabAssetExists(tabId: string | null): boolean {
  return isSoundTabId(tabId) && props.audioAssets.some((asset) =>
    asset.id === soundTabAssetId(tabId!) &&
    (asset.source.type === 'zzfx' || asset.source.type === 'zzfx-sequence'),
  )
}

function setScriptMapPreview(mapId: string, element: unknown): void {
  if (mapId !== props.map) return
  scriptMapPreview.value = element as InstanceType<typeof MapView> | null
}

function onMapEditorPreviewPointerDown(event: PointerEvent, mapId: string): void {
  if (mapId !== props.map) {
    emitMapEditorFocus(mapId)
    props.bindMapEditorPreview?.(null, mapId)
    return
  }
  props.bindMapEditorPreview?.(scriptMapPreview.value, mapId)
  emit('paintPointerDown', event)
}

function onMapDocumentPreviewPointerDown(event: PointerEvent, tabId: string): void {
  if (mapDocumentModeFor(tabId) === 'map') {
    onMapEditorPreviewPointerDown(event, mapPreviewMapId(tabId))
    return
  }
  if (isMapDocumentInspectVisible(tabId)) onScriptMapPointerDown(event)
}

function moveWorkspaceTab(tabId: string, targetSlotIndex: number, beforeTabId: string | null = null): void {
  if (!scriptSlots[targetSlotIndex] || targetSlotIndex === 0 || targetSlotIndex === 2) return
  const origin = findWorkspaceTabSlot(tabId)
  if (origin === 0) return
  if (origin === null) {
    if (!isTabFloating(tabId)) return
    removeFloatingTab(tabId)
  } else {
    if (origin === targetSlotIndex && beforeTabId === tabId) return
    removeWorkspaceTab(tabId)
  }
  const target = scriptSlots[targetSlotIndex]!
  let insertIndex = beforeTabId ? target.tabs.indexOf(beforeTabId) : -1
  if (insertIndex < 0) insertIndex = target.tabs.length
  target.tabs.splice(insertIndex, 0, tabId)
  target.activeId = tabId
  const visibleIndex = displayedLogicalSlotForTab(tabId) ?? targetSlotIndex
  focusedScriptSlotIndex.value = visibleIndex
  if (isSourceTabId(tabId)) activateScriptTab(tabId)
  else if (isMapPreviewTabId(tabId)) void ensureMapPreviewLoaded(mapPreviewMapId(tabId))
}

function activeWorkspaceTabId(): string | null {
  const preferred = leftSidebarOpen.value ? 0 : 1
  const slot = scriptSlots[preferred]
  const activeId = slot?.activeId ?? slot?.tabs[0] ?? null
  if (activeId) return activeId
  const fallback = scriptSlots[preferred === 0 ? 1 : 0]
  return fallback?.activeId ?? fallback?.tabs[0] ?? null
}

async function closeActiveWorkspaceWindow(): Promise<void> {
  if (charsetLayerTarget.value) {
    closeCharacterLayerEditor()
    return
  }
  if (!hasOpenWorkspaceWindows.value) return
  const tabId = activeWorkspaceTabId()
  if (!tabId) return
  await closeWorkspaceTab(tabId)
  if (isTabOpen(tabId)) return
  if (leftSidebarOpen.value && !scriptSlots[0]?.tabs.length) {
    leftSidebarOpen.value = false
  }
  if (!hasOpenWorkspaceWindows.value) return
  if (!leftSidebarOpen.value && !scriptSlots[1]?.tabs.length && scriptSlots[0]?.tabs.length) {
    leftSidebarOpen.value = true
  }
}

async function closeWorkspaceTab(tabId: string, options: { force?: boolean } = {}): Promise<void> {
  if (!options.force) await flushEditorDocument(tabId)
  else editorDocuments.get(tabId)?.discard?.()
  editorDocuments.remove(tabId)
  performCloseWorkspaceTab(tabId)
}

function performCloseWorkspaceTab(tabId: string): void {
  if (isSourceTabId(tabId)) {
    closeScriptTab(tabId)
    return
  }
  removeWorkspaceTab(tabId)
  removeFloatingTab(tabId)
}

function replaceWorkspaceTabId(oldId: string, newId: string): void {
  if (oldId === newId) return
  editorDocuments.move(oldId, newId)
  for (const slot of scriptSlots) {
    const index = slot.tabs.indexOf(oldId)
    if (index >= 0) slot.tabs[index] = newId
    if (slot.activeId === oldId) slot.activeId = newId
  }
  const floating = floatingScriptTabs.find((entry) => entry.tabId === oldId)
  if (floating) floating.tabId = newId
  if (activeScriptTabId.value === oldId) activeScriptTabId.value = newId
}

function onScriptTabDragEnd(): void {
  draggedScriptTabId.value = null
  dragOverScriptTabId.value = null
  dragOverScriptSlotIndex.value = null
}

function onScriptSlotDragOver(event: DragEvent, slotIndex: number): void {
  if (!draggedScriptTabId.value || slotIndex === 0 || slotIndex === 2) return
  event.preventDefault()
  dragOverScriptSlotIndex.value = slotIndex
  dragOverScriptTabId.value = null
}

function onScriptSlotDrop(event: DragEvent, slotIndex: number): void {
  if (slotIndex === 0 || slotIndex === 2) return
  event.preventDefault()
  const tabId = draggedScriptTabId.value ?? event.dataTransfer?.getData('text/plain') ?? null
  if (tabId) moveWorkspaceTab(tabId, slotIndex)
  onScriptTabDragEnd()
}

const scriptMapSize = computed(() => props.mapSize ?? { width: 48, height: 32 })

const scriptMapScriptCells = computed(() => {
  const cells = new Map<string, { x: number; y: number }>()
  for (const tile of props.sourceTiles) {
    if (tile.floor === props.paintFloor && (tile.walk || tile.interact)) {
      cells.set(`${tile.x},${tile.y}`, { x: tile.x, y: tile.y })
    }
  }
  return [...cells.values()]
})

function onScriptMapPointerDown(event: PointerEvent): void {
  if (event.button !== 0) return
  if (
    event.target instanceof Element &&
    event.target.closest('.map-preview-menu')
  ) {
    return
  }
  const cell = scriptMapPreview.value?.cellAtClient(event.clientX, event.clientY)
  if (!cell || cell.x < 0 || cell.y < 0) return
  scriptMapMenuOpen.value = true
  emit('navigate', { x: cell.x, y: cell.y, floor: props.paintFloor })
}

function openScriptTileInfo(): void {
  scriptMapMenuOpen.value = false
  scriptMapTileInfoOpen.value = true
}

function onMapTileInfoPaintTool(tool: PaintToolId): void {
  scriptMapMenuOpen.value = false
  scriptMapTileInfoOpen.value = false
  emit('paintTool', tool)
}

/** Ouvre le script de la case sélectionnée et place le curseur dans sa fonction. */
async function revealTileScript(kind: 'walk' | 'interact'): Promise<void> {
  scriptMapMenuOpen.value = false
  const tabId = mapPreviewTabId(props.map)
  if (!(await openMapPreview(props.map))) return
  setMapDocumentMode(tabId, 'code')
  await nextTick()
  const name = tileScriptName(kind)
  let position = sourceFunctionBodyPosition(name)
  if (!position) {
    const current = kind === 'walk' ? walk.value : interact.value
    if (!current.trim()) {
      if (kind === 'walk') walk.value = '// TODO'
      else interact.value = '// TODO'
      emitScripts()
      await nextTick()
      position = sourceFunctionBodyPosition(name)
    }
  }
  if (position) {
    globalScriptSourceRef.value?.goToLine(position.line, position.column)
  }
}

function onScriptMapTileAction(action: 'interact' | 'walk' | 'edit'): void {
  if (action === 'edit') {
    openScriptTileInfo()
    return
  }
  void revealTileScript(action)
}

function formatScriptLogTime(time: number): string {
  return new Date(time).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

function toggleScriptLogs(): void {
  scriptLogsOpen.value = !scriptLogsOpen.value
}

function submitScriptExpression(): void {
  const source = scriptExpressionDraft.value.trim()
  if (!source) return
  scriptExpressionDraft.value = ''
  emit('runExpression', source)
}

/** Appel `play(...)`/`stop(...)` reconnu sous le curseur. */
const scriptStringRef = computed(() => {
  const ref = scriptCursor.value?.stringRef
  return ref && (ref.call === 'play' || ref.call === 'stop') ? ref : null
})

function previewScriptAsset(asset: ScriptAssetOption): void {
  if (asset.effect) {
    playEffectPreview(asset.effect)
    return
  }
  if (asset.audio) toggleAudio(asset.audio)
}

function openScriptAssetPicker(
  mode: 'replace' | 'insert',
  ref: ScriptStringRef | null = null,
  replace: ScriptAssetReplace | null = null,
): void {
  scriptItemPickerOpen.value = false
  scriptAssetPickerMode.value = mode
  scriptAssetPickerRef.value = mode === 'replace' ? ref ?? scriptStringRef.value : null
  scriptAssetReplace.value = mode === 'replace' ? replace : null
  scriptAssetSearch.value = ''
  scriptAssetPickerOpen.value = true
}

/** Actions des petites pastilles affichées dans le code, après un asset. */
function onScriptAssetAction(
  action: ScriptAssetAction,
  ref: ScriptStringRef,
  replace?: ScriptAssetReplace,
): void {
  if (ITEM_CALLS.has(ref.call)) {
    if (action === 'change') openScriptItemPicker(ref, replace ?? null)
    return
  }
  if (action === 'change') {
    openScriptAssetPicker('replace', ref, replace ?? null)
    return
  }
  const asset = scriptAssetOptions.value.find((item) => item.id === ref.value)
  if (asset) previewScriptAsset(asset)
}

function onScriptItemAction(ref: ScriptStringRef, replace?: ScriptAssetReplace): void {
  openScriptItemPicker(ref, replace ?? null)
}

function openScriptItemPicker(ref: ScriptStringRef, replace: ScriptAssetReplace | null): void {
  scriptAssetPickerOpen.value = false
  scriptItemPickerRef.value = ref
  scriptItemReplace.value = replace
  scriptItemPickerOpen.value = true
}

function closeScriptItemPicker(): void {
  scriptItemPickerOpen.value = false
  scriptItemPickerRef.value = null
  scriptItemReplace.value = null
}

function chooseScriptItem(item: AssetPickerItem): void {
  if (scriptItemReplace.value) {
    scriptItemReplace.value(item.id)
  } else if (scriptItemPickerRef.value) {
    activeScriptSourceRef.value?.replaceRange(
      scriptItemPickerRef.value.from,
      scriptItemPickerRef.value.to,
      item.id,
    )
  }
  closeScriptItemPicker()
}

function closeScriptAssetPicker(): void {
  scriptAssetPickerOpen.value = false
  scriptAssetReplace.value = null
  stopPreviewAudio()
  stopPreviewEffect()
}

function previewScriptPickerItem(item: AssetPickerItem): void {
  const asset = scriptAssetOptions.value.find(
    (entry) => entry.id === item.id && entry.kind === item.kind,
  )
  if (asset) previewScriptAsset(asset)
}

function chooseScriptPickerItem(item: AssetPickerItem): void {
  const asset = scriptAssetOptions.value.find(
    (entry) => entry.id === item.id && entry.kind === item.kind,
  )
  if (asset) chooseScriptAsset(asset)
}

function chooseScriptAsset(asset: ScriptAssetOption): void {
  const ref = scriptAssetPickerRef.value ?? scriptStringRef.value
  if (scriptAssetPickerMode.value === 'replace' && scriptAssetReplace.value) {
    scriptAssetReplace.value(asset.id)
  } else if (scriptAssetPickerMode.value === 'replace' && ref) {
    activeScriptSourceRef.value?.replaceRange(ref.from, ref.to, asset.id)
  } else if (activeScriptSourceRef.value) {
    activeScriptSourceRef.value.insertText(`play("${asset.id}")`)
  } else {
    insertIntoActiveScript(`play("${asset.id}")`)
  }
  closeScriptAssetPicker()
}

/** Bouton ▶ sur une ligne `function on_tile_x_y_walk(...)`. */
async function onScriptRunFunction(request: ScriptTestRequest): Promise<void> {
  revealScriptPlayground(activeWorkspaceTabId())
  await nextTick()
  emit('testScript', request)
}

/** Bouton ▶ d’un déclencheur de case : affiche le playground avant de l’exécuter. */
async function onScriptTestRequest(request: ScriptTestRequest): Promise<void> {
  revealScriptPlayground(activeWorkspaceTabId())
  await nextTick()
  emit('testScript', request)
}

let lastFunctionCursor = ''

/** Depuis un clic de case, amène le curseur sur son walk trigger, sinon interact. */
async function revealTileFunction(tile: { x: number; y: number; floor?: number }): Promise<void> {
  const floor = tile.floor ?? props.paintFloor
  const tabId = mapPreviewTabId(props.map)
  if (!(await openMapPreview(props.map))) return
  setMapDocumentMode(tabId, 'code')
  await nextTick()
  const suffix = floor === 0 ? '' : floor < 0 ? `_m${-floor}` : `_${floor}`
  const base = `on_tile_${tile.x}_${tile.y}${suffix}`
  const npcBase = `on_pnj_${tile.x}_${tile.y}${suffix}`
  const candidates: Array<{ name: string; kind: ScriptFunctionTarget['kind'] }> = [
    { name: `${base}_walk`, kind: 'walk' },
    { name: `${base}_interact`, kind: 'interact' },
    { name: `${npcBase}_spawn`, kind: 'npc-spawn' },
    { name: `${npcBase}_interact`, kind: 'npc-interact' },
  ]
  for (const candidate of candidates) {
    const position = sourceFunctionLine(candidate.name)
    if (position === null) continue
    const key = `${candidate.kind}:${tile.x},${tile.y},${floor}`
    if (key === lastFunctionCursor) return
    lastFunctionCursor = key
    globalScriptSourceRef.value?.goToLine(position)
    return
  }
}

function emitScripts(): void {
  emit('change', { walk: walk.value, interact: interact.value })
}

function onWalk(value: string): void {
  walk.value = value
  emitScripts()
}

function onInteract(value: string): void {
  interact.value = value
  emitScripts()
}

/** Suffixe utilisé dans les noms de scripts par étage. */
function scriptSuffix(): string {
  if (props.paintFloor === 0) return ''
  return props.paintFloor < 0 ? `_m${-props.paintFloor}` : `_${props.paintFloor}`
}

function tileScriptName(kind: 'walk' | 'interact'): string {
  return `on_tile_${props.tile.x}_${props.tile.y}${scriptSuffix()}_${kind}`
}

/** Ligne du source de carte correspondant à une fonction, si présente. */
function sourceFunctionLine(name: string): number | null {
  const pattern = new RegExp(`^\\s*function\\s+${name}\\s*\\(`)
  const lines = currentSource.value.split('\n')
  const index = lines.findIndex((line) => pattern.test(line))
  return index < 0 ? null : index + 1
}

/** Première ligne du corps de la fonction, sur son premier caractère utile. */
function sourceFunctionBodyPosition(
  name: string,
): { line: number; column: number } | null {
  const functionLine = sourceFunctionLine(name)
  if (functionLine === null) return null
  const lines = currentSource.value.split('\n')
  // `functionLine` est en base 1 : l'index du tableau est la ligne suivante.
  const text = lines[functionLine] ?? ''
  const column = text.search(/\S/)
  if (column < 0) return { line: functionLine + 1, column: 0 }
  return { line: functionLine + 1, column }
}

async function createCaseScript(kind: 'walk' | 'interact'): Promise<void> {
  // Un commentaire suffit à matérialiser le script sans exécuter d'action.
  const starter = '// TODO'
  if (kind === 'walk') walk.value = starter
  else interact.value = starter
  emitScripts()
  // Le parent régénère le source ; on attend la nouvelle prop avant de
  // placer le curseur sur le premier slash du commentaire.
  await nextTick()
  const position = sourceFunctionBodyPosition(tileScriptName(kind))
  if (position) scriptSourceRef.value?.goToLine(position.line, position.column)
}

/** Bouton Interact/Walk : crée le script absent, sinon va à sa ligne. */
function onCaseScript(kind: 'walk' | 'interact'): void {
  const exists = kind === 'walk' ? Boolean(walk.value.trim()) : Boolean(interact.value.trim())
  if (!exists) {
    void createCaseScript(kind)
    return
  }
  const position = sourceFunctionBodyPosition(tileScriptName(kind))
  if (position) scriptSourceRef.value?.goToLine(position.line, position.column)
}

function onGlobal(value: string): void {
  globalDraft.value = value
  emit('globalChange', value)
}

const currentSource = computed(() => props.mapSource)

function emitPaintTool(tool: PaintToolId): void {
  emit('paintTool', tool)
}

function choosePaintTool(tool: PaintToolId): void {
  emitPaintTool(tool)
}

function showScripts(): void {
  const tabId = mapPreviewTabId(props.map)
  void openMapPreview(props.map)
  setMapDocumentMode(tabId, 'code')
}

async function openFileTab(tabId: string): Promise<void> {
  if (findWorkspaceTabSlot(tabId) !== null) {
    activateWorkspaceTab(tabId)
    return
  }
  if (isTabFloating(tabId)) {
    focusFloatingTab(tabId)
    return
  }
  if (!(await prepareMainTab(tabId))) return
  addWorkspaceTab(tabId, 1)
}

function showItem(id: string): void {
  focusedItemId.value = id
  void openFileTab(itemTabId(id))
}

function openItemEditor(id: string): void {
  showItem(id)
}

function openCharacterEditor(id: string): void {
  focusNpcId.value = id
  void openFileTab(characterTabId(id))
}

function onItemDocumentDeleted(id: string): void {
  void closeWorkspaceTab(itemTabId(id), { force: true })
  itemsRevision.value += 1
}

function onItemDocumentChanged(): void {
  itemsRevision.value += 1
}

function onCharacterDocumentDeleted(id: string): void {
  void closeWorkspaceTab(characterTabId(id), { force: true })
  emit('npcsChanged')
}

function onCharacterDocumentChanged(): void {
  emit('npcsChanged')
}

function openMapEditor(mapId: string): void {
  void openMapPreview(mapId)
}

function openNpcSheet(id: string): void {
  openCharacterEditor(id)
}

function imageToDataUrl(image: unknown): string | null {
  if (image instanceof HTMLCanvasElement) return image.toDataURL('image/png')
  if (image instanceof HTMLImageElement) {
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth || image.width
    canvas.height = image.naturalHeight || image.height
    const context = canvas.getContext('2d')
    if (!context) return null
    context.drawImage(image, 0, 0)
    return canvas.toDataURL('image/png')
  }
  return null
}

async function loadNpcPortraits(): Promise<void> {
  for (const npc of gameNpcs.value) {
    if (npcPortraits[npc.id]) continue
    try {
      npcPortraits[npc.id] = await loadCharacterPortrait(npc.appearance, props.gameId)
    } catch {
      // Portrait indisponible : on garde l'icône générique.
    }
  }
}

async function ensureNpcSprite(id: string): Promise<void> {
  if (!id || npcSprites[id] || npcSpritesLoading.has(id)) return
  const npc = gameNpcs.value.find((entry) => entry.id === id)
  if (!npc) return
  npcSpritesLoading.add(id)
  try {
    const loaded = await loadPlayerFrames(npc.appearance, props.gameId)
    const frames = loaded.frames
    const frame = frames.directions.down[1] ?? frames.directions.down[0]
    const url = imageToDataUrl(frame?.image)
    if (url) {
      npcSprites[id] = {
        url,
        w: frames.frameWidth,
        h: frames.frameHeight,
        anchorX: frames.anchor.x,
        anchorY: frames.anchor.y,
      }
    }
  } catch {
    // Sprite indisponible : le fantôme n'est pas affiché.
  } finally {
    npcSpritesLoading.delete(id)
  }
}

async function refreshGameNpcs(): Promise<void> {
  const file = await props.gameData?.loadNpcCatalog()
  if (file) {
    gameNpcs.value = file.npcs
    void loadNpcPortraits()
    const npcId = props.cloneLayers.npc.npcId
    if (npcId) void ensureNpcSprite(npcId)
  }
}

function assignNpcToTile(characterId: string): void {
  emit('assignNpc', characterId)
}

function removeNpcFromTile(): void {
  emit('removeNpc')
}

function changeNpcScripts(slots: { interact: string; movement: string }): void {
  emit('npcScripts', slots)
}

function editTileOnMap(): void {
  void openScriptToolTab('game-settings')
}

defineExpose({
  showScripts,
  revealTileFunction,
  showItem,
  runTileScript: onCaseScript,
  editTileOnMap,
})

function onWorkspaceShortcutKeydown(event: KeyboardEvent): void {
  if (!props.visible) return
  if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (event.key.toLowerCase() !== 'w') return
  event.preventDefault()
  event.stopPropagation()
  const activeId = scriptSlots[focusedScriptSlotIndex.value]?.activeId ?? null
  if (activeId) void closeWorkspaceTab(activeId)
}

function onKeydown(event: KeyboardEvent): void {
  if (!props.visible) return
  if (event.key !== 'Escape') return
  // L'éditeur bitmap a son propre Échap ; un champ de saisie garde le sien.
  if (document.querySelector('.asset-editor')) return
  if (scriptAssetPickerOpen.value) {
    closeScriptAssetPicker()
    return
  }
  if (workspaceTabMenu.value) {
    workspaceTabMenu.value = null
    return
  }
  if (scriptSlotAddMenu.value) {
    scriptSlotAddMenu.value = null
    return
  }
  const target = event.target
  if (target instanceof HTMLElement && target.closest('input, textarea, [contenteditable="true"]')) return
  if (storeyMenuOpen.value) {
    storeyMenuOpen.value = false
    return
  }
  if (previewLayersMenuOpen.value) {
    previewLayersMenuOpen.value = false
    return
  }
  if (multiToolMenuOpen.value) {
    multiToolMenuOpen.value = false
    return
  }
  if (mapLayerToolMenuOpen.value) {
    mapLayerToolMenuOpen.value = false
    return
  }
  if (shapeMenuOpen.value) {
    shapeMenuOpen.value = false
    return
  }
  if (mapZoomMenuOpen.value) {
    mapZoomMenuOpen.value = false
    return
  }
  if (openPicker.value) {
    openPicker.value = null
    return
  }
  if (titleOpen.value) {
    titleOpen.value = false
    return
  }
  event.preventDefault()
  emit('close')
}

// --- Persistance des réglages de l'IDE -----------------------------------
const IDE_SETTINGS_KEY = 'codefun.ide.settings.v1'
let ideSettingsSaveTimer: ReturnType<typeof setTimeout> | undefined

interface IdeSettingsSnapshot {
  version: 1
  zoom: number
  splitters: {
    mapContentPercent: number
    scriptSourcePercent: number
    tileInfoPercent: number
  }
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
}

function restoreIdeSettings(): void {
  let raw: unknown = null
  try {
    const stored = localStorage.getItem(IDE_SETTINGS_KEY)
    raw = stored ? JSON.parse(stored) : null
  } catch {
    raw = null
  }
  if (!raw || typeof raw !== 'object') return
  const data = raw as Partial<IdeSettingsSnapshot>

  mapZoom.value = clampNumber(data.zoom, 0.25, 2, 1)
  if (data.splitters && typeof data.splitters === 'object') {
    mapContentPercent.value = clampNumber(data.splitters.mapContentPercent, 10, 90, 34)
    scriptSourcePercent.value = clampNumber(data.splitters.scriptSourcePercent, 10, 90, 66)
    tileInfoPercent.value = clampNumber(data.splitters.tileInfoPercent, 10, 90, 32)
  }
}

function sameIdeRoute(a: IdeRoute, b: IdeRoute): boolean {
  if (a.screen !== b.screen) return false
  if (a.screen === 'libraryScript' && b.screen === 'libraryScript') {
    return a.libraryId === b.libraryId && a.mapId === b.mapId
  }
  if (a.screen === 'list' && b.screen === 'list') return a.list === b.list
  if (a.screen === 'character' && b.screen === 'character') {
    return a.list === b.list && a.id === b.id
  }
  if (a.screen === 'item' && b.screen === 'item') return a.itemId === b.itemId
  if (a.screen === 'sound' && b.screen === 'sound') return a.assetId === b.assetId
  if (a.screen === 'characterLayer' && b.screen === 'characterLayer') {
    return a.setId === b.setId && a.folder === b.folder && a.file === b.file
  }
  if (a.screen === 'map' && b.screen === 'map') {
    return a.mapId === b.mapId && (a.view ?? 'design') === (b.view ?? 'design')
  }
  if (a.screen === 'image' && b.screen === 'image') return a.assetId === b.assetId
  if (a.screen === 'effect' && b.screen === 'effect') return a.effectId === b.effectId
  return true
}

async function applyIdeRoute(route: IdeRoute): Promise<void> {
  if (route.screen !== 'characterLayer' && charsetLayerTarget.value) {
    closeCharacterLayerEditor()
  }
  if (route.screen === 'gameScript') {
    leftSidebarOpen.value = false
    await openScriptTab('game', 1)
    return
  }
  if (route.screen === 'libraryScript') {
    leftSidebarOpen.value = false
    await openScriptTab(libraryScriptTabId(route.libraryId, route.mapId), 1)
    return
  }
  if (route.screen === 'list') {
    openLeftScreen(IDE_LIST_SCREEN_TABS[route.list])
    return
  }
  if (route.screen === 'character') {
    openLeftScreen(route.list === 'mobs' ? 'game-mobs' : 'game-characters')
    focusNpcId.value = route.id
    await openFileTab(characterTabId(route.id))
    return
  }
  if (route.screen === 'item') {
    await openFileTab(itemTabId(route.itemId))
    return
  }
  if (route.screen === 'sound') {
    await openSoundTab(route.assetId)
    return
  }
  if (route.screen === 'characterLayer') {
    await openCharacterLayerRoute(route)
    return
  }
  if (route.screen === 'effect') {
    if (visualEffectMetaForId(route.effectId) || visualEffectPresetSummary(route.effectId)) {
      await openVisualEffectTab(route.effectId)
      leftSidebarOpen.value = false
      return
    }
    if (filterPresetSummary(route.effectId)) {
      await openFilterTab(route.effectId)
      leftSidebarOpen.value = false
      return
    }
    openLeftScreen('library-effects')
    return
  }
  if (route.screen === 'image') {
    await openImageTab(route.assetId)
    leftSidebarOpen.value = false
    return
  }
  if (route.screen === 'map') {
    if (!props.maps.some((entry) => entry.id === route.mapId)) {
      openLeftScreen('maps')
      return
    }
    await openMapPreview(route.mapId, 1, route.view)
    leftSidebarOpen.value = false
  }
}

function snapshotIdeSettings(): IdeSettingsSnapshot {
  return {
    version: 1,
    zoom: mapZoom.value,
    splitters: {
      mapContentPercent: mapContentPercent.value,
      scriptSourcePercent: scriptSourcePercent.value,
      tileInfoPercent: tileInfoPercent.value,
    },
  }
}

function saveIdeSettingsNow(): void {
  if (ideSettingsSaveTimer) {
    clearTimeout(ideSettingsSaveTimer)
    ideSettingsSaveTimer = undefined
  }
  try {
    localStorage.setItem(IDE_SETTINGS_KEY, JSON.stringify(snapshotIdeSettings()))
  } catch {
    // localStorage indisponible : les réglages restent en mémoire.
  }
}

function scheduleIdeSettingsSave(): void {
  if (ideSettingsSaveTimer) clearTimeout(ideSettingsSaveTimer)
  ideSettingsSaveTimer = setTimeout(saveIdeSettingsNow, 200)
}

restoreIdeSettings()
watch([mapZoom, mapContentPercent, scriptSourcePercent, tileInfoPercent], scheduleIdeSettingsSave)
let applyingIdeRoute = false
let ideRouteApplyToken = 0
watch(
  () => props.ideRoute,
  (route) => {
    if (!route || sameIdeRoute(route, ideVisibleRoute.value)) return
    const token = ++ideRouteApplyToken
    applyingIdeRoute = true
    void applyIdeRoute(route).finally(() => {
      if (token === ideRouteApplyToken) applyingIdeRoute = false
    })
  },
  { immediate: true },
)
watch(ideVisibleRoute, (route) => {
  if (applyingIdeRoute) return
  if (props.ideRoute && sameIdeRoute(route, props.ideRoute)) return
  emit('viewChange', route)
})

watch(
  () => props.visible,
  (visible) => {
    if (visible) {
      if (gameplayHostElement) props.attachGameplay?.(gameplayHostElement)
      if (mapPlaygroundHostElement) props.attachMapPlayground?.(mapPlaygroundHostElement)
      void nextTick(syncMapArea)
      attachActiveMapEditor()
      return
    }
    if (gameplayHostElement) props.attachGameplay?.(null)
    if (mapPlaygroundHostElement) props.attachMapPlayground?.(null)
    closeCharacterLayerEditor()
    openPicker.value = null
    clonePickerLayer.value = null
    titleOpen.value = false
    layerMenuOpen.value = false
    specialMenuOpen.value = false
    storeyMenuOpen.value = false
    previewLayersMenuOpen.value = false
    multiToolMenuOpen.value = false
    mapLayerToolMenuOpen.value = false
    shapeMenuOpen.value = false
    mapZoomMenuOpen.value = false
    newImageDialogOpen.value = false
    imageDeleteDialogOpen.value = false
    imageError.value = ''
    closeSoundAssetPicker()
    soundNewDialogOpen.value = false
    soundDeleteDialogOpen.value = false
    soundError.value = ''
    closeScriptAssetPicker()
    closeScriptItemPicker()
    stopPreviewAudio()
    stopPreviewEffect()
  },
)

watch(
  () => props.headless,
  (headless) => {
    if (headless !== false) return
    void loadLibraryScriptOptions()
    void loadCharacterLibrary()
    void refreshGameNpcs()
  },
)

watch(
  () => props.ideRoute,
  (route) => {
    if (!props.headless || !route) return
    if (
      route.screen === 'list' &&
      (route.list === 'characters' || route.list === 'mobs')
    ) {
      void loadCharacterLibrary()
      void refreshGameNpcs()
    }
    if (
      route.screen === 'gameScript' ||
      route.screen === 'libraryScript' ||
      route.screen === 'map' ||
      (route.screen === 'list' && route.list === 'maps')
    ) {
      void loadLibraryScriptOptions()
    }
  },
  { immediate: true },
)

onMounted(() => {
  const libraryTabId = activeLibraryTabId.value
  if (DEBUG.VERBOSE_STARTUP) {
    console.log('[debug][startup] IDE workspace mounted', {
      at: Math.round(performance.now()),
      tab: libraryTabId,
    })
  }
  if (libraryTabId) syncLibraryTabView(libraryTabId)
  if (!props.headless) {
    void loadLibraryScriptOptions()
    void loadCharacterLibrary()
  }
  attachActiveMapEditor()
  window.addEventListener('pagehide', saveIdeSettingsNow)
  document.addEventListener('pointerdown', closeTitleActionsOnPointerDown)
  document.addEventListener('keydown', closeTitleActionsOnKeydown)
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('keydown', onWorkspaceShortcutKeydown, true)
  window.addEventListener('resize', syncMapArea)
  if (props.visible) root.value?.focus()
  if (!props.headless) void refreshGameNpcs()
})

onBeforeUnmount(() => {
  saveIdeSettingsNow()
  window.removeEventListener('pagehide', saveIdeSettingsNow)
  document.removeEventListener('pointerdown', closeTitleActionsOnPointerDown)
  document.removeEventListener('keydown', closeTitleActionsOnKeydown)
  for (const timer of mapScriptSaveTimers.values()) clearTimeout(timer)
  mapScriptSaveTimers.clear()
  for (const timer of mapNameSaveTimers.values()) clearTimeout(timer)
  mapNameSaveTimers.clear()
  disposePreviewAudio()
  stopPreviewEffect()
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('keydown', onWorkspaceShortcutKeydown, true)
  window.removeEventListener('resize', syncMapArea)
  window.removeEventListener('pointermove', onMapResizeMove)
  window.removeEventListener('pointerup', stopMapResize)
  window.removeEventListener('pointercancel', stopMapResize)
  window.removeEventListener('pointermove', onFloatingDragMove)
  window.removeEventListener('pointerup', stopFloatingDrag)
  window.removeEventListener('pointercancel', stopFloatingDrag)
  window.removeEventListener('pointermove', onDebugResizeMove)
  window.removeEventListener('pointerup', stopDebugResize)
  window.removeEventListener('pointercancel', stopDebugResize)
  window.removeEventListener('pointermove', onMapDocumentResizeMove)
  window.removeEventListener('pointerup', stopMapDocumentResize)
  window.removeEventListener('pointercancel', stopMapDocumentResize)
  mapDocumentResize = null
  props.attachGameplay?.(null)
  props.attachMapPlayground?.(null)
  mapAreaObserver?.disconnect()
  document.documentElement.style.removeProperty('--map-area-top')
  document.documentElement.style.removeProperty('--map-area-left')
  document.documentElement.style.removeProperty('--map-area-width')
  document.documentElement.style.removeProperty('--map-area-height')
})
</script>

<template>
  <div
    ref="root"
    class="ide-workspace ide-workspace--workspace"
    tabindex="-1"
  >
    <div class="code-body">
      <section class="screen-panel game-script-panel">
            <div
              class="game-script-bar game-script-title-bar"
              :class="{
                'game-script-title-bar--map-tabs': !leftSidebarOpen && isMapPreviewTabId(scriptSlots[1]?.activeId || ''),
              }"
            >
              <div class="game-script-brand">
                <span class="game-script-brand-name">codefun.fr</span>
              </div>
              <component
                :is="titleIconActionAvailable ? 'button' : 'span'"
                class="game-script-context-icon"
                :class="{ 'game-script-context-icon--button': titleIconActionAvailable }"
                :type="titleIconActionAvailable ? 'button' : undefined"
                :title="titleIconActionAvailable ? 'Change image' : undefined"
                :aria-label="titleIconActionAvailable ? 'Change image' : undefined"
                @click="runTitleIconAction"
              >
                <TileThumb
                  v-if="activeDocumentIcon?.tile"
                  :url="activeDocumentIcon.url"
                  v-bind="activeDocumentIcon.tile"
                  :size="30"
                />
                <img
                  v-else-if="activeDocumentIcon"
                  class="game-script-context-image"
                  :src="activeDocumentIcon.url"
                  alt=""
                />
                <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    v-for="(path, index) in titleContextStandardIcon"
                    :key="index"
                    :d="path"
                  />
                </svg>
              </component>
              <div class="game-script-title-group">
                <span
                  class="game-script-game-name"
                  :title="workspaceTitle"
                >
                  {{ workspaceTitle }}
                </span>
                <div class="game-script-title-line">
                  <template v-if="activeDocumentName !== null">
                    <span v-if="activeDocumentKind" class="game-script-document-kind">
                      {{ activeDocumentKind }}
                    </span>
                    <input
                      v-if="titleNameEditing"
                      ref="titleNameInput"
                      v-model="titleNameDraft"
                      class="game-script-title-input"
                      type="text"
                      maxlength="80"
                      aria-label="Document name"
                      @blur="commitTitleRename"
                      @keydown.enter.prevent="commitTitleRename"
                      @keydown.esc.prevent="cancelTitleRename"
                    />
                    <strong
                      v-else
                      class="game-script-title"
                      :title="`${activeDocumentKind} ${activeDocumentName}`.trim()"
                    >
                      {{ activeDocumentName || 'Untitled' }}
                    </strong>
                    <button
                      v-if="!titleNameEditing && documentTitleEditable"
                      type="button"
                      class="game-script-title-edit"
                      title="Rename"
                      aria-label="Rename"
                      @click="startTitleRename"
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M4 20h4l10.5-10.5-4-4L4 16v4Z" />
                        <path d="M13.5 6.5l4 4" />
                      </svg>
                    </button>
                  </template>
                  <strong
                    v-else
                    class="game-script-title"
                    :title="titleBarText"
                  >
                    {{ currentScreenTitle || workspaceTitle }}
                  </strong>
                </div>
              </div>
              <div
                v-if="!leftSidebarOpen && isMapPreviewTabId(scriptSlots[1]?.activeId || '')"
                class="script-panel-actions"
              >
                <div class="map-title-mode-group" role="group" aria-label="Map document view">
                  <button
                    type="button"
                    class="map-title-mode-button"
                    :class="{
                      'map-title-mode-button--active': isMapDocumentViewActive(
                        scriptSlots[1]?.activeId || '',
                        'design',
                      ),
                    }"
                    :aria-pressed="isMapDocumentViewActive(scriptSlots[1]?.activeId || '', 'design')"
                    title="Design"
                    aria-label="Design"
                    @click="setMapDocumentView(scriptSlots[1]?.activeId || '', 'design')"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        v-for="(path, index) in SCRIPT_TAB_ICONS['map-preview']"
                        :key="index"
                        :d="path"
                      />
                    </svg>
                    <span class="map-title-mode-label ui-bar-label">Design</span>
                  </button>
                  <button
                    type="button"
                    class="map-title-mode-button"
                    :class="{
                      'map-title-mode-button--active': isMapDocumentViewActive(
                        scriptSlots[1]?.activeId || '',
                        'code',
                      ),
                    }"
                    :aria-pressed="isMapDocumentViewActive(scriptSlots[1]?.activeId || '', 'code')"
                    title="Code"
                    aria-label="Code"
                    @click="setMapDocumentView(scriptSlots[1]?.activeId || '', 'code')"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        v-for="(path, index) in SCRIPT_TAB_ICONS['game-script']"
                        :key="index"
                        :d="path"
                      />
                    </svg>
                    <span class="map-title-mode-label ui-bar-label">Code</span>
                  </button>
                  <button
                    type="button"
                    class="map-title-mode-button"
                    :class="{
                      'map-title-mode-button--active': isMapDocumentViewActive(
                        scriptSlots[1]?.activeId || '',
                        'test',
                      ),
                    }"
                    :aria-pressed="isMapDocumentViewActive(scriptSlots[1]?.activeId || '', 'test')"
                    title="Test"
                    aria-label="Test"
                    @click="setMapDocumentView(scriptSlots[1]?.activeId || '', 'test')"
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        v-for="(path, index) in SCRIPT_TAB_ICONS['gameplay']"
                        :key="index"
                        :d="path"
                      />
                    </svg>
                    <span class="map-title-mode-label ui-bar-label">Test</span>
                  </button>
                </div>
              </div>
              <div
                v-if="hasActiveDocumentActions"
                ref="titleActionsRef"
                class="game-script-title-actions"
              >
                <button
                  type="button"
                  class="game-script-title-cog"
                  :aria-expanded="titleActionsOpen"
                  aria-haspopup="menu"
                  aria-label="Document actions"
                  title="Duplicate or delete"
                  @click="toggleTitleActions"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
                  </svg>
                </button>
                <div
                  v-if="titleActionsOpen"
                  class="game-script-title-actions-menu"
                  v-popup-anchor
                  role="menu"
                >
                  <button
                    v-if="activeDocumentCanDuplicate"
                    type="button"
                    role="menuitem"
                    @click="duplicateActiveDocument"
                  >
                    Duplicate
                  </button>
                  <button
                    v-if="activeDocumentCanRemove"
                    type="button"
                    role="menuitem"
                    class="game-script-title-actions-danger"
                    @click="removeActiveDocument"
                  >
                    Delete
                  </button>
                </div>
              </div>
              <button
                v-if="hasOpenWorkspaceWindows"
                type="button"
                class="game-script-close"
                :title="closeWindowTitle"
                :aria-label="closeWindowTitle"
                @click="closeActiveWorkspaceWindow"
              >
                ×
              </button>
            </div>
            <div class="game-script-zones">
              <nav class="game-script-screen-bar" aria-label="Editors">
                <UiBarButton
                  v-for="screen in visibleLeftScreenTabs"
                  :key="screen.id"
                  class="game-script-screen-button"
                  :label="screen.label"
                  :active="leftSidebarOpen && scriptSlots[0]?.activeId === screen.id"
                  :semi-active="!leftSidebarOpen && activeDocumentLeftScreen === screen.id"
                  :pressed="leftSidebarOpen && scriptSlots[0]?.activeId === screen.id
                    ? true
                    : !leftSidebarOpen && activeDocumentLeftScreen === screen.id
                      ? 'mixed'
                      : false"
                  @click="toggleLeftScreen(screen.id)"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      v-for="(path, index) in screen.iconPaths"
                      :key="index"
                      :d="path"
                    />
                  </svg>
                </UiBarButton>
              </nav>
              <div class="game-script-zones-main">
            <div
              v-if="!leftSidebarOpen && activeScriptTab && !activeScriptTab.readonly && activeScriptTab.kind !== 'map'"
              class="game-script-insert-bar"
            >
              <ToolbarOverflow :gap="6">
                <ScriptInsertMenu
                  v-if="!isScriptPanelOpen('commands')"
                  menu="commands"
                  dockable
                  :trigger-icon="SCRIPT_INSERT_ICONS.commands"
                  :commands-docked="isScriptPanelOpen('commands')"
                  :asset-insert="true"
                  :variables="scriptVariables"
                  :functions="activeScriptFunctions"
                  @insert="insertIntoActiveScript"
                  @insert-asset="openScriptAssetPicker('insert')"
                  @toggle-dock="toggleScriptDock($event)"
                />
                <ScriptInsertMenu
                  menu="variables"
                  :trigger-icon="SCRIPT_INSERT_ICONS.variables"
                  :variables="scriptVariables"
                  @insert="insertIntoActiveScript"
                />
                <button
                  type="button"
                  class="script-playground-trigger"
                  :class="{ 'script-playground-trigger--active': isScriptPlaygroundVisible(activeScriptTab.id) }"
                  :aria-pressed="isScriptPlaygroundVisible(activeScriptTab.id)"
                  :title="isScriptPlaygroundVisible(activeScriptTab.id) ? 'Hide playground' : 'Show playground'"
                  :aria-label="isScriptPlaygroundVisible(activeScriptTab.id) ? 'Hide playground' : 'Show playground'"
                  @click="toggleScriptPlayground(activeScriptTab.id)"
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      v-for="(path, index) in SCRIPT_TAB_ICONS['gameplay']"
                      :key="index"
                      :d="path"
                    />
                  </svg>
                  <span>Playground</span>
                </button>
              </ToolbarOverflow>
              <GameDebugBar
                v-if="pausedBreakpoint && !isScriptPlaygroundVisible(activeScriptTab.id)"
                :paused="Boolean(pausedBreakpoint)"
                :paused-line="pausedDebugLine"
                @resume="emit('resumeScript')"
                @step-in="emit('stepInScript')"
                @step-over="emit('stepOverScript')"
                @stop="emit('stopScript')"
                @toggle-fullscreen="emit('toggleFullscreen')"
              />
            </div>
            <div v-if="!hasOpenWorkspaceWindows" class="game-script-welcome">
              <h2>Welcome</h2>
              <p>Choose an editor on the left to start.</p>
              <button
                type="button"
                class="ui-button ui-button--primary"
                @click="emit('exitToStart')"
              >
                Change game
              </button>
            </div>
            <div v-else class="game-script-workspace">
              <template v-for="container in scriptContainers" :key="container.key">
                <Teleport to="body" :disabled="!container.floating">
                  <section
                    class="script-workspace-slot"
                    :style="scriptContainerStyle(container)"
                    v-show="
                      container.floating ||
                      (container.logicalIndex === 0 && leftSidebarOpen) ||
                      (container.logicalIndex === 1 && !leftSidebarOpen)
                    "
                    :class="{
                      'script-workspace-slot--drop':
                        !container.floating &&
                        container.logicalIndex !== 0 &&
                        dragOverScriptSlotIndex === container.logicalIndex,
                      'script-workspace-slot--floating': container.floating,
                      'script-workspace-slot--phantom': container.phantom,
                      'script-zone--left': !container.floating && container.logicalIndex === 0,
                      'script-zone--main': !container.floating && container.logicalIndex === 1,
                      'script-zone--bottom': !container.floating && container.logicalIndex === 2,
                    }"
                    @pointerdown="container.floating && focusFloatingTab(container.activeId || '')"
                    @dragover="onContainerDragOver($event, container)"
                    @drop="onContainerDrop($event, container)"
                  >
                    <template v-if="container.phantom">
                      <div class="script-zone-phantom-label">
                        {{ SCRIPT_ZONE_LABELS[container.logicalIndex] }}
                      </div>
                    </template>
                    <template v-else>
                    <div
                      v-show="container.floating || container.logicalIndex !== 0 || leftSidebarOpen"
                      class="script-slot-body"
                      :class="{
                        'script-slot-body--map': isMapPreviewTabId(container.activeId),
                        'script-slot-body--gameplay': container.activeId === 'gameplay',
                      }"
                      @dragover="onContainerDragOver($event, container)"
                      @drop="onContainerDrop($event, container)"
                    >
                      <template v-for="tabId in container.tabIds" :key="tabId">
                        <div
                          v-show="container.activeId === tabId"
                          class="script-slot-content"
                          :class="{
                            'script-slot-content--detail': isDetailDocumentTab(tabId),
                            'script-slot-content--playground': tabId === 'logs',
                          }"
                          :style="scriptSlotContentStyle(tabId)"
                        >
                        <template v-if="isMapPreviewTabId(tabId)">
                          <div
                            class="script-map-editor"
                            @pointerdown.capture="mapDocumentModeFor(tabId || '') === 'map' && focusMapTab(tabId)"
                          >
                            <EditorToolbar
                              class="map-document-toolbar"
                              :tools-overflow="false"
                            >
                              <template #tools>
                                  <div
                                    v-if="
                                      scriptTabById(tabId) &&
                                      !scriptReadonlyForId(tabId) &&
                                      mapDocumentModeFor(tabId || '') === 'code'
                                    "
                                    class="map-document-insert-tools"
                                    @pointerdown.capture="activateScriptTab(tabId || '')"
                                    @click.capture="activateScriptTab(tabId || '')"
                                  >
                                    <ScriptInsertMenu
                                      v-if="!isScriptPanelOpen('commands')"
                                      menu="commands"
                                      dockable
                                      :trigger-icon="SCRIPT_INSERT_ICONS.commands"
                                      :commands-docked="isScriptPanelOpen('commands')"
                                      :asset-insert="true"
                                      :variables="scriptVariables"
                                      :functions="activeScriptFunctions"
                                      @insert="insertIntoActiveScript"
                                      @insert-asset="openScriptAssetPicker('insert')"
                                      @toggle-dock="toggleScriptDock($event)"
                                    />
                                    <ScriptInsertMenu
                                      menu="variables"
                                      :trigger-icon="SCRIPT_INSERT_ICONS.variables"
                                      :variables="scriptVariables"
                                      @insert="insertIntoActiveScript"
                                    />
                                  </div>
                                  <MapPaintToolbar
                                    v-if="mapDocumentModeFor(tabId || '') === 'map'"
                                    class="paint-toolbar--flat"
                                    v-bind="{
                                      activeFloorLabel, activeMapToolId, autoVariant, chooseMapFloor, chooseNoToolTile,
                                      chooseShape, chooseToolMenuNpc, chooseToolMenuPipette, chooseToolMenuTile,
                                      chooseToolMenuVariant, cloneLayers, filteredNpcs, filteredPaintGroups, floors,
                                      hasFilteredChoices, storeyMenuOpen, npcPortraits, npcTool, paintFloor,
                                      paintShapes, paintShape, paintThumbVariant, multiToolActive, multiToolChoice,
                                      multiToolChoices: MULTI_TOOL_CHOICES, multiToolMenuOpen, multiToolPortrait,
                                      multiToolTile, clickMultiTool, chooseMultiTool, activatePaintTool, infoTool,
                                      eraserTool,
                                      paintCanRedo: isCurrentMapTab(tabId) && paintCanRedo,
                                      paintCanUndo: isCurrentMapTab(tabId) && paintCanUndo,
                                      paintTileId, paintTool, paintVariant, pipetteTool, previewLayers, previewLayersMenuOpen,
                                      selectedMapLayer, selectedPaintShape, setTileSearchInput, shapeApplicable,
                                      shapeMenuOpen, tileSearch, togglePreviewLayersMenu, toggleShapeMenu,
                                      toggleStoreyMenu, variantIndexes,
                                    }"
                                    v-model:tile-search="tileSearch"
                                    @paint-undo="isCurrentMapTab(tabId) && emit('paintUndo')"
                                    @paint-redo="isCurrentMapTab(tabId) && emit('paintRedo')"
                                    @preview-layer-toggle="togglePreviewLayer"
                                    @close-storey-menu="storeyMenuOpen = false"
                                    @close-preview-layers-menu="previewLayersMenuOpen = false"
                                    @close-multi-tool-menu="multiToolMenuOpen = false"
                                    @close-shape-menu="shapeMenuOpen = false"
                                  />
                                  <div
                                    class="map-document-end-tools"
                                    :class="{ 'map-document-end-tools--flush': mapDocumentModeFor(tabId || '') === 'map' }"
                                  >
                                    <GameDebugBar
                                      v-if="
                                        pausedBreakpoint &&
                                        !isMapDocumentPlaygroundVisible(tabId || '')
                                      "
                                      :paused="Boolean(pausedBreakpoint)"
                                      :paused-line="pausedDebugLine"
                                      @resume="emit('resumeScript')"
                                      @step-in="emit('stepInScript')"
                                      @step-over="emit('stepOverScript')"
                                      @stop="emit('stopScript')"
                                      @toggle-fullscreen="emit('toggleFullscreen')"
                                    />
                                    <div
                                      v-if="
                                        mapDocumentModeFor(tabId || '') === 'map' ||
                                        isMapDocumentInspectVisible(tabId || '')
                                      "
                                      class="paint-toolbar-tool map-zoom-picker"
                                    >
                                      <UiBarButton
                                        :label="`${Math.round(mapZoom * 100)}%`"
                                        title="Map zoom"
                                        :aria-expanded="mapZoomMenuOpen"
                                        aria-haspopup="menu"
                                        @click="toggleMapZoomMenu"
                                      >
                                        <svg class="paint-tool-icon" viewBox="0 0 24 24" aria-hidden="true">
                                          <circle cx="10.5" cy="10.5" r="6" />
                                          <path d="M15 15l5 5" />
                                        </svg>
                                      </UiBarButton>
                                      <template v-if="mapZoomMenuOpen">
                                        <div class="paint-tool-backdrop" @click="mapZoomMenuOpen = false" />
                                        <div
                                          class="paint-tool-menu map-zoom-menu"
                                          v-popup-anchor
                                          role="menu"
                                          aria-label="Map zoom"
                                        >
                                          <button
                                            v-for="level in MAP_ZOOM_LEVELS"
                                            :key="level"
                                            type="button"
                                            role="menuitemradio"
                                            :aria-checked="mapZoom === level"
                                            class="paint-tool-option"
                                            :class="{ 'paint-tool-option--active': mapZoom === level }"
                                            @click="chooseMapZoom(level)"
                                          >
                                            <span class="map-layer-check" aria-hidden="true">
                                              {{ mapZoom === level ? '✓' : '' }}
                                            </span>
                                            <span>{{ Math.round(level * 100) }}%</span>
                                          </button>
                                        </div>
                                      </template>
                                    </div>
                                    <UiBarButton
                                      v-if="isMapDocumentViewActive(tabId || '', 'code')"
                                      class="map-document-tool-toggle"
                                      label="Inspect"
                                      :active="isMapDocumentInspectVisible(tabId || '')"
                                      :pressed="isMapDocumentInspectVisible(tabId || '')"
                                      :title="isMapDocumentInspectVisible(tabId || '') ? 'Hide map preview' : 'Show map preview'"
                                      @click="toggleMapDocumentInspect(tabId || '')"
                                    >
                                      <svg
                                        class="map-document-tool-toggle-icon"
                                        viewBox="0 0 24 24"
                                        aria-hidden="true"
                                      >
                                        <path
                                          v-for="(path, index) in SCRIPT_TAB_ICONS['map-preview']"
                                          :key="index"
                                          :d="path"
                                        />
                                      </svg>
                                    </UiBarButton>
                                </div>
                              </template>
                            </EditorToolbar>
                            <div class="map-document-panels">
                              <section
                                v-if="mapDocumentModeFor(tabId || '') === 'code'"
                                class="map-document-panel map-document-code"
                                :style="mapDocumentPanelStyle(tabId, 'code')"
                              >
                                <ScriptSource
                                  :key="`map-code:${tabId}`"
                                  :ref="(element) => setGlobalScriptSourceRef(tabId, element)"
                                  class="scripts-source"
                                  :value="scriptValueForId(tabId)"
                                  hide-head
                                  :readonly="scriptReadonlyForId(tabId)"
                                  :placeholder="scriptPlaceholderForId(tabId)"
                                  :assets="scriptCompletionOptions"
                                  :variables="scriptVariables"
                                  :functions="scriptFunctionsForId(tabId)"
                                  :open-options="scriptOpenOptions"
                                  :breakpoints="scriptBreakpointLines[tabId || ''] ?? []"
                                  :breakable-lines="scriptBreakableLines[tabId || ''] ?? []"
                                  :paused-line="pausedScriptLine(tabId || '')"
                                  :debug-paused="Boolean(pausedBreakpoint)"
                                  @open="openScriptTab"
                                  @change="onScriptTabChangeById(tabId, $event)"
                                  @cursor="onScriptTabCursor(tabId, $event)"
                                  @asset-action="onScriptAssetAction"
                                  @item-action="onScriptItemAction"
                                  @run-function="onScriptRunFunction"
                                  @toggle-breakpoint="toggleScriptBreakpoint(tabId || '', $event)"
                                  asset-insert
                                  @insert-asset="openScriptAssetPicker('insert')"
                                />
                                <button
                                  v-if="scriptErrorForId(tabId)"
                                  type="button"
                                  class="scripts-error"
                                  @click="goToScriptErrorForId(tabId)"
                                >
                                  {{ scriptErrorForId(tabId) }}
                                </button>
                              </section>
                              <div
                                v-if="
                                  container.activeId === tabId &&
                                  mapDocumentModeFor(tabId || '') === 'code' &&
                                  isMapDocumentPlaygroundVisible(tabId || '')
                                "
                                class="map-document-splitter"
                                role="separator"
                                aria-orientation="vertical"
                                title="Resize code and playground"
                                @pointerdown="startMapDocumentResize($event, tabId, 'code-map')"
                              />
                              <section
                                v-if="
                                  container.activeId === tabId &&
                                  mapDocumentModeFor(tabId || '') === 'code' &&
                                  isMapDocumentPlaygroundVisible(tabId || '')
                                "
                                class="map-document-panel map-document-playground"
                                :style="mapDocumentPanelStyle(tabId, 'map')"
                              >
                                <div class="script-debug">
                                  <GameDebugBar
                                    :paused="Boolean(pausedBreakpoint)"
                                    :paused-line="pausedDebugLine"
                                    @resume="emit('resumeScript')"
                                    @step-in="emit('stepInScript')"
                                    @step-over="emit('stepOverScript')"
                                    @stop="emit('stopScript')"
                                    @toggle-fullscreen="emit('toggleFullscreen')"
                                  />
                                  <div
                                    class="script-gameplay-wrap"
                                    :style="{ flexGrow: 100 - debugLogsGrow }"
                                  >
                                    <div
                                      class="script-gameplay-host"
                                      :ref="(element) => setMapPlaygroundHost(element)"
                                    />
                                  </div>
                                  <div
                                    class="script-debug-splitter"
                                    role="separator"
                                    aria-orientation="horizontal"
                                    title="Resize gameplay and logs"
                                    @pointerdown="startDebugResize"
                                  />
                                  <section
                                    class="script-logs-panel script-logs-panel--slot"
                                    :class="{ 'script-logs-panel--open': scriptLogsOpen }"
                                    :style="{ flexGrow: debugLogsGrow }"
                                  >
                                    <div class="script-logs-head">
                                      <button
                                        type="button"
                                        class="script-logs-toggle"
                                        :aria-expanded="scriptLogsOpen"
                                        @click="toggleScriptLogs"
                                      >
                                        <span>Logs</span>
                                        <span class="script-logs-count">{{ scriptLogs?.length ?? 0 }}</span>
                                        <span class="script-logs-caret" aria-hidden="true">
                                          {{ scriptLogsOpen ? '▾' : '▴' }}
                                        </span>
                                      </button>
                                      <button
                                        type="button"
                                        class="script-logs-clear"
                                        :disabled="!scriptLogs?.length"
                                        @click="emit('clearScriptLogs')"
                                      >
                                        Clear
                                      </button>
                                    </div>
                                    <div v-if="scriptLogsOpen" class="script-logs-body">
                                      <p v-if="!scriptLogs?.length" class="script-logs-empty">No logs.</p>
                                      <div
                                        v-for="log in scriptLogs"
                                        :key="log.id"
                                        class="script-log-row"
                                        :class="`script-log-row--${log.level}`"
                                      >
                                        <span class="script-log-time">{{ formatScriptLogTime(log.time) }}</span>
                                        <span class="script-log-level">{{ log.level }}</span>
                                        <span class="script-log-message">{{ log.message }}</span>
                                      </div>
                                    </div>
                                    <form class="script-logs-console" @submit.prevent="submitScriptExpression">
                                      <span class="script-logs-console-prompt" aria-hidden="true">&gt;</span>
                                      <input
                                        v-model="scriptExpressionDraft"
                                        class="script-logs-console-input"
                                        type="text"
                                        placeholder="Run a script expression or statement..."
                                        aria-label="Run a script expression or statement"
                                        autocomplete="off"
                                        spellcheck="false"
                                      />
                                      <button type="submit" class="script-logs-console-run">Run</button>
                                    </form>
                                  </section>
                                </div>
                              </section>
                              <div
                                v-if="mapDocumentModeFor(tabId || '') === 'code' && isMapDocumentInspectVisible(tabId || '')"
                                class="map-document-splitter"
                                role="separator"
                                aria-orientation="vertical"
                                title="Resize code and map preview"
                                @pointerdown="startMapDocumentResize($event, tabId, 'code-map')"
                              />
                              <section
                                v-if="mapDocumentModeFor(tabId || '') === 'map' || isMapDocumentInspectVisible(tabId || '')"
                                class="map-document-panel map-document-map"
                                :class="{ 'map-document-map--inspect': mapDocumentModeFor(tabId || '') === 'code' }"
                                :style="mapDocumentPanelStyle(tabId, 'map')"
                              >
                                <div class="map-layout script-map-layout">
                                  <div :ref="setMapAreaElement" class="map-area script-map-area">
                                    <MapView
                                      :key="`${tabId}:${mapPreviewMapId(tabId || '') === map ? 'editor' : 'preview'}`"
                                      :ref="(element) => setScriptMapPreview(mapPreviewMapId(tabId || ''), element)"
                                      embedded
                                      :game-data="gameData"
                                      :create-renderer="(canvas, mapData) => createPreviewRendererForTab(tabId || '', canvas, mapData)"
                                      :maps="maps"
                                      :map="mapPreviewMapId(tabId || '')"
                                      :map-revision="mapRevision"
                                      :floor="paintFloor"
                                      :floors="floors"
                                      :layers="
                                        mapDocumentModeFor(tabId || '') === 'map' &&
                                        mapPreviewMapId(tabId || '') === map
                                          ? previewLayers
                                          : undefined
                                      "
                                      :tiles-width="mapPreviewSizeForId(mapPreviewMapId(tabId || '')).width"
                                      :tiles-height="mapPreviewSizeForId(mapPreviewMapId(tabId || '')).height"
                                      :spawn="mapPreviewSpawnForId(mapPreviewMapId(tabId || ''))"
                                      :zoom="mapZoom"
                                      :selected="
                                        mapDocumentModeFor(tabId || '') === 'map' &&
                                        mapPreviewMapId(tabId || '') === map &&
                                        paintTool === 'info'
                                          ? tile
                                          : isMapDocumentInspectVisible(tabId || '') &&
                                              (scriptMapMenuOpen || scriptMapTileInfoOpen) &&
                                              mapPreviewMapId(tabId || '') === map
                                            ? tile
                                            : null
                                      "
                                      :preview-cells="mapDocumentModeFor(tabId || '') === 'map' && mapPreviewMapId(tabId || '') === map ? paintPreviewCells : []"
                                      :preview-erase="mapDocumentModeFor(tabId || '') === 'map' && paintPreviewErase"
                                      :ghost-cells="mapDocumentModeFor(tabId || '') === 'map' && mapPreviewMapId(tabId || '') === map ? roofGhostCells : []"
                                      :ghost-tile="mapDocumentModeFor(tabId || '') === 'map' && mapPreviewMapId(tabId || '') === map ? paintGhostTile : null"
                                      :ghost-actor="mapDocumentModeFor(tabId || '') === 'map' && mapPreviewMapId(tabId || '') === map ? ghostNpcActor : null"
                                      :script-cells="mapPreviewMapId(tabId || '') === map ? scriptMapScriptCells : []"
                                      :show-tile-menu="isMapDocumentInspectVisible(tabId || '') && scriptMapMenuOpen"
                                      :tile-info-menu="true"
                                      :show-toolbar="false"
                                      :show-map-selector="false"
                                      @tile-action="onScriptMapTileAction"
                                      @pointerdown="onMapDocumentPreviewPointerDown($event, tabId || '')"
                                      @hover-cell="mapDocumentModeFor(tabId || '') === 'map' && emit('paintHoverCell', $event)"
                                      @contextmenu.prevent
                                      @floor-change="mapDocumentModeFor(tabId || '') === 'map' && emit('paintFloor', $event)"
                                    />
                                  </div>
                                </div>
                              </section>
                              <template v-if="isMapDocumentTileInfoVisible(tabId)">
                                <div
                                  class="map-document-splitter"
                                  role="separator"
                                  aria-orientation="vertical"
                                  title="Resize map and tile info panels"
                                  @pointerdown="startMapDocumentResize($event, tabId, 'map-info')"
                                />
                                <MapTileInfoPanel
                                  class="map-document-panel map-document-info"
                                  :style="mapDocumentPanelStyle(tabId, 'info')"
                                  v-bind="{
                                    tileInfo, title, loadedTiles, walk, interact, tileNpcs, gameNpcs,
                                    scriptCompletionOptions, scriptVariables, scriptFunctions, customVars: tileCustomVars,
                                    tile, paintFloor, addCaseLayer, emitLayerTint, emitLayerFlip,
                                    emitLayerOffset, emitLayerVariant, editImageAsset, openNpcSheet, onWalk, onInteract,
                                    removeNpcFromTile, assignNpcToTile, changeNpcScripts, onScriptAssetAction,
                                    onScriptItemAction,
                                  }"
                                  @paint-tool="onMapTileInfoPaintTool"
                                  @title-change="emit('titleChange', $event)"
                                  @remove-layer="emit('removeLayer', $event)"
                                  @sides="emit('sides', $event)"
                                  @indoor="emit('indoor', $event)"
                                  @npc-hostile="emit('npcHostile', $event)"
                                  @npc-engagement="(engage: number, action: string) => emit('npcEngagement', engage, action)"
                                  @test-script="onScriptTestRequest($event)"
                                  @tile-start-var-change="(key: string, value: unknown) => emit('tileStartVarChange', key, value)"
                                  @tile-start-var-remove="(key: string) => emit('tileStartVarRemove', key)"
                                  @tile-var-change="(key: string, value: unknown) => emit('tileVarChange', key, value)"
                                  @tile-var-remove="(key: string) => emit('tileVarRemove', key)"
                                  @tile-category-change="(category: string | undefined) => emit('tileCategoryChange', category)"
                                  @tile-tags-change="(tags: string[]) => emit('tileTagsChange', tags)"
                                  @tile-custom-change="(custom: Record<string, unknown> | undefined) => emit('tileCustomChange', custom)"
                                  @remove-runtime-decor="emit('removeRuntimeDecor')"
                                />
                              </template>
                            </div>
                          </div>
                        </template>
                        <template v-else-if="isSourceTabId(tabId)">
                          <div class="script-source-editor">
                            <div class="script-source-editor-main">
                              <ScriptSource
                                :key="`script-tab:${tabId}`"
                                :ref="(element) => setGlobalScriptSourceRef(tabId, element)"
                                class="scripts-source"
                                :value="scriptValueForId(tabId)"
                                hide-head
                                :readonly="scriptReadonlyForId(tabId)"
                                :placeholder="scriptPlaceholderForId(tabId)"
                                :assets="scriptCompletionOptions"
                                :variables="scriptVariables"
                                :functions="scriptFunctionsForId(tabId)"
                                :open-options="scriptOpenOptions"
                                :breakpoints="scriptBreakpointLines[tabId || ''] ?? []"
                                :breakable-lines="scriptBreakableLines[tabId || ''] ?? []"
                                :paused-line="pausedScriptLine(tabId || '')"
                                :debug-paused="Boolean(pausedBreakpoint)"
                                @open="openScriptTab"
                                @change="onScriptTabChangeById(tabId, $event)"
                                @cursor="onScriptTabCursor(tabId, $event)"
                                @asset-action="onScriptAssetAction"
                                @item-action="onScriptItemAction"
                                @run-function="onScriptRunFunction"
                                @toggle-breakpoint="toggleScriptBreakpoint(tabId || '', $event)"
                                asset-insert
                                @insert-asset="openScriptAssetPicker('insert')"
                              />
                              <button
                                v-if="scriptErrorForId(tabId)"
                                type="button"
                                class="scripts-error"
                                @click="goToScriptErrorForId(tabId)"
                              >
                                {{ scriptErrorForId(tabId) }}
                              </button>
                            </div>
                            <section
                              v-if="container.activeId === tabId && isScriptPlaygroundVisible(tabId || '')"
                              class="map-document-panel map-document-playground script-source-playground"
                            >
                              <div class="script-debug">
                                <GameDebugBar
                                  :paused="Boolean(pausedBreakpoint)"
                                  :paused-line="pausedDebugLine"
                                  @resume="emit('resumeScript')"
                                  @step-in="emit('stepInScript')"
                                  @step-over="emit('stepOverScript')"
                                  @stop="emit('stopScript')"
                                  @toggle-fullscreen="emit('toggleFullscreen')"
                                />
                                <div
                                  class="script-gameplay-wrap"
                                  :style="{ flexGrow: 100 - debugLogsGrow }"
                                >
                                  <div
                                    class="script-gameplay-host"
                                    :ref="(element) => setGameplayHost(element)"
                                  />
                                </div>
                                <div
                                  class="script-debug-splitter"
                                  role="separator"
                                  aria-orientation="horizontal"
                                  title="Resize gameplay and logs"
                                  @pointerdown="startDebugResize"
                                />
                                <section
                                  class="script-logs-panel script-logs-panel--slot"
                                  :class="{ 'script-logs-panel--open': scriptLogsOpen }"
                                  :style="{ flexGrow: debugLogsGrow }"
                                >
                                  <div class="script-logs-head">
                                    <button
                                      type="button"
                                      class="script-logs-toggle"
                                      :aria-expanded="scriptLogsOpen"
                                      @click="toggleScriptLogs"
                                    >
                                      <span>Logs</span>
                                      <span class="script-logs-count">{{ scriptLogs?.length ?? 0 }}</span>
                                      <span class="script-logs-caret" aria-hidden="true">
                                        {{ scriptLogsOpen ? '▾' : '▴' }}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      class="script-logs-clear"
                                      :disabled="!scriptLogs?.length"
                                      @click="emit('clearScriptLogs')"
                                    >
                                      Clear
                                    </button>
                                  </div>
                                  <div v-if="scriptLogsOpen" class="script-logs-body">
                                    <p v-if="!scriptLogs?.length" class="script-logs-empty">No logs.</p>
                                    <div
                                      v-for="log in scriptLogs"
                                      :key="log.id"
                                      class="script-log-row"
                                      :class="`script-log-row--${log.level}`"
                                    >
                                      <span class="script-log-time">{{ formatScriptLogTime(log.time) }}</span>
                                      <span class="script-log-level">{{ log.level }}</span>
                                      <span class="script-log-message">{{ log.message }}</span>
                                    </div>
                                  </div>
                                  <form class="script-logs-console" @submit.prevent="submitScriptExpression">
                                    <span class="script-logs-console-prompt" aria-hidden="true">&gt;</span>
                                    <input
                                      v-model="scriptExpressionDraft"
                                      class="script-logs-console-input"
                                      type="text"
                                      placeholder="Run a script expression or statement..."
                                      aria-label="Run a script expression or statement"
                                      autocomplete="off"
                                      spellcheck="false"
                                    />
                                    <button type="submit" class="script-logs-console-run">Run</button>
                                  </form>
                                </section>
                              </div>
                            </section>
                          </div>
                        </template>
                        <ScriptInsertMenu
                          v-else-if="tabId === 'commands'"
                          embedded
                          menu="commands"
                          :asset-insert="true"
                          :variables="scriptVariables"
                          :functions="activeScriptFunctions"
                          @insert="insertIntoActiveScript"
                          @insert-asset="openScriptAssetPicker('insert')"
                        />
                        <div
                          v-else-if="tabId === 'logs'"
                          class="script-debug"
                        >
                          <GameDebugBar
                            :paused="Boolean(pausedBreakpoint)"
                            :paused-line="pausedDebugLine"
                            @resume="emit('resumeScript')"
                            @step-in="emit('stepInScript')"
                            @step-over="emit('stepOverScript')"
                            @stop="emit('stopScript')"
                            @toggle-fullscreen="emit('toggleFullscreen')"
                          />
                          <div
                            v-if="container.logicalIndex === 0 && container.activeId === 'logs' && leftSidebarOpen"
                            class="script-gameplay-wrap"
                            :style="{ flexGrow: 100 - debugLogsGrow }"
                          >
                            <div
                              class="script-gameplay-host"
                              :ref="(element) => setGameplayHost(element)"
                            />
                          </div>
                          <div
                            v-if="container.logicalIndex === 0 && container.activeId === 'logs' && leftSidebarOpen"
                            class="script-debug-splitter"
                            role="separator"
                            aria-orientation="horizontal"
                            title="Resize gameplay and logs"
                            @pointerdown="startDebugResize"
                          />
                          <section
                            class="script-logs-panel script-logs-panel--slot"
                            :class="{ 'script-logs-panel--open': scriptLogsOpen }"
                            :style="{ flexGrow: debugLogsGrow }"
                          >
                            <div class="script-logs-head">
                              <button
                                type="button"
                                class="script-logs-toggle"
                                :aria-expanded="scriptLogsOpen"
                                @click="toggleScriptLogs"
                              >
                                <span>Logs</span>
                                <span class="script-logs-count">{{ scriptLogs?.length ?? 0 }}</span>
                                <span class="script-logs-caret" aria-hidden="true">
                                  {{ scriptLogsOpen ? '▾' : '▴' }}
                                </span>
                              </button>
                              <button
                                type="button"
                                class="script-logs-clear"
                                :disabled="!scriptLogs?.length"
                                @click="emit('clearScriptLogs')"
                              >
                                Clear
                              </button>
                            </div>
                            <div v-if="scriptLogsOpen" class="script-logs-body">
                              <p v-if="!scriptLogs?.length" class="script-logs-empty">No logs.</p>
                              <div
                                v-for="log in scriptLogs"
                                :key="log.id"
                                class="script-log-row"
                                :class="`script-log-row--${log.level}`"
                              >
                                <span class="script-log-time">{{ formatScriptLogTime(log.time) }}</span>
                                <span class="script-log-level">{{ log.level }}</span>
                                <span class="script-log-message">{{ log.message }}</span>
                              </div>
                            </div>
                            <form class="script-logs-console" @submit.prevent="submitScriptExpression">
                              <span class="script-logs-console-prompt" aria-hidden="true">&gt;</span>
                              <input
                                v-model="scriptExpressionDraft"
                                class="script-logs-console-input"
                                type="text"
                                placeholder="Run a script expression or statement..."
                                aria-label="Run a script expression or statement"
                                autocomplete="off"
                                spellcheck="false"
                              />
                              <button type="submit" class="script-logs-console-run">Run</button>
                            </form>
                          </section>
                        </div>
                        <div
                          v-else-if="tabId === 'game-settings'"
                          class="script-embedded-page"
                        >
                          <GameSettings
                            :game-id="gameId"
                            :maps="maps"
                            :char-sets="charSets"
                            :char-sets-loading="charSetsLoading"
                            :char-sets-error="charSetsError"
                            :char-revision="charRevision"
                            @open-map-editor="openMapEditor"
                            @open-charset="openCharset"
                            @charset-created="onCharsetCreated()"
                            @charset-deleted="onCharsetDeleted"
                            @libraries-changed="onLibrariesChanged"
                            @publication-changed="refreshGamePublication"
                            :before-publish="flushBeforePublication"
                          />
                        </div>
                        <div
                          v-else-if="tabId === 'maps'"
                          class="script-embedded-page script-embedded-page--game"
                        >
                          <div class="map-browser">
                            <ListFilter
                              v-model="mapSearch"
                              placeholder="Search"
                              aria-label="Search maps and libraries"
                              :count="filteredMapBrowserEntryCount"
                              :total="mapBrowserEntryTotal"
                            />
                            <p
                              v-if="mapSearch.trim() && !filteredMapBrowserEntryCount"
                              class="ui-list-empty"
                            >
                              No map matches this filter.
                            </p>
                            <div
                              v-for="section in filteredMapBrowserSections"
                              :key="section.key"
                              class="map-browser-section"
                            >
                              <div v-if="section.label" class="ui-section-title">{{ section.label }}</div>
                              <div class="map-browser-list ui-list-grid">
                                <button
                                  v-if="section.key === 'maps'"
                                  type="button"
                                  class="map-browser-new ui-list-create"
                                  @click="openNewMapDialog"
                                >
                                  <span class="ui-list-create-icon">+</span>
                                  <span class="ui-list-create-text">
                                    <strong>[New Map]</strong>
                                    <small>Create a new map</small>
                                  </span>
                                </button>
                                <ListEntry
                                  v-for="entry in section.entries"
                                  :key="entry.id"
                                  :label="entry.label"
                                  :eyebrow="isMapPreviewTabId(entry.id) || isLibraryMapEntry(entry.id) ? 'Map' : ''"
                                  :subtitle="mapBrowserEntrySubtitle(entry.id)"
                                  :selected="isMapBrowserEntryActive(entry.id)"
                                  :deletable="isGameMapBrowserEntry(entry.id) && maps.length > 1"
                                  delete-title="Delete map"
                                  delete-label="Delete map"
                                  @select="openMapBrowserEntry(entry.id)"
                                  @delete="askDeleteGameMap(entry)"
                                >
                                  <template #icon>
                                    <svg viewBox="0 0 24 24" aria-hidden="true">
                                      <path
                                        v-for="(path, index) in mapBrowserEntryIconPaths(entry.id)"
                                        :key="index"
                                        :d="path"
                                      />
                                    </svg>
                                  </template>
                                  <template #preview>
                                    <div
                                      v-if="isMapPreviewTabId(entry.id)"
                                      class="map-browser-preview"
                                      :title="`Preview of ${entry.label}`"
                                    >
                                      <MiniMap
                                        v-if="mapBrowserPreviewsFor(entry.id)"
                                        :map="mapBrowserPreviewsFor(entry.id)!"
                                        :assets="gameData?.gameAssets ?? []"
                                        :width="44"
                                        :pixels-per-tile="6"
                                      />
                                      <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                                        <path
                                          v-for="(path, index) in SCRIPT_TAB_ICONS['map-preview']"
                                          :key="index"
                                          :d="path"
                                        />
                                      </svg>
                                    </div>
                                    <div
                                      v-else-if="isLibraryMapEntry(entry.id)"
                                      class="map-browser-preview"
                                      :title="`Preview of ${entry.label}`"
                                    >
                                      <MiniMap
                                        v-if="libraryMapBrowserPreviewFor(entry.id)"
                                        :map="libraryMapBrowserPreviewFor(entry.id)!.map"
                                        :assets="libraryMapBrowserPreviewFor(entry.id)!.assets"
                                        :width="44"
                                        :pixels-per-tile="6"
                                      />
                                      <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                                        <path
                                          v-for="(path, index) in SCRIPT_TAB_ICONS['map-preview']"
                                          :key="index"
                                          :d="path"
                                        />
                                      </svg>
                                    </div>
                                  </template>
                                </ListEntry>
                              </div>
                            </div>
                          </div>
                        </div>
                        <div
                          v-else-if="tabId === 'admin'"
                          class="script-embedded-page"
                        >
                          <AdminUsers
                            :can-admin="isAdmin"
                            :current-uid="playerUid"
                          />
                        </div>
                        <div
                          v-else-if="tabId === 'game-characters'"
                          class="script-embedded-page"
                        >
                          <NpcEditor
                            key="char"
                            :game-id="gameId"
                            :focus-npc-id="focusNpcId"
                            :revision="charRevision"
                            :kind="'char'"
                            @open-character-editor="openCharacterEditor"
                            @character-deleted="onCharacterDocumentDeleted"
                          />
                        </div>
                        <div
                          v-else-if="tabId === 'game-mobs'"
                          class="script-embedded-page"
                        >
                          <NpcEditor
                            key="npc"
                            :game-id="gameId"
                            :focus-npc-id="focusNpcId"
                            :revision="charRevision"
                            :kind="'npc'"
                            @open-character-editor="openCharacterEditor"
                            @character-deleted="onCharacterDocumentDeleted"
                          />
                        </div>
                        <div
                          v-else-if="tabId === 'game-items'"
                          class="script-embedded-page"
                        >
                          <ItemEditor
                            :game-id="gameId"
                            :save-id="saveId"
                            :revision="itemsRevision"
                            @inventory-change="emit('inventoryChange', $event)"
                            @open-item-editor="openItemEditor"
                            @item-deleted="onItemDocumentDeleted"
                          />
                        </div>
                        <div
                          v-else-if="isLibraryTabId(tabId)"
                          class="script-embedded-page"
                        >
                          <div class="library-browser">
                            <ListFilter
                              v-model="librarySearch"
                              placeholder="Search"
                              aria-label="Search assets"
                              :count="filteredLibraryAssets.length"
                              :total="libraryAssets.length"
                            />

                            <div class="library-type-filters">
                              <div
                                v-if="librarySubtypeLevel && (isCharacterSetsSubtype || !selectedCharsetId)"
                                class="library-type-row"
                              >
                                <span
                                  v-if="tabId === 'library-images'"
                                  class="library-type-label"
                                >
                                  Image type
                                </span>
                                <span
                                  v-else-if="tabId === 'library-audio'"
                                  class="library-type-label"
                                >
                                  Type
                                </span>
                                <div class="filter-row">
                                  <button
                                    v-for="option in librarySubtypeLevel.options"
                                    :key="option.id"
                                    type="button"
                                    class="ui-filter-button"
                                    :class="{ 'ui-filter-button--active': (libraryTypePath[1] ?? '') === option.id }"
                                    @click="selectLibraryType(1, option.id)"
                                  >
                                    {{ option.label }}
                                  </button>
                                </div>
                              </div>
                              <template v-if="isCharacterSetsSubtype">
                                <div class="library-type-row">
                                  <span class="library-type-label">Character set</span>
                                  <div class="filter-row">
                                    <button
                                      v-for="option in characterSetOptions"
                                      :key="option.id"
                                      type="button"
                                      class="ui-filter-button"
                                      :class="{ 'ui-filter-button--active': selectedCharsetId === option.id }"
                                      @click="selectCharacterSet(option.id)"
                                    >
                                      {{ option.label }}
                                    </button>
                                  </div>
                                </div>
                                <div
                                  v-for="level in libraryDetailLevels"
                                  :key="level.depth"
                                  class="library-type-row"
                                >
                                  <span class="library-type-label">
                                    {{ tabId === 'library-audio' && level.depth === 2 ? 'Format' : level.label }}
                                  </span>
                                  <div class="filter-row">
                                    <button
                                      v-for="option in level.options"
                                      :key="option.id"
                                      type="button"
                                      class="ui-filter-button"
                                      :class="{ 'ui-filter-button--active': (libraryTypePath[level.depth] ?? '') === option.id }"
                                      @click="selectLibraryType(level.depth, option.id)"
                                    >
                                      {{ option.label }}
                                    </button>
                                  </div>
                                </div>
                              </template>
                              <template v-else-if="selectedCharsetId && charsetPartLevel">
                                <div class="library-type-row">
                                  <span class="library-type-label">Part</span>
                                  <div class="filter-row">
                                    <button
                                      v-for="option in charsetPartLevel.options"
                                      :key="option.id"
                                      type="button"
                                      class="ui-filter-button"
                                      :class="{ 'ui-filter-button--active': (libraryTypePath[2] ?? '') === option.id }"
                                      @click="selectCharsetPart(option.id)"
                                    >
                                      {{ option.label }}
                                    </button>
                                  </div>
                                </div>
                              </template>
                              <template v-else>
                                <div
                                  v-for="level in libraryDetailLevels"
                                  :key="level.depth"
                                  class="library-type-row"
                                >
                                  <span class="library-type-label">
                                    {{ tabId === 'library-audio' && level.depth === 2 ? 'Format' : level.label }}
                                  </span>
                                  <div class="filter-row">
                                    <button
                                      v-for="option in level.options"
                                      :key="option.id"
                                      type="button"
                                      class="ui-filter-button"
                                      :class="{ 'ui-filter-button--active': (libraryTypePath[level.depth] ?? '') === option.id }"
                                      @click="selectLibraryType(level.depth, option.id)"
                                    >
                                      {{ option.label }}
                                    </button>
                                  </div>
                                </div>
                              </template>
                            </div>

                            <div
                              v-if="tabId === 'library-images' && imageTagOptions.length"
                              class="library-type-row"
                            >
                              <span class="library-type-label">Tags</span>
                              <div class="filter-row">
                                <button
                                  v-for="tag in imageTagOptions"
                                  :key="tag"
                                  type="button"
                                  class="ui-filter-button"
                                  :class="{ 'ui-filter-button--active': libraryTagFilter === tag }"
                                  @click="toggleLibraryTag(tag)"
                                >
                                  {{ tag }}
                                </button>
                              </div>
                            </div>

                            <p v-if="charSetsLoading" class="library-state">Loading character sets…</p>
                            <p v-else-if="charSetsError" class="library-state library-state--error">
                              {{ charSetsError }}
                            </p>
                            <p v-else-if="!filteredLibraryAssets.length" class="library-state">
                              {{ libraryEmptyMessage }}
                            </p>

                            <div class="ui-list-grid">
                              <button
                                v-if="libraryCreateAction"
                                type="button"
                                class="ui-list-create"
                                @click="requestNewLibraryAsset"
                              >
                                <span class="ui-list-create-icon">+</span>
                                <span class="ui-list-create-text">
                                  <strong>[{{ libraryCreateAction.label }}]</strong>
                                  <small>{{ libraryCreateAction.description }}</small>
                                </span>
                              </button>
                              <ListEntry
                                v-for="asset in filteredLibraryAssets"
                                :key="asset.key"
                                :label="asset.name"
                                :subtitle="libraryAssetSubtitle(asset)"
                                :deletable="isLibraryAssetDeletable(asset)"
                                :icon-tint="libraryAssetIconTint(asset)"
                                delete-title="Delete asset"
                                delete-label="Delete asset"
                                @select="openLibraryAsset(asset)"
                                @delete="askLibraryAssetDelete(asset)"
                              >
                                <template #icon>
                                  <template v-if="asset.kind === 'image'">
                                    <span class="library-thumb-wrap">
                                      <TileThumb
                                        :url="asset.tile.url"
                                        :w="asset.tile.w"
                                        :h="asset.tile.h"
                                        :anim="Math.max(1, asset.tile.anim)"
                                        :variants="Math.max(1, asset.tile.variants)"
                                        :variant="representativeVariant(asset.tile)"
                                        :fps="asset.tile.fps ?? 4"
                                        :size="libraryListIconSize"
                                      />
                                      <span class="library-variant-badge">
                                        {{ Math.max(1, asset.tile.variants) }}
                                      </span>
                                    </span>
                                  </template>
                                  <template v-else-if="asset.kind === 'character'">
                                    <span class="library-entry-char">
                                      <CharLayerThumb
                                        :game-id="gameId"
                                        :set-id="asset.set.id"
                                        :geometry="asset.geometry"
                                        :folder="asset.layer.folder"
                                        :file="asset.file"
                                        :backed="asset.layer.backed"
                                        :revision="charRevision"
                                      />
                                    </span>
                                  </template>
                                  <template v-else-if="asset.kind === 'effect'">
                                    <img
                                      v-if="asset.effect.url"
                                      :src="asset.effect.url"
                                      :alt="asset.effect.name"
                                      loading="lazy"
                                    />
                                    <span v-else>FX</span>
                                  </template>
                                  <template v-else>
                                    {{ asset.asset.kind === 'music' ? '♪' : '♫' }}
                                  </template>
                                </template>

                                <template #actions>
                                  <template v-if="asset.kind === 'character'">
                                    <button
                                      type="button"
                                      class="resource-edit-icon"
                                      title="Edit"
                                      aria-label="Edit"
                                      @click.stop="editCharacterLayer(asset)"
                                    >
                                      <svg viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M4 20h4l10.5-10.5-4-4L4 16v4z" />
                                        <path d="M13.5 6.5l4 4" />
                                      </svg>
                                    </button>
                                  </template>

                                  <template v-else-if="asset.kind === 'effect'">
                                    <button
                                      type="button"
                                      class="resource-edit-icon effect-preview-button"
                                      title="Preview"
                                      aria-label="Preview"
                                      @mouseenter="onEffectPreviewEnter(asset.effect, $event)"
                                      @mouseleave="onEffectPreviewLeave(asset.effect)"
                                      @click.stop="onEffectPreviewClick(asset.effect, $event)"
                                    >
                                      <svg viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                                        <circle cx="12" cy="12" r="3" />
                                      </svg>
                                    </button>
                                    <button
                                      v-if="asset.effect.stoppable"
                                      type="button"
                                      class="resource-edit-icon"
                                      title="Stop"
                                      aria-label="Stop"
                                      @click.stop="stopEffectPreview(asset.effect)"
                                    >
                                      <svg viewBox="0 0 24 24" aria-hidden="true">
                                        <rect x="7" y="7" width="10" height="10" fill="currentColor" stroke="none" />
                                      </svg>
                                    </button>
                                  </template>

                                  <template v-else-if="asset.kind === 'audio'">
                                    <button
                                      type="button"
                                      class="ui-button resource-edit"
                                      :title="playingAudioId === asset.asset.id ? 'Stop' : 'Listen'"
                                      :aria-label="playingAudioId === asset.asset.id ? 'Stop' : 'Listen'"
                                      @click.stop="toggleAudio(asset.asset)"
                                    >
                                      <svg
                                        v-if="playingAudioId === asset.asset.id"
                                        viewBox="0 0 24 24"
                                        aria-hidden="true"
                                      >
                                        <rect x="7" y="7" width="10" height="10" rx="1" />
                                      </svg>
                                      <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M8 5l11 7-11 7z" />
                                      </svg>
                                    </button>
                                    <button
                                      v-if="asset.asset.source.type === 'zzfx' || asset.asset.source.type === 'zzfx-sequence' || asset.asset.source.type === 'midi'"
                                      type="button"
                                      class="resource-edit-icon"
                                      title="Edit"
                                      aria-label="Edit"
                                      @click.stop="editSoundAsset(asset.asset)"
                                    >
                                      <svg viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M4 20h4l10.5-10.5-4-4L4 16v4z" />
                                        <path d="M13.5 6.5l4 4" />
                                      </svg>
                                    </button>
                                  </template>
                                </template>
                              </ListEntry>
                            </div>
                          </div>
                        </div>
                        <template v-else-if="isItemTabId(tabId)">
                          <ItemEditorScreen
                            :key="tabId"
                            :game-id="gameId"
                            :focus-item-id="itemTabItemId(tabId || '')"
                            :tab-id="tabId || ''"
                            @open-item="openItemEditor"
                            @item-deleted="onItemDocumentDeleted"
                            @item-saved="onItemDocumentChanged"
                          />
                        </template>
                        <template v-else-if="isCharacterTabId(tabId)">
                          <CharacterEditorScreen
                            :key="tabId"
                            :game-id="gameId"
                            :revision="charRevision"
                            :focus-npc-id="characterTabCharacterId(tabId || '')"
                            :tab-id="tabId || ''"
                            :get-npc-placements="getNpcPlacements"
                            :get-player-placement="getPlayerPlacement"
                            @open-character="openCharacterEditor"
                            @character-deleted="onCharacterDocumentDeleted"
                            @character-saved="onCharacterDocumentChanged"
                            @edit-char-layer="openCharacterLayerEditor"
                            @player-appearance="emit('playerAppearance', $event)"
                            @player-name="emit('playerName', $event)"
                            @npcs-changed="emit('npcsChanged')"
                            @navigate="emit('navigate', $event)"
                          />
                        </template>
                        <template v-else-if="isFilterTabId(tabId)">
                          <FilterPresetEditor
                            :key="tabId"
                            :tab-id="tabId || ''"
                            :preset="filterMetaForTab(tabId || '')"
                            :proposed-id="filterTabPresetId(tabId || '')"
                            :assets="loadedTiles"
                            :save="saveEffectPreset"
                            :allocate-id="nextFilterId"
                            :remove="removeFilterPreset"
                            @rekey="
                              (oldId: string, newId: string) =>
                                replaceWorkspaceTabId(filterTabId(oldId), filterTabId(newId))
                            "
                          />
                        </template>
                        <template v-else-if="isVisualEffectTabId(tabId)">
                          <VisualEffectEditor
                            v-if="visualEffectMetaForTab(tabId || '')"
                            :key="tabId"
                            :tab-id="tabId || ''"
                            :preset="visualEffectMetaForTab(tabId || '')"
                            :assets="loadedTiles"
                            :save="saveVisualEffectPreset"
                          />
                          <p v-else class="script-tile-info-empty">Effect not found.</p>
                        </template>
                        <template v-else-if="isImageTabId(tabId)">
                          <BitmapEditor
                            v-if="imageTabAssetExists(tabId)"
                            :key="tabId"
                            :tab-id="tabId || ''"
                            :save-document="
                              (payload: BitmapSavePayload, forceNew: boolean) =>
                                saveImageTab(imageTabAssetId(tabId || ''), payload, forceNew)
                            "
                            v-bind="imageEditorPropsForAsset(imageTabAssetId(tabId))"
                            @delete-image="deleteImageTab(imageTabAssetId(tabId))"
                          />
                          <p v-else class="script-tile-info-empty">Image not found.</p>
                        </template>
                        <template v-else-if="isSoundTabId(tabId)">
                          <MidiEditor
                            v-if="soundTabMidiAsset(tabId)"
                            :key="`midi-${tabId}`"
                            :asset-id="soundTabAssetId(tabId)"
                            :name="soundTabMidiAsset(tabId)?.name ?? ''"
                            :url="soundTabMidiAsset(tabId)?.url ?? ''"
                            :playing="playingAudioId === soundTabAssetId(tabId)"
                            @toggle-preview="toggleSoundTabPreview(tabId)"
                            @delete-sound="deleteSoundTab(soundTabAssetId(tabId))"
                          />
                          <ZzfxEditor
                            v-else-if="soundTabAssetExists(tabId)"
                            :key="tabId"
                            :tab-id="tabId || ''"
                            :save-document="
                              (payload: ZzfxSavePayload, forceNew: boolean) =>
                                saveSoundTab(soundTabAssetId(tabId || ''), payload, forceNew)
                            "
                            v-bind="soundEditorPropsForAsset(soundTabAssetId(tabId))"
                            @delete-sound="deleteSoundTab(soundTabAssetId(tabId))"
                          />
                          <p v-else class="script-tile-info-empty">Sound not found.</p>
                        </template>
                        </div>
                      </template>
                    </div>
                    </template>
                  </section>
                </Teleport>
              </template>
            </div>
            <div
              v-if="charsetLayerTarget && characterLayerEditorProps"
              class="character-layer-editor-overlay"
            >
              <BitmapEditor
                :key="`char-layer:${charsetLayerTarget.setId}:${charsetLayerTarget.folder}:${charsetLayerTarget.file}`"
                v-bind="characterLayerEditorProps"
                :save-document="saveCharsetLayer"
                @close="closeCharacterLayerEditor"
              />
            </div>
            </div>
            </div>
      </section>
    </div>

    <Teleport to="body">
      <div
        v-if="newImageDialogOpen"
        class="image-dialog-backdrop"
        @click.self="newImageDialogOpen = false"
      >
        <form
          class="image-dialog"
          role="dialog"
          aria-modal="true"
          :aria-label="newImageDialogTitle"
          @submit.prevent="createNewImageFromDialog"
        >
          <h3>{{ newImageDialogTitle }}</h3>
          <label v-if="!newImageTypeLocked">
            Type
            <select v-model="newImageTypeDraft">
              <option
                v-for="option in NEW_IMAGE_TYPE_OPTIONS"
                :key="option.id"
                :value="option.id"
              >
                {{ option.label }}
              </option>
            </select>
          </label>
          <label v-if="showNewImageDecorSubtype">
            Decor
            <select v-model="newImageDecorTypeDraft">
              <option
                v-for="option in NEW_IMAGE_DECOR_OPTIONS"
                :key="option.id"
                :value="option.id"
              >
                {{ option.label }}
              </option>
            </select>
          </label>
          <label v-if="showNewImageHouseSubtype">
            House
            <select v-model="newImageHouseTypeDraft">
              <option
                v-for="option in NEW_IMAGE_HOUSE_OPTIONS"
                :key="option.id"
                :value="option.id"
              >
                {{ option.label }}
              </option>
            </select>
          </label>
          <label>
            {{ showNewImageCharacterFields ? 'Layer name' : 'Name' }}
            <input v-model="newImageNameDraft" type="text" maxlength="80" />
          </label>
          <template v-if="showNewImageOtherSize">
            <label>
              Size
              <select v-model="newImageOtherSizeModeDraft">
                <option value="fullscreen">
                  Full screen ({{ VIEW_W }}×{{ VIEW_H }})
                </option>
                <option value="custom">Custom</option>
              </select>
            </label>
            <div
              v-if="newImageOtherSizeModeDraft === 'custom'"
              class="image-dialog-size-row"
            >
              <label>
                Width
                <input
                  v-model="newImageOtherWidthDraft"
                  type="number"
                  min="1"
                  step="1"
                />
              </label>
              <label>
                Height
                <input
                  v-model="newImageOtherHeightDraft"
                  type="number"
                  min="1"
                  step="1"
                />
              </label>
            </div>
          </template>
          <label v-else-if="showNewImageSize">
            Size
            <select v-model="newImagePixelSizeDraft">
              <option
                v-for="size in NEW_IMAGE_PIXEL_SIZES"
                :key="size.value"
                :value="size.value"
              >
                {{ size.label }}
              </option>
            </select>
          </label>
          <label v-if="showNewImageOrientation">
            Orientation
            <select v-model="newImageOrientationDraft">
              <option value="horizontal">Horizontal</option>
              <option value="vertical">Vertical</option>
            </select>
          </label>
          <div
            v-if="!showNewImageCharacterFields && imageTagOptions.length"
            class="image-dialog-tags"
          >
            <span>Tags</span>
            <div class="filter-row">
              <button
                v-for="tag in imageTagOptions"
                :key="tag"
                type="button"
                class="ui-filter-button"
                :class="{ 'ui-filter-button--active': newImageTagsDraft.includes(tag) }"
                @click="toggleNewImageTag(tag)"
              >
                {{ tag }}
              </button>
            </div>
          </div>
          <div v-if="hasNewImageCustomFields" class="image-dialog-custom">
            <CustomDataEditor
              v-model="newImageCustomDataDraft"
              mode="fields"
              :definitions="imageCustomVars"
              :context="newImageCustomContext"
            />
          </div>
          <template v-if="showNewImageCharacterFields">
            <label>
              Character set
              <select
                v-model="newImageCharacterSetDraft"
                :disabled="!newImageCharacterSetOptions.length"
                @change="onNewImageCharacterSetChange"
              >
                <option value="" disabled>Choose a character set…</option>
                <option
                  v-for="option in newImageCharacterSetOptions"
                  :key="option.id"
                  :value="option.id"
                >
                  {{ option.label }}
                </option>
              </select>
            </label>
            <label>
              Part
              <select
                v-model="newImageCharacterPartDraft"
                :disabled="!newImageCharacterPartOptions.length"
              >
                <option value="" disabled>Choose a part…</option>
                <option
                  v-for="option in newImageCharacterPartOptions"
                  :key="option.id"
                  :value="option.id"
                >
                  {{ option.label }}
                </option>
              </select>
            </label>
            <p v-if="!newImageCharacterSetOptions.length" class="image-dialog-error">
              No character sets available.
            </p>
          </template>
          <p v-if="newImageCreateError" class="image-dialog-error">
            {{ newImageCreateError }}
          </p>
          <div class="image-dialog-actions">
            <button
              type="button"
              class="ui-button"
              :disabled="newImageBusy"
              @click="newImageDialogOpen = false"
            >
              Cancel
            </button>
            <button type="submit" class="ui-button ui-button--primary" :disabled="newImageBusy">
              {{ newImageBusy ? 'Creating…' : 'Create' }}
            </button>
          </div>
        </form>
      </div>
    </Teleport>

    <FilterPreviewDialog
      :open="Boolean(filterPreviewEffect)"
      :effect="filterPreviewEffect"
      :assets="loadedTiles"
      :anchor="filterPreviewAnchor"
      @hover-enter="cancelFilterPreviewClose"
      @hover-leave="scheduleFilterPreviewClose"
    />

    <VisualEffectHoverPreview
      :open="Boolean(visualEffectPreview)"
      :effect="visualEffectPreview"
      :anchor="visualEffectPreviewAnchor"
      @hover-enter="cancelVisualEffectPreviewClose"
      @hover-leave="scheduleVisualEffectPreviewClose"
    />

    <AudioCreateDialog
      :open="audioCreateDialogOpen"
      :initial-kind="audioCreateKind"
      :initial-source="audioCreateSource"
      :lock-kind="true"
      :lock-source="audioCreateSourceLocked"
      :upload-audio="props.uploadAudioAsset"
      @close="audioCreateDialogOpen = false"
      @create-zzfx="createAudioFromDialog"
    />

    <AssetPicker
      :open="scriptAssetPickerOpen"
      :items="scriptAssetOptions"
      title="Choose an asset"
      @preview="previewScriptPickerItem"
      @select="chooseScriptPickerItem"
      @close="closeScriptAssetPicker"
    />

    <AssetPicker
      :open="scriptItemPickerOpen"
      :items="scriptItemOptions"
      title="Choose an item"
      help="The id is used in give, take and has."
      @select="chooseScriptItem"
      @close="closeScriptItemPicker"
    />

    <ConfirmDialog
      :open="Boolean(imageError)"
      title="Image"
      :message="imageError"
      confirm-label="OK"
      hide-cancel
      @confirm="imageError = ''"
      @cancel="imageError = ''"
    />

    <ConfirmDialog
      :open="Boolean(soundError)"
      title="Sound"
      :message="soundError"
      confirm-label="OK"
      hide-cancel
      @confirm="soundError = ''"
      @cancel="soundError = ''"
    />

    <ConfirmDialog
      :open="Boolean(libraryDeleteTarget)"
      title="Delete asset"
      :message="libraryDeleteTarget ? `The asset “${libraryDeleteTarget.name}” will be permanently deleted.` : ''"
      confirm-label="Delete"
      cancel-label="Cancel"
      danger
      @confirm="confirmLibraryAssetDelete"
      @cancel="libraryDeleteTarget = null"
    />

    <ConfirmDialog
      :open="Boolean(libraryDeleteError)"
      title="Delete asset"
      :message="libraryDeleteError"
      confirm-label="OK"
      hide-cancel
      @confirm="libraryDeleteError = ''"
      @cancel="libraryDeleteError = ''"
    />

    <EditorSaveAsDialog
      :open="newFilterNameDialogOpen"
      v-model="newFilterNameDraft"
      title="New image filter"
      aria-label="New image filter"
      field-label="Name"
      confirm-label="Create"
      @cancel="newFilterNameDialogOpen = false"
      @confirm="confirmNewFilter"
    />

    <EditorSaveAsDialog
      :open="newVisualEffectNameDialogOpen"
      v-model="newVisualEffectNameDraft"
      title="New visual effect"
      aria-label="New visual effect"
      field-label="Name"
      confirm-label="Create"
      @cancel="newVisualEffectNameDialogOpen = false"
      @confirm="confirmNewVisualEffect"
    />

    <EditorSaveAsDialog
      :open="mapSaveAsDialogOpen"
      v-model="mapSaveAsNameDraft"
      title="Duplicate map"
      @cancel="mapSaveAsDialogOpen = false"
      @confirm="confirmMapSaveAs"
    />

    <EditorDialog
      :open="newMapDialogOpen"
      title="New map"
      confirm-label="Create map"
      @cancel="newMapDialogOpen = false"
      @confirm="createNewMapFromDialog"
    >
      <div class="map-dialog-fields">
        <label>
          Width
          <input v-model.number="newMapSizeDraft.x" type="number" min="1" max="256" />
        </label>
        <label>
          Height
          <input v-model.number="newMapSizeDraft.y" type="number" min="1" max="256" />
        </label>
      </div>
    </EditorDialog>

    <ConfirmDialog
      :open="Boolean(gameMapDeleteTarget)"
      title="Delete map"
      :message="gameMapDeleteTarget ? `The map “${gameMapDeleteTarget.name}” will be permanently deleted.` : ''"
      confirm-label="Delete"
      cancel-label="Cancel"
      danger
      @confirm="confirmDeleteGameMap"
      @cancel="gameMapDeleteTarget = null"
    />

    <ConfirmDialog
      :open="mapDeleteDialogOpen"
      title="Delete map"
      :message="`Permanently Delete « ${mapNameFor(mapDeleteMapId)} » from this Game?`"
      confirm-label="Delete"
      cancel-label="Cancel"
      danger
      @confirm="confirmDeleteCurrentMap"
      @cancel="mapDeleteDialogOpen = false"
    />

  </div>
</template>

<style scoped>
.ide-workspace {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  flex-direction: column;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.ide-workspace:focus,
.ide-workspace:focus-within {
  outline: none;
}

/* Page Map : la map occupe la gauche, le content la droite. */
.ide-workspace--map {
  background: transparent;
  pointer-events: none;
}

.ide-workspace--map:focus-within {
  box-shadow: none;
}

.ide-workspace--map .code-header {
  pointer-events: auto;
  background: var(--ed-surface-1);
}

.ide-workspace--map .code-body {
  overflow: hidden;
  pointer-events: none;
}

.ide-workspace--map .paint-toolbar,
.ide-workspace--map .map-content,
.ide-workspace--map .map-splitter {
  pointer-events: auto;
}

/* Dialogues et pickers sont rendus hors du corps : ils restent cliquables. */
.ide-workspace--map > :not(.code-header):not(.code-body) {
  pointer-events: auto;
}

.map-layout {
  display: flex;
  flex: 1;
  min-height: 0;
}

.map-area {
  flex: 1 1 0;
  min-width: 160px;
  min-height: 0;
}

.map-splitter {
  flex: 0 0 6px;
  border-radius: 3px;
  background: var(--ed-border);
  cursor: col-resize;
  touch-action: none;
}

.map-splitter:hover,
.map-splitter:active {
  background: var(--ed-border-accent);
}

.map-content {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 10px;
  min-width: 200px;
  min-height: 0;
  padding-right: 14px;
  overflow-y: auto;
  background: var(--ed-surface-1);
}

.map-content--script {
  overflow: hidden;
}

.code-header {
  position: relative;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px 0;
  background: transparent;
}

.screen-select {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: 0 0 auto;
}

.screen-select-label {
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.screen-select-field {
  position: relative;
  display: flex;
  align-items: center;
}

.screen-select select {
  min-width: 104px;
  padding: 5px 22px 5px 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  appearance: none;
  cursor: pointer;
}

.screen-select select:focus {
  border-color: var(--ed-accent);
  outline: none;
}

.map-select,
.map-select .screen-select-field,
.map-select select {
  width: 100%;
}

.map-actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}

.map-action {
  padding: 5px 9px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.map-action:hover:not(:disabled) {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.map-action:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.map-action--danger {
  margin-left: auto;
  border-color: var(--ed-danger);
  color: var(--ed-danger);
}

.map-action--danger:hover:not(:disabled) {
  border-color: var(--ed-danger);
  color: var(--ed-danger);
}

.screen-select-caret {
  position: absolute;
  right: 7px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  pointer-events: none;
}

.case-navigator {
  display: grid;
  grid-template-columns: 22px auto 22px;
  grid-template-rows: 20px auto 20px;
  align-items: center;
  justify-items: center;
  gap: 2px;
}

.case-navigator .code-title-wrap {
  grid-column: 2;
  grid-row: 2;
}

.case-nav {
  display: grid;
  place-items: center;
  width: 22px;
  height: 20px;
  padding: 0;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-3);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.case-nav:hover {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
}

.case-nav--up {
  grid-column: 2;
  grid-row: 1;
}

.case-nav--left {
  grid-column: 1;
  grid-row: 2;
}

.case-nav--right {
  grid-column: 3;
  grid-row: 2;
}

.case-nav--down {
  grid-column: 2;
  grid-row: 3;
}

.code-title-wrap {
  position: relative;
  min-width: 0;
}

.floor-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.walls-check {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
  user-select: none;
}

.walls-check input {
  width: 15px;
  height: 15px;
  margin: 0;
  accent-color: var(--ed-accent);
  cursor: pointer;
}

.case-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.code-title {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 5px 10px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text);
  font: inherit;
  font-size: calc(14px * var(--editor-text-scale, 1));
  font-weight: 700;
  cursor: pointer;
}

.code-title:hover {
  border-color: var(--ed-border-accent);
  background: var(--ed-button-bg);
}

.code-caret {
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.case-title-input {
  flex: 1;
  min-width: 0;
  padding: 6px 9px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(13px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.case-title-input::placeholder {
  color: var(--ed-text-faint);
}

.case-title-input:focus {
  border-color: var(--ed-accent);
  outline: none;
}

.title-backdrop {
  position: fixed;
  inset: 0;
  z-index: 20;
}

.title-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 30;
  display: flex;
  flex-direction: column;
  width: min(320px, calc(100vw - 32px));
  max-height: 320px;
  overflow-y: auto;
  padding: 6px;
  border: 2px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-2);
  box-shadow: 0 12px 32px rgb(0 0 0 / 50%);
}

.title-empty {
  margin: 0;
  padding: 8px;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.title-item {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text);
  font: inherit;
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-align: left;
  cursor: pointer;
}

.title-item:hover {
  border-color: var(--ed-border-accent);
  background: var(--ed-button-bg);
}

.title-item--active {
  border-color: var(--ed-accent);
}

.title-item-label {
  color: var(--ed-text-muted);
}

.code-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  padding: 4px 8px 8px 8px;
  overflow-y: auto;
}

.screen-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.image-panel {
  flex: 1;
  min-height: 0;
  gap: 8px;
  overflow: hidden;
}

.image-editor-host {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.sound-editor-panel {
  flex: 1;
  min-height: 0;
  gap: 0;
  overflow: hidden;
}

.sound-editor-host {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.image-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2100;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgb(3 6 18 / 72%);
}

.image-dialog {
  display: flex;
  width: min(360px, 90vw);
  flex-direction: column;
  gap: 14px;
  padding: 18px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-3);
  box-shadow: 0 18px 48px rgb(0 0 0 / 50%);
}

.image-dialog h3 {
  margin: 0;
  font-size: calc(16px * var(--editor-text-scale, 1));
}

.image-dialog label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-transform: uppercase;
}

.image-dialog-tags {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-transform: uppercase;
}

.image-dialog select,
.image-dialog input {
  padding: 7px 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(13px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.image-dialog-size-row {
  display: flex;
  gap: 10px;
}

.image-dialog-size-row label {
  flex: 1;
  min-width: 0;
}

.image-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.image-dialog-error {
  margin: 0;
  color: var(--ed-danger);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.game-panel {
  flex: 1;
  min-height: 0;
}

.game-body {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 16px;
}

.variables-panel {
  flex: 1;
  min-height: 0;
}

.game-script-panel {
  --game-script-panel-gap: 4px;
  flex: 1;
  min-height: 0;
  gap: var(--game-script-panel-gap);
}

.game-script-title-bar--map-tabs {
  margin-bottom: calc(var(--game-script-panel-gap) * -1);
}

.game-script-title-bar--map-tabs .script-panel-actions {
  align-self: flex-end;
}

.game-script-zones {
  display: flex;
  flex: 1;
  flex-direction: row;
  gap: 6px;
  min-width: 0;
  min-height: 0;
}

.game-script-zones-main {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  gap: 4px;
}

.character-layer-editor-overlay {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border-radius: 5px;
  background: var(--ed-surface-1);
}

.character-layer-editor-overlay > :deep(.asset-editor) {
  width: 100%;
  height: 100%;
  min-height: 0;
}

.game-script-screen-bar {
  display: flex;
  width: calc(var(--editor-icon-size, 20px) + 24px);
  flex: 0 0 auto;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  padding: 4px 0;
  border: 0;
  background: transparent;
}

.game-script-screen-button {
  width: 100%;
  flex: 0 0 auto;
}

.script-panel-actions {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 2px;
}

.map-title-mode-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.map-title-mode-group .map-title-mode-button {
  height: 28px;
  min-width: 0;
  padding: 0 10px;
  border: 0;
  border-radius: 5px;
}

.map-title-mode-button {
  display: inline-flex;
  min-width: 96px;
  height: 32px;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 14px;
  border: 1px solid transparent;
  border-bottom: 0;
  border-radius: 6px 6px 0 0;
  background: #ffffff;
  color: #1b2233;
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.map-title-mode-button svg {
  width: calc(var(--editor-icon-size, 20px) * 0.85);
  height: calc(var(--editor-icon-size, 20px) * 0.85);
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.map-title-mode-label {
  line-height: 1;
}

.map-title-mode-button:hover,
.map-title-mode-button:focus-visible {
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  outline: none;
}

.map-title-mode-button--active {
  border-color: var(--ed-border-accent);
  background: var(--ed-surface-4);
  color: var(--ed-accent);
}

.game-script-panel .scripts-source {
  flex: 1;
  min-height: 0;
}

.game-script-welcome {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 10px;
  padding: 24px;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-1);
  text-align: center;
}

.game-script-welcome h2 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(24px * var(--editor-text-scale, 1));
}

.game-script-welcome p {
  max-width: 440px;
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(13px * var(--editor-text-scale, 1));
}

.game-script-workspace {
  display: grid;
  flex: 1;
  min-width: 0;
  min-height: 0;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 0;
}

.script-workspace-slot {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-1);
}

.script-zone--left {
  grid-column: 1;
  grid-row: 1;
}

.script-zone--main {
  grid-column: 1;
  grid-row: 1;
}

.script-zone--bottom {
  grid-column: 1;
  grid-row: 1;
}

.script-workspace-slot--drop {
  outline: 1px dashed var(--ed-accent);
  outline-offset: -2px;
}

.script-workspace-slot--phantom {
  border-style: dashed;
  border-color: var(--ed-border-accent);
  background: rgb(16 26 68 / 35%);
}

.script-zone-phantom-label {
  display: grid;
  flex: 1;
  place-items: center;
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.script-workspace-slot--floating :deep(.script-slot-tabs) {
  cursor: move;
}

.script-workspace-slot--floating {
  min-width: 180px;
  min-height: 120px;
  border-color: var(--ed-border-accent);
  box-shadow: 0 14px 38px rgb(0 0 0 / 55%);
}

.script-slot-body {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  overflow: auto;
}

.script-slot-body--map,
.script-slot-body--gameplay {
  overflow: hidden;
}

.script-slot-content {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  --ed-embedded-page-bg: hsl(240, 30%, 95%);
}

.script-slot-content--detail {
  --ed-surface-2: var(--ed-surface-1);
  overflow: auto;
  background: var(--ed-embedded-page-bg);
}

.script-slot-content--playground {
  padding: 8px;
  background: var(--ed-embedded-page-bg);
}

.script-slot-content > * {
  min-width: 0;
  min-height: 0;
}

.script-slot-empty {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  justify-content: center;
}

.script-slot-add {
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font-size: calc(16px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.script-slot-add:hover,
.script-slot-add:focus-visible {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  outline: none;
}

.script-slot-body :deep(.script-insert-dock--embedded) {
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  border: 0;
  border-radius: 0;
}

.script-slot-body .script-tile-info-panel {
  width: 100%;
  border: 0;
  border-radius: 0;
}

.script-slot-body .script-logs-panel--slot {
  flex: 1 1 0;
  border-top: 0;
}

.script-slot-body .script-logs-body {
  max-height: none;
  flex: 1 1 auto;
}

.script-map-panel,
.script-map-editor {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

.script-map-editor {
  flex-direction: column;
  gap: 0;
  overflow: hidden;
}

.script-map-editor :deep(.editor-toolbar) {
  flex: 0 0 auto;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
  min-height: 36px;
  padding: 5px;
  border: 0;
  border-bottom: 1px solid var(--ed-border);
  border-radius: 0;
  background: var(--ed-surface-2);
}

.script-map-editor :deep(.editor-toolbar) > * {
  order: 2;
}

.script-map-editor :deep(.editor-bar-group) {
  order: 1;
}

.script-map-editor :deep(.script-menu-trigger--icon) {
  min-height: 44px;
  padding: 4px 6px;
  font-size: calc(10px * var(--editor-text-scale, 1));
  line-height: 1.1;
}

.script-map-editor :deep(.script-menu-trigger-icon) {
  width: 20px;
  height: 20px;
}

.script-map-editor :deep(.editor-error) {
  order: 2;
  margin-left: 0;
}

.map-document-insert-tools {
  display: contents;
}

.script-map-editor :deep(.map-document-insert-tools) > *,
.script-map-editor :deep(.paint-toolbar) > * {
  order: 2;
}

.script-map-editor :deep(.paint-toolbar) {
  display: contents;
}

.map-document-end-tools {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}

.map-document-end-tools--flush {
  margin-left: 0;
}

.map-document-tool-toggle {
  min-width: 0;
  gap: 5px;
}

.map-document-tool-toggle-icon {
  width: var(--editor-icon-size, 20px);
  height: var(--editor-icon-size, 20px);
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.map-document-tool-toggle--active {
  border-color: var(--ed-accent);
  background: var(--ed-surface-4);
  color: var(--ed-accent);
}

.map-document-panels {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.map-document-panel {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
}

.map-document-code {
  min-width: 220px;
  padding: 6px 8px;
  overflow: hidden;
  background: var(--ed-surface-1);
}

.map-document-code .scripts-source {
  flex: 1 1 auto;
  min-height: 0;
}

.map-document-code .scripts-error {
  margin-top: 4px;
}

.map-document-map {
  min-width: 240px;
  overflow: hidden;
}

.map-document-info {
  min-width: 220px;
}

.map-document-playground {
  min-width: 240px;
  overflow: hidden;
  background: var(--ed-surface-0);
}

.script-source-editor {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.script-source-editor-main {
  display: flex;
  flex: 1 1 58%;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
}

.script-source-editor-main > .scripts-source {
  flex: 1 1 auto;
  min-height: 0;
}

.script-source-playground {
  flex: 1 1 42%;
  border-left: 1px solid var(--ed-border);
}

.map-document-splitter {
  flex: 0 0 6px;
  border-radius: 3px;
  background: var(--ed-border);
  cursor: col-resize;
  touch-action: none;
}

.map-document-splitter:hover,
.map-document-splitter:active {
  background: var(--ed-border-accent);
}

.script-map-editor .paint-toolbar {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
}

.script-map-layout {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

.script-map-area {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.script-map-area :deep(.map-preview) {
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
}

.script-map-area :deep(.map-preview.map-preview--embedded) {
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.script-map-panel :deep(.map-preview) {
  flex: 1 1 auto;
  min-width: 0;
}

.script-map-tile-info-panel {
  display: flex;
  flex: 0 0 280px;
  min-width: 220px;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
  border-left: 1px solid var(--ed-border);
  background: var(--ed-surface-0);
}

.script-map-tile-info-head {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 0 4px 0 8px;
  border-bottom: 1px solid var(--ed-border);
  background: var(--ed-surface-3);
}

.script-map-tile-info-head strong {
  flex: 1;
  color: var(--ed-accent);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.script-map-tile-info-body {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
}

.script-gameplay-host {
  position: relative;
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--ed-bg);
}

.script-gameplay-wrap {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  align-items: stretch;
  justify-content: stretch;
}

.script-debug {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
}

.script-debug-splitter {
  flex: 0 0 6px;
  min-height: 6px;
  border-radius: 3px;
  background: var(--ed-border);
  cursor: row-resize;
  touch-action: none;
}

.script-debug-splitter:hover,
.script-debug-splitter:active {
  background: var(--ed-border-accent);
}

.script-debug .script-logs-panel--slot {
  flex: 1 1 0;
  min-height: 0;
  overflow: hidden;
  border-top: 1px solid var(--ed-border);
}

.script-debug .script-logs-body {
  flex: 1 1 auto;
  min-height: 0;
  max-height: none;
}

.script-embedded-page--game {
  overflow-x: hidden;
}

.map-browser {
  display: flex;
  width: 100%;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  gap: 8px;
}

.map-browser-section {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
}

.map-browser-section + .map-browser-section {
  margin-top: 6px;
}

.map-browser-preview {
  display: grid;
  width: 52px;
  height: 52px;
  flex: 0 0 52px;
  place-items: center;
  padding: 3px;
  overflow: hidden;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
}

.map-browser-preview svg {
  width: var(--editor-icon-size, 20px);
  height: var(--editor-icon-size, 20px);
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.map-browser-preview :deep(.mini-map) {
  width: 44px;
  height: 44px;
  object-fit: contain;
  pointer-events: none;
}

.map-dialog-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.map-dialog-fields label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.map-dialog-fields input {
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.script-embedded-page {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  overflow: auto;
  padding: var(--editor-layout-page-padding, 8px);
  background: var(--ed-embedded-page-bg, hsl(240, 28%, 90%));
}

.script-embedded-page > * {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
}

.script-slot-content > .asset-editor {
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-height: 0;
}

.script-slot-content > .sound-editor {
  flex: 1 1 auto;
  min-height: 0;
}

.script-library-page {
  padding: 0;
  overflow: hidden;
}

.library-browser {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
}

.script-toolbar-icon {
  width: 14px;
  height: 14px;
  flex: 0 0 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.script-tab-move-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2200;
}

.script-tab-move-menu {
  position: fixed;
  z-index: 2201;
  min-width: 150px;
  padding: 4px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-3);
  box-shadow: 0 8px 20px rgb(0 0 0 / 45%);
}

.script-tab-move-title {
  padding: 3px 7px 2px;
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.script-tab-move-option {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 7px;
  padding: 4px 7px;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-align: left;
  cursor: pointer;
}

.script-menu-option-icon {
  width: 14px;
  height: 14px;
  flex: 0 0 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.script-tab-move-option:hover:not(:disabled),
.script-tab-move-option:focus-visible:not(:disabled) {
  background: var(--ed-border);
  color: var(--ed-accent);
  outline: none;
}

.script-tab-move-option:disabled {
  color: var(--ed-text-faint);
  cursor: default;
}

.script-tab-move-divider {
  height: 1px;
  margin: 4px 2px;
  background: var(--ed-border);
}

.script-tile-info-empty {
  margin: auto;
  padding: 16px;
  color: var(--ed-text-faint);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.script-slot-body :deep(.map-preview),
.script-map-popover :deep(.map-preview) {
  width: 100%;
  height: auto;
  flex: 1 1 0;
  min-height: 0;
}

.script-map-menu,
.script-tile-menu {
  position: relative;
}

.script-map-trigger {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 7px;
  min-height: 24px;
  max-width: 240px;
  padding: 0 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  white-space: nowrap;
  cursor: pointer;
}

.script-map-trigger:hover,
.script-map-trigger:focus-visible,
.script-map-trigger[aria-expanded='true'] {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  outline: none;
}

.script-map-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
}

.script-map-popover {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 61;
  display: flex;
  width: min(620px, 90vw);
  height: min(480px, 65vh);
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-1);
  box-shadow: 0 10px 28px rgb(0 0 0 / 50%);
}

.script-tile-popover {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 61;
  display: flex;
  width: min(420px, 90vw);
  height: min(520px, 65vh);
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-1);
  box-shadow: 0 10px 28px rgb(0 0 0 / 50%);
}

.script-tile-popover-body {
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.script-tile-popover-body .script-tile-info-panel {
  width: 100%;
  border: 0;
  border-radius: 0;
}

.script-map-popover-head {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  min-height: 30px;
  padding: 0 5px 0 9px;
  border-bottom: 1px solid var(--ed-border);
  background: var(--ed-surface-3);
}

.script-map-popover-head strong {
  flex: 1;
  color: var(--ed-accent);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.script-map-dock {
  min-height: 22px;
  padding: 0 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.script-map-dock:hover,
.script-map-dock:focus-visible {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  outline: none;
}

.script-map-close {
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text-muted);
  font-size: calc(16px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.script-map-close:hover,
.script-map-close:focus-visible {
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  outline: none;
}

.script-dock-splitter {
  position: relative;
  flex: 0 0 8px;
  cursor: col-resize;
  touch-action: none;
}

.script-dock-splitter::after {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 3px;
  width: 2px;
  background: var(--ed-border);
  content: '';
}

.script-dock-splitter:hover::after {
  background: var(--ed-accent);
}

.game-script-main {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
}

.script-logs-panel {
  display: flex;
  flex: 0 0 auto;
  min-height: 0;
  flex-direction: column;
  border-top: 1px solid var(--ed-border);
  background: var(--ed-surface-0);
}

.script-logs-head {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  min-height: 28px;
  padding: 0 4px 0 8px;
}

.script-logs-toggle {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 7px;
  min-width: 0;
  padding: 4px 0;
  border: 0;
  background: transparent;
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-align: left;
  cursor: pointer;
}

.script-logs-count {
  min-width: 18px;
  padding: 1px 5px;
  border-radius: 8px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-size: calc(10px * var(--editor-text-scale, 1)); line-height: 1.2; font-family: system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

.script-logs-caret {
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.script-logs-clear {
  padding: 2px 6px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-3);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.script-logs-clear:hover:not(:disabled) {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.script-logs-clear:disabled {
  opacity: 0.45;
  cursor: default;
}

.script-logs-body {
  max-height: 160px;
  overflow-y: auto;
  padding: 2px 8px 7px;
  border-top: 1px solid var(--ed-surface-3);
  font-size: calc(11px * var(--editor-text-scale, 1)); line-height: 1.45; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.script-logs-console {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  padding: 5px 8px 7px;
  border-top: 1px solid var(--ed-surface-3);
}

.script-logs-console-prompt {
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.script-logs-console-input {
  flex: 1 1 auto;
  min-width: 0;
  padding: 4px 6px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  outline: none;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.script-logs-console-input:focus {
  border-color: var(--ed-accent);
}

.script-logs-console-run {
  padding: 3px 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.script-logs-console-run:hover,
.script-logs-console-run:focus-visible {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  outline: none;
}

.script-logs-empty {
  margin: 4px 0;
  color: var(--ed-text-faint);
}

.script-log-row {
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr);
  align-items: baseline;
  gap: 8px;
  padding: 2px 0;
  color: var(--ed-text-soft);
}

.script-log-time {
  color: var(--ed-text-faint);
  white-space: nowrap;
}

.script-log-level {
  min-width: 34px;
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.script-log-row--info .script-log-level {
  color: #8fd3ff;
}

.script-log-row--warn .script-log-level {
  color: var(--ed-accent);
}

.script-log-row--error .script-log-level {
  color: var(--ed-danger);
}

.script-log-message {
  min-width: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.script-tab-close.script-dock-undock {
  display: grid;
  place-items: center;
}

.script-tab-close.script-dock-undock svg {
  width: 13px;
  height: 13px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.script-tab-close.script-dock-undock:hover,
.script-tab-close.script-dock-undock:focus-visible {
  color: var(--ed-accent);
}

.script-tabs-empty {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--ed-text-faint);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.script-tabs-empty p {
  margin: 0;
}

.game-script-bar,
.game-script-insert-bar {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 10px;
  min-height: 30px;
}

.script-playground-trigger {
  display: inline-flex;
  min-width: 52px;
  min-height: 50px;
  flex: 0 0 auto;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 4px 6px;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); line-height: 1.1; font-family: system-ui, sans-serif;
  white-space: nowrap;
  cursor: pointer;
}

.script-playground-trigger svg {
  width: 22px;
  height: 22px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.script-playground-trigger:hover,
.script-playground-trigger:focus-visible {
  border-color: var(--ed-border-accent);
  background: var(--ed-button-bg);
  color: var(--ed-text);
  outline: none;
}

.script-playground-trigger--active {
  border-color: var(--ed-accent);
  background: var(--ed-surface-4);
  color: var(--ed-accent);
}

.game-script-brand {
  width: 78px;
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  color: var(--ed-text-faint);
}

.game-script-brand-name {
  font-size: calc(10px * var(--editor-text-scale, 1));
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.game-script-context-icon {
  display: grid;
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  place-items: center;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text-muted);
}

.game-script-context-icon--button {
  cursor: pointer;
}

.game-script-context-icon--button:hover,
.game-script-context-icon--button:focus-visible {
  border-color: var(--ed-border-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  outline: none;
}

.game-script-context-icon svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.game-script-context-image {
  width: 100%;
  height: 100%;
  object-fit: contain;
  image-rendering: pixelated;
}

.game-script-title-group {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  flex-direction: column;
  gap: 1px;
}

.game-script-game-name {
  overflow: hidden;
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
  font-weight: 500;
  line-height: 1.1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.game-script-title {
  min-width: 0;
  overflow: hidden;
  color: var(--ed-accent);
  font-size: calc(17px * var(--editor-text-scale, 1));
  font-weight: 700;
  line-height: 1.15;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.game-script-title-line {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 6px;
}

.game-script-document-kind {
  flex: 0 0 auto;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
  font-weight: 600;
}

.game-script-title-edit {
  display: grid;
  width: 24px;
  height: 24px;
  flex: 0 0 24px;
  place-items: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text-muted);
  cursor: pointer;
}

.game-script-title-edit:hover,
.game-script-title-edit:focus-visible {
  border-color: var(--ed-border-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  outline: none;
}

.game-script-title-edit svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.game-script-title-input {
  min-width: 120px;
  max-width: 340px;
  height: 28px;
  padding: 0 7px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-family: inherit;
  font-size: calc(17px * var(--editor-text-scale, 1));
  font-weight: 700;
}

.game-script-title-input:focus {
  border-color: var(--ed-accent);
  outline: none;
}

.game-script-title-actions {
  position: relative;
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
}

.game-script-title-cog {
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text-muted);
  cursor: pointer;
}

.game-script-title-cog:hover,
.game-script-title-cog:focus-visible {
  border-color: var(--ed-border-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  outline: none;
}

.game-script-title-cog svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.game-script-title-actions-menu {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 60;
  display: flex;
  min-width: 150px;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-3);
  box-shadow: 0 10px 24px rgb(0 0 0 / 45%);
}

.game-script-title-actions-menu button {
  padding: 7px 9px;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text);
  font-family: inherit;
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-align: left;
  cursor: pointer;
}

.game-script-title-actions-menu button:hover {
  background: var(--ed-button-bg);
}

.game-script-title-actions-danger {
  color: var(--ed-danger);
}

.game-script-close {
  display: grid;
  width: 26px;
  height: 26px;
  flex: 0 0 26px;
  place-items: center;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text-muted);
  font-size: calc(18px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.game-script-close:hover,
.game-script-close:focus-visible {
  border-color: var(--ed-border-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  outline: none;
}

.game-script-language-select {
  min-height: 24px;
  margin-left: auto;
  padding: 0 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-transform: none;
  cursor: pointer;
}

.game-script-language-select:hover,
.game-script-language-select:focus {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  outline: none;
}

.script-readonly-badge {
  padding: 2px 6px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-transform: none;
}

.screen-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.screen-head h2,
.screen-section h3 {
  margin: 0;
  color: var(--ed-text);
}

.screen-head h2 {
  font-size: calc(18px * var(--editor-text-scale, 1));
}

.screen-head p {
  margin: 4px 0 0;
  color: var(--ed-text-faint);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.screen-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.screen-section--wide {
  grid-column: 1 / -1;
}

.screen-section h3 {
  display: flex;
  align-items: baseline;
  gap: 8px;
  color: var(--ed-accent);
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.screen-section h3 span {
  color: var(--ed-text-faint);
  font-family: ui-monospace, SFMono-Regular, monospace;
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.tile-groups {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
  align-items: start;
}

.tile-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.tile-row {
  display: grid;
  grid-template-columns: 38px 18px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  min-height: 42px;
  padding: 2px 8px 2px 2px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  background: var(--ed-surface-2);
}

.tile-row-thumb {
  width: 38px;
  height: 38px;
  border: 1px solid rgb(0 0 0 / 35%);
  border-radius: 2px;
  image-rendering: pixelated;
  object-fit: cover;
}

.tile-row-thumb--empty {
  background: var(--ed-surface-3);
}

.tile-row-char {
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.tile-row-name {
  overflow: hidden;
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tile-row-count {
  min-width: 46px;
  color: var(--ed-text-muted);
  font-family: ui-monospace, SFMono-Regular, monospace;
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-align: right;
}

.resource-card {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
}

.resource-card--clickable {
  cursor: pointer;
}

.resource-card--clickable:hover {
  border-color: var(--ed-accent);
  background: var(--ed-surface-3);
}

.resource-card--create {
  width: 100%;
  color: inherit;
  font: inherit;
  text-align: left;
  border-style: dashed;
  border-color: var(--ed-border-accent);
  cursor: pointer;
}

.resource-card--create:hover {
  border-color: var(--ed-accent);
  background: var(--ed-surface-3);
}

.resource-thumb {
  display: grid;
  width: 64px;
  height: 64px;
  flex: 0 0 64px;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-button-bg);
}

.resource-card :deep(.char-layer-thumb) {
  border-color: var(--ed-border-control);
  border-radius: 5px;
}

.resource-thumb img {
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
  object-fit: contain;
}

.resource-thumb--create {
  color: var(--ed-accent);
  font-size: calc(28px * var(--editor-text-scale, 1)); line-height: 1; font-family: ui-monospace, SFMono-Regular, monospace;
  background: radial-gradient(circle at 50% 40%, #1d2c66, var(--ed-surface-1));
}

.resource-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.resource-meta strong {
  color: var(--ed-accent);
  font-size: calc(13px * var(--editor-text-scale, 1));
}

.resource-meta span {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.resource-meta code {
  overflow: hidden;
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.resource-meta .library-type-path {
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
}

.filter-row {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
}

.resource-search {
  width: 120px;
  padding: 2px 6px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.resource-search::placeholder {
  color: var(--ed-text-faint);
}

.library-filters {
  flex-wrap: wrap;
  justify-content: flex-end;
}

.library-type-filters {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.library-type-row {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  min-width: 0;
}

.library-type-row .filter-row {
  margin-left: 0;
  flex-wrap: wrap;
}

.library-type-label {
  display: block;
  width: 100%;
  margin-top: 8px;
  padding-bottom: 3px;
  border-bottom: 1px solid var(--ed-border);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  white-space: nowrap;
}

.library-state {
  margin: 0;
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.library-state--error {
  color: var(--ed-danger);
}

.resource-thumb--audio {
  color: var(--ed-accent);
  font-size: calc(28px * var(--editor-text-scale, 1)); font-family: ui-monospace, SFMono-Regular, monospace;
  background: radial-gradient(circle at 50% 40%, #1d2c66, var(--ed-surface-1));
}

.resource-edit {
  flex: 0 0 auto;
  min-height: 28px;
  padding: 3px 7px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1));
  font-family: system-ui, sans-serif;
  cursor: pointer;
}

.library-thumb-wrap {
  position: relative;
  display: grid;
  width: 100%;
  height: 100%;
  place-items: center;
}

.library-variant-badge {
  position: absolute;
  top: 1px;
  right: 1px;
  min-width: 15px;
  padding: 1px 3px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-0);
  color: var(--ed-accent);
  font-size: calc(9px * var(--editor-text-scale, 1));
  font-weight: 700;
  line-height: 1.15;
  text-align: center;
  pointer-events: none;
}

.library-entry-char {
  display: block;
  width: 100%;
  height: 100%;
}

.library-entry-char :deep(.char-layer-thumb) {
  width: 100%;
  height: 100%;
  flex-basis: 100%;
  border: 0;
  border-radius: 0;
  background: transparent;
}

.resource-edit:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.resource-edit-icon {
  display: grid;
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  place-items: center;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--ed-text-soft);
  cursor: pointer;
}

.resource-edit-icon svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}

.resource-edit-icon:hover {
  color: var(--ed-accent);
}

.case-dz {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 10px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.case-dz-head,
.case-dz-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dz-mode {
  display: inline-flex;
  margin-left: auto;
  overflow: hidden;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
}

.dz-mode button {
  padding: 4px 9px;
  border: 0;
  background: var(--ed-surface-1);
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.dz-mode button + button {
  border-left: 1px solid var(--ed-border-accent);
}

.dz-mode button.dz-mode--active {
  background: var(--ed-accent);
  color: var(--ed-surface-2);
}

.dz-corner-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.dz-corner {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.dz-corner input {
  width: 100%;
  min-width: 0;
  padding: 5px 6px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.case-dz-label {
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.dz-button {
  width: 28px;
  height: 26px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(16px * var(--editor-text-scale, 1)); line-height: 1; font-family: ui-monospace, monospace;
  cursor: pointer;
}

.dz-button:disabled {
  opacity: 0.35;
  cursor: default;
}

.case-dz-value {
  min-width: 28px;
  color: var(--ed-accent);
  font-size: calc(13px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  text-align: center;
}

.case-dz-unit {
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.tile-edit {
  display: grid;
  grid-template-columns: repeat(4, minmax(160px, 1fr));
  align-items: start;
  gap: 12px;
  padding: 10px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 5px;
  background: var(--ed-surface-2);
}

.tile-edit-preview {
  position: relative;
  width: 192px;
  height: 192px;
  max-width: 100%;
  margin: 0 auto 10px;
  overflow: hidden;
  border: 2px solid rgb(0 0 0 / 30%);
  border-radius: 4px;
  cursor: pointer;
}

.tile-edit-preview img {
  display: block;
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
  object-fit: contain;
}

/* Une colonne par couche : sol, revêtement, mur/toit, décor. */
.paint-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 6px;
}

.paint-context {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 6px 0;
}

.paint-context-floor {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.paint-context-floor select {
  padding: 4px 6px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.house-pickers {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.house-picker {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 9px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-button-bg);
  color: var(--ed-text-soft);
  font: inherit;
  font-size: calc(11px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.house-picker:hover {
  border-color: var(--ed-accent);
}

.house-picker span {
  color: var(--ed-text-muted);
}

.house-picker b {
  overflow: hidden;
  color: var(--ed-accent);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.paint-tool {
  display: grid;
  flex: 0 0 auto;
  justify-items: center;
  gap: 3px;
  width: 72px;
  padding: 6px 4px 5px;
  color: var(--ed-text-soft);
  font: inherit;
  font-size: calc(11px * var(--editor-text-scale, 1));
  line-height: 1.1;
  text-align: center;
  background: var(--ed-button-bg);
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  cursor: pointer;
}

.paint-tool-icon {
  width: 24px;
  height: 24px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.paint-tool-label {
  overflow: hidden;
  max-width: 100%;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.paint-tool:hover:not(:disabled) {
  background: var(--ed-surface-4);
}

.paint-tool:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.paint-check {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  line-height: 1.5;
  cursor: pointer;
}

.clone-layers-section {
  margin-bottom: 12px;
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.clone-layers-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.clone-layers-head h3 {
  margin: 0;
}

.clone-check-all {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.clone-check-all input {
  accent-color: var(--ed-accent);
}

.clone-layer-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.clone-layer-target {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  border: 0;
  padding: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  text-align: left;
}

.clone-layer-target:hover {
  color: var(--ed-accent);
}

.clone-layer-field {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.clone-layer-check {
  width: 14px;
  height: 14px;
  flex: 0 0 14px;
  accent-color: var(--ed-accent);
  cursor: pointer;
}

.eraser-layer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 6px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.eraser-layer:hover {
  border-color: var(--ed-border-accent);
}

.clone-layer-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-link);
}

.clone-layer-icon svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.3;
  stroke-linecap: square;
  stroke-linejoin: miter;
}

.clone-layer-labels {
  display: flex;
  min-width: 0;
  flex-direction: column;
  line-height: 1.15;
}

.clone-layer-category {
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.clone-layer-value {
  overflow: hidden;
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.clone-layer-name {
  margin-left: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ed-link);
}

.clone-layer-caret {
  color: var(--ed-text-muted);
  flex: 0 0 auto;
}

.clone-layer-options {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 8px;
}

.clone-script-editor {
  min-width: 0;
}

.layer-form-row {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
}

.layer-form-label {
  color: var(--ed-link);
  font-size: calc(11px * var(--editor-text-scale, 1));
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

.layer-inline-button:hover:not(:disabled) {
  background: var(--ed-surface-3);
}

.layer-inline-button:disabled {
  opacity: 0.35;
  cursor: default;
}

.layer-inline-button--active {
  border-color: var(--ed-link);
  background: var(--ed-surface-4);
  color: var(--ed-text);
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

.clone-flag-options {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.clone-flag-option {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.clone-flag-option input {
  margin: 0;
  accent-color: var(--ed-accent);
}

.clone-flag-icon {
  width: 34px;
  height: 22px;
  fill: none;
  stroke: var(--ed-text-faint);
  stroke-width: 1.4;
}

.clone-flag-icon--active {
  stroke: var(--ed-accent);
}

.clone-flag-wall {
  stroke: var(--ed-accent);
  stroke-width: 3;
}

.clone-vars-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.clone-layer-input {
  margin-left: auto;
  min-width: 140px;
  max-width: 65%;
  padding: 3px 6px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.clone-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 120;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgb(2 5 15 / 72%);
}

.clone-modal {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: min(720px, 100%);
  max-height: min(82vh, 720px);
  padding: 14px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-1);
  box-shadow: 0 18px 50px rgb(0 0 0 / 65%);
}

.clone-modal--vars {
  width: min(560px, 100%);
  overflow-y: auto;
}

.clone-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.clone-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.paint-check input {
  margin-top: 2px;
  accent-color: var(--ed-accent);
}

.paint-steppers {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
}

.paint-stepper {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.paint-stepper-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}

.paint-stepper-controls button {
  width: 24px;
  height: 24px;
  color: var(--ed-text-soft);
  font: inherit;
  background: var(--ed-button-bg);
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  cursor: pointer;
}

.paint-stepper-controls b {
  min-width: 18px;
  color: var(--ed-accent);
  font-family: ui-monospace, SFMono-Regular, monospace;
  text-align: center;
}

.paint-hint {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  line-height: 1.5;
}

.paint-tool--active {
  color: var(--ed-surface-2);
  background: var(--ed-accent);
  border-color: var(--ed-accent);
  font-weight: 700;
  box-shadow: 0 0 0 2px rgb(245 215 110 / 25%);
}

.paint-tool--active .paint-tool-icon {
  width: 30px;
  height: 30px;
  stroke-width: 1.8;
}

.paint-group + .paint-group {
  margin-top: 12px;
}

.paint-group-title {
  margin: 0 0 6px;
  padding-bottom: 4px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  border-bottom: 1px solid var(--ed-border-soft);
}

.paint-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.paint-entry {
  border: 2px solid var(--ed-border-soft);
  border-radius: 5px;
  background: var(--ed-surface-2);
}

.paint-entry--active {
  border-color: var(--ed-accent);
}

.paint-tile {
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) auto 12px;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 4px 8px 4px 4px;
  color: var(--ed-text-soft);
  font: inherit;
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-align: left;
  background: none;
  border: 0;
  cursor: pointer;
}

.paint-tile:hover {
  background: var(--ed-surface-2);
}

.paint-tile--active {
  min-height: 80px;
  grid-template-columns: 64px minmax(0, 1fr) auto 12px;
  color: var(--ed-accent);
}

.paint-tile-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.paint-tile-count {
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
  white-space: nowrap;
}

.paint-tile-caret {
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-align: center;
}

.paint-variants {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  padding: 6px;
  border-top: 1px solid var(--ed-border-soft);
}

.paint-undo {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  max-width: 280px;
  padding: 6px 10px;
  color: var(--ed-text-soft);
  font: inherit;
  font-size: calc(12px * var(--editor-text-scale, 1));
  background: var(--ed-button-bg);
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  cursor: pointer;
}

.paint-undo:hover:not(:disabled) {
  background: var(--ed-surface-4);
}

.paint-undo:disabled {
  opacity: 0.45;
  cursor: default;
}

.paint-undo span {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.tile-column {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

@media (max-width: 1100px) {
  .tile-edit {
    grid-template-columns: repeat(2, minmax(160px, 1fr));
  }
}

.indoor-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.indoor-toggle input {
  accent-color: var(--ed-accent);
}

.side-row {
  display: flex;
  gap: 4px;
}

.side-button {
  min-width: 28px;
  padding: 3px 6px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  cursor: pointer;
}

.side-button--active {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.decor-style {
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.tile-color {
  width: 26px;
  height: 20px;
  padding: 0;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-1);
}

.tile-check {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.tile-field {
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.variant-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
}

.variant-button {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--ed-border-soft);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
  cursor: pointer;
}

.variant-button--active {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.variant-button img {
  width: 100%;
  height: 100%;
  image-rendering: pixelated;
  object-fit: contain;
  background-color: #4a4a5a;
}

.tile-field-row {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 4px;
}

.tile-edit-button {
  padding: 4px 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-transform: none;
  letter-spacing: 0;
  cursor: pointer;
}

.tile-edit-button:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.tile-paint-button {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.tile-paint-button:hover:not(:disabled) {
  background: var(--ed-surface-2);
}

.tile-picker-button {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 130px;
  padding: 5px 7px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 3px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-transform: none;
  letter-spacing: 0;
  cursor: pointer;
}

.tile-picker-button:hover {
  border-color: var(--ed-text-faint);
  background: var(--ed-surface-3);
}

.tile-picker-thumb {
  width: 22px;
  height: 22px;
  flex: 0 0 22px;
  border: 1px solid rgb(0 0 0 / 35%);
  border-radius: 2px;
  background: var(--ed-surface-1);
  image-rendering: pixelated;
  object-fit: contain;
}

.tile-picker-caret {
  margin-left: auto;
  color: var(--ed-text-faint);
}

.editor-panel {
  flex: 1;
  min-height: 0;
  gap: 10px;
}

.editor-mainbar {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding-bottom: 8px;
}

.editor-map-wrap {
  position: relative;
  flex: 0 1 250px;
  min-width: 180px;
}

.editor-map-button {
  display: flex;
  width: 100%;
  height: 38px;
  min-height: 38px;
  align-items: center;
  gap: 8px;
  padding: 3px 8px;
  border: 1px solid transparent;
  border-radius: 5px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  text-align: left;
  cursor: pointer;
}

.editor-map-button:hover {
  border-color: var(--ed-border-accent);
}

.editor-map-button--open {
  border-color: var(--ed-accent);
}

.editor-map-thumb {
  display: grid;
  width: 52px;
  height: 30px;
  flex: 0 0 52px;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-bg-deep);
}

.editor-map-thumb img,
.editor-map-thumb :deep(canvas),
.editor-map-thumb :deep(.mini-map) {
  display: block;
  max-width: 100%;
  max-height: 100%;
  image-rendering: pixelated;
}

.editor-map-text {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 1px;
}

.editor-map-text strong {
  overflow: hidden;
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.editor-map-text small {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.editor-map-caret {
  color: var(--ed-text-muted);
}

.editor-map-backdrop {
  position: fixed;
  inset: 0;
  z-index: 20;
}

.editor-map-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 21;
  display: flex;
  width: min(420px, 86vw);
  max-height: 60vh;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-3);
  box-shadow: 0 8px 24px rgb(0 0 0 / 45%);
  overflow-y: auto;
}

.editor-map-option {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text);
  text-align: left;
  cursor: pointer;
}

.editor-map-menu .editor-map-thumb {
  width: 72px;
  height: 42px;
  flex: 0 0 72px;
}

.editor-map-menu .editor-map-text strong {
  font-size: calc(13px * var(--editor-text-scale, 1));
}

.editor-map-menu .editor-map-text small {
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.editor-map-option:hover,
.editor-map-option--active {
  background: var(--ed-button-bg);
}

.editor-map-delete {
  width: 24px;
  height: 24px;
  flex: 0 0 24px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  color: var(--ed-text-muted);
  font-size: calc(16px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.editor-map-delete:hover {
  border-color: var(--ed-danger-bg);
  background: var(--ed-danger-bg);
  color: var(--ed-danger);
}

.editor-map-new {
  min-height: 32px;
  margin-top: 4px;
  padding: 0 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-align: left;
  cursor: pointer;
}

.editor-map-new:hover {
  border-color: var(--ed-accent);
}

.editor-tabs {
  display: flex;
  flex: 0 0 auto;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  overflow: hidden;
}

.editor-tab {
  display: inline-flex;
  height: 38px;
  min-height: 38px;
  align-items: center;
  gap: 5px;
  padding: 0 11px;
  border: 0;
  border-right: 1px solid var(--ed-border);
  border-radius: 0;
  background: var(--ed-surface-1);
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.editor-tab:last-child {
  border-right: 0;
}

.editor-tab:hover {
  background: var(--ed-surface-3);
  color: var(--ed-text);
}

.editor-tab--active {
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  box-shadow: inset 0 -2px 0 var(--ed-accent);
}

.editor-play {
  display: inline-flex;
  height: 38px;
  min-height: 38px;
  align-items: center;
  gap: 5px;
  margin-left: auto;
  padding: 0 11px 0 9px;
  border: 1px solid var(--ed-success);
  border-radius: 4px;
  background: var(--ed-success);
  color: var(--ed-success);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.editor-play:hover {
  border-color: var(--ed-success);
  background: var(--ed-success);
}

.editor-play svg {
  width: 14px;
  height: 14px;
  fill: var(--ed-success);
  stroke: var(--ed-success);
}

.editor-play--active {
  border-color: var(--ed-danger);
  background: var(--ed-danger-bg);
  color: var(--ed-danger);
}

.editor-play--active svg {
  fill: var(--ed-danger);
  stroke: var(--ed-danger);
}

.editor-play--active:hover {
  border-color: var(--ed-danger);
  background: var(--ed-danger-bg);
}

.paint-toolbar {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 4px;
  min-width: 0;
  padding: 5px;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-2);
}

.map-layer-picker {
  display: inline-flex;
}

.map-layer-button {
  min-width: 110px;
  justify-content: flex-start;
  gap: 8px;
}

.map-layer-tool-picker {
  display: inline-flex;
}

.map-layer-stepper {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 1px;
}

.map-layer-step {
  width: 26px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: var(--ed-button-bg);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.map-layer-step:hover {
  color: var(--ed-text);
}

.map-layer-tool-button {
  min-width: 0;
  justify-content: flex-start;
  gap: 4px;
}

.map-layer-label {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  line-height: 1.1;
  text-align: left;
}

.map-tile-label {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  line-height: 1.1;
  text-align: left;
}

.map-layer-floor {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.map-tile-tool {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.map-layer-name {
  color: var(--ed-text);
}

.map-tile-name {
  overflow: hidden;
  color: var(--ed-text);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.paint-tool-menu.map-layer-menu {
  display: flex;
  width: auto;
  min-width: 340px;
  flex-direction: row;
  gap: 6px;
}

.map-layer-column {
  display: flex;
  min-width: 160px;
  flex: 1 1 0;
  flex-direction: column;
  gap: 2px;
}

.map-layer-column + .map-layer-column {
  padding-left: 6px;
  border-left: 1px solid var(--ed-border);
}

.map-layer-group-title {
  padding: 5px 7px 3px;
  color: var(--ed-accent);
  font-weight: 600; font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.map-layer-check {
  width: 12px;
  flex: 0 0 12px;
  color: var(--ed-accent);
}

.paint-tool-menu.map-tile-menu {
  width: 260px;
  overflow-y: hidden;
}

.map-shape-picker {
  display: inline-flex;
}

.paint-tool-menu.map-shape-menu {
  width: 170px;
}

.map-tile-search {
  width: 100%;
  box-sizing: border-box;
  margin-bottom: 0;
  padding: 5px 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.map-tile-search::placeholder {
  color: var(--ed-text-faint);
}

.map-tile-search-row {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 4px;
}

.map-tile-search-row .map-tile-search {
  flex: 1 1 auto;
  min-width: 0;
}

.map-tile-list {
  display: flex;
  min-height: 0;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  overflow-y: auto;
}

.map-tile-pipette {
  display: inline-flex;
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text-muted);
  cursor: pointer;
}

.map-tile-pipette:hover {
  background: var(--ed-button-bg);
  color: var(--ed-text);
}

.map-tile-pipette .paint-tool-icon {
  width: 20px;
  height: 20px;
}

.map-tile-option {
  width: 100%;
}

.map-tile-entry {
  display: flex;
  flex-direction: column;
}

.map-tile-none {
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  border: 1px dashed var(--ed-border-control);
  border-radius: 3px;
}

.map-tile-npc-avatar {
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  object-fit: cover;
  border-radius: 3px;
  background: var(--ed-surface-1);
  image-rendering: pixelated;
}

.map-tile-npc-icon {
  display: inline-flex;
  width: 28px;
  height: 28px;
  flex: 0 0 28px;
  align-items: center;
  justify-content: center;
}

.map-tile-npc-icon .paint-tool-icon {
  width: 20px;
  height: 20px;
}

.map-tile-option-name {
  min-width: 0;
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.map-tile-thumb {
  position: relative;
  display: inline-flex;
  flex: 0 0 28px;
}

.map-tile-variant-badge {
  position: absolute;
  top: -5px;
  right: -5px;
  padding: 0 3px;
  border: 1px solid var(--ed-border-control);
  border-radius: 3px;
  background: var(--ed-surface-2);
  color: var(--ed-text-soft);
  font-size: calc(9px * var(--editor-text-scale, 1));
  line-height: 1.3;
  white-space: nowrap;
  pointer-events: none;
}

.map-tile-variants {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 2px 0 4px 34px;
}

.map-tile-variant {
  padding: 2px;
  border: 1px solid transparent;
  border-radius: 3px;
  background: transparent;
  cursor: pointer;
}

.map-tile-variant:hover,
.map-tile-variant--active {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
}

.map-tile-empty {
  padding: 6px 7px;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.map-info-button .paint-tool-icon {
  width: 20px;
  height: 20px;
}

.map-content--info {
  min-width: 220px;
  padding: 0 0 0 8px;
  overflow-y: hidden;
  background: transparent;
}

.tile-info-panel {
  display: flex;
  min-height: 0;
  flex: 1 1 auto;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-1);
}

.tile-info-head {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-bottom: 1px solid var(--ed-border);
}

.tile-info-title {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.tile-info-title span {
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.tile-info-title strong {
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.tile-info-alias {
  width: 100%;
  box-sizing: border-box;
  padding: 4px 6px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.tile-info-alias::placeholder {
  color: var(--ed-text-faint);
}

.tile-info-close {
  width: 24px;
  height: 24px;
  flex: 0 0 24px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text-muted);
  font-size: calc(16px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.tile-info-close:hover {
  background: var(--ed-button-bg);
  color: var(--ed-text);
}

.tile-info-body {
  min-height: 0;
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 8px;
}

.paint-active-tool {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: 8px;
  padding: 2px 0;
}

.paint-active-tool-name {
  flex: 0 0 auto;
  color: var(--ed-accent);
  font-weight: 700; font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.paint-active-tool-value {
  min-width: 0;
  overflow: hidden;
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.paint-clone-row {
  display: flex;
  justify-content: flex-start;
}

.paint-toolbar-tool {
  position: relative;
  display: inline-flex;
  flex: 0 0 auto;
}

.paint-toolbar-tool-button {
  display: inline-flex;
  min-height: 46px;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.paint-toolbar-tool-button:hover {
  background: var(--ed-surface-4);
}

.paint-toolbar-tool-button--active {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-weight: 700;
}

.paint-toolbar-tool-button .paint-tool-icon {
  width: var(--editor-icon-size, 20px);
  height: var(--editor-icon-size, 20px);
  flex: 0 0 var(--editor-icon-size, 20px);
}

.paint-toolbar-tool-label {
  white-space: nowrap;
}

.paint-toolbar-tool-caret {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.paint-tool-backdrop {
  position: fixed;
  inset: 0;
  z-index: 21;
}

.paint-tool-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 22;
  display: flex;
  width: 180px;
  max-height: 60vh;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-3);
  box-shadow: 0 8px 24px rgb(0 0 0 / 45%);
  overflow-y: auto;
}

.map-zoom-menu {
  right: 0;
  left: auto;
  width: 120px;
}

.paint-tool-option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 7px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-align: left;
  cursor: pointer;
}

.paint-tool-option .paint-tool-icon {
  width: 20px;
  height: 20px;
  flex: 0 0 20px;
}

.paint-tool-option:hover:not(:disabled),
.paint-tool-option--active {
  background: var(--ed-button-bg);
}

.paint-tool-option:disabled {
  opacity: 0.4;
  cursor: default;
}

.paint-toolbar-shapes {
  display: inline-flex;
  flex: 0 0 auto;
  gap: 2px;
}

.paint-toolbar-shape {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 46px;
  padding: 0 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.paint-toolbar-shape .paint-tool-icon {
  width: 20px;
  height: 20px;
  flex: 0 0 20px;
}

.paint-toolbar-shape:hover {
  background: var(--ed-surface-4);
}

.paint-toolbar-shape--active {
  border-color: var(--ed-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-weight: 700;
}

.paint-toolbar-action {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  padding: 0 12px;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.paint-toolbar-action .paint-tool-icon {
  width: 20px;
  height: 20px;
  flex: 0 0 20px;
}

.paint-toolbar-action:hover:not(:disabled) {
  background: var(--ed-surface-4);
}

.paint-toolbar-action:disabled {
  opacity: 0.45;
  cursor: default;
}

.scripts-toolbar--editor {
  flex: 0 0 auto;
}

.editor-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 72%);
}

.editor-dialog {
  width: min(360px, 100%);
  padding: 14px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-3);
  box-shadow: 0 16px 48px rgb(0 0 0 / 55%);
}

.editor-dialog header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.editor-dialog h3 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(16px * var(--editor-text-scale, 1));
}

.editor-dialog-close {
  border: 0;
  background: transparent;
  color: var(--ed-text-muted);
  font-size: calc(20px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.editor-dialog-summary {
  margin: 12px 0;
  color: var(--ed-text-soft);
  font-size: calc(13px * var(--editor-text-scale, 1));
}

.editor-dialog-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.editor-dialog-fields label {
  display: flex;
  flex-direction: column;
  gap: 3px;
  color: var(--ed-link);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
}

.editor-dialog-fields input {
  padding: 6px 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.editor-dialog-primary {
  width: 100%;
  min-height: 34px;
  margin-top: 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.scripts-panel {
  flex: 1;
  min-height: 0;
  gap: 8px;
}

.scripts-toolbar {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.scripts-map-select {
  flex: 1 1 190px;
  min-width: 130px;
  width: auto;
}

.scripts-map-select .screen-select-field,
.scripts-map-select select {
  width: 100%;
}

.script-case-picker {
  position: relative;
  flex: 0 0 auto;
}

.script-case-button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.script-case-button:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.script-case-caret {
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.script-case-menu {
  left: auto;
  right: 0;
}

.script-case-navs {
  display: flex;
  gap: 3px;
}

.script-case-navs .case-nav {
  width: 24px;
  height: 28px;
}

.script-chip {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
  font: inherit;
  font-size: calc(11px * var(--editor-text-scale, 1));
  font-weight: 700;
  cursor: pointer;
}

.script-chip--new {
  border: 1px dashed var(--ed-link);
  background: transparent;
  color: var(--ed-text-muted);
}

.script-chip--new:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.script-chip--exists {
  border: 1px solid var(--ed-border-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
}

.script-chip--exists:hover {
  border-color: var(--ed-accent);
  background: var(--ed-border);
}

.scripts-source {
  flex: 1;
  min-height: 0;
}

.scripts-error {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  text-align: left;
  cursor: pointer;
  flex: 0 0 auto;
  margin: 0;
  color: var(--ed-danger);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.scripts-panel :deep(.script-source-head) {
  justify-content: flex-end;
}

.scripts-panel :deep(.script-source-head > span) {
  display: none;
}

.scripts-source :deep(.script-field) {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.scripts-source :deep(.cm-editor) {
  height: 100%;
}

.scripts-source :deep(.cm-scroller) {
  height: 100%;
  overflow: auto !important;
}

.script-assistant {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 5px;
}

.script-asset-context {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  min-height: 34px;
  padding: 4px 7px;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-surface-2);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.script-asset-context code {
  color: var(--ed-text-muted);
  font-family: ui-monospace, SFMono-Regular, monospace;
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.script-asset-kind {
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--ed-button-bg);
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.script-asset-kind--unknown {
  background: var(--ed-danger-bg);
  color: var(--ed-danger);
}

.script-asset-actions {
  display: flex;
  gap: 4px;
  margin-left: auto;
}

.script-asset-action {
  min-height: 28px;
  padding: 0 9px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.script-asset-action:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.script-asset-action--change {
  border-color: var(--ed-border-accent);
  background: var(--ed-button-bg);
  color: var(--ed-accent);
}

.script-asset-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 78%);
}

.script-asset-picker {
  display: flex;
  width: min(560px, 100%);
  max-height: min(78vh, 720px);
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-1);
  box-shadow: 0 18px 60px rgb(0 0 0 / 65%);
}

.script-asset-picker header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.script-asset-picker h3 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(16px * var(--editor-text-scale, 1));
}

.script-asset-picker p {
  margin: 3px 0 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.script-asset-picker code {
  font-family: ui-monospace, SFMono-Regular, monospace;
}

.script-asset-close {
  display: grid;
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  place-items: center;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(20px * var(--editor-text-scale, 1)); line-height: 1; font-family: system-ui, sans-serif;
  cursor: pointer;
}

.script-asset-search {
  width: 100%;
  min-height: 38px;
}

.script-asset-list {
  display: flex;
  min-height: 0;
  flex-direction: column;
  gap: 4px;
  overflow-y: auto;
}

.script-asset-row {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 52px;
  padding: 5px 7px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 5px;
  background: var(--ed-surface-2);
}

.script-asset-icon {
  display: grid;
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  place-items: center;
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-accent);
  font-size: calc(17px * var(--editor-text-scale, 1));
}

.script-asset-icon--effect {
  background: var(--ed-surface-4);
}

.script-asset-info {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 2px;
}

.script-asset-info strong {
  overflow: hidden;
  color: var(--ed-text);
  font-size: calc(13px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.script-asset-info code {
  overflow: hidden;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.script-asset-row-actions {
  display: flex;
  gap: 4px;
}

.script-asset-empty {
  margin: 10px 0;
  color: var(--ed-text-muted);
  font-size: calc(12px * var(--editor-text-scale, 1));
  text-align: center;
}

.script-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.script-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
}

.script-head strong {
  color: var(--ed-accent);
  font-size: calc(13px * var(--editor-text-scale, 1));
  text-transform: uppercase;
  letter-spacing: 0.06em;
}

.script-head span {
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.code-publish {
  display: flex;
  align-items: center;
  gap: 8px;
}

.nav-backdrop {
  position: fixed;
  inset: 0;
  z-index: 0;
}

.nav-left {
  position: relative;
  z-index: 1;
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.nav-mode-button {
  display: inline-flex;
  height: 38px;
  align-items: center;
  gap: 7px;
  padding: 0 10px;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
  white-space: nowrap;
}

.nav-mode-button:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.nav-icon {
  width: 18px;
  height: 18px;
  flex: 0 0 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.nav-icon--chevron {
  width: 12px;
  height: 12px;
  flex-basis: 12px;
}

.nav-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 2;
  min-width: 190px;
  padding: 6px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-1);
  box-shadow: 0 14px 40px rgb(0 0 0 / 55%);
  cursor: default;
}

.nav-menu-item {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}

.nav-menu-item:hover,
.nav-menu-item--active {
  background: var(--ed-button-bg);
  color: var(--ed-accent);
}

.nav-menu-check {
  width: 12px;
  flex: 0 0 12px;
  color: var(--ed-accent);
}

.nav-menu-icon {
  width: 16px;
  height: 16px;
  flex-basis: 16px;
}

.nav-menu-divider {
  height: 1px;
  margin: 5px 4px;
  background: var(--ed-border);
}

.nav-shortcuts {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 0;
}

.nav-map-picker {
  position: relative;
  display: inline-flex;
}

.nav-map-menu {
  min-width: 210px;
  max-height: calc(100vh - 80px);
  overflow-y: auto;
}

.nav-shortcut-caret {
  width: 14px;
  height: 14px;
  flex-basis: 14px;
}

.nav-tools {
  position: relative;
  z-index: 1;
  display: flex;
  min-width: 0;
  align-items: center;
}

.nav-section {
  position: relative;
}

.nav-section-button {
  display: inline-flex;
  height: 38px;
  align-items: center;
  gap: 7px;
  padding: 0 10px;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
  white-space: nowrap;
}

.nav-section-button:hover,
.nav-section-button--selected {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.charset-context-button {
  margin-left: 6px;
  cursor: default;
}

.nav-section-label {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  line-height: 1.1;
  text-align: left;
}

.nav-section-title {
  color: var(--ed-text-muted);
  font-size: calc(9px * var(--editor-text-scale, 1));
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.nav-section-value {
  white-space: nowrap;
}

.nav-workspace-picker {
  position: relative;
}

.nav-workspace-button {
  min-width: 148px;
}

.nav-workspace-menu {
  min-width: 380px;
}

.nav-workspace-columns {
  display: grid;
  grid-template-columns: minmax(180px, 1fr) minmax(180px, 1fr);
  gap: 8px;
}

.nav-workspace-column + .nav-workspace-column {
  padding-left: 8px;
  border-left: 1px solid var(--ed-border);
}

.nav-workspace-column-title {
  padding: 3px 6px 5px;
  color: var(--ed-text-faint);
  font-weight: 600; font-size: calc(10px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.nav-shortcut {
  display: inline-flex;
  height: 38px;
  align-items: center;
  gap: 7px;
  padding: 0 10px;
  border: 1px solid var(--ed-border);
  border-radius: 5px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
  white-space: nowrap;
}

.nav-shortcut:hover,
.nav-shortcut--active {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.nav-shortcut-label {
  display: flex;
  min-width: 0;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  line-height: 1.1;
  text-align: left;
}

.nav-shortcut-title {
  color: var(--ed-text-muted);
  font-size: calc(9px * var(--editor-text-scale, 1));
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.nav-shortcut-value {
  color: var(--ed-text);
  white-space: nowrap;
}

.ide-play {
  position: relative;
  z-index: 1;
  display: inline-flex;
  height: 38px;
  flex: 0 0 auto;
  align-items: center;
  gap: 7px;
  padding: 0 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
  margin-left: auto;
}

.ide-play:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

@media (max-width: 640px) {
  .code-header {
    flex-wrap: wrap;
    gap: 8px;
  }

  .screen-select {
    order: 1;
  }

  .screen-select-label {
    display: none;
  }

  .screen-select select {
    min-width: 94px;
  }

  .nav-left {
    flex: 1 1 100%;
  }

  .nav-shortcuts {
    order: 3;
  }

  .ide-play {
    order: 2;
    margin-left: auto;
  }

.code-close {
    order: 2;
    margin-left: auto;
  }

  .case-head {
    flex-wrap: wrap;
  }

  .case-title-input {
    flex: 1 1 100%;
  }

  .tile-groups {
    grid-template-columns: 1fr;
    gap: 14px;
  }

}

@media (max-width: 560px) {
  .code-body {
    gap: 10px;
    padding: 10px 10px 10px 4px;
  }

  .tile-edit {
    gap: 8px;
  }

  .tile-edit-preview {
    width: 192px;
    height: 192px;
  }

  .tile-picker-button {
    min-width: 112px;
  }
}

.code-clear {
  padding: 6px 10px;
  border: 1px solid #b48655;
  border-radius: 6px;
  background: #2a2010;
  color: var(--ed-accent-soft);
  font: inherit;
  font-size: 0.8em;
  cursor: pointer;
}

.code-clear:hover {
  background: #3d2d15;
}
</style>

@media (max-width: 640px) {
  .script-insert {
    min-height: 36px;
    padding: 0 12px;
    font-size: 12px;
  }

  .script-asset-action {
    min-height: 34px;
    padding: 0 11px;
  }

  .script-asset-picker {
    max-height: 88vh;
    padding: 12px;
  }

  .script-asset-row {
    min-height: 58px;
  }
}
