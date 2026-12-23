import { Camera } from './camera'
import { parseIconRef } from './iconRef'
import { AudioManager, type AudioVolumes } from './audio'
import { createAudioRuntime } from './audioRuntime'
import type {
  InstanceData,
  UserGameData,
  GameAudioAsset,
  GameAudioKind,
  GameEffectAsset,
  GameScriptProgram,
} from './api'
import { DEBUG, CAMERA_DIALOG_SMOOTHING, CORPSE_WALK_COST, FLOOR_HEIGHT, GAME_FONT, GAME_FONT_FILE, GAME_FONT_SIZE, GAME_ZOOM_Y, MAX_ENTITY_STAT, PIXEL_ART, TILE, VIEW_H, VIEW_W } from '@/AppConsts'
import { resizeMapData } from './mapResize'
import type { MapSettingsRequest } from './mapSettings'
import { Input } from './input'
import { editorFloor } from './editorFloor'
import {
  type CellSides,
  type DzValue,
  type MapData,
  type MapScriptEntry,
  type GameAsset,
  type TileOverride,
  type GameAssetKind,
  type FlipMode,
  type MapLayer,
  type TileOffset,
  GameMap,
} from './GameMap'
import type { PaintCloneLayers, PaintCellEdit, PaintSurface, WallPaintSide } from './paint'
import type { ImageColors } from './imageColors'
import { findApproachPath, findClosestPath, findPath, isCardinalNeighbor, type Cell } from './path'
import { engineIcons, type Facing } from './pipoya'
import { Player, facingLetter, withScriptProxy } from './player'
import { presenceClientId, type RemotePlayer } from './realtime'
import {
  applyInstanceMapPatch,
  cloneInstanceMapSnapshot,
  setTileOverrideData,
  setTileOverrideValue,
  type InstanceMapPatch,
  type InstancePatch,
  type InstancePatchPayload,
} from './instancePatch'
import { DEFAULT_APPEARANCE, type NpcAppearance } from './npcs'
import { Pointer } from './pointer'
import type { TileInfo, GameTileSummary } from './tiles'
import { createScreen } from './screen'
import { createFloatingWindow } from './floatingWindow'
import { attachGameWindow } from './windowEvents'
import {
  drawTileFrame,
  frameAt,
  gameTileInfoFromMeta,
  loadCodefunTile,
  type GameTileInfo,
} from './codefunTiles'
import {
  type Collision,
  type CodefunTileMeta,
  type MapUsage,
} from './codefunPng'
import { type AssetAnchor, type Orientation, type TileCenter } from './anchor'
import type { DitherMode } from '@/bitmap/quantize'
import { addItem, createState, removeItem } from './state'
import { ITEMS, setItems, type ItemStack } from './items'
import { aPersonne } from './french'
import { setEngineTranslationCatalog, setGameTranslationCatalog, t, translateText } from './i18n'
import { Chat } from './ui/chat'
import { Dialogue } from './ui/dialogue'
import { DynamicDialog } from './ui/dynamicDialog'
import { resolveUiTheme } from './ui/theme'
import { Hud } from './ui/hud'
import { ScriptHud, type ScriptHudOptions } from './ui/scriptHud'
import { Nameplates } from './ui/nameplates'
import { ScreenEffects } from './ui/screenEffects'
import { Inventory } from './ui/inventory'
import { Menu } from './ui/menu'
import { buildTiles3D, disposeTiles3D } from './render/three/tiles3d'
import { loadCharacterPortrait, loadPlayerFrames, releasePlayerFrames } from './render/three/player3d'
import { createGame3D, type Tile3DMap } from './render/three/game3d'
import type { IdeLayerVisibility } from './ideVisibility'
import { GameData } from './gameData'
import { setActiveGameVersion } from './gameVersion'
import { traceBootPhase } from '@/boot'
import { MapEditingController } from './mapEditingController'
import { createNpcRuntime } from './npcRuntime'
import { largestFreeRect } from './focusArea'
import { ScriptRunner } from './scripts'
import { buildGameSource, buildUserSource, parseGameSource, parseUserSource } from './gameSource'
import { interpretScript, parseScript, ScriptContextCancelled, type ScriptActor, type ScriptAsset, type ScriptDialogOptions, type ScriptFlow, type ScriptHandle, type ScriptItem, type ScriptBubbleOptions, type ScriptOptions, type ScriptRuntime, type ScriptStatement, type ScriptVarFlow, type ScriptValue, type TeleportOptions, type TileRef } from './scriptLanguage'
import { NpcVisual, type NpcMovementPauseOptions, type StepAwayAnchor } from './npcVisual'
import { createPresenceRuntime } from './presenceRuntime'
import demoEnvelope from '../../deltastore/store/games/g2/maps/m1.json'

const demoData = demoEnvelope.content
import { type VarRecord, type VarValue } from './variables'

/** Stable JSON serialization used to avoid saving identical script payloads. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'undefined'
}

/** Outil actif dans l'IDE : peindre, lire une case, ou jouer. */
export type IdeTool = 'editor' | 'picker' | 'game'

/** Référence de variable proposée dans l'éditeur de script. */
export interface ScriptVariableOption {
  value: string
  label: string
  group: string
  description?: string
  currentValue?: string
}

export interface GameHandle {
  destroy(): void
  /** Reprend après la fermeture d'un atelier. */
  resume(): void
  /** Donne le focus au canvas du jeu. */
  start(): void
  /** Scripts walk/interact d'une case. */
  getTileScripts(cell: Cell): { walk: string; interact: string }
  /** Remplace les scripts walk/interact d'une case et sauvegarde. */
  setTileScripts(cell: Cell, scripts: { walk: string; interact: string }): void
  /** Applique des scripts walk/interact à plusieurs cases en une passe. */
  paintScripts(entries: Array<{
    x: number
    y: number
    walk?: string
    interact?: string
  }>): void
  /** Exécute un trigger de case depuis l'IDE, sans téléporter le joueur. */
  testTileScript(cell: Cell, floor: number, kind: 'walk' | 'interact'): Promise<boolean>
  /** Exécute un script de PNJ depuis l'IDE. */
  testNpcScript(cell: Cell, floor: number, kind: 'npc-spawn' | 'npc-interact'): Promise<boolean>
  /** Exécute une fonction globale ou de carte depuis l'IDE. */
  testFunction(name: string, args?: Array<string | number | boolean | null>): Promise<boolean>
  /** Évalue une expression de script dans le runtime courant. */
  runExpression(source: string): Promise<{ ok: boolean; value?: unknown; error?: string }>
  /** Remplace les breakpoints actifs de l'IDE. */
  setScriptBreakpoints(points: ScriptBreakpoint[]): void
  /** Relance le script en pause sur un breakpoint. */
  resumeScriptBreakpoint(): void
  /** Avance jusqu'à la prochaine instruction exécutée. */
  stepScriptBreakpoint(): void
  /** Annule les scripts en pause sur un breakpoint. */
  stopScriptBreakpoint(): void
  /** Cases nommées ou avec script, pour le menu du titre. */
  getScriptTiles(): Array<{ x: number; y: number; label: string }>
  /** Cases qui ont un titre informatif (alias). */
  getTitleTiles(): Array<{ x: number; y: number }>
  /** Cases qui ont réellement du code walk/interact, tous étages confondus. */
  getSourceTiles(): Array<{
    x: number
    y: number
    floor: number
    label: string
    walk: boolean
    interact: boolean
  }>
  /** Script racine de la carte (dont on_enter_map). */
  getMapStartup(): string
  /** Remplace le script racine de la carte et recompile les scripts. */
  setMapStartup(code: string): void
  /** Compile un runner de test dédié à la carte en cours d'édition. */
  setEditorMap(editorMap: GameMap | null): void
  /** Code complet généré à partir du startup et de toutes les cases de la carte. */
  getMapSource(): string
  /** Valide une vue source de carte sans toucher aux scripts. */
  validateMapSource(source: string): string | null
  /** Parse et applique une vue source de carte ; renvoie un message d'erreur ou null. */
  applyMapSource(source: string): string | null
  /** Affiche l'IDE (jeu en pause) ou le jeu (IDE masqué). */
  setIdeOpen(open: boolean): void
  /** Déplace le rendu du jeu dans un onglet runtime, ou le remet dans la page. */
  setGameplayHost(host: HTMLElement | null): void
  /** Script du jeu (game.json), dont on_enter_game. */
  getGameScript(): string
  /** Remplace le script du jeu en mémoire et recompile. */
  setGameScript(code: string): void
  /** Enregistre le script du jeu côté serveur. */
  saveGameScript(code: string): Promise<boolean>
  /** Source de l'éditeur Joueur, uniquement des variables de joueur. */
  getUserSource(): string
  /** Enregistre les variables de joueur côté serveur. */
  saveUserSource(code: string): Promise<boolean>
  /** Applique une valeur courante éditée dans l'IDE à l'état runtime. */
  applyCurrentVariable(
    namespace: 'game' | 'player' | 'map',
    name: string,
    value: VarValue,
    mapId?: string,
  ): Promise<void>
  /** Supprime une variable courante éditée dans l'IDE de l'état runtime. */
  deleteCurrentVariable(
    namespace: 'game' | 'player' | 'map',
    name: string,
    mapId?: string,
  ): Promise<void>
  /** Applique un inventaire courant édité dans l'IDE à l'état runtime. */
  applyCurrentInventory(inventory: ItemStack[]): void
  /** Valide une vue source de jeu sans l'appliquer. */
  validateGameSource(code: string): string | null
  /** Valide une vue source joueur sans l'appliquer. */
  validateUserSource(code: string): string | null
  /** Titre informatif d'une case. */
  getTileTitle(cell: Cell): string
  /** Marque la case comme intérieure (ou non) et sauvegarde. */
  setTileIndoor(cell: Cell, indoor: boolean): void
  /** Change les murs de côté d'une case et sauvegarde. */
  setTileSides(cell: Cell, sides: CellSides): void
  /** Change le titre informatif d'une case et sauvegarde. */
  setTileTitle(cell: Cell, title: string): void
  /** Case occupée par le joueur. */
  getPlayerCell(): { x: number; y: number }
  /** Toutes les cases où un personnage est placé sur la carte courante. */
  getNpcPlacements(characterId: string): Array<{ x: number; y: number; floor: number; map: string }>
  /** Position courante du joueur sur la carte chargée. */
  getPlayerPlacement(): { x: number; y: number; floor: number; map: string }
  getGameSize(): { width: number; height: number }
  /** Identifiant de la carte chargée. */
  getCurrentMap(): string
  /** Case d'entrée (spawn) de la carte chargée. */
  getMapSpawn(): { x: number; y: number; floor: number }
  /** Charge une carte dans l'éditeur sans déplacer le joueur. */
  openEditingMap(mapId: string): Promise<boolean>
  /** Rend de nouveau la carte du joueur à l'éditeur. */
  closeEditingMap(): Promise<boolean>
  /** Cartes déclarées par le jeu. */
  getMaps(): Array<{ id: string; name: string }>
  /** Crée une carte vierge et met à jour la liste du jeu. */
  createMapOption(input: {
    name: string
    size: { x: number; y: number }
  }): Promise<string | null>
  /** Supprime une carte ; si c'est la carte courante, bascule d'abord. */
  deleteMapOption(mapId: string): Promise<boolean>
  /** Resizes a map and saves it through the versioned map API. */
  updateMapOption(input: MapSettingsRequest): Promise<boolean>
  /** Charge une carte et y place le joueur. */
  teleportToMap(mapId: string, x: number, y: number, floor?: number): Promise<boolean>
  /** Redessine la carte du runtime après une édition de document. */
  markMapDocumentDirty(): void
  /** Crée une petite vue 3D réutilisant exactement le renderer de la carte. */
  createTilePreviewRenderer(canvas: HTMLCanvasElement): TilePreviewRenderer
  /** Crée un aperçu plein map (sans HUD ni acteurs) pour la page Map. */
  createMapPreviewRenderer(canvas: HTMLCanvasElement): MapViewRenderer
  /** Crée un aperçu d'une carte précise sans changer la carte courante. */
  createMapPreviewRendererForMap(
    canvas: HTMLCanvasElement,
    mapId: string,
    mapData?: MapData,
  ): Promise<MapViewRenderer | null>
  /** PNJ dont la case de départ est celle demandée, pour la fiche de contenu. */
  getTileNpcs(cell: Cell): Array<{
    characterId: string
    name: string
    avatar?: string
    interact: string
    movement: string
    hostile: boolean
    action: string
    engage: number
  }>
  /** Place un personnage du catalogue sur la case de départ. */
  setTileNpc(cell: Cell, characterId: string): void
  /** Retire le PNJ de départ d'une case. */
  removeTileNpc(cell: Cell): void
  /** Marque le PNJ de départ comme hostile ou non. */
  setTileNpcHostile(cell: Cell, hostile: boolean): void
  /** Règle le libellé d'action et la distance de déclenchement. */
  setTileNpcEngagement(cell: Cell, engage: number, action: string): void
  /** Remplace les scripts d'interaction et de déplacement du PNJ de la case. */
  setTileNpcScripts(cell: Cell, slots: { interact: string; movement: string }): void
  /** Recharge les PNJ de la carte après une modification de placement. */
  refreshNpcs(): Promise<void>
  /** Sol, décor et scripts d'une case, pour la fiche de case. */
  getTileInfo(cell: Cell): TileInfo
  /** Ajoute ou remplace une valeur source de `tile.data` sur une case. */
  setTileStartData(cell: Cell, key: string, value: unknown): void
  /** Règle la catégorie statique de la tile. */
  setTileCategory(cell: Cell, category: string | undefined): void
  /** Règle les tags statiques de la tile. */
  setTileTags(cell: Cell, tags: string[]): void
  /** Règle le custom data statique de la tile. */
  setTileCustom(cell: Cell, custom: Record<string, unknown> | undefined): void
  /** Supprime une valeur source de `tile.data` d'une case. */
  removeTileStartData(cell: Cell, key: string): void
  /** Ajoute ou remplace une variable d'instance (`tile.data`) sur une case. */
  setTileData(cell: Cell, key: string, value: unknown): Promise<void>
  /** Supprime une variable d'instance (`tile.data`) d'une case. */
  removeTileData(cell: Cell, key: string): Promise<void>
  /** Retire le décor runtime d'une case et réaffiche son décor source. */
  removeRuntimeDecor(cell: Cell): Promise<void>
  /** Loads the complete game asset catalog when the IDE opens. */
  loadGameCatalog(): Promise<boolean>
  /** True when the complete asset catalog is available. */
  hasAssetCatalog(): boolean
  /** Loads the requested tile files so they can be painted. */
  ensureGameTilesLoaded(ids: string[]): Promise<void>
  /** Métadonnées audio déjà chargées avec le jeu. */
  getAudioAssets(): GameAudioAsset[]
  /** Identifiant libre pour un nouvel asset audio. */
  nextAudioId(kind: GameAudioKind): string
  /** Crée ou met à jour un asset audio zzfx du jeu. */
  saveAudioAsset(meta: GameAudioAsset): Promise<GameAudioAsset | null>
  /** Supprime un asset audio zzfx du jeu. */
  deleteAudioAsset(kind: GameAudioKind, id: string): Promise<boolean>
  /** Vignettes réelles des sols et décors pour l'IDE, contextualisées à une case. */
  /** Types de tuiles du jeu et leur nombre d'occurrences. */
  getGameTiles(): GameTileSummary[]
  /** Effets plein écran disponibles (JS intégrés et assets image du jeu). */
  getEffectAssets(): ReturnType<ScreenEffects['list']>
  /** Ajoute un effet image nouvellement créé au calque d'effets. */
  registerGameEffect(effect: GameEffectAsset): void
  /** Retire du calque d'effets un effet supprimé de l'éditeur. */
  unregisterGameEffect(id: string): void
  /** Items du jeu avec leur icône résolue, pour l'autocomplétion des scripts. */
  getScriptItems(): Array<{
    id: string
    name: string
    desc: string
    category?: string
    iconUrl?: string
  }>
  /** Variables, tuiles nommées, personnages et objets insérables dans les scripts. */
  getScriptVariables(): ScriptVariableOption[]
  /** Joue un asset, notamment pour l'aperçu des effets dans l'IDE. */
  play(id: string, options?: number | Record<string, unknown>): void
  /** Arrête un asset à état (audio, fade, pixelisation…). */
  stop(id?: string, options?: Record<string, unknown>): void
  /** Codefun tiles whose pixels are loaded for the game. */
  getLoadedTiles(): GameTileInfo[]
  /** Complete tile catalog, metadata only. */
  getTileCatalog(): GameTileInfo[]
  /** Assets du jeu : la seule source de tuiles et de décors, avec l'avatar. */
  getGameAssets(): GameAsset[]
  /** Identifiant libre pour un nouvel asset. */
  nextAssetId(kind: GameAssetKind): string
  /** Crée un asset du jeu : PNG et JSON écrits dans le jeu. */
  createGameAsset(input: {
    name: string
    png: string
    kind: GameAssetKind
    /** Exclusion au sol par défaut. */
    collision?: Collision
    /** Exclusions propres aux variantes. */
    variantCollisions?: Collision[]
    /** Taille en pixels d'une frame (32×32, 32×64, 64×64…). */
    width?: number
    height?: number
    /** Métadonnées éditables. */
    variants?: number
    layer?: string
    role?: string
    autotile?: string
    tags?: string[]
    category?: string
    custom?: Record<string, unknown>
    mapUsage?: boolean
    mapUsages?: MapUsage[]
    orientation?: Orientation
    tileCenter?: TileCenter | null
    walkSound?: string
    walkCost?: number
    fps?: number
    loop?: boolean
    dither?: DitherMode
    shadow?: { asset: string; w?: number; h?: number }
    shoreFoam?: string
  }): Promise<GameAsset | null>
  /** Modifie un asset existant (nom, collision, pixels, métadonnées). */
  updateGameAsset(
    id: string,
    input: {
      name?: string
      png?: string
      collision?: Collision
      variantCollisions?: Collision[]
      width?: number
      height?: number
      variants?: number
      kind?: GameAssetKind
      layer?: string
      role?: string
      autotile?: string
      tags?: string[]
      category?: string
      custom?: Record<string, unknown>
      mapUsage?: boolean
      mapUsages?: MapUsage[]
      orientation?: Orientation
      tileCenter?: TileCenter | null
      walkSound?: string
      walkCost?: number
      fps?: number
      loop?: boolean
      dither?: DitherMode
      shadow?: { asset: string; w?: number; h?: number }
      shoreFoam?: string
    },
  ): Promise<GameAsset | null>
  /** Supprime un asset créé dans le jeu. */
  deleteGameAsset(id: string): Promise<boolean>
  /** Change l'élévation locale du sol d'une case et sauvegarde. */
  setDz(cell: Cell, dz: DzValue | null): void
  /** Change le sol d'une case et sauvegarde. */
  setGround(cell: Cell, ground: string): void
  /** Pose ou retire un revêtement superposé et sauvegarde. */
  setSurface(cell: Cell, surface: string | null): void
  /** Change la variante du sol superposé. */
  setSurfaceVariant(cell: Cell, variant: number): void
  /** Change le décor d'une case et sauvegarde. */
  setDecor(cell: Cell, decor: string | null): void
  /** Change le mur extérieur (ou la porte) d'une case et sauvegarde. */
  setWallExt(cell: Cell, wall: string | null): void
  /** Change le mur intérieur d'une case et sauvegarde. */
  setWallInt(cell: Cell, wall: string | null): void
  /** Change le toit d'une case et sauvegarde. */
  setRoof(cell: Cell, roof: string | null): void
  /** Change la variante de sol de la case (0 = première). */
  setGroundVariant(cell: Cell, variant: number): void
  /** Change la variante de décor de la case (0 = première). */
  setDecorVariant(cell: Cell, variant: number): void
  /** Change la teinte explicite du décor de la case. */
  setDecorTint(cell: Cell, tint: string | null): void
  /** Change le miroir explicite du décor de la case. */
  setDecorFlip(cell: Cell, flip: FlipMode | null): void
  /** Paramètres génériques d'une couche de case. */
  setLayerTint(cell: Cell, layer: MapLayer, tint: string | null): void
  setLayerFlip(cell: Cell, layer: MapLayer, flip: FlipMode | null): void
  setLayerOffset(cell: Cell, layer: MapLayer, offset: TileOffset | null): void
  setLayerVariant(cell: Cell, layer: MapLayer, variant: number): void
  removeLayer(cell: Cell, layer: MapLayer): void
  /** Change la variante de mur extérieur de la case (0 = première). */
  setWallExtVariant(cell: Cell, variant: number): void
  /** Change la variante de mur intérieur de la case (0 = première). */
  setWallIntVariant(cell: Cell, variant: number): void
  /** Change la variante de toit de la case (0 = première). */
  setRoofVariant(cell: Cell, variant: number): void
  /** Change l'étage édité. */
  setPaintFloor(floor: number): void
  /** Donne le focus clavier au canvas du jeu (le seul élément focalisable). */
  focusCanvas(): void
  /** Change l'aspect du liseré selon le focus clavier du canvas. */
  setSelectionFocus(focused: boolean): void
  /** Affiche ou masque les murs de l'étage édité dans l'IDE. */
  setIdeWallsVisible(visible: boolean): void
  /** Fait tourner un peu la caméra autour de la verticale (inspection). */
  rotateCamera(delta: number): void
  /** Case sous un point de l'écran. */
  cellAtClient(clientX: number, clientY: number): Cell
  /** Déplace la caméra de `dx`/`dy` pixels (mode peinture). */
  panBy(dx: number, dy: number): void
  /** État des couches peignables d'une case, avant modification. */
  getSurface(cell: Cell): PaintSurface
  /** Applique plusieurs éditions de sol/revêtement et sauvegarde une fois. */
  paintCells(cells: PaintCellEdit[]): void
  /** Applique en une passe les couches actives du clone. */
  paintClone(cells: Cell[], layers: PaintCloneLayers): void
  /** Applique une élévation à plusieurs cases. */
  paintDz(cells: Cell[], dz: DzValue | null): void
  /** Place ou retire un PNJ sur plusieurs cases. */
  paintNpcs(cells: Cell[], characterId: string | null, options?: {
    hostile?: boolean
    action?: string
    engage?: number
    interact?: string
    movement?: string
  }): void
  /** Remplace les variables source de plusieurs cases. */
  paintTileData(cells: Cell[], data: Record<string, unknown> | null): void
  /** Peint/retire un revêtement autotile et recalcule les variantes autour. */
  paintSurface(cells: Cell[], id: string | null): void
  /** Peint/retire une clôture et recalcule les raccords des voisines. */
  paintFence(cells: Cell[], id: string | null): void
  /** Peint/retire un mur (`side`) et recalcule gauche/milieu/droite autour. */
  paintWall(cells: Cell[], id: string | null, side: WallPaintSide): void
  /** Aperçu d'un toit avant pose (fantôme translucide). */
  setPaintGhost(
    items: Array<{ x: number; y: number; tileId: string; variant: number }> | null,
  ): void
  /** Aperçu d'un trait avant application ; `erase` colore en rouge. */
  setPaintPreview(cells: Cell[] | null, erase: boolean): void
  /** Donne/retire le focus au jeu (entrées, caméra) sans arrêter la simulation. */
  setActive(active: boolean): void
  /** Force l'enregistrement immédiat de la carte sur le serveur. */
  saveNow(): void
  /** Accès à la couche de données unique (API + cache local). */
  getGameData(): GameData
  /** True when the edited map has changes not yet written to the server. */
  hasUnsavedMapChanges(): boolean
  /** Saves the edited map now (explicit Save action). */
  saveMapNow(): Promise<boolean>
  /** Reverts the edited map to its last saved state (Discard action). */
  discardMapChanges(): void
  /** Duplicates a map file under a new id and returns the new id. */
  duplicateMapOption(mapId: string, name: string): Promise<string | null>
  /** Remplace à chaud l'apparence du joueur local. */
  setPlayerAppearance(appearance: NpcAppearance): Promise<void>
  /** Change le nom affiché au-dessus du joueur local. */
  setPlayerName(name: string): void
  /** Surligne la case en cours d'édition dans le jeu. */
  setSelectedTile(tile: Cell | null): void
}

export interface TilePreviewRenderer {
  setCell(cell: Cell, floor: number): void
  render(): void
  destroy(): void
  project(x: number, y: number, z: number): { x: number; y: number; visible: boolean }
  cellAt(clientX: number, clientY: number, canvas: HTMLCanvasElement): Cell
  resize?(width: number, height: number): void
}

export interface MapViewRenderer {
  render(): void
  markDirty(): void
  setWallsVisible(visible: boolean): void
  setLayersVisible(layers: IdeLayerVisibility): void
  setHiddenPreview(cell: { x: number; y: number; layer: 'decor' | 'wallExt' | 'wallInt' } | null): void
  setPreviewTile(cell: { x: number; y: number; tileId: string; variant: number; layer: 'ground' | 'surface' } | null): void
  destroy(): void
}

export interface ScriptBreakpoint {
  /** Clé runtime de la source (game, map:startup, map:cell, ...). */
  key: string
  /** Ligne 1-based dans la source runtime. */
  line: number
  /** Onglet éditeur et ligne affichée, pour le surlignage. */
  tabId?: string
  editorLine?: number
}

export interface GameOptions {
  /** Partie serveur unique : si absente, ancien mode local. */
  saveId?: string
  /** Jeu chargé ; `g2` par défaut. */
  game?: string
  /** Version publiée à jouer ; absente = version dev. */
  version?: number
  onOpenEditor?: () => void
  /** Autorise l'ouverture de l'IDE. Branché sur le propriétaire. */
  canEdit?: boolean
  /** Apparence du joueur ; absente = apparence adulte par défaut. */
  appearance?: NpcAppearance
  /** Nom affiché du joueur, chargé depuis le profil utilisateur. */
  playerName?: string
  /** Volumes audio persistants du profil utilisateur. */
  musicVolume?: number
  soundVolume?: number
  /** Darkens the right and bottom pixel of ground tiles. Defaults to true. */
  darkenTileEdges?: boolean
  /** Appelé quand le joueur change un volume dans Options. */
  onVolumesChange?: (volumes: AudioVolumes) => void
  /** Called when the player toggles the ground tile edge shading option. */
  onDarkenTileEdgesChange?: (enabled: boolean) => void
  /** Appelé après le rechargement d'une carte depuis le serveur. */
  onMapReloaded?: () => void
  /** Called when the player leaves the game for the start screen. */
  onExitToStart?: () => void
  /** Called when a script asks to open the IDE. */
  onOpenIde?: () => void
  /** Called when the game stage enters or leaves the floating window. */
  onFloatingChange?: (active: boolean) => void
  /** Called when the player targets a tile (tap or arrow movement). */
  onTileTargeted?: (tile: { x: number; y: number; floor: number }) => void
  /** Called for script errors and compile diagnostics shown in the IDE logs. */
  onScriptLog?: (entry: { level: 'info' | 'warn' | 'error'; message: string }) => void
  /** Notifie l'IDE quand un breakpoint est atteint ou relâché. */
  onScriptBreakpointChange?: (pause: ScriptBreakpoint | null) => void
  /** Erreur fatale après le démarrage : l'appelant doit proposer la sortie. */
  onFatalError?: (message: string) => void
}


const FACING_VECTORS: Record<Facing, [number, number]> = {
  down: [0, 1],
  up: [0, -1],
  left: [-1, 0],
  right: [1, 0],
}

async function loadPixelFont(): Promise<void> {
  try {
    const url = `${import.meta.env.BASE_URL}${GAME_FONT_FILE}`
    const face = new FontFace(GAME_FONT, `url(${url})`)
    await face.load()
    document.fonts.add(face)
  } catch (error) {
    console.warn('Police pixel non chargée', error)
  }
}

/** Case foulable la plus proche, pour récupérer une position sauvegardée devenue invalide. */
function nearestWalkableTile(
  map: GameMap,
  x: number,
  y: number,
  floor: number,
): { x: number; y: number; floor: number } | null {
  const targetFloor = Number.isFinite(floor) ? Math.round(floor) : map.spawnFloor
  if (map.isWalkableTile(x, y, targetFloor)) return { x, y, floor: targetFloor }
  let best: { x: number; y: number; floor: number } | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (let yy = 0; yy < map.height; yy++) {
    for (let xx = 0; xx < map.width; xx++) {
      if (!map.isWalkableTile(xx, yy, targetFloor)) continue
      const distance = Math.abs(xx - x) + Math.abs(yy - y)
      if (distance < bestDistance) {
        bestDistance = distance
        best = { x: xx, y: yy, floor: targetFloor }
      }
    }
  }
  if (best) return best
  const spawn = map.data.spawn
  if (map.isWalkableTile(spawn.x, spawn.y, spawn.floor)) return { ...spawn }
  return null
}

export async function createGame(host: HTMLElement, options: GameOptions = {}): Promise<GameHandle> {
  setActiveGameVersion(options.version ?? null)
  let localAppearance = options.appearance ?? DEFAULT_APPEARANCE
  let localPlayerName = options.playerName?.trim().slice(0, 40) ?? ''
  const language = (typeof navigator !== 'undefined' ? navigator.language : 'fr')
    .slice(0, 2)
    .toLowerCase()
  const gameId = options.game ?? 'g2'
  const [, gameData, initialPlayerFrames, loadedSave, loadedInstance, loadedUserGame, translationFile, engineTranslationFile, loadedProgram] =
    await Promise.all([
      traceBootPhase('Loading pixel font', loadPixelFont()),
      traceBootPhase('Loading game data', GameData.load(gameId, demoData as unknown as MapData, Boolean(options.saveId))),
      traceBootPhase('Loading player frames', loadPlayerFrames(localAppearance, gameId)),
      options.saveId
        ? traceBootPhase('Loading save', GameData.loadSaveFor(options.saveId))
        : Promise.resolve(null),
      options.saveId
        ? Promise.resolve(null)
        : traceBootPhase('Loading user instance', GameData.loadUserInstanceFor(gameId)),
      options.saveId
        ? Promise.resolve(null)
        : traceBootPhase('Loading user game', GameData.loadUserGameFor(gameId)),
      traceBootPhase('Loading translations', GameData.loadTranslationsFor(gameId, language)),
      traceBootPhase('Loading engine translations', GameData.loadEngineTranslationsFor(language)),
      traceBootPhase('Loading game program', GameData.loadProgramFor(gameId).catch(() => null)),
    ])
  if (options.saveId && !loadedSave) {
    throw new Error('Partie introuvable. Crée une nouvelle partie depuis le menu.')
  }
  const program: GameScriptProgram = loadedProgram ?? {
    root: gameId,
    worlds: {
      [gameId]: {
        id: gameId,
        gamevars: gameData.manifest?.gamevars ?? {},
        playervars: gameData.manifest?.playervars ?? {},
        script: gameData.manifest?.script ?? [],
        libraries: gameData.manifest?.libraries ?? [],
      },
    },
  }
  const scriptRunner = new ScriptRunner()
  scriptRunner.setProgram(program)
  const assets = { icons: { ...engineIcons(gameId), ...gameData.icons } }
  setItems(gameData.items)
  // Les stades de pousse et décors finaux peuvent ne pas être dans la carte
  // source : on les charge avant de pouvoir planter.
  const cropAssets = new Set<string>()
  for (const item of gameData.items) {
    if (!item.tags?.includes('seed')) continue
    for (const key of ['plantStage', 'plantDecor'] as const) {
      const id = item.custom?.[key]
      if (typeof id === 'string' && id) cropAssets.add(id)
    }
  }
  await traceBootPhase(
    'Loading crop assets',
    Promise.all([...cropAssets].map((id) => gameData.ensureTileLoaded(id))),
  )
  void GameData.savePlayerProfile({ lastGame: gameData.map.data.game })
  interface PlayerScriptEvent {
    type: string
    npc?: NpcVisual
    resolve?: () => void
  }
  const playerEvents: PlayerScriptEvent[] = []
  let playerEventRunning = false
  function mapIdFromPosition(position: unknown): string | undefined {
    if (!position || typeof position !== 'object' || Array.isArray(position)) return undefined
    const mapId = (position as { map?: unknown }).map
    return typeof mapId === 'string' ? mapId : undefined
  }
  setGameTranslationCatalog(translationFile?.strings ?? {})
  setEngineTranslationCatalog(engineTranslationFile?.strings ?? {})
  let gameCode = buildGameSource(
    gameData.manifest?.gamevars ?? {},
    gameData.manifest?.script?.join('\n') ?? '',
  )
  let editorRunner: ScriptRunner | null = null
  let editorRunnerMap: GameMap | null = null

  function compileEditorRunner(): void {
    if (!editorRunnerMap) {
      editorRunner = null
      return
    }
    const runner = new ScriptRunner()
    runner.setProgram(program)
    runner.compile(editorRunnerMap, gameCode)
    editorRunner = runner
  }
  let userCode = buildUserSource(gameData.manifest?.playervars ?? {})
  let lastScriptSaveFingerprint = canonicalJson({
    script: gameData.manifest?.script ?? [],
    gamevars: gameData.manifest?.gamevars ?? {},
    playervars: gameData.manifest?.playervars ?? {},
  })
  const savedPlayerVars = loadedSave?.player?.playervars ?? {}
  const savedPosition =
    savedPlayerVars.player && typeof savedPlayerVars.player === 'object' && !Array.isArray(savedPlayerVars.player)
      ? savedPlayerVars.player as unknown as InstanceData['player']
      : undefined
  const savedVisitedMaps =
    savedPlayerVars.visitedMaps && typeof savedPlayerVars.visitedMaps === 'object' && !Array.isArray(savedPlayerVars.visitedMaps)
      ? savedPlayerVars.visitedMaps as Record<string, boolean>
      : {}
  const savedInventory = Array.isArray(savedPlayerVars.inventory)
    ? savedPlayerVars.inventory as never
    : []
  const savedMusic =
    typeof savedPlayerVars.music === 'string' && Number.isFinite(savedPlayerVars.musicStartedAt)
      ? {
        mapId: mapIdFromPosition(savedPosition) ?? 'm1',
        assetId: savedPlayerVars.music,
        startedAt: Number(savedPlayerVars.musicStartedAt),
      }
      : undefined
  const instanceData: InstanceData = loadedSave
    ? {
      gamevars: loadedSave.shared.gamevars ?? {},
      libraries: loadedSave.shared.libraries ?? {},
      maps: loadedSave.shared.maps ?? {},
      npcs: loadedSave.shared.npcs ?? {},
      ...(savedPosition ? { player: savedPosition } : {}),
    }
    : loadedInstance ?? { gamevars: {}, maps: {}, npcs: {}, libraries: {} }
  if (!instanceData.npcs || typeof instanceData.npcs !== 'object') instanceData.npcs = {}
  if (!instanceData.libraries || typeof instanceData.libraries !== 'object') instanceData.libraries = {}
  const userGame: UserGameData = loadedSave
    ? {
      playervars: savedPlayerVars,
      visitedMaps: savedVisitedMaps,
      enteredGame: true,
      inventory: savedInventory,
      ...(savedMusic ? { musicState: savedMusic } : {}),
    }
    : loadedUserGame ?? {
      playervars: {},
      visitedMaps: {},
      enteredGame: false,
      inventory: [],
    }

  // Reprise stricte : on ne retombe jamais silencieusement sur le spawn de la
  // carte. Une position sauvegardée invalide doit être signalée à l'appelant.
  const resumePosition = instanceData.player
  let initialPlayerPosition = { ...gameData.map.data.spawn }
  if (resumePosition) {
    const targetMap = typeof resumePosition.map === 'string'
      ? resumePosition.map
      : gameData.map.data.id
    if (
      targetMap !== gameData.map.data.id &&
      !(await traceBootPhase('Loading saved map', gameData.switchMap(targetMap)))
    ) {
      throw new Error(`Impossible de reprendre la partie : carte « ${targetMap} » introuvable.`)
    }
    const x = Math.floor(Number(resumePosition.x))
    const y = Math.floor(Number(resumePosition.y))
    const floor = Math.round(Number(resumePosition.floor))
    const validSavedPosition =
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      Number.isFinite(floor) &&
      gameData.map.isWalkableTile(x, y, floor)
    const fallbackX = Number.isFinite(x) ? x : gameData.map.data.spawn.x
    const fallbackY = Number.isFinite(y) ? y : gameData.map.data.spawn.y
    const fallbackFloor = Number.isFinite(floor) ? floor : gameData.map.data.spawn.floor
    const safePosition = validSavedPosition
      ? { x, y, floor }
      : nearestWalkableTile(gameData.map, x, y, floor) ??
        (gameData.map.isInside(fallbackX, fallbackY)
          ? { x: fallbackX, y: fallbackY, floor: fallbackFloor }
          : { ...gameData.map.data.spawn })
    initialPlayerPosition = safePosition
    instanceData.player = {
      ...resumePosition,
      map: gameData.map.data.id,
      x: safePosition.x,
      y: safePosition.y,
      floor: safePosition.floor,
    }
  } else {
    // Un jeu ou une carte peut encore être vide : on accepte le spawn même
    // s'il n'y a pas de sol déclaré, plutôt que de bloquer le chargement.
    initialPlayerPosition = { ...gameData.map.data.spawn }
  }
  let playerFrames = initialPlayerFrames

  // Un seul conteneur logique 544x416. Tous les calques (jeu, effets,
  // labels jeu, HUD et modales) reçoivent exactement le même zoom CSS.
  const gameViewport = document.createElement('div')
  gameViewport.id = 'game-stage'
  gameViewport.style.cssText = [
    'position:absolute',
    'left:50%',
    'top:50%',
    `width:${VIEW_W}px`,
    `height:${VIEW_H}px`,
    'overflow:hidden',
    'transform-origin:center center',
    'background:#05050a',
    'isolation:isolate',
  ].join(';')
  host.appendChild(gameViewport)

  const screen = await createScreen(gameViewport)
  screen.canvas.id = 'game-input-canvas'

  // Canvas 3D derrière le calque 2D transparent.
  const gameCanvas = document.createElement('canvas')
  gameCanvas.id = 'game-game-canvas'
  gameCanvas.style.position = 'absolute'
  gameCanvas.style.inset = '0'
  gameCanvas.style.width = '100%'
  gameCanvas.style.height = '100%'
  gameCanvas.style.imageRendering = PIXEL_ART ? 'pixelated' : 'auto'
  gameCanvas.style.zIndex = '0'
  gameCanvas.style.pointerEvents = 'none'
  gameViewport.insertBefore(gameCanvas, gameViewport.firstChild)

  const screenEffects = new ScreenEffects(gameViewport, gameData.map.data.game, gameData.effects)

  // Lumière douce + vignette : un calque purement décoratif au-dessus du
  // jeu, sous les textes du jeu et l'UI joueur.
  const ambience = document.createElement('div')
  ambience.id = 'game-ambience'
  ambience.style.cssText = [
    'position:absolute',
    'inset:0',
    'pointer-events:none',
    'z-index:2',
    'background:radial-gradient(ellipse at 50% 42%, rgba(255,244,205,.06) 0%, rgba(3,6,18,0) 52%, rgba(2,4,14,.24) 100%), linear-gradient(180deg, rgba(255,240,190,.05), transparent 24%, transparent 72%, rgba(2,4,16,.14))',
    'image-rendering:pixelated',
  ].join(';')
  gameViewport.appendChild(ambience)

  // Debug visuel : petits ronds rouges au centre des cases vues par les PNJ.
  const npcVisionDebug = document.createElement('canvas')
  npcVisionDebug.id = 'game-npc-vision-debug'
  npcVisionDebug.width = VIEW_W
  npcVisionDebug.height = VIEW_H
  npcVisionDebug.style.cssText = [
    'position:absolute',
    'inset:0',
    'width:100%',
    'height:100%',
    'pointer-events:none',
    'z-index:3',
    'display:none',
  ].join(';')
  gameViewport.appendChild(npcVisionDebug)
  const npcVisionDebugCtx = npcVisionDebug.getContext('2d')

  // Textes attachés au jeu (pseudos, bulles, notices). Ce calque reste
  // distinct du HUD écran pour pouvoir être inspecté et stylé séparément.
  const gameLabelsHost = document.createElement('div')
  gameLabelsHost.id = 'game-game-labels'
  gameLabelsHost.style.cssText = [
    'position:absolute',
    'inset:0',
    'overflow:hidden',
    'pointer-events:none',
    'z-index:4',
  ].join(';')
  gameViewport.appendChild(gameLabelsHost)

  // UI écran : HUD, dialogue, chat et modales.
  const uiHost = document.createElement('div')
  uiHost.id = 'game-ui'
  uiHost.style.cssText = [
    'position:absolute',
    'left:0',
    'top:0',
    `width:${VIEW_W}px`,
    `height:${VIEW_H}px`,
    'pointer-events:none',
    'z-index:10',
  ].join(';')
  gameViewport.appendChild(uiHost)

  const scriptHuds = new Set<ScriptHud>()

  interface RuntimeVarWatch {
    deps: Array<{ scope: 'player' | 'game' | 'map' | 'library'; name: string; module?: string }>
    callback: () => void | Promise<void>
    active: boolean
  }
  const runtimeWatches = new Set<RuntimeVarWatch>()
  const dirtyRuntimeWatches = new Set<RuntimeVarWatch>()
  let watchFlushScheduled = false

  function flushRuntimeWatches(): void {
    watchFlushScheduled = false
    if (ideOpen) return
    const batch = [...dirtyRuntimeWatches]
    dirtyRuntimeWatches.clear()
    for (const watcher of batch) {
      if (!watcher.active) continue
      void Promise.resolve(watcher.callback()).catch((error) => {
        reportScriptError('watch', error)
      })
    }
  }

  function scheduleRuntimeWatches(): void {
    if (watchFlushScheduled) return
    watchFlushScheduled = true
    queueMicrotask(flushRuntimeWatches)
  }

  function notifyVarChanged(
    scope: 'player' | 'game' | 'map' | 'library',
    name: string,
    module?: string,
  ): void {
    for (const watcher of runtimeWatches) {
      if (!watcher.active) continue
      if (watcher.deps.some((dep) =>
        dep.scope === scope &&
        dep.name === name &&
        (scope !== 'library' || dep.module === module),
      )) {
        dirtyRuntimeWatches.add(watcher)
      }
    }
    if (dirtyRuntimeWatches.size) scheduleRuntimeWatches()
  }

  function createRuntimeWatch(
    deps: ScriptFlow[],
    callback: () => void | Promise<void>,
  ): ScriptHandle {
    const entries = deps.map((dep) => {
      if (!('__codefunVarScope' in dep) || !('__codefunVarName' in dep)) {
        throw new Error('watch attend des références de variables.')
      }
      const flow = dep as ScriptVarFlow
      return {
        scope: flow.__codefunVarScope,
        name: flow.__codefunVarName,
        ...(flow.__codefunVarModule ? { module: flow.__codefunVarModule } : {}),
      }
    })
    const watcher: RuntimeVarWatch = { deps: entries, callback, active: true }
    runtimeWatches.add(watcher)
    dirtyRuntimeWatches.add(watcher)
    scheduleRuntimeWatches()
    return {
      __codefunHandle: true,
      stop: () => {
        watcher.active = false
        runtimeWatches.delete(watcher)
        dirtyRuntimeWatches.delete(watcher)
      },
    } as ScriptHandle
  }

  let viewportHost: Element = host
  const resizeGameViewport = (): void => {
    const fit = Math.min(
      Math.max(1, viewportHost.clientWidth) / VIEW_W,
      Math.max(1, viewportHost.clientHeight) / VIEW_H,
    )
    // Zoom uniforme pour remplir le host courant : l'aspect ratio et le
    // nombre de tuiles visibles (VIEW_W x VIEW_H) restent inchangés.
    gameViewport.style.transform = `translate(-50%, -50%) scale(${fit})`
  }
  let viewportObserver: ResizeObserver | undefined
  const observeViewportHost = (target: Element): void => {
    viewportObserver?.disconnect()
    viewportObserver?.observe(target)
  }
  if (typeof ResizeObserver !== 'undefined') {
    viewportObserver = new ResizeObserver(resizeGameViewport)
    observeViewportHost(host)
  } else {
    window.addEventListener('resize', resizeGameViewport)
  }
  resizeGameViewport()

  const canEdit = options.canEdit ?? gameData.canEdit
  if (!gameData.manifest) {
    console.info('[jeu] API indisponible : île de démo en lecture seule')
  } else if (!canEdit) {
    console.info('[jeu] jeu non modifiable : lecture seule')
  }
  let ideOpen = false
  const ideWaiters = new Set<() => void>()

  const scriptBreakpoints = new Map<string, Map<number, ScriptBreakpoint>>()
  interface ScriptBreakpointWaiter {
    point: ScriptBreakpoint
    resolve: () => void
    reject: (error: unknown) => void
  }
  const scriptBreakpointQueue: ScriptBreakpointWaiter[] = []
  let activeScriptBreakpoint: ScriptBreakpoint | null = null
  let scriptStepPending = false

  function setScriptBreakpoints(points: ScriptBreakpoint[]): void {
    scriptBreakpoints.clear()
    for (const point of points) {
      let byLine = scriptBreakpoints.get(point.key)
      if (!byLine) {
        byLine = new Map()
        scriptBreakpoints.set(point.key, byLine)
      }
      byLine.set(point.line, point)
    }
  }

  function pauseScriptAt(point: ScriptBreakpoint): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      scriptBreakpointQueue.push({ point, resolve, reject })
      if (!activeScriptBreakpoint) {
        activeScriptBreakpoint = point
        options.onScriptBreakpointChange?.(point)
      }
    })
  }

  function breakpointBeforeStep(
    statement: ScriptStatement | undefined,
    runtime: ScriptRuntime | undefined,
  ): Promise<void> | undefined {
    const key = runtime?.breakpointKey
    const line = statement?.line
    if (!key || !line) return undefined
    if (scriptStepPending) {
      scriptStepPending = false
      return pauseScriptAt({ key, line })
    }
    const point = scriptBreakpoints.get(key)?.get(line)
    if (!point) return undefined
    return pauseScriptAt(point)
  }

  function resumeScriptBreakpoint(): void {
    const waiter = scriptBreakpointQueue.shift()
    if (!waiter) return
    waiter.resolve()
    activeScriptBreakpoint = scriptBreakpointQueue[0]?.point ?? null
    options.onScriptBreakpointChange?.(activeScriptBreakpoint)
  }

  function stepScriptBreakpoint(): void {
    const waiter = scriptBreakpointQueue.shift()
    if (!waiter) return
    scriptStepPending = true
    waiter.resolve()
    activeScriptBreakpoint = scriptBreakpointQueue[0]?.point ?? null
    options.onScriptBreakpointChange?.(activeScriptBreakpoint)
  }

  function stopScriptBreakpoint(): void {
    const pending = scriptBreakpointQueue.splice(0)
    scriptStepPending = false
    activeScriptBreakpoint = null
    options.onScriptBreakpointChange?.(null)
    for (const waiter of pending) waiter.reject(new ScriptContextCancelled())
  }

  function waitWhileIdeOpen(): Promise<void> {
    if (!ideOpen) return Promise.resolve()
    return new Promise((resolve) => {
      ideWaiters.add(resolve)
    })
  }

  function releaseIdeWaiters(): void {
    for (const resolve of ideWaiters) resolve()
    ideWaiters.clear()
  }

  const map = gameData.map
  /** Carte du joueur quand l'éditeur affiche une autre carte. */
  let editingDetachedFromId: string | null = null
  /** Position sauvegardée du joueur pendant l'édition d'une autre carte. */
  let detachedPlayer: { x: number; y: number; floor: number; facing: Facing } | null = null
  function fitUiToMap(): void {
    const width = Math.min(VIEW_W, map.width * TILE)
    const height = Math.min(VIEW_H, map.height * TILE)
    uiHost.style.left = `${(VIEW_W - width) / 2}px`
    uiHost.style.top = `${(VIEW_H - height) / 2}px`
    uiHost.style.width = `${width}px`
    uiHost.style.height = `${height}px`
  }
  fitUiToMap()
  const npcVisuals = new Map<string, NpcVisual>()
  const audio = new AudioManager(map.data.game, gameData.audio, {
    musicVolume: options.musicVolume,
    soundVolume: options.soundVolume,
  })
  audio.restoreMusicState(userGame.musicState)
  const initialMusicPlay = audio.enterMap(map.data.id, map.data.music)
  const { updateAudioVolumes, playAssetAt, playAssetFollowing, stopAsset, playAsset } = createAudioRuntime({
    audio,
    screenEffects,
    map,
    getGame3d: () => game3d,
    startCameraShake: (shake) => startCameraShake(shake),
    onVolumesChange: options.onVolumesChange,
  })
  const DEFAULT_WALK_SPEED = 0.75
  function walkSpeedAt(x: number, y: number, floor: number): number {
    const cost = walkCostAt(x, y, floor)
    return Math.max(0.1, DEFAULT_WALK_SPEED / Math.max(1, cost))
  }
  function walkCostAt(x: number, y: number, floor: number): number {
    let cost = 1
    for (const id of [
      map.groundAt(x, y, floor),
      map.surfaceAt(x, y, floor),
      map.decorAt(x, y, floor),
      map.wallExtAt(x, y, floor),
      map.wallIntAt(x, y, floor),
      map.roofAt(x, y, floor),
    ]) {
      if (!id) continue
      const value = tiles.get(id)?.meta.walkCost
      if (typeof value === 'number' && value > cost) cost = value
    }
    const hasCorpse =
      map
        .occupantsAt(x, y, floor)
        .some((occupant) => occupant.occupantKind === 'npc' && !occupant.blocksMovement) ||
      hasDeadNpcAt(x, y, floor)
    if (hasCorpse) cost = Math.max(cost, CORPSE_WALK_COST)
    return cost
  }
  function updatePlayerWalkSpeed(): void {
    player.walkSpeed = walkSpeedAt(player.cell.x, player.cell.y, player.floor)
  }
  let lastFootstepAt = 0
  function playFootstepIfNeeded(previousFrame: number): void {
    if (player.frame === previousFrame) return
    if (player.frame !== 0 && player.frame !== 2) return
    const now = performance.now()
    if (now - lastFootstepAt < 160) return
    lastFootstepAt = now
    const cell = player.cell
    const surfaceId = map.surfaceAt(cell.x, cell.y, player.floor)
    const groundId = map.groundAt(cell.x, cell.y, player.floor)
    const surfaceFamily = surfaceId ? tiles.get(surfaceId)?.meta.walkSound : undefined
    const family = surfaceFamily ?? tiles.get(groundId)?.meta.walkSound
    if (family) audio.playStep(family)
  }
  const gameConsts = {
    ...(gameData.manifest?.gameConsts ?? {}),
  }
  const scriptGameConsts: Record<string, ScriptValue> = {
    ...(gameConsts as Record<string, ScriptValue>),
    lifeMax: gameConsts.lifeMax,
    manaMax: gameConsts.manaMax,
  }
  function clampEntityStat(value: number): number {
    if (!Number.isFinite(value)) return 0
    return Math.max(0, Math.min(MAX_ENTITY_STAT, Math.round(value)))
  }
  const initialOverrides = instanceData.maps[map.data.id]?.tiles ?? {}
  const initialDecorIds = [...new Set(
    Object.values(initialOverrides)
      .map((override) => override.decor)
      .filter((id): id is string => typeof id === 'string' && id.length > 0),
  )]
  await traceBootPhase(
    'Loading decor tiles',
    Promise.all(initialDecorIds.map((id) => gameData.ensureTileLoaded(id))),
  )
  map.setInstanceOverrides(initialOverrides)
  const gameVars: VarRecord = {
    ...(gameData.manifest?.gamevars ?? {}),
    ...(instanceData.gamevars ?? {}),
  }
  if (
    !gameVars.savedSlots ||
    typeof gameVars.savedSlots !== 'object' ||
    Array.isArray(gameVars.savedSlots)
  ) {
    gameVars.savedSlots = {}
  }
  if (typeof gameVars.menuEnabled !== 'boolean') gameVars.menuEnabled = true
  if (typeof gameVars.saveEnabled !== 'boolean') gameVars.saveEnabled = true
  let cameraFollowPlayer = true
  const worldVars = new Map<string, VarRecord>()
  worldVars.set(gameId, gameVars)
  for (const [worldId, manifest] of Object.entries(program.worlds)) {
    if (worldId === gameId) continue
    worldVars.set(worldId, {
      ...(manifest.gamevars ?? {}),
      ...(instanceData.libraries?.[worldId] ?? {}),
    })
  }
  const worldAliases = new Map<string, Map<string, string>>()
  for (const [worldId, manifest] of Object.entries(program.worlds)) {
    worldAliases.set(
      worldId,
      new Map((manifest.libraries ?? []).map((ref) => [ref.as, ref.name])),
    )
  }
  let playerDirty = false
  const playerVars: VarRecord = {
    ...(gameData.manifest?.playervars ?? {}),
    ...(userGame.playervars ?? {}),
  }
  if (typeof playerVars.zoom !== 'number' || !Number.isFinite(playerVars.zoom)) {
    playerVars.zoom = 1
  }
  // Les variables de jeu ne sont plus prédéfinies par le moteur. La
  // synchronisation d'inventaire ne s'active que si le jeu définit `gold`.
  const hasGoldVariable = Object.prototype.hasOwnProperty.call(playerVars, 'gold')
  // Le nom donné en jeu est local à l'instance, pas au profil utilisateur.
  if (typeof playerVars.name !== 'string' && typeof playerVars.nom === 'string') {
    playerVars.name = playerVars.nom
  }
  if (typeof playerVars.name === 'string' && playerVars.name.trim()) {
    localPlayerName = playerVars.name.trim().slice(0, 40)
  }
  // Le thème est une configuration de jeu : les vieilles sauvegardes de partie
  // ne doivent pas figer une ancienne version de gamevars.uiTheme.
  const uiTheme = resolveUiTheme(
    gameData.manifest?.gamevars?.uiTheme !== undefined
      ? gameData.manifest.gamevars
      : gameVars,
  )
  /** Fusionne les vars de la carte et de l'instance sans les tuiles nommées. */
  function mapVarsFor(mapId = map.data.id): VarRecord {
    const named = map.data.namedTiles ?? {}
    const result: VarRecord = {}
    for (const [name, value] of Object.entries(map.data.mapvars ?? {})) {
      if (name in named) continue
      result[name] = value
    }
    for (const [name, value] of Object.entries(instanceData.maps[mapId]?.vars ?? {})) {
      if (name in named) continue
      result[name] = value
    }
    return result
  }
  let mapVars: VarRecord = mapVarsFor()
  const tiles = gameData.tiles
  const runtimeDecorLoads = new Map<string, Promise<boolean>>()

  function ensureRuntimeDecorLoaded(id: string): Promise<boolean> {
    if (tiles.has(id)) return Promise.resolve(true)
    const pending = runtimeDecorLoads.get(id)
    if (pending) return pending
    const load = gameData.ensureTileLoaded(id).finally(() => runtimeDecorLoads.delete(id))
    runtimeDecorLoads.set(id, load)
    return load
  }

  async function preloadRuntimeDecors(overrides: Record<string, TileOverride>): Promise<boolean> {
    const ids = [...new Set(
      Object.values(overrides)
        .map((override) => override.decor)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    )]
    const loaded = await Promise.all(ids.map((id) => ensureRuntimeDecorLoaded(id)))
    return loaded.some(Boolean)
  }

  const assetDir = (): string => gameData.assetDir()
  const assetUrl = (id: string): string => gameData.assetUrl(id)
  const bumpAsset = (id: string): void => gameData.bumpAsset(id)
  const registerTile = (tile: Parameters<GameData['addTile']>[0]): void => gameData.addTile(tile)
  const syncMapTileMetas = (): number => gameData.syncMapTileMetas()
  /**
   * Faux tant que les métadonnées des tuiles ne sont pas chargées : sans elles
   * le modèle ne sait pas qu'un asset est un mur et l'écrirait en décor. Une
   * sauvegarde dans cet état abîmerait la carte, on l'interdit.
   */
  let mapReady = false
  mapReady = true
  let saveTimer: ReturnType<typeof setTimeout> | undefined
  let saving = false
  let saveAgain = false
  let resyncRequested = false
  let lastSavedMap: MapData | null = structuredClone(map.toData())
  const mapEditing = new MapEditingController({
    map,
    tiles,
    floor: () => editorFloor.value,
    dirty: () => game,
    scheduleSave: () => schedulePaintSave(),
    movePlayerOff: (cell, floor) => movePlayerOff(cell, floor),
    playerFollowTerrain: () => player.followTerrain(map),
    commitInstance: (mapId, patch) => commitInstanceMapPatch(mapId, patch),
    compileScripts: () => scriptRunner.compile(map, gameCode),
    resetMapVars: () => { mapVars = mapVarsFor() },
    reloadNpcs: () => loadMapNpcs(),
    clearTouchedCell: () => { lastTouchCell = '' },
    scriptVars: () => ({ game: gameVars, player: playerVars }),
    getNpcType: (id) => gameData.npcs?.find((npc) => npc.id === id),
    npcVisualAt: (cell, floor) => {
      const visual = [...npcVisuals.values()].find(
        (item) => item.home.floor === floor && item.home.x === cell.x && item.home.y === cell.y,
      )
      if (!visual) return undefined
      return {
        displayName: visual.displayName,
        avatar: visual.avatar,
        hostile: visual.hostile,
        engage: visual.engage,
        action: visual.action,
        interact: visual.interact,
        movement: visual.movement,
      }
    },
    updateNpcVisualAt: (cell, floor, update) => {
      for (const visual of npcVisuals.values()) {
        if (visual.home.floor !== floor || visual.home.x !== cell.x || visual.home.y !== cell.y) continue
        if (update.hostile !== undefined) visual.hostile = update.hostile
        if (update.engage !== undefined) {
          visual.engage = Math.max(0, Math.round(update.engage))
          visual.engaged = false
        }
        if (update.action !== undefined) visual.action = update.action
        if (update.interact !== undefined) visual.interact = update.interact
        if (update.movement !== undefined) visual.movement = update.movement
      }
    },
  })
  const surfaces = mapEditing.refreshSurfaceVariants()
  const repaired = gameData.repairedCount
  if (repaired > 0) {
    console.warn(`[carte] ${repaired} mur(s) rangé(s) en décor replacé(s) dans la couche mur`)
  }
  if (surfaces > 0) {
    console.info(`[carte] ${surfaces} variante(s) de chemin recalculée(s) au bord`)
  }
  if (repaired > 0 || surfaces > 0) {
    // Après l'initialisation complète : persistMap utilise des variables
    // déclarées plus bas (saving, etc.).
    window.setTimeout(() => void persistMap(), 0)
  }
  let darkenTileEdges = options.darkenTileEdges !== false
  let gameActive = true
  let tiles3d = await traceBootPhase(
    'Building 3D tiles',
    buildTiles3D(tiles, { darkenGroundEdges: darkenTileEdges }),
  )
  const previewTilesConsumers = new Set<{ setTiles(next: Tile3DMap): void }>()
  const mapPreviewRenderers = new Set<MapViewRenderer>()
  const game3d = createGame3D(
    map,
    tiles3d,
    gameCanvas,
    () => (gameActive ? null : editorFloor.value),
  )
  game3d.setViewport(screen.viewport.width, screen.viewport.height)
  screenEffects.setGamePixelationHandler((size) => game3d.setPixelation(size))
  screenEffects.setProjector((target) => {
    const point = game3d.projectToScreen(
      (target.x + 0.5) * TILE,
      map.gameH - (target.y + 0.5) * TILE,
      target.floor * FLOOR_HEIGHT + (target.z ?? 16),
    )
    return {
      x: (point.x * 0.5 + 0.5) * VIEW_W,
      y: (-point.y * 0.5 + 0.5) * VIEW_H,
      visible: point.visible,
    }
  })

  // Adaptateur : le reste du jeu continue d'appeler setGround/setWall/etc.
  // comme avant, mais le renderer 3D reconstruit la map au prochain rendu.
  async function refreshGameTiles(): Promise<void> {
    if (DEBUG.ASSETS) {
      console.log('[debug][assets] refreshGameTiles', { count: tiles.tiles.size })
    }
    // Rôles, ancres et blocages viennent du PNG : un asset édité met à jour le
    // modèle de cases, pas seulement le rendu.
    syncMapTileMetas()
    const next = await buildTiles3D(tiles, { darkenGroundEdges: darkenTileEdges })
    const previous = tiles3d
    tiles3d = next
    game3d.setTiles(next)
    for (const preview of previewTilesConsumers) preview.setTiles(next)
    disposeTiles3D(previous)
  }

  /** Loads missing tiles then updates every 3D renderer. */
  async function ensureTilesLoadedAndRefresh(ids: Iterable<string>): Promise<void> {
    const missing = [...new Set(ids)].filter((id) => id && !tiles.has(id))
    if (!missing.length) return
    await gameData.ensureTilesLoaded(missing)
    await refreshGameTiles()
  }

  async function setDarkenTileEdges(enabled: boolean): Promise<void> {
    if (darkenTileEdges === enabled) return
    darkenTileEdges = enabled
    options.onDarkenTileEdgesChange?.(enabled)
    await refreshGameTiles()
  }

  function markMapDirty(): void {
    game3d.markDirty()
    for (const preview of mapPreviewRenderers) preview.markDirty()
  }

  const game = {
    setGround: (_x: number, _y: number): void => markMapDirty(),
    setSurface: (_x: number, _y: number): void => markMapDirty(),
    setDecor: (_x: number, _y: number): void => markMapDirty(),
    markWallDirty: (_x: number, _y: number): void => markMapDirty(),
    setRoof: (_x: number, _y: number): void => markMapDirty(),
    removeAt: (x: number, y: number): void => game3d.removeAt(x, y),
    refresh: (): void => {
      void refreshGameTiles()
    },
  }

  const state = createState(userGame.inventory)
  playerVars.inventory = state.items as unknown as VarValue
  playerVars.visitedMaps = userGame.visitedMaps as unknown as VarValue
  playerVars.player = (instanceData.player ?? null) as unknown as VarValue
  playerVars.music = userGame.musicState?.assetId ?? ''
  playerVars.musicStartedAt = userGame.musicState?.startedAt ?? 0
  if (hasGoldVariable && typeof playerVars.gold === 'number') {
    state.gold = Math.max(0, Math.round(playerVars.gold))
  }
  const player = new Player(map, playerVars, {
    tryPush: (from, to) => tryPushNpc(from, to),
    onVarChanged: (name, value) => {
      if (hasGoldVariable && name === 'gold') {
        const gold = typeof value === 'number' && Number.isFinite(value)
          ? Math.max(0, Math.round(value))
          : 0
        playerVars.gold = gold
        state.gold = gold
        inventory.refresh()
      }
      if ((name === 'name' || name === 'nom') && typeof value === 'string') {
        const nextName = value.trim().slice(0, 40)
        if (nextName) {
          playerVars.name = nextName
          localPlayerName = nextName
          nameplates?.setName('local', nextName)
        }
      }
      notifyVarChanged('player', name)
      persistUserGame()
    },
    onTiltChanged: (degrees) => game3d.setPlayerTilt(degrees),
    onOpacityChanged: (opacity) => game3d.setPlayerOpacity(opacity),
    onTeleport: () => {
      // L'IDE suit l'étage réel du joueur après une téléportation.
      editorFloor.value = player.floor
      updateActiveZ()
      cameraFollowPlayer = true
      camera.centerOn(player.px, player.py - 16, true)
      syncCamera()
      lastTouchCell = `${player.cell.x},${player.cell.y}`
    },
    onPausedChanged: (paused) => {
      if (paused) {
        stopWalk()
        input.reset()
      }
    },
    message: (text) => dialogue.show(text),
    say: (text, options) => nameplates?.setMessage('local', text, 'speech', bubbleDurationMs(options)),
    think: (text, options) => nameplates?.setMessage('local', text, 'thought', bubbleDurationMs(options)),
    input: (text) => dialogue.prompt(text),
    play: (id, options) => playAsset(id, options),
  }, initialPlayerPosition)
  const scriptPlayer = withScriptProxy(player)
  const persistSave = (keepalive = false): Promise<boolean> => {
    if (!options.saveId) return Promise.resolve(false)
    if (!playerDirty) return Promise.resolve(true)
    playerDirty = false
    instanceData.player = savedPlayerRecord()
    const music = audio.getMusicState()
    const playervars = {
      ...playerVars,
      player: instanceData.player ?? null,
      inventory: state.items,
      visitedMaps: { ...userGame.visitedMaps },
      music: music?.assetId ?? '',
      musicStartedAt: music?.startedAt ?? 0,
    } as unknown as VarRecord
    playerVars.player = playervars.player as VarValue
    playerVars.inventory = playervars.inventory as VarValue
    playerVars.visitedMaps = playervars.visitedMaps as VarValue
    playerVars.music = playervars.music as VarValue
    playerVars.musicStartedAt = playervars.musicStartedAt as VarValue
    return gameData.patchPlayerSave(options.saveId, playervars, keepalive).then((ok) => {
      if (!ok) playerDirty = true
      return ok
    })
  }
  /** Position à sauvegarder : celle du joueur, pas celle de l'éditeur. */
  function savedPlayerRecord(): {
    map: string
    x: number
    y: number
    floor: number
    facing: Facing
  } {
    if (editingDetachedFromId && detachedPlayer) {
      return { map: editingDetachedFromId, ...detachedPlayer }
    }
    return {
      map: map.data.id,
      x: player.cell.x,
      y: player.cell.y,
      floor: player.floor,
      facing: player.facing,
    }
  }

  // Sauvegardes nommées : `savedSlots` est une gamevar, donc elle vit dans
  // l'état partagé de la partie avec le reste des gamevars.
  function savedSlots(): Record<string, VarValue> {
    const current = gameVars.savedSlots
    if (!current || typeof current !== 'object' || Array.isArray(current)) {
      gameVars.savedSlots = {}
    }
    return gameVars.savedSlots as Record<string, VarValue>
  }

  function cloneSaveValue<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T
  }

  function saveName(name: string): string {
    const clean = name.trim()
    if (!clean || clean.length > 80) {
      throw new Error('save attend un nom de 1 à 80 caractères.')
    }
    return clean
  }

  function snapshotCurrentState(): Record<string, VarValue> {
    const music = audio.getMusicState()
    const playerState = {
      map: map.data.id,
      x: player.cell.x,
      y: player.cell.y,
      floor: player.floor,
      facing: player.facing,
    }
    const gameState = cloneSaveValue(gameVars)
    delete gameState.savedSlots
    const playerStateVars = cloneSaveValue({
      ...playerVars,
      player: playerState,
      inventory: state.items,
      visitedMaps: { ...userGame.visitedMaps },
      music: music?.assetId ?? '',
      musicStartedAt: music?.startedAt ?? 0,
    })
    return {
      savedAt: Date.now(),
      map: map.data.id,
      gamevars: gameState as VarValue,
      playervars: playerStateVars as unknown as VarValue,
      maps: cloneSaveValue(instanceData.maps) as unknown as VarValue,
      npcs: cloneSaveValue(instanceData.npcs ?? {}) as unknown as VarValue,
      inventory: cloneSaveValue(state.items) as unknown as VarValue,
      position: playerState as unknown as VarValue,
    }
  }

  async function saveNamedSlot(name: string): Promise<boolean> {
    if (gameVars.saveEnabled === false) return false
    const key = saveName(name)
    const all = { ...savedSlots(), [key]: snapshotCurrentState() }
    await commitInstancePatch({ gamevars: { savedSlots: all } })
    return true
  }

  async function loadNamedSlot(name: string): Promise<boolean> {
    if (gameVars.saveEnabled === false) return false
    const key = saveName(name)
    const entry = savedSlots()[key]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`Sauvegarde introuvable : ${key}`)
    }
    const snapshot = entry as unknown as Record<string, unknown>
    // Les sauvegardes nommées restent disponibles après un chargement.
    const allSaves = { ...savedSlots() }
    const snapshotGamevars = snapshot.gamevars
    const replace: NonNullable<InstancePatch['replace']> = {}
    if (snapshotGamevars && typeof snapshotGamevars === 'object' && !Array.isArray(snapshotGamevars)) {
      replace.gamevars = {
        ...cloneSaveValue(snapshotGamevars),
        savedSlots: allSaves,
      } as VarRecord
    }
    const restoredMaps = snapshot.maps
    if (restoredMaps && typeof restoredMaps === 'object' && !Array.isArray(restoredMaps)) {
      const maps = cloneSaveValue(restoredMaps) as InstanceData['maps']
      replace.maps = maps
    }
    const restoredNpcs = snapshot.npcs
    if (restoredNpcs && typeof restoredNpcs === 'object' && !Array.isArray(restoredNpcs)) {
      replace.npcs = cloneSaveValue(restoredNpcs) as InstanceData['npcs']
    }
    if (Object.keys(replace).length > 0) {
      await commitInstancePatch({ replace })
    }
    const snapshotPlayervars = snapshot.playervars
    if (snapshotPlayervars && typeof snapshotPlayervars === 'object' && !Array.isArray(snapshotPlayervars)) {
      for (const playerKey of Object.keys(playerVars)) delete playerVars[playerKey]
      Object.assign(playerVars, cloneSaveValue(snapshotPlayervars))
    }
    const restoredInventory = snapshot.inventory
    state.items = Array.isArray(restoredInventory)
      ? cloneSaveValue(restoredInventory) as typeof state.items
      : []
    if (hasGoldVariable && typeof playerVars.gold === 'number') {
      state.gold = Math.max(0, Math.round(playerVars.gold))
    }
    inventory.refresh()
    const restoredPosition = snapshot.position
    if (restoredPosition && typeof restoredPosition === 'object' && !Array.isArray(restoredPosition)) {
      const position = restoredPosition as { map?: unknown; x?: unknown; y?: unknown; floor?: unknown; facing?: unknown }
      const targetMap = typeof position.map === 'string' ? position.map : map.data.id
      const x = Number(position.x)
      const y = Number(position.y)
      const floor = Number(position.floor)
      const facing = typeof position.facing === 'string' ? position.facing as Facing : undefined
      if (targetMap !== map.data.id) {
        await switchMap(targetMap, x, y, floor, facing)
      } else {
        const restoredOverrides = instanceData.maps[map.data.id]?.tiles ?? {}
        if (await preloadRuntimeDecors(restoredOverrides)) await refreshGameTiles()
        map.setInstanceOverrides(restoredOverrides)
        mapVars = mapVarsFor()
        if (Number.isFinite(x) && Number.isFinite(y)) {
          player.teleport(x, y, map, Number.isFinite(floor) ? floor : player.floor)
          updateActiveZ()
          cameraFollowPlayer = true
          camera.centerOn(player.px, player.py - 16, true)
          syncCamera()
        }
        await loadMapNpcs()
      }
    }
    playerDirty = true
    const ok = await persistSave(false)
    if (!ok) throw new Error(`Chargement impossible : ${key}`)
    return true
  }

  async function deleteNamedSlot(name: string): Promise<boolean> {
    const key = saveName(name)
    const all = { ...savedSlots() }
    if (!(key in all)) return false
    delete all[key]
    await commitInstancePatch({ gamevars: { savedSlots: all } })
    return true
  }

  let stateSaveTimer: ReturnType<typeof setTimeout> | undefined
  function scheduleStateSave(): void {
    if (!options.saveId) return
    if (stateSaveTimer) clearTimeout(stateSaveTimer)
    stateSaveTimer = setTimeout(() => {
      stateSaveTimer = undefined
      void persistSave()
    }, 500)
  }

  function logSave(label: string, promise: Promise<boolean>): void {
    if (DEBUG.SAVE) console.log(`[debug][save] ${label}...`)
    void promise
      .then((ok) => {
        if (DEBUG.SAVE) console.log(`[debug][save] ${label}: ${ok ? 'ok' : 'failed'}`)
      })
      .catch((error) => console.warn(`[save] ${label}:`, error))
  }

  let userGameSaveTimer: ReturnType<typeof setTimeout> | undefined
  let lastMusicKey = ''
  function musicKey(state: { mapId?: string; assetId?: string; startedAt?: number } | null): string {
    return state ? `${state.mapId ?? ''}|${state.assetId ?? ''}|${state.startedAt ?? 0}` : ''
  }
  function persistUserGame(): void {
    playerDirty = true
    if (userGameSaveTimer) clearTimeout(userGameSaveTimer)
    userGameSaveTimer = setTimeout(() => {
      userGameSaveTimer = undefined
      userGame.playervars = { ...playerVars }
      userGame.inventory = state.items
      const musicState = audio.getMusicState()
      if (musicState) userGame.musicState = musicState
      else delete userGame.musicState
      lastMusicKey = musicKey(musicState)
      if (options.saveId) scheduleStateSave()
      else logSave('player', GameData.saveUserGameFor(map.data.game, userGame))
    }, 250)
  }
  const musicSaveTimer = window.setInterval(() => {
    const state = audio.getMusicState()
    if (!state) return
    // `position` avance en permanence. On ne sauvegarde que si la piste,
    // la carte ou son point de départ ont changé.
    if (musicKey(state) === lastMusicKey) return
    persistUserGame()
  }, 5000)
  let suppressExitSave = false
  const saveMusicOnExit = (): void => {
    if (suppressExitSave) return
    const state = audio.getMusicState()
    if (state) userGame.musicState = state
    else delete userGame.musicState
    if (options.saveId) void persistSave(true)
    else void GameData.saveUserGameFor(map.data.game, userGame, true)
  }
  window.addEventListener('pagehide', saveMusicOnExit)
  let appliedInstanceRevision = Number(loadedSave?.instanceRevision) || 0
  let instanceBatchCounter = 0
  const instanceClientId = presenceClientId()
  const pendingInstanceBatches = new Map<string, {
    resolve: () => void
    reject: (error: Error) => void
    timer: ReturnType<typeof setTimeout>
  }>()
  const instanceRevisionQueue = new Map<number, InstancePatchPayload>()
  let instanceGapTimer: ReturnType<typeof setTimeout> | undefined
  let instanceResyncInFlight = false

  function nextInstanceBatchId(): string {
    instanceBatchCounter += 1
    return `${instanceClientId}-${instanceBatchCounter}`
  }
  function resolvePendingInstanceBatch(batchId: string): void {
    const pending = pendingInstanceBatches.get(batchId)
    if (!pending) return
    clearTimeout(pending.timer)
    pendingInstanceBatches.delete(batchId)
    pending.resolve()
  }
  function rejectPendingInstanceBatch(batchId: string, error: Error): void {
    const pending = pendingInstanceBatches.get(batchId)
    if (!pending) return
    clearTimeout(pending.timer)
    pendingInstanceBatches.delete(batchId)
    pending.reject(error)
  }
  function rejectAllPendingInstanceBatches(error: Error): void {
    for (const batchId of [...pendingInstanceBatches.keys()]) {
      rejectPendingInstanceBatch(batchId, error)
    }
  }
  function applyInstancePatchLocally(patch: InstancePatch): void {
    if (patch.replace) {
      const replace = patch.replace
      const previousGameVars = new Set(Object.keys(gameVars))
      if (replace.gamevars) {
        const defaults = gameData.manifest?.gamevars ?? {}
        for (const key of Object.keys(gameVars)) delete gameVars[key]
        Object.assign(gameVars, structuredClone(defaults), structuredClone(replace.gamevars))
        instanceData.gamevars = structuredClone(replace.gamevars)
        for (const name of new Set([...previousGameVars, ...Object.keys(gameVars)])) {
          notifyVarChanged('game', name)
        }
      }
      if (replace.libraries) {
        instanceData.libraries = structuredClone(replace.libraries)
        const libraryIds = new Set([
          ...Object.keys(replace.libraries),
          ...[...worldVars.keys()].filter((worldId) => worldId !== gameId),
        ])
        for (const libraryId of libraryIds) {
          const defaults = program.worlds[libraryId]?.gamevars ?? {}
          let record = worldVars.get(libraryId)
          if (!record) {
            record = {}
            worldVars.set(libraryId, record)
          }
          const previous = new Set(Object.keys(record))
          for (const key of Object.keys(record)) delete record[key]
          Object.assign(
            record,
            structuredClone(defaults),
            structuredClone(replace.libraries[libraryId] ?? {}),
          )
          for (const name of new Set([...previous, ...Object.keys(record)])) {
            notifyVarChanged('library', name, libraryId)
          }
        }
      }
      if (replace.npcs) {
        instanceData.npcs = structuredClone(replace.npcs)
      }
      if (replace.maps) {
        const previousMapIds = new Set(Object.keys(instanceData.maps))
        instanceData.maps = structuredClone(replace.maps)
        for (const mapId of new Set([...previousMapIds, ...Object.keys(replace.maps)])) {
          const entry = instanceData.maps[mapId] ?? { vars: {}, tiles: {} }
          const document = gameData.getLoadedMapDocument(mapId)
          if (mapId === map.data.id) {
            const previousVars = new Set(Object.keys(mapVars))
            map.setInstanceOverrides(entry.tiles ?? {})
            mapVars = mapVarsFor(mapId)
            for (const name of new Set([...previousVars, ...Object.keys(mapVars)])) {
              notifyVarChanged('map', name)
            }
            player.followTerrain(map)
            markMapDirty()
            const decorPatch: Record<string, TileOverride> = {}
            for (const [key, value] of Object.entries(entry.tiles ?? {})) {
              if (value.decor) decorPatch[key] = value
            }
            const decorMapId = map.data.id
            if (Object.keys(decorPatch).length > 0) {
              void preloadRuntimeDecors(decorPatch).then((loaded) => {
                if (loaded && map.data.id === decorMapId) void refreshGameTiles()
              })
            }
          } else if (document) {
            document.map.setInstanceOverrides(entry.tiles ?? {})
          }
          document?.notifyInstanceChange()
        }
      }
      refreshStoredNpcVars()
      return
    }
    const changedGameVars: string[] = []
    const defaults = gameData.manifest?.gamevars ?? {}
    for (const name of patch.deleteGamevars ?? []) {
      if (Object.prototype.hasOwnProperty.call(defaults, name)) {
        gameVars[name] = defaults[name] as VarValue
      }
      else delete gameVars[name]
      delete instanceData.gamevars[name]
      changedGameVars.push(name)
    }
    for (const [name, value] of Object.entries(patch.gamevars ?? {})) {
      gameVars[name] = structuredClone(value as VarValue)
      instanceData.gamevars[name] = structuredClone(value as VarValue)
      changedGameVars.push(name)
    }
    for (const name of changedGameVars) notifyVarChanged('game', name)

    for (const [libraryId, libraryPatch] of Object.entries(patch.libraries ?? {})) {
      const libraryDefaults = program.worlds[libraryId]?.gamevars ?? {}
      let record = worldVars.get(libraryId)
      if (!record) {
        record = { ...libraryDefaults }
        worldVars.set(libraryId, record)
      }
      if (!instanceData.libraries) instanceData.libraries = {}
      if (!instanceData.libraries[libraryId]) instanceData.libraries[libraryId] = {}
      for (const name of libraryPatch.deleteVars ?? []) {
        if (Object.prototype.hasOwnProperty.call(libraryDefaults, name)) {
          record[name] = libraryDefaults[name] as VarValue
        } else {
          delete record[name]
        }
        delete instanceData.libraries[libraryId][name]
        notifyVarChanged('library', name, libraryId)
      }
      for (const [name, value] of Object.entries(libraryPatch.vars ?? {})) {
        const cloned = structuredClone(value as VarValue)
        record[name] = cloned
        instanceData.libraries[libraryId][name] = cloned
        notifyVarChanged('library', name, libraryId)
      }
    }

    const changedTileMaps = new Set<string>()
    for (const [mapId, mapPatch] of Object.entries(patch.maps ?? {})) {
      const entry = instanceData.maps[mapId] ?? { vars: {}, tiles: {} }
      const snapshot = cloneInstanceMapSnapshot(entry)
      applyInstanceMapPatch(snapshot, mapPatch)
      entry.vars = snapshot.vars
      entry.tiles = snapshot.tiles
      if (Object.keys(snapshot.npcs).length > 0) entry.npcs = snapshot.npcs
      else delete entry.npcs
      instanceData.maps[mapId] = entry
      const document = gameData.getLoadedMapDocument(mapId)
      const tilesChanged = Boolean(mapPatch.tiles || mapPatch.deleteTiles)
      const varsChanged = Boolean(mapPatch.vars || mapPatch.deleteVars)
      if (tilesChanged) changedTileMaps.add(mapId)
      if (mapId === map.data.id) {
        if (tilesChanged) map.setInstanceOverrides(entry.tiles)
        if (varsChanged) {
          mapVars = mapVarsFor(mapId)
          for (const name of Object.keys(mapPatch.vars ?? {})) notifyVarChanged('map', name)
          for (const name of mapPatch.deleteVars ?? []) notifyVarChanged('map', name)
        }
        if (document) document.notifyInstanceChange()
      } else if (document) {
        if (tilesChanged) document.map.setInstanceOverrides(entry.tiles)
        document.notifyInstanceChange()
      }
    }

    for (const key of patch.deleteNpcs ?? []) delete instanceData.npcs?.[key]
    for (const [key, value] of Object.entries(patch.npcs ?? {})) {
      if (!instanceData.npcs) instanceData.npcs = {}
      instanceData.npcs[key] = structuredClone(value)
    }
    if (patch.npcs || patch.deleteNpcs || Object.values(patch.maps ?? {}).some(
      (mapPatch) => mapPatch.npcs || mapPatch.deleteNpcs,
    )) {
      refreshStoredNpcVars()
    }
    if (changedTileMaps.has(map.data.id)) {
      player.followTerrain(map)
      markMapDirty()
      const decorPatch: Record<string, TileOverride> = {}
      const decorMapId = map.data.id
      for (const [key, value] of Object.entries(patch.maps?.[map.data.id]?.tiles ?? {})) {
        if (value.decor) decorPatch[key] = value
      }
      if (Object.keys(decorPatch).length > 0) {
        void preloadRuntimeDecors(decorPatch).then((loaded) => {
          if (loaded && map.data.id === decorMapId) void refreshGameTiles()
        })
      }
    }
  }
  function drainInstanceRevisionQueue(): void {
    while (true) {
      const next = instanceRevisionQueue.get(appliedInstanceRevision + 1)
      if (!next) break
      instanceRevisionQueue.delete(next.revision)
      applyInstancePatchLocally(next.patch)
      appliedInstanceRevision = next.revision
      resolvePendingInstanceBatch(next.batchId)
    }
    if (instanceRevisionQueue.size === 0 && instanceGapTimer) {
      clearTimeout(instanceGapTimer)
      instanceGapTimer = undefined
    }
  }
  function scheduleInstanceGapResync(): void {
    if (instanceGapTimer) return
    instanceGapTimer = setTimeout(() => {
      instanceGapTimer = undefined
      if (
        instanceRevisionQueue.size > 0 &&
        !instanceRevisionQueue.has(appliedInstanceRevision + 1)
      ) {
        void resyncInstanceFromServer()
      }
    }, 1000)
  }
  function handleInstanceRevision(payload: InstancePatchPayload): void {
    if (!options.saveId || payload.saveId !== options.saveId) return
    if (payload.game !== map.data.game) return
    if (payload.revision <= appliedInstanceRevision) {
      resolvePendingInstanceBatch(payload.batchId)
      return
    }
    if (!instanceRevisionQueue.has(payload.revision)) {
      instanceRevisionQueue.set(payload.revision, payload)
    }
    drainInstanceRevisionQueue()
    if (
      instanceRevisionQueue.size > 0 &&
      !instanceRevisionQueue.has(appliedInstanceRevision + 1)
    ) {
      scheduleInstanceGapResync()
    }
  }
  async function resyncInstanceFromServer(): Promise<void> {
    if (!options.saveId || instanceResyncInFlight) return
    instanceResyncInFlight = true
    if (instanceGapTimer) {
      clearTimeout(instanceGapTimer)
      instanceGapTimer = undefined
    }
    try {
      const view = await GameData.loadSaveFor(options.saveId)
      if (!view) return
      const revision = Number(view.instanceRevision) || 0
      rejectAllPendingInstanceBatches(new Error('Instance state reloaded from the server.'))
      for (const queuedRevision of [...instanceRevisionQueue.keys()]) {
        if (queuedRevision <= revision) instanceRevisionQueue.delete(queuedRevision)
      }
      appliedInstanceRevision = revision
      applyInstancePatchLocally({
        replace: {
          gamevars: view.shared.gamevars,
          maps: view.shared.maps,
          npcs: view.shared.npcs ?? {},
          libraries: view.shared.libraries ?? {},
        },
      })
      drainInstanceRevisionQueue()
    } finally {
      instanceResyncInFlight = false
    }
  }
  function commitInstancePatch(patch: InstancePatch): Promise<void> {
    if (!options.saveId) {
      return Promise.reject(new Error('Instance mutations require a save.'))
    }
    const batchId = nextInstanceBatchId()
    const promise = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        rejectPendingInstanceBatch(batchId, new Error('Instance patch timed out.'))
      }, 15000)
      pendingInstanceBatches.set(batchId, { resolve, reject, timer })
    })
    void GameData.patchInstanceFor(options.saveId, batchId, patch)
      .then((result) => {
        if (!result) {
          rejectPendingInstanceBatch(batchId, new Error('Instance patch rejected by the server.'))
          return
        }
        handleInstanceRevision({
          saveId: options.saveId!,
          game: map.data.game,
          revision: result.revision,
          batchId: result.batchId,
          patch: result.patch,
        })
      })
      .catch(() => {
        rejectPendingInstanceBatch(batchId, new Error('Instance patch request failed.'))
      })
    return promise
  }
  function commitInstanceMapPatch(mapId: string, patch: InstanceMapPatch): Promise<void> {
    return commitInstancePatch({ maps: { [mapId]: patch } })
  }
  function currentTileOverride(mapId: string, tileKey: string): TileOverride | undefined {
    if (mapId === map.data.id) return map.getInstanceOverrides()[tileKey]
    const document = gameData.getLoadedMapDocument(mapId)
    const overrides = document?.map.getInstanceOverrides() ?? instanceData.maps[mapId]?.tiles ?? {}
    return overrides[tileKey]
  }
  function commitTileOverride(
    mapId: string,
    tileKey: string,
    next: TileOverride | null,
  ): Promise<void> {
    return commitInstanceMapPatch(mapId, {
      ...(next ? { tiles: { [tileKey]: next } } : {}),
      ...(next ? {} : { deleteTiles: [tileKey] }),
    })
  }
  gameData.setInstanceCommitter((mapId, patch) => commitInstanceMapPatch(mapId, patch))
  gameData.setInstanceTilesProvider((mapId) => instanceData.maps[mapId]?.tiles ?? {})
  const saveInstanceOnExit = (): void => {
    if (suppressExitSave) return
    instanceData.player = savedPlayerRecord()
    playerDirty = true
    if (options.saveId) void persistSave(true)
    else void GameData.saveUserInstanceFor(map.data.game, instanceData, true)
  }
  window.addEventListener('pagehide', saveInstanceOnExit)
  function variableScope(name: string): 'map' | 'player' | 'game' | null {
    if (Object.prototype.hasOwnProperty.call(mapVars, name)) return 'map'
    if (Object.prototype.hasOwnProperty.call(playerVars, name)) return 'player'
    if (Object.prototype.hasOwnProperty.call(gameVars, name)) return 'game'
    return null
  }
  async function setVariable(name: string, value: VarValue, forcedScope?: 'map' | 'player' | 'game'): Promise<void> {
    const scope = forcedScope ?? variableScope(name)
    if (!scope) throw new Error(`Variable inconnue : ${name}`)
    if (scope === 'map') {
      await commitInstancePatch({ maps: { [map.data.id]: { vars: { [name]: value } } } })
      return
    }
    if (scope === 'game') {
      await commitInstancePatch({ gamevars: { [name]: value } })
      return
    }
    playerVars[name] = value
    // `player.gold` et l’or de l’inventaire sont la même monnaie quand le jeu
    // déclare cette variable.
    if (hasGoldVariable && scope === 'player' && name === 'gold') {
      const gold = typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
      playerVars.gold = gold
      state.gold = gold
      inventory.refresh()
    }
    // Le nom donné en jeu reste local à l'instance : on met à jour
    // l'affichage, jamais le profil utilisateur.
    if (scope === 'player' && (name === 'name' || name === 'nom') && typeof value === 'string') {
      const nextName = value.trim().slice(0, 40)
      if (nextName) {
        playerVars.name = nextName
        localPlayerName = nextName
        nameplates?.setName('local', nextName)
      }
    }
    notifyVarChanged('player', name)
    persistUserGame()
  }

  function worldLibraryChain(worldId: string): string[] {
    const refs = program.worlds[worldId]?.libraries ?? []
    return [worldId, ...refs.map((ref) => ref.name)]
  }

  function findUnqualifiedVar(
    worldId: string,
    name: string,
  ): { kind: 'world'; worldId: string } | { kind: 'map' } | { kind: 'player' } | null {
    for (const id of worldLibraryChain(worldId)) {
      const record = worldVars.get(id)
      if (record && Object.prototype.hasOwnProperty.call(record, name)) {
        return { kind: 'world', worldId: id }
      }
    }
    if (Object.prototype.hasOwnProperty.call(mapVars, name)) return { kind: 'map' }
    if (Object.prototype.hasOwnProperty.call(playerVars, name)) return { kind: 'player' }
    return null
  }

  async function writeWorldVar(worldId: string, name: string, value: VarValue): Promise<void> {
    const record = worldVars.get(worldId)
    if (!record || !Object.prototype.hasOwnProperty.call(record, name)) {
      throw new Error(`Variable inconnue : ${name}`)
    }
    if (worldId === gameId) {
      await commitInstancePatch({ gamevars: { [name]: value } })
    } else {
      await commitInstancePatch({ libraries: { [worldId]: { vars: { [name]: value } } } })
    }
  }

  function getVarForWorld(
    worldId: string,
    name: string,
    scope?: 'game' | 'player' | 'map',
  ): ScriptValue | TileRef | undefined {
    if (scope === 'game') {
      const record = worldVars.get(gameId)
      if (!record || !Object.prototype.hasOwnProperty.call(record, name)) {
        throw new Error(`Variable inconnue : game.${name}`)
      }
      return record[name] as ScriptValue | TileRef
    }
    if (scope === 'map') {
      if (!Object.prototype.hasOwnProperty.call(mapVars, name)) {
        throw new Error(`Variable inconnue : map.${name}`)
      }
      return mapVars[name] as ScriptValue | TileRef
    }
    if (scope === 'player') {
      if (!Object.prototype.hasOwnProperty.call(playerVars, name)) {
        throw new Error(`Variable inconnue : player.${name}`)
      }
      return playerVars[name] as ScriptValue | TileRef
    }
    const found = findUnqualifiedVar(worldId, name)
    if (!found) throw new Error(`Variable inconnue : ${name}`)
    if (found.kind === 'world') {
      const record = worldVars.get(found.worldId)!
      return record[name] as ScriptValue | TileRef
    }
    if (found.kind === 'map') return mapVars[name] as ScriptValue | TileRef
    return playerVars[name] as ScriptValue | TileRef
  }

  async function setVarForWorld(
    worldId: string,
    name: string,
    value: ScriptValue | TileRef,
    scope?: 'game' | 'player' | 'map',
  ): Promise<void> {
    if (scope === 'game') {
      await writeWorldVar(gameId, name, value as VarValue)
      return
    }
    if (scope === 'map' || scope === 'player') {
      await setVariable(name, value as VarValue, scope)
      return
    }
    const found = findUnqualifiedVar(worldId, name)
    if (!found) throw new Error(`Variable inconnue : ${name}`)
    if (found.kind === 'world') {
      await writeWorldVar(found.worldId, name, value as VarValue)
    } else if (found.kind === 'map') {
      await setVariable(name, value as VarValue, 'map')
    } else {
      await setVariable(name, value as VarValue, 'player')
    }
  }

  function libraryAliasTarget(worldId: string, alias: string): string | undefined {
    return worldAliases.get(worldId)?.get(alias)
  }

  function getLibraryVarForWorld(
    worldId: string,
    alias: string,
    name: string,
  ): ScriptValue | TileRef | undefined {
    const target = libraryAliasTarget(worldId, alias)
    if (!target) throw new Error(`Librairie inconnue : ${alias}`)
    const record = worldVars.get(target)
    if (!record || !Object.prototype.hasOwnProperty.call(record, name)) {
      throw new Error(`Variable inconnue : ${alias}.${name}`)
    }
    return record[name] as ScriptValue | TileRef
  }

  async function setLibraryVarForWorld(
    worldId: string,
    alias: string,
    name: string,
    value: ScriptValue | TileRef,
  ): Promise<void> {
    const target = libraryAliasTarget(worldId, alias)
    if (!target) throw new Error(`Librairie inconnue : ${alias}`)
    await writeWorldVar(target, name, value as VarValue)
  }

  function getLibraryFunctionForWorld(
    worldId: string,
    alias: string,
    name: string,
  ): ReturnType<ScriptRunner['getOwnFunctionForWorld']> {
    const target = libraryAliasTarget(worldId, alias)
    return target ? scriptRunner.getOwnFunctionForWorld(target, name) : undefined
  }

  function setLibraryFunctionForWorld(
    worldId: string,
    alias: string,
    name: string,
    fn: import('./scriptLanguage').ScriptFunction,
  ): void {
    const target = libraryAliasTarget(worldId, alias)
    if (!target) throw new Error(`Librairie inconnue : ${alias}`)
    scriptRunner.setFunctionOverride(target, name, fn)
  }

  function getLibraryVarFlowForWorld(
    worldId: string,
    alias: string,
    name: string,
  ): ScriptVarFlow | undefined {
    const target = libraryAliasTarget(worldId, alias)
    if (!target) return undefined
    const record = worldVars.get(target)
    if (!record || !Object.prototype.hasOwnProperty.call(record, name)) return undefined
    return {
      __codefunFlow: true,
      __codefunVarScope: 'library',
      __codefunVarName: name,
      __codefunVarModule: target,
      read: () => record[name],
    }
  }

  const worldRuntimeCache = new Map<string, ScriptRuntime>()
  function runtimeForWorld(worldId: string): ScriptRuntime {
    const cached = worldRuntimeCache.get(worldId)
    if (cached) return cached
    const base = api as unknown as ScriptRuntime
    const bound: ScriptRuntime = {
      ...base,
      moduleId: worldId,
      getVar: (name, scope) => getVarForWorld(worldId, name, scope),
      setVar: (name, value, scope) => setVarForWorld(worldId, name, value, scope),
      forWorld: (id) => runtimeForWorld(id),
      functionsForWorld: (id) => scriptRunner.getVisibleFunctionsForWorld(id),
      resolveLibraryAlias: (alias) => libraryAliasTarget(worldId, alias),
      getLibraryVar: (alias, name) => getLibraryVarForWorld(worldId, alias, name),
      setLibraryVar: (alias, name, value) => setLibraryVarForWorld(worldId, alias, name, value),
      getLibraryVarFlow: (alias, name) => getLibraryVarFlowForWorld(worldId, alias, name),
      getLibraryFunction: (alias, name) => getLibraryFunctionForWorld(worldId, alias, name),
      setLibraryFunction: (alias, name, fn) => setLibraryFunctionForWorld(worldId, alias, name, fn),
    }
    worldRuntimeCache.set(worldId, bound)
    return bound
  }

  game3d.addPlayer(playerFrames.frames, player.scaleX, player.scaleY)

  /** Charge une seule carte à la demande et remplace la carte courante. */
  async function switchMap(
    mapId: string,
    x: number,
    y: number,
    floor?: number,
    facing?: Facing,
    exact = false,
    fallback = false,
  ): Promise<boolean> {
    const mapChanged = mapId !== map.data.id
    if (mapChanged) {
      // On ne remplace jamais la carte en mémoire avant que ses dernières
      // retouches soient confirmées par le serveur.
      if (!(await flushMapBeforeSwitch())) return false
      if (!(await gameData.switchMap(mapId))) return false
      const switchOverrides = instanceData.maps[mapId]?.tiles ?? {}
      await preloadRuntimeDecors(switchOverrides)
      map.setInstanceOverrides(switchOverrides)
      audio.setAssets(gameData.audio)
      setItems(gameData.items)
      audio.enterMap(map.data.id, map.data.music)
      const musicState = audio.getMusicState()
      if (musicState) userGame.musicState = musicState
      else delete userGame.musicState
      persistUserGame()
      mapVars = mapVarsFor(mapId)
      clearPlayerEvents()
      const nextTiles = await buildTiles3D(tiles, { darkenGroundEdges: darkenTileEdges })
      const previous = tiles3d
      tiles3d = nextTiles
      game3d.setTiles(nextTiles)
      for (const preview of previewTilesConsumers) preview.setTiles(nextTiles)
      disposeTiles3D(previous)
      lastSavedMap = structuredClone(map.toData())
      scriptRunner.compile(map, gameCode)
      showCompileErrors()
      void runMapEntryHooks().catch((error) => {
        if (error instanceof ScriptContextCancelled) return
        reportScriptError(`entrée de la carte ${mapId}`, error)
      })
      selectedTile = null
      updateSelection()
      screenEffects.clearInstances()
      hud.showBanner(map.data.name)
      fitUiToMap()
      void loadMapNpcs()
    }
    // La présence sauvegarde x/y en pixels/32. `teleportToPoint` attend un
    // repère y-up : on inverse y avant de restaurer une position exacte.
    const pointY = exact ? map.height - y : y
    const targetFloor =
      floor === undefined || !Number.isFinite(floor) ? map.spawnFloor : Math.round(floor)
    const hasTarget = Number.isFinite(x) && Number.isFinite(pointY)
    const inside =
      hasTarget && map.isWalkableTile(Math.floor(x), Math.floor(pointY), targetFloor)
    if (!inside) {
      if (hasTarget && fallback) {
        const targetX = Math.floor(x)
        const targetY = Math.floor(pointY)
        // Un jeu peut ne pas encore avoir de tuiles praticables. Dans ce cas
        // on garde la position demandée si elle est dans la carte, sinon le
        // spawn, au lieu de bloquer la reprise.
        const safe =
          nearestWalkableTile(map, targetX, targetY, targetFloor) ??
          (map.isInside(targetX, targetY)
            ? { x: targetX, y: targetY, floor: targetFloor }
            : { ...map.data.spawn })
        player.teleport(safe.x, safe.y, map, safe.floor)
      } else if (hasTarget) {
        return false
      } else {
        // Changement de carte volontaire : le spawn reste utilisable même
        // si la carte est vide ou n'a pas encore de sol déclaré.
        player.teleport(map.data.spawn.x, map.data.spawn.y, map, map.data.spawn.floor)
      }
    } else if (exact) {
      player.teleportToPoint(x, pointY, map, targetFloor)
    } else {
      player.teleport(x, y, map, targetFloor)
    }
    if (facing) player.facing = facing
    else if (mapChanged) player.facing = 'down'
    updateActiveZ()
    cameraFollowPlayer = true
    camera.centerOn(player.px, player.py - 16, false)
    syncCamera()
    lastTouchCell = `${player.cell.x},${player.cell.y}`
    return true
  }
  let npcLoadGeneration = 0
  const knownRemotePlayers = new Set<string>()
  const remoteStates = new Map<string, RemotePlayer>()
  const remoteAppearanceKeys = new Map<string, string>()
  const npcRuntime = createNpcRuntime({
    map,
    gameData,
    game3d,
    getNameplates: () => nameplates,
    getPlayer: () => player,
    visuals: npcVisuals,
    getGeneration: () => npcLoadGeneration,
    bumpGeneration: () => ++npcLoadGeneration,
    getRemoteStates: () => remoteStates,
    instanceData,
    commitNpcVars: (visual, vars) => commitNpcVars(visual, vars),
    markPreviewsDirty: () => {
      for (const renderer of mapPreviewRenderers) renderer.markDirty()
    },
    isPaused: () => paused,
    isIdeOpen: () => ideOpen,
    waitWhileIdeOpen: () => waitWhileIdeOpen(),
    breakpointBeforeStep: (statement, runtime) => breakpointBeforeStep(statement, runtime),
    walkSpeedAt: (x, y, floor) => walkSpeedAt(x, y, floor),
    walkCostAt: (x, y, floor) => walkCostAt(x, y, floor),
    clampEntityStat: (value) => clampEntityStat(value),
    scriptRuntime: (visual) => npcScriptRuntime(visual),
    sendPlayerEvent: (type, visual) => sendPlayerEvent(type, visual),
    reportScriptError: (context, error, identity) => reportScriptError(context, error, identity),
    getScriptFunctions: () => scriptRunner.getFunctions(),
  })
  const {
    loadMapNpcs,
    npcCellOf,
    npcOriginTile,
    tryPushNpc,
    hasDeadNpcAt,
    npcTranslate,
    actorOccupiesCell,
    playerPathBlocked,
    faceNpcToward,
    saveNpcVars,
    refreshStoredNpcVars,
    findNpcVisual,
    npcMatchesQuery,
    updateNpcMovements,
    npcFacing,
    stepAwayNpc,
    walkNpcTo,
    walkNpcDirect,
    runNpcMovement,
  } = npcRuntime
  function commitNpcVars(visual: NpcVisual, vars: VarRecord): Promise<void> {
    const cloned = structuredClone(vars)
    if (visual.npc.kind === 'char') {
      return commitInstancePatch({ npcs: { [visual.npc.id]: cloned } })
    }
    return commitInstancePatch({
      maps: { [map.data.id]: { npcs: { [visual.runtimeKey]: cloned } } },
    })
  }
  let chat: Chat | null = null
  let nameplates: Nameplates | null = null
  const { presence } = createPresenceRuntime({
    map,
    game3d,
    saveId: options.saveId,
    getPlayer: () => player,
    getNameplates: () => nameplates,
    getChat: () => chat,
    getLocalPlayerName: () => localPlayerName,
    instanceData,
    knownRemotePlayers,
    remoteStates,
    remoteAppearanceKeys,
    switchMap: (mapId, x, y, floor, facing, exact, fallback) =>
      switchMap(mapId, x, y, floor, facing, exact, fallback),
    onFatalError: options.onFatalError,
    resyncMapFromServer: () => resyncMapFromServer(),
    onInstancePatch: handleInstanceRevision,
    onInstanceRevision: (revision) => {
      if (revision !== appliedInstanceRevision || instanceRevisionQueue.size > 0) {
        void resyncInstanceFromServer()
      }
    },
    onSessionReplaced: (active) => {
      presenceSuspended = true
      paused = true
      gameActive = false
      input.setEnabled(false)
      game3d.setLocalPlayerVisible(false)
      nameplates?.remove('local')
      window.setTimeout(() => {
        dialogue.show(
          `${t('Session resumed in another window', 'game.gameData.resumed')}${active.name ? ` (${active.name})` : ''}.`,
        )
      }, 0)
    },
  })
  player.setExclusionZone(initialPlayerFrames.frames.footprint)
  const camera = new Camera(map)
  let appliedPlayerZoom = 1
  let zoomInitialized = false
  const ZOOM_SMOOTHING = 12
  function clampPlayerZoom(value: unknown): number {
    const number = Number(value)
    return Number.isFinite(number) ? Math.max(0.5, Math.min(2, number)) : 1
  }
  function applyZoomScale(scale: number): void {
    const following = gameActive && cameraFollowPlayer
    camera.setZoom(scale)
    game3d.setZoom(scale)
    applyFocusArea()
    if (following) {
      camera.centerOn(player.px, player.py - 16, false)
    } else {
      camera.cancelTransition()
    }
    syncCamera()
    updateSelection()
  }
  function updatePlayerZoom(dt: number): void {
    const target = clampPlayerZoom(playerVars.zoom)
    if (!zoomInitialized) {
      zoomInitialized = true
      appliedPlayerZoom = target
      applyZoomScale(target)
      return
    }
    if (Math.abs(target - appliedPlayerZoom) < 0.0005) {
      if (appliedPlayerZoom !== target) {
        appliedPlayerZoom = target
        applyZoomScale(target)
      }
      return
    }
    const k = 1 - Math.exp(-ZOOM_SMOOTHING * dt)
    let next = appliedPlayerZoom + (target - appliedPlayerZoom) * k
    if (Math.abs(target - next) < 0.001) next = target
    appliedPlayerZoom = next
    applyZoomScale(next)
  }
  nameplates = new Nameplates(gameLabelsHost)
  nameplates.setName('local', localPlayerName || 'Voyageur')
  void loadMapNpcs()
  const dialogue = new Dialogue(uiHost, uiTheme, () => ideOpen)
  let activeScriptDialog: DynamicDialog | null = null

  function bubbleDurationMs(options?: ScriptBubbleOptions): number | undefined {
    const duration = Number(options?.duration)
    return Number.isFinite(duration) && duration > 0 ? duration * 1000 : undefined
  }

  function noticeDurationMs(options?: ScriptBubbleOptions): number {
    const duration = Number(options?.duration)
    return Number.isFinite(duration) && duration > 0 ? duration * 1000 : 2000
  }

  function sayAsNpc(visual: NpcVisual, text: string, options?: ScriptBubbleOptions): void {
    nameplates?.setMessage(visual.id, text, 'speech', bubbleDurationMs(options))
  }

  function sayAsPlayer(text: string, options?: ScriptBubbleOptions): void {
    nameplates?.setMessage('local', text, 'speech', bubbleDurationMs(options))
  }

  function noticeAsPlayer(text: string, options?: ScriptBubbleOptions): void {
    nameplates?.setNotice(text, noticeDurationMs(options))
  }

  function tileMessage(
    tile: TileRef,
    text: string,
    kind: 'speech' | 'thought' | 'notice',
    options?: ScriptBubbleOptions,
  ): void {
    if (tile.map && tile.map !== map.data.id) return
    const x = (tile.x + 0.5) * TILE
    const y = map.standY(tile.x, tile.y, tile.floor)
    const groundZ = tile.floor * FLOOR_HEIGHT + map.dzAt(tile.x, tile.y, tile.floor)
    const z = kind === 'notice' ? groundZ : groundZ + 48
    const duration = kind === 'notice' ? noticeDurationMs(options) : bubbleDurationMs(options)
    const id = `tile:${map.data.id}:${tile.x},${tile.y},${tile.floor}:${kind}`
    nameplates?.setGameMessage(id, x, y, z, text, kind, duration)
  }

  function thinkAsNpc(visual: NpcVisual, text: string, options?: ScriptBubbleOptions): void {
    nameplates?.setMessage(visual.id, text, 'thought', bubbleDurationMs(options))
  }

  function thinkAsPlayer(text: string, options?: ScriptBubbleOptions): void {
    nameplates?.setMessage('local', text, 'thought', bubbleDurationMs(options))
  }

  async function messageAsNpc(visual: NpcVisual, text: string): Promise<void> {
    try {
      const portrait = await loadCharacterPortrait(visual.npc.appearance, map.data.game)
      await dialogue.show(text, portrait)
    } catch {
      await dialogue.show(text)
    }
  }

  async function messageAsPlayer(text: string): Promise<void> {
    try {
      const portrait = await loadCharacterPortrait(localAppearance, map.data.game)
      await dialogue.show(text, portrait)
    } catch {
      await dialogue.show(text)
    }
  }

  async function inputAsPlayer(text: string): Promise<string | null> {
    try {
      const portrait = await loadCharacterPortrait(localAppearance, map.data.game)
      return await dialogue.prompt(text, portrait)
    } catch {
      return dialogue.prompt(text)
    }
  }

  async function restartGame(): Promise<void> {
    const confirmed = await dialogue.ask(
      t('Start over?\nThe save will be erased.', 'game.restart.confirm'),
      [t('Yes', 'common.yes'), t('No', 'common.no')],
    )
    if (confirmed !== 1) return
    // `pagehide` doit être neutralisé : sinon les handlers de sortie
    // réécrivent l'ancien état en mémoire juste après le clear.
    suppressExitSave = true
    if (stateSaveTimer) clearTimeout(stateSaveTimer)
    if (userGameSaveTimer) clearTimeout(userGameSaveTimer)
    window.clearInterval(musicSaveTimer)
    const defaults = structuredClone(gameData.manifest?.playervars ?? {})
    if (options.saveId) {
      const ok = await GameData.writeSaveFor(options.saveId, {
        shared: { gamevars: {}, maps: {}, npcs: {} },
        player: {
          playervars: {
            ...defaults,
            position: null,
            inventory: [],
            visitedMaps: {},
            music: '',
            musicStartedAt: 0,
          },
        },
      })
      if (!ok) {
        suppressExitSave = false
        await dialogue.show(t('Restart impossible.\nThe save failed.', 'game.restart.failed'))
        return
      }
      window.location.reload()
      return
    }
    const [gameOk, instanceOk] = await Promise.all([
      GameData.saveUserGameFor(map.data.game, {
        playervars: defaults,
        visitedMaps: {},
        enteredGame: false,
        inventory: [],
      }),
      GameData.saveUserInstanceFor(map.data.game, { gamevars: {}, maps: {} }),
    ])
    if (!gameOk || !instanceOk) {
      suppressExitSave = false
      await dialogue.show(t('Restart impossible.\nThe save failed.', 'game.restart.failed'))
      return
    }
    instanceData.player = undefined
    window.location.reload()
  }

  const inventory = new Inventory(uiHost, state, assets.icons, uiTheme)
  const hud = new Hud(uiHost, map.data.name, assets.icons, gameConsts, uiTheme)
  const equipmentValue = (folder: string): string => {
    const file = localAppearance.layers[folder]
    if (!file) return t('None', 'common.none')
    return file.replace(/\.(png|json)$/i, '').replace(/[-_]/g, ' ')
  }
  const menu = new Menu(uiHost, {
    hero: () => ({
      name: localPlayerName || t('Traveller', 'common.traveller'),
      ...(typeof playerVars.life === 'number'
        ? { life: playerVars.life, lifeMax: gameConsts.lifeMax }
        : {}),
      ...(typeof playerVars.mana === 'number'
        ? { mana: playerVars.mana, manaMax: gameConsts.manaMax }
        : {}),
      portrait: (playerFrames.frames.directions.down[0]?.image ?? null) as CanvasImageSource | null,
    }),
    equipment: () => [
      { label: t('Costume', 'game.equipment.costume'), value: equipmentValue('01Costume') },
      { label: t('Hat', 'game.equipment.hat'), value: equipmentValue('05Hat') },
      { label: t('Cape', 'game.equipment.cape'), value: equipmentValue('07Cloak') },
      { label: t('Hand', 'game.equipment.hand'), value: state.activeTool ? (ITEMS[state.activeTool]?.name ?? state.activeTool) : t('Empty hands', 'hud.empty_hands') },
    ],
    quests: () => [
      { label: 'Le Pré aux Fleurs', done: Boolean(playerVars.mira_quete_terminee) },
      { label: 'La grande roue de Vesper', done: Boolean(playerVars.vesper_quete_terminee) },
    ],
    map: () => ({
      name: map.data.name,
      id: map.data.id,
      regions: gameData.manifest?.maps.length ?? 1,
    }),
    volumes: () => ({
      music: audio.getVolumes().musicVolume,
      sound: audio.getVolumes().soundVolume,
    }),
    onVolumeChange: (kind, value) => {
      updateAudioVolumes(kind === 'music' ? { musicVolume: value } : { soundVolume: value })
    },
    tileEdges: () => darkenTileEdges,
    onTileEdgesChange: (enabled) => {
      void setDarkenTileEdges(enabled)
    },
    onInventory: () => inventory.toggle(),
    canEdit,
    onResetGame: () => void restartGame(),
  }, uiTheme)
  const input = new Input()
  let detachFloatingWindowEvents: (() => void) | null = null
  const floatingWindow = createFloatingWindow({
    stage: gameViewport,
    host,
    onEnter: (win) => {
      detachFloatingWindowEvents = attachGameWindow(win)
      win.addEventListener('resize', resizeGameViewport)
      viewportHost = win.document.body
      observeViewportHost(viewportHost)
      resizeGameViewport()
      input.reset()
      hud.setFloatingActive(true)
      options.onFloatingChange?.(true)
      screen.canvas.focus()
    },
    onLeave: (win) => {
      win.removeEventListener('resize', resizeGameViewport)
      detachFloatingWindowEvents?.()
      detachFloatingWindowEvents = null
      viewportHost = host
      observeViewportHost(host)
      resizeGameViewport()
      input.reset()
      hud.setFloatingActive(false)
      options.onFloatingChange?.(false)
      screen.canvas.focus()
    },
  })
  if (floatingWindow.supported) {
    hud.setFloatingToggle(() => floatingWindow.toggle())
  }

  const CHAT_CALL = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\s*\([\s\S]*\)$/

  function formatChatValue(value: unknown): string {
    if (value === undefined) return 'undefined'
    if (typeof value === 'string') return JSON.stringify(value)
    try {
      return JSON.stringify(value) ?? String(value)
    } catch {
      return String(value)
    }
  }

  async function runChatExpression(source: string): Promise<void> {
    try {
      const value = await (editorRunner ?? scriptRunner).runExpression(source, api)
      chat?.addSystem(`= ${formatChatValue(value)}`)
    } catch (error) {
      chat?.addSystem(`error: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  function handleChatSubmit(text: string): boolean {
    if (import.meta.env.DEV && text.startsWith('/')) {
      const body = text.slice(1).trim()
      let source: string | null = null
      if (/^run\b/i.test(body)) {
        const runBody = body.replace(/^run\b/i, '').trim()
        if (!runBody) {
          chat?.addSystem('Usage: /run <expression>')
          return true
        }
        source = runBody
      } else if (CHAT_CALL.test(body)) {
        source = body
      }
      if (source) {
        // Close first so game input resumes and dialogues or effects can play.
        chat?.close()
        void runChatExpression(source)
        return false
      }
    }
    if (text.startsWith('/')) {
      const command = text.slice(1).split(/\s+/, 1)[0]?.toLowerCase() ?? ''
      if (command === 'clear') {
        chat?.clear()
        chat?.addSystem(t('History cleared.', 'game.chat.history_cleared'))
        return true
      }
      if (command === 'help') {
        chat?.addSystem(
          t('Commands: /help, /who, /me <action>, /msg <player> <message>, /clear, /run <expression> or /function(args)', 'game.chat.commands'),
        )
        return true
      }
      presence.sendChat(text)
      return !['me', 'msg', 'tell', 'w'].includes(command)
    }
    presence.sendChat(text)
    return false
  }

  chat = new Chat(uiHost, {
    onSend: handleChatSubmit,
    onClose: (): void => {
      if (gameActive) input.setEnabled(true)
      input.reset()
      hud.setUiOpen(dialogue.open || inventory.open)
      screen.canvas.focus()
    },
  })

  function openChat(prefix = ''): void {
    if (paused || ideOpen || dialogue.open || inventory.open) return
    stopWalk()
    input.setEnabled(false)
    hud.setUiOpen(true)
    chat?.openWith(prefix)
  }

  const startAt = new URLSearchParams(window.location.search).get('at')
  if (startAt) {
    const [tileX, tileY] = startAt.split(',').map((value) => Number.parseInt(value, 10))
    if (
      Number.isFinite(tileX) &&
      Number.isFinite(tileY) &&
      map.isInside(tileX!, tileY!) &&
      !map.blocked(tileX!, tileY!)
    ) {
      player.teleport(tileX!, tileY!, map)
    }
  }

  let selectionVisible = false
  /** Yaw d'inspection (F7/F8) : le liseré suit la rotation du sol. */
  let cameraYaw = 0
  let ideWallsVisible = true
  let cameraShake: {
    elapsed: number
    duration: number
    amplitude: number
    frequency: number
    baseYaw: number
  } | null = null
  /** Le liseré change d'aspect quand le canvas a le focus clavier. */
  let selectionFocused = false
  /** Coins écran de la case sélectionnée (rotation du sol + zoom vertical). */
  let selectionPoints: Array<{ x: number; y: number }> = []
  let paintPreviewCells: Cell[] | null = null
  let paintPreviewErase = false
  let paintGhostItems: Array<{ x: number; y: number; tileId: string; variant: number }> | null = null

  function projectMapPoint(x: number, y: number): { x: number; y: number } {
    const width = screen.viewport.width
    const height = screen.viewport.height
    const zoom = camera.currentZoom
    const centerX = camera.x + camera.viewWidth / 2
    const centerY = camera.y + camera.viewHeight / 2
    const cos = Math.cos(cameraYaw)
    const sin = Math.sin(cameraYaw)
    const dx = x - centerX
    const dy = y - centerY
    return {
      x: width / 2 + (dx * cos - dy * sin) * zoom,
      y: height / 2 + GAME_ZOOM_Y * (dx * sin + dy * cos) * zoom,
    }
  }

  function polygon(points: Array<{ x: number; y: number }>): void {
    const ctx = screen.ctx
    if (!points.length) return
    ctx.beginPath()
    ctx.moveTo(points[0]!.x, points[0]!.y)
    for (let index = 1; index < points.length; index++) ctx.lineTo(points[index]!.x, points[index]!.y)
    ctx.closePath()
  }

  function updateNpcVisionDebug(): void {
    const ctx = npcVisionDebugCtx
    if (!ctx) return
    ctx.clearRect(0, 0, VIEW_W, VIEW_H)
    if (!DEBUG.PNJ_VISION) {
      npcVisionDebug.style.display = 'none'
      return
    }
    npcVisionDebug.style.display = 'block'
    ctx.fillStyle = '#ff2a2a'
    for (const visual of npcVisuals.values()) {
      if (visual.dead || visual.engage <= 0 || !visual.interact.trim()) continue
      const cell = npcCellOf(visual)
      const reach = Math.ceil(visual.engage)
      for (let oy = -reach; oy <= reach; oy += 1) {
        for (let ox = -reach; ox <= reach; ox += 1) {
          if (ox === 0 && oy === 0) continue
          const tx = cell.x + ox
          const ty = cell.y + oy
          if (!map.isInside(tx, ty)) continue
          if (!npcInVisionCone(visual, tx, ty)) continue
          if (!hasLineOfSight(cell, { x: tx, y: ty }, visual.floor)) continue
          const point = game3d.projectToScreen(
            (tx + 0.5) * TILE,
            map.gameH - (ty + 0.5) * TILE,
            visual.floor * FLOOR_HEIGHT + map.dzAt(tx, ty, visual.floor) + 1,
          )
          if (!point.visible) continue
          const sx = (point.x * 0.5 + 0.5) * VIEW_W
          const sy = (-point.y * 0.5 + 0.5) * VIEW_H
          ctx.beginPath()
          ctx.arc(sx, sy, 3, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
  }

  function renderOverlay(): void {
    const ctx = screen.ctx
    const { width, height } = screen.viewport
    ctx.clearRect(0, 0, width, height)

    if (paintPreviewCells?.length) {
      ctx.fillStyle = paintPreviewErase ? 'rgba(226,85,85,.28)' : 'rgba(110,231,168,.28)'
      for (const cell of paintPreviewCells) {
        const top = (map.height - 1 - cell.y) * TILE
        const p0 = projectMapPoint(cell.x * TILE, top)
        const p1 = projectMapPoint((cell.x + 1) * TILE, top)
        const p2 = projectMapPoint((cell.x + 1) * TILE, top + TILE)
        const p3 = projectMapPoint(cell.x * TILE, top + TILE)
        polygon([p0, p1, p2, p3])
        ctx.fill()
      }
    }

    if (paintGhostItems?.length) {
      ctx.globalAlpha = 0.65
      for (const item of paintGhostItems) {
        const tile = tiles.get(item.tileId)
        if (!tile) continue
        const variant = Math.min(Math.max(item.variant, 0), Math.max(0, tile.meta.variants - 1))
        const frame = frameAt(tile, 0, variant)
        if (!frame) continue
        const left = item.x * TILE + tile.anchor.x
        const top = (map.height - item.y) * TILE - frame.h + tile.anchor.y
        const point = projectMapPoint(left, top)
        drawTileFrame(ctx, tile, frame, point.x, point.y)
      }
      ctx.globalAlpha = 1
    }

    if (!selectionVisible || selectionPoints.length !== 4) return
    const color = selectionFocused ? '#f5d76e' : '#8fd3ff'
    const fill = selectionFocused ? 'rgba(245,215,110,.12)' : 'rgba(143,211,255,.10)'
    ctx.globalAlpha = 0.9 + 0.1 * Math.sin(performance.now() / 220)
    polygon(selectionPoints)
    ctx.fillStyle = fill
    ctx.fill()
    const corner = 0.28
    ctx.lineWidth = selectionFocused ? 3 : 2
    ctx.strokeStyle = color
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (let index = 0; index < 4; index++) {
      const point = selectionPoints[index]!
      const previous = selectionPoints[(index + 3) % 4]!
      const next = selectionPoints[(index + 1) % 4]!
      const a = {
        x: point.x + (previous.x - point.x) * corner,
        y: point.y + (previous.y - point.y) * corner,
      }
      const b = {
        x: point.x + (next.x - point.x) * corner,
        y: point.y + (next.y - point.y) * corner,
      }
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(point.x, point.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    ctx.lineCap = 'butt'
    ctx.lineJoin = 'miter'
    ctx.globalAlpha = 1
  }

  const drawSelection = (): void => renderOverlay()
  renderOverlay()

  type WalkState = {
    path: Cell[]
    /** Dernier micro-pas vers une case interactive, sans entrer dedans. */
    approach?: { x: number; y: number }
    interact: Cell | null
    lookAt: Cell | null
    /** Interact uniquement si la cible walkable est réellement atteinte. */
    interactOnTile?: boolean
    npcId?: string
    npcTargetKey?: string
    /** Résout les scripts qui attendent la fin de ce déplacement. */
    done?: () => void
    /** Temps d'attente accumulé quand la case suivante est occupée. */
    waitTime?: number
    /** Portes déjà actionnées pendant ce trajet, pour ne pas boucler. */
    doorAttempts?: Set<string>
  }
  let walk: WalkState | null = null
  let walkIndex = 0
  /** Activation de porte en cours avant de reprendre le trajet. */
  let doorActivation: { walk: WalkState } | null = null

  let stepAway: {
    targetX: number
    targetY: number
    done: () => void
  } | null = null
  let stepAwayAnchor: StepAwayAnchor | null = null

  function stopStepAway(): void {
    const done = stepAway?.done
    stepAway = null
    done?.()
  }

  function stopWalk(): void {
    const done = walk?.done
    walk = null
    walkIndex = 0
    doorActivation = null
    done?.()
    stopStepAway()
  }

  /** Écarte le joueur de `distance` pixels depuis le centre de sa case. */
  function stepAwayPlayer(distance = 16): Promise<void> {
    const length = Number(distance)
    if (!Number.isFinite(length) || length <= 0) return Promise.resolve()
    const facing = player.facing
    const cell = player.cell
    const centerX = (cell.x + 0.5) * TILE
    const centerY = map.standY(cell.x, cell.y, player.floor)
    const sameAnchor =
      stepAwayAnchor !== null &&
      stepAwayAnchor.mapId === map.data.id &&
      stepAwayAnchor.floor === player.floor &&
      stepAwayAnchor.facing === facing &&
      Math.abs(stepAwayAnchor.lastX - player.px) <= 0.01 &&
      Math.abs(stepAwayAnchor.lastY - player.py) <= 0.01
    const anchor: StepAwayAnchor =
      sameAnchor && stepAwayAnchor
        ? stepAwayAnchor
        : {
          mapId: map.data.id,
          floor: player.floor,
          facing,
          centerX,
          centerY,
          lastX: player.px,
          lastY: player.py,
        }
    stepAwayAnchor = anchor
    const [vx, vy] = FACING_VECTORS[facing]
    const targetX = anchor.centerX - vx * length
    const targetY = anchor.centerY - vy * length
    const remaining = (targetX - player.px) * -vx + (targetY - player.py) * -vy
    if (remaining <= 0) return Promise.resolve()
    stopWalk()
    return new Promise((resolve) => {
      stepAway = {
        targetX,
        targetY,
        done: resolve,
      }
    })
  }

  function advanceStepAway(dt: number): void {
    if (!stepAway) return
    const state = stepAway
    if (player.stepAwayToward(state.targetX, state.targetY, dt, map)) {
      stepAway = null
      if (stepAwayAnchor) {
        stepAwayAnchor.lastX = player.px
        stepAwayAnchor.lastY = player.py
      }
      state.done()
    }
  }

  /** Déplacement scripté du joueur vers une case, awaitable. */
  function walkPlayerTo(target: TileRef): Promise<void> {
    const goal = { x: Math.round(target.x), y: Math.round(target.y) }
    if (!map.isInside(goal.x, goal.y)) return Promise.resolve()
    const path = findPath(
      map,
      player.cell,
      goal,
      player.floor,
      playerPathBlocked,
      walkCostAt,
    )
    if (!path) return Promise.resolve()
    stopWalk()
    if (path.length === 0) {
      faceToward(goal)
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      walk = {
        path,
        interact: null,
        lookAt: goal,
        done: resolve,
      }
    })
  }

  const wait = (ms: number): Promise<void> =>
    new Promise((resolve) => window.setTimeout(resolve, ms))

  /** Fait tourner le personnage N → E → S → O et revient à sa direction initiale. */
  async function spinPlayer(turns: number, startFacing: Facing): Promise<void> {
    const directions: Facing[] = ['up', 'right', 'down', 'left']
    const startIndex = Math.max(0, directions.indexOf(startFacing))
    const steps = Math.max(0, Math.round(turns)) * directions.length
    for (let step = 1; step <= steps; step++) {
      player.facing = directions[(startIndex + step) % directions.length]!
      player.frame = (player.frame + 1) % 3
      await wait(120)
    }
    player.facing = startFacing
    player.frame = 1
  }

  function normalizeMapRef(ref: string | undefined): string | undefined {
    if (ref === undefined || ref === '') return undefined
    const value = String(ref)
    return /^\d+$/.test(value) ? `m${value}` : value
  }

  function teleportNpcVisual(
    visual: NpcVisual,
    x: number,
    y: number,
    options: { floor?: number; face?: string } = {},
  ): void {
    if (visual.path) visual.finishPath(new Error('PNJ téléporté'))
    if (visual.stepAway) visual.finishStepAway(new Error('PNJ téléporté'))
    const nextX = Math.round(x)
    const nextY = Math.round(y)
    if (!map.isInside(nextX, nextY)) return
    const nextFloor = options.floor === undefined ? visual.floor : Math.round(options.floor)
    visual.floor = nextFloor
    visual.x = (nextX + 0.5) * TILE
    visual.y = map.standY(nextX, nextY, nextFloor)
    visual.dz = map.dzAtPoint(visual.x, visual.y, nextFloor)
    const facing = npcFacing(options.face)
    if (facing) visual.facing = facing
    visual.lookFacing = visual.facing
    visual.frame = 1
    visual.walkTime = 0
    game3d.setRemotePlayer(
      visual.id,
      visual.x,
      visual.y,
      visual.floor,
      visual.dz,
      visual.facing,
      1,
    )
    map.syncOccupant(visual)
  }

  function mapEdgePoint(direction: string, x: number, y: number): Cell | null {
    const from = direction.toLowerCase()
    if (from === 'n' || from === 'north' || from === 'up') {
      return { x: Math.max(0, Math.min(map.width - 1, Math.round(x))), y: map.height - 1 }
    }
    if (from === 's' || from === 'south' || from === 'down') {
      return { x: Math.max(0, Math.min(map.width - 1, Math.round(x))), y: 0 }
    }
    if (from === 'w' || from === 'west' || from === 'left') {
      return { x: 0, y: Math.max(0, Math.min(map.height - 1, Math.round(y))) }
    }
    if (from === 'e' || from === 'east' || from === 'right') {
      return { x: map.width - 1, y: Math.max(0, Math.min(map.height - 1, Math.round(y))) }
    }
    return null
  }

  function npcGetProperty(visual: NpcVisual, name: string): ScriptValue | undefined {
    const cell = npcCellOf(visual)
    if (name === 'id') return visual.runtimeKey
    if (name === 'type') return visual.npc.id
    if (name === 'name') return visual.displayName
    if (name === 'x') return cell.x
    if (name === 'y') return cell.y
    if (name === 'floor') return visual.floor
    if (name === 'face' || name === 'facing') return facingLetter(visual.facing)
    if (name === 'tilt') return visual.tilt
    if (name === 'opacity') return visual.opacity
    if (name === 'paused') return visual.movementPause > 0
    if (name === 'vars') return { ...visual.vars }
    return visual.vars[name]
  }

  async function npcSetProperty(visual: NpcVisual, name: string, value: ScriptValue): Promise<void> {
    const cell = npcCellOf(visual)
    if (name === 'name') {
      const nextName = String(value).trim().slice(0, 40)
      const displayName = nextName || visual.npc.name
      await saveNpcVars(visual, { ...visual.vars, name: displayName })
      visual.displayName = displayName
      nameplates?.setName(visual.id, visual.displayName)
      return
    }
    if (name === 'x') {
      teleportNpcVisual(visual, Number(value), cell.y, { floor: visual.floor })
      return
    }
    if (name === 'y') {
      teleportNpcVisual(visual, cell.x, Number(value), { floor: visual.floor })
      return
    }
    if (name === 'floor') {
      teleportNpcVisual(visual, cell.x, cell.y, { floor: Number(value) })
      return
    }
    if (name === 'face' || name === 'facing') {
      const facing = npcFacing(value as string | number)
      if (facing) visual.setFacing(facing)
      return
    }
    if (name === 'tilt') {
      visual.tilt = Number(value)
      game3d.setRemotePlayerTilt(visual.id, visual.tilt)
      return
    }
    if (name === 'opacity') {
      visual.opacity = Number.isFinite(Number(value))
        ? Math.max(0, Math.min(1, Number(value)))
        : 1
      game3d.setRemotePlayerOpacity(visual.id, visual.opacity)
      return
    }
    if (name === 'paused') {
      if (Boolean(value)) visual.pause('npc.paused = true')
      else visual.resume('npc.paused = false')
      return
    }
    if (name === 'vars' && value && typeof value === 'object' && !Array.isArray(value)) {
      await saveNpcVars(visual, { ...(value as VarRecord) })
    } else {
      await saveNpcVars(visual, { ...visual.vars, [name]: value as VarValue })
    }
  }

  function actorHandle(visual: NpcVisual): ScriptActor {
    const cell = npcCellOf(visual)
    return {
      id: visual.id,
      name: visual.displayName,
      x: cell.x,
      y: cell.y,
      floor: visual.floor,
      map: map.data.id,
      walkTo: async (x: number, y: number, options = {}) => {
        // Depuis un script externe, on ne dépend pas du run du script du PNJ.
        visual.clearPause()
        // `from` fait entrer le PNJ depuis un bord avant de rejoindre la cible.
        if (options.from) {
          const edge = mapEdgePoint(options.from, x, y)
          if (edge) teleportNpcVisual(visual, edge.x, edge.y, { face: options.from })
        }
        await walkNpcTo(visual, x, y, npcLoadGeneration, options, visual.movementRun)
      },
      teleport: (x: number, y: number, options = {}) => {
        teleportNpcVisual(visual, x, y, options)
      },
      face: (direction: string) => {
        const facing = npcFacing(direction)
        if (facing) {
          visual.lookFacing = facing
          visual.setFacing(facing)
        }
      },
      tilt: (degrees: number) => {
        visual.tilt = Number.isFinite(degrees) ? degrees : 0
        game3d.setRemotePlayerTilt(visual.id, visual.tilt)
      },
      remove: () => {
        if (visual.path) visual.finishPath(new Error('PNJ retiré'))
        if (visual.stepAway) visual.finishStepAway(new Error('PNJ retiré'))
        visual.movementRun += 1
        visual.interactionRun += 1
        npcVisuals.delete(visual.id)
        map.removeOccupant(visual)
        game3d.removeRemotePlayer(visual.id)
        nameplates?.remove(visual.id)
      },
    }
  }

  function actorByName(name: string): ScriptActor | ScriptActor[] | undefined {
    const query = name.trim().toLowerCase()
    if (!query) return undefined
    const matches = [...npcVisuals.values()].filter(
      (visual) => npcMatchesQuery(visual, query),
    )
    if (!matches.length) return undefined
    const actors = matches.map(actorHandle)
    return actors.length === 1 ? actors[0] : actors
  }

  function assetRef(id: string | null): ScriptAsset | null {
    if (!id) return null
    const asset = map.getGameAsset(id)
    const tile = tiles.get(id)
    const meta = tile?.meta
    return {
      __codefunAsset: true,
      id,
      name: asset?.name ?? meta?.name ?? id,
      kind: asset?.kind ?? meta?.kind ?? 'decor',
      tags: Object.freeze([...(asset?.tags ?? meta?.tags ?? [])]) as unknown as string[],
      solid: asset?.solid ?? tile?.solid ?? false,
      w: asset?.w ?? meta?.w,
      h: asset?.h ?? meta?.h,
      anim: asset?.anim ?? meta?.anim,
      variants: asset?.variants ?? meta?.variants,
    }
  }

  function createNpcDialog(visual: NpcVisual, title: string | null, options?: ScriptDialogOptions): DynamicDialog {
    const dialog = api.createDialog(title, options)
    void loadCharacterPortrait(visual.npc.appearance, map.data.game)
      .then((portrait) => dialog.setPortrait(portrait, visual.displayName))
      .catch(() => { })
    return dialog
  }

  const api = {
    beforeStep: async (statement?: ScriptStatement, runtime?: ScriptRuntime): Promise<void> => {
      await waitWhileIdeOpen()
      await breakpointBeforeStep(statement, runtime)
    },
    gameConsts: scriptGameConsts,
    message: (text: string): Promise<void> => dialogue.show(text),
    log: (text: string): void => {
      console.log(`[script] ${text}`)
      options.onScriptLog?.({ level: 'info', message: text })
    },
    say: (text: string, options?: ScriptBubbleOptions): void => sayAsPlayer(text, options),
    think: (text: string, options?: ScriptBubbleOptions): void => thinkAsPlayer(text, options),
    notice: (text: string, options?: ScriptBubbleOptions): void => noticeAsPlayer(text, options),
    tileSay: (tile: TileRef, text: string, options?: ScriptBubbleOptions): void =>
      tileMessage(tile, text, 'speech', options),
    tileThink: (tile: TileRef, text: string, options?: ScriptBubbleOptions): void =>
      tileMessage(tile, text, 'thought', options),
    tileNotice: (tile: TileRef, text: string, options?: ScriptBubbleOptions): void =>
      tileMessage(tile, text, 'notice', options),
    playerMessage: (text: string): Promise<void> => messageAsPlayer(text),
    playerSay: (text: string, options?: ScriptBubbleOptions): void => sayAsPlayer(text, options),
    playerThink: (text: string, options?: ScriptBubbleOptions): void => thinkAsPlayer(text, options),
    playerInput: (text: string): Promise<string | null> => inputAsPlayer(text),
    createHud: (options?: ScriptOptions): ScriptHud => {
      const hud = new ScriptHud(
        uiHost,
        (options ?? {}) as ScriptHudOptions,
        assets.icons,
        (event) => { void sendPlayerEvent(event) },
        () => scriptHuds.delete(hud),
        uiTheme,
        () => queueMicrotask(applyFocusArea),
      )
      scriptHuds.add(hud)
      return hud
    },
    getVarFlow: (scope: 'player' | 'game' | 'map', name: string): ScriptVarFlow | undefined => {
      const record = scope === 'player' ? playerVars : scope === 'game' ? gameVars : mapVars
      if (!Object.prototype.hasOwnProperty.call(record, name)) return undefined
      return {
        __codefunFlow: true,
        __codefunVarScope: scope,
        __codefunVarName: name,
        read: () => record[name],
      }
    },
    watch: (deps: ScriptFlow[], callback: () => void | Promise<void>): ScriptHandle =>
      createRuntimeWatch(deps, callback),
    createDialog: (title: string | null, options?: ScriptDialogOptions): DynamicDialog => {
      activeScriptDialog?.close()
      const dialog = new DynamicDialog(uiHost, title, (open) => {
        if (open) {
          stopWalk()
          hud.setUiOpen(true)
          applyFocusArea()
        } else {
          applyFocusArea()
          hud.setUiOpen(dialogue.open || inventory.open || menu.open)
        }
      }, options, (event) => {
        sendPlayerEvent(event)
      }, uiTheme, () => ideOpen)
      activeScriptDialog = dialog
      return dialog
    },
    give: async (
      id: string,
      qtyOrOptions: number | { qty?: number; message?: string; showName?: boolean } = 1,
    ): Promise<void> => {
      const options = typeof qtyOrOptions === 'number' ? { qty: qtyOrOptions } : qtyOrOptions
      addItem(state, id, options.qty ?? 1)
      inventory.refresh()
      persistUserGame()
      const def = ITEMS[id]
      if (!def) return
      if (options.showName === false) {
        await dialogue.show(options.message ?? def.desc)
        return
      }
      const icon = assets.icons[parseIconRef(def.icon ?? id).id]
      if (!icon) return
      await dialogue.showItem(def.name, options.message ?? def.desc, icon)
    },
    teleport: async (target: TileRef, teleportOptions: TeleportOptions = {}): Promise<void> => {
      if (teleportOptions.sound !== null) audio.play(teleportOptions.sound ?? 'teleport')
      stopWalk()
      const tileX = Number(target.x)
      const tileY = Number(target.y)
      const floor = target.floor
      const mapId = normalizeMapRef(target.map)
      if (!Number.isFinite(tileX) || !Number.isFinite(tileY)) {
        console.warn('[script] téléport invalide', { target })
        return
      }
      const initialFacing = player.facing
      const fadeDuration = 0.25
      const fadeOut = screenEffects.fadeOut(fadeDuration)
      await spinPlayer(2, initialFacing)
      await fadeOut
      if (mapId && mapId !== map.data.id) {
        const switched = await switchMap(mapId, tileX, tileY, floor)
        if (!switched) {
          await screenEffects.fadeIn(fadeDuration)
          return
        }
        player.facing = initialFacing
      } else {
        const targetFloor =
          floor === undefined || !Number.isFinite(floor) ? player.floor : Math.round(floor)
        player.teleport(tileX, tileY, map, targetFloor)
        updateActiveZ()
        lastTouchCell = `${player.cell.x},${player.cell.y}`
      }
      cameraFollowPlayer = true
      camera.centerOn(player.px, player.py - 16, false)
      syncCamera()
      const fadeIn = screenEffects.fadeIn(fadeDuration)
      await spinPlayer(1, initialFacing)
      await fadeIn
    },
    stepAway: (distance?: number): Promise<void> => stepAwayPlayer(distance ?? 16),
    play: (id: string, options?: number | Record<string, unknown>): void =>
      playAsset(id, options),
    playAtTile: (tile: TileRef, id: string, options?: Record<string, unknown>): void => {
      playAssetAt(tile, id, options)
    },
    playerPlay: (id: string, options?: Record<string, unknown>): void =>
      playAssetFollowing(id, options, () => ({
        x: player.px / TILE - 0.5,
        y: map.height - 0.5 - player.py / TILE,
        floor: player.floor,
        map: map.data.id,
      })),
    stop: (id?: string, options?: Record<string, unknown>): void =>
      stopAsset(id, options),
    getVolume: (kind: 'music' | 'sound'): number =>
      kind === 'music' ? audio.getVolumes().musicVolume : audio.getVolumes().soundVolume,
    setVolume: (kind: 'music' | 'sound', value: number): void => {
      updateAudioVolumes(kind === 'music' ? { musicVolume: value } : { soundVolume: value })
    },
    setAssetVolume: (id: string, value: number, options?: Record<string, unknown>): boolean =>
      audio.setAssetVolume(
        id,
        value,
        typeof options?.duration === 'number' ? options.duration : 0,
      ),
    setTitle: (text: string): void => hud.setTitle(text),
    currentFloor: (): number => player.floor,
    setDecorVariant: async (x: number, y: number, floor: number, variant: number): Promise<void> => {
      const mapId = map.data.id
      const key = `${x},${y},${floor}`
      await commitTileOverride(
        mapId,
        key,
        setTileOverrideValue(currentTileOverride(mapId, key), 'variant', variant),
      )
    },
    setDecor: async (x: number, y: number, floor: number, decor: string): Promise<void> => {
      const mapId = map.data.id
      const key = `${x},${y},${floor}`
      await commitTileOverride(
        mapId,
        key,
        setTileOverrideValue(currentTileOverride(mapId, key), 'decor', decor),
      )
    },
    getTileProperty: (tile: TileRef, property: string): ScriptValue | ScriptAsset | undefined => {
      switch (property) {
        case 'x':
          return tile.x
        case 'y':
          return tile.y
        case 'floor':
          return tile.floor
        case 'variant':
          return map.decorVariantAt(tile.x, tile.y, tile.floor)
        case 'decor':
          return assetRef(map.decorAt(tile.x, tile.y, tile.floor))
        case 'decorTint':
          return map.decorTintAt(tile.x, tile.y, tile.floor)
        case 'decorFlip':
          return map.decorFlipAt(tile.x, tile.y, tile.floor)
        case 'decorOffset':
          return map.decorOffsetAt(tile.x, tile.y, tile.floor) as unknown as ScriptValue
        case 'ground':
          return map.groundAt(tile.x, tile.y, tile.floor) ?? ''
        case 'surface':
          return map.surfaceAt(tile.x, tile.y, tile.floor) ?? ''
        default:
          throw new Error(`Propriété tile inconnue en lecture : ${property}`)
      }
    },
    setTileProperty: async (
      tile: TileRef,
      property: string,
      value: ScriptValue | ScriptAsset,
    ): Promise<void> => {
      const mapId = tile.map ?? map.data.id
      const key = `${tile.x},${tile.y},${tile.floor}`
      const current = currentTileOverride(mapId, key)
      if (property === 'variant') {
        if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
          throw new Error('tile.variant doit être un entier positif ou nul.')
        }
        await commitTileOverride(mapId, key, setTileOverrideValue(current, 'variant', value))
        return
      }
      if (property === 'decor') {
        let decor: string | null = null
        if (value === null) {
          decor = null
        } else if (typeof value === 'string') {
          decor = value || null
        } else if (value && typeof value === 'object' && '__codefunAsset' in value) {
          decor = (value as ScriptAsset).id
        } else {
          throw new Error('tile.decor doit être un asset de décor ou null.')
        }
        await commitTileOverride(mapId, key, setTileOverrideValue(current, 'decor', decor))
        return
      }
      if (property === 'decorTint') {
        const tint =
          value === null || value === ''
            ? null
            : typeof value === 'string'
              ? value.trim() || null
              : null
        if (value !== null && value !== '' && typeof value !== 'string') {
          throw new Error('tile.decorTint attend une couleur CSS ou null.')
        }
        await commitTileOverride(mapId, key, setTileOverrideValue(current, 'decorTint', tint))
        return
      }
      if (property === 'decorFlip') {
        const flip =
          value === 'x' || value === 'y' || value === 'xy' ? value : null
        if (value !== null && value !== '' && value !== false && flip === null) {
          throw new Error('tile.decorFlip attend "x", "y", "xy" ou null.')
        }
        await commitTileOverride(mapId, key, setTileOverrideValue(current, 'decorFlip', flip))
        return
      }
      if (property === 'decorOffset') {
        let offset: TileOffset | null = null
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
          const raw = value as Record<string, unknown>
          offset = {}
          for (const axis of ['x', 'y', 'z'] as const) {
            const coordinate = raw[axis]
            if (coordinate === undefined || coordinate === null) continue
            if (typeof coordinate !== 'number' || !Number.isFinite(coordinate)) {
              throw new Error('tile.decorOffset attend des nombres finis.')
            }
            offset[axis] = coordinate
          }
        } else if (value !== null) {
          throw new Error('tile.decorOffset attend { x, y, z } ou null.')
        }
        await commitTileOverride(mapId, key, setTileOverrideValue(current, 'decorOffset', offset))
        return
      }
      throw new Error(`Propriété tile inconnue : ${property}`)
    },
    getTileData: (tile: TileRef, key: string): ScriptValue | null =>
      (map.getInstanceData(tile.x, tile.y, tile.floor, key) as ScriptValue | undefined) ?? null,
    setTileData: async (tile: TileRef, key: string, value: ScriptValue): Promise<void> => {
      const mapId = tile.map ?? map.data.id
      const tileKey = `${tile.x},${tile.y},${tile.floor}`
      const next = setTileOverrideData(currentTileOverride(mapId, tileKey), key, value)
      await commitTileOverride(mapId, tileKey, next)
    },
    revertTile: async (tile: TileRef): Promise<void> => {
      const mapId = tile.map ?? map.data.id
      const tileKey = `${tile.x},${tile.y},${tile.floor}`
      await commitTileOverride(mapId, tileKey, null)
    },
    mapTiles: (): TileRef[] => map.allTileRefs(),
    now: (): number => Date.now() / 1000,
    wait: (seconds: number): Promise<void> =>
      new Promise((resolve) => {
        let remaining = Math.max(0, seconds)
        let last = performance.now()
        const check = (): void => {
          const now = performance.now()
          if (!ideOpen) remaining -= (now - last) / 1000
          last = now
          if (remaining <= 0) resolve()
          else window.setTimeout(check, 50)
        }
        check()
      }),
    has: (id: string, qty = 1): boolean =>
      state.items.some((item) => item.id === id && item.qty >= qty),
    take: (id: string, qty = 1): void => {
      removeItem(state, id, qty)
      inventory.refresh()
      persistUserGame()
    },
    playerVariables: () => playerVars as unknown as Record<string, ScriptValue>,
    playerObject: () => scriptPlayer,
    cameraObject: () => ({
      __codefunHandle: true as const,
      scrollTo: (x: unknown, y: unknown, options?: unknown): void => {
        scrollCameraToTile(
          Number.isFinite(Number(x)) ? Number(x) : 0,
          Number.isFinite(Number(y)) ? Number(y) : 0,
          typeof options === 'object' && options !== null && typeof (options as { duration?: unknown }).duration === 'number'
            ? (options as { duration: number }).duration
            : 0,
        )
      },
      scrollBy: (dx: unknown, dy: unknown, options?: unknown): void => {
        scrollCameraByTiles(
          Number.isFinite(Number(dx)) ? Number(dx) : 0,
          Number.isFinite(Number(dy)) ? Number(dy) : 0,
          typeof options === 'object' && options !== null && typeof (options as { duration?: unknown }).duration === 'number'
            ? (options as { duration: number }).duration
            : 0,
        )
      },
      followPlayer: (): void => {
        cameraFollowPlayer = true
        camera.follow(player.px, player.py)
        syncCamera()
      },
    }),
    playerPortrait: (): Promise<string> => loadCharacterPortrait(localAppearance, map.data.game),
    playerWalkTo: (target: TileRef): Promise<void> => walkPlayerTo(target),
    bagGet: (id: string): number => state.items.find((item) => item.id === id)?.qty ?? 0,
    itemsWithTag: (tag: string): string[] =>
      Object.values(ITEMS)
        .filter((item) => item.tags?.includes(tag))
        .map((item) => item.id),
    item: (id: string): ScriptItem | null => {
      const item = ITEMS[id]
      if (!item) return null
      return {
        __codefunItem: true,
        id: item.id,
        name: item.name,
        desc: item.desc,
        category: item.category,
        icon: item.icon,
        iconUrl: assets.icons[parseIconRef(item.icon ?? item.id).id],
        price: item.price,
        sellPrice: item.sellPrice,
        tags: Object.freeze([...(item.tags ?? [])]) as unknown as string[],
        custom: { ...(item.custom ?? {}) },
      }
    },
    setPlayerPaused: (paused: boolean): void => {
      player.paused = paused
    },
    tiltPlayer: (degrees: number): void => {
      player.tilt = degrees
    },
    saveSlot: saveNamedSlot,
    loadSlot: loadNamedSlot,
    deleteSave: deleteNamedSlot,
    playerPosition: (): TileRef => ({
      x: player.cell.x,
      y: player.cell.y,
      floor: player.floor,
      map: map.data.id,
    }),
    getActor: actorByName,
    spawnNpc: async (x: number, y: number, floor = player.floor): Promise<boolean> => {
      const tileX = Math.floor(x)
      const tileY = Math.floor(y)
      const tileFloor = Math.round(floor)
      if (!map.isInside(tileX, tileY)) return false
      if (!map.npcAt(tileX, tileY, tileFloor)) return false
      const existing = [...npcVisuals.values()].find(
        (visual) =>
          visual.home.x === tileX &&
          visual.home.y === tileY &&
          visual.home.floor === tileFloor,
      )
      if (existing) {
        if (!existing.dead) return false
        await existing.resetToHome()
        return true
      }
      await loadMapNpcs()
      return [...npcVisuals.values()].some(
        (visual) =>
          visual.home.x === tileX &&
          visual.home.y === tileY &&
          visual.home.floor === tileFloor,
      )
    },
    despawnNpc: (characterId: string): number => {
      const query = characterId.trim().toLowerCase()
      let removed = 0
      for (const visual of [...npcVisuals.values()]) {
        if (
          visual.npc.id.toLowerCase() !== query &&
          visual.npc.name.toLowerCase() !== query &&
          visual.displayName.toLowerCase() !== query
        ) {
          continue
        }
        actorHandle(visual).remove()
        removed += 1
      }
      return removed
    },
    setNpcPaused: (
      nameOrId: string,
      paused: boolean,
      options?: NpcMovementPauseOptions,
    ): boolean => {
      const query = nameOrId.trim().toLowerCase()
      let matched = false
      for (const visual of npcVisuals.values()) {
        if (
          visual.runtimeKey.toLowerCase() !== query &&
          visual.id.toLowerCase() !== query &&
          visual.npc.id.toLowerCase() !== query &&
          visual.npc.name.toLowerCase() !== query &&
          visual.displayName.toLowerCase() !== query
        ) {
          continue
        }
        matched = true
        if (paused) visual.pause('setNpcPaused(true)', options)
        else visual.resume('setNpcPaused(false)')
      }
      return matched
    },
    playerStepAway: (distance = 16): Promise<void> => stepAwayPlayer(distance),
    facePlayerToward: (nameOrId: string): boolean => {
      const query = nameOrId.trim().toLowerCase()
      const visual = [...npcVisuals.values()].find((item) => npcMatchesQuery(item, query))
      if (!visual) return false
      faceToward(npcCellOf(visual))
      return true
    },
    resetNpcHome: async (nameOrId: string): Promise<boolean> => {
      const query = nameOrId.trim().toLowerCase()
      const targets = [...npcVisuals.values()].filter((visual) => npcMatchesQuery(visual, query))
      for (const visual of targets) await visual.resetToHome()
      return targets.length > 0
    },
    tiltNpc: (nameOrId: string, degrees: number): boolean => {
      const query = nameOrId.trim().toLowerCase()
      const targets = [...npcVisuals.values()].filter((visual) => npcMatchesQuery(visual, query))
      for (const visual of targets) {
        visual.tilt = Number.isFinite(degrees) ? degrees : 0
        game3d.setRemotePlayerTilt(visual.id, visual.tilt)
      }
      return targets.length > 0
    },
    setNpcDead: async (nameOrId: string, dead: boolean): Promise<boolean> => {
      const query = nameOrId.trim().toLowerCase()
      const targets = [...npcVisuals.values()].filter((visual) => npcMatchesQuery(visual, query))
      for (const visual of targets) {
        await saveNpcVars(visual, { ...visual.vars, dead })
        if (dead) {
          visual.cancelMovementScript()
          visual.movementPause = Math.max(visual.movementPause, 1)
        } else {
          visual.clearPause()
        }
        visual.dead = dead
        visual.tilt = dead ? -90 : 0
        game3d.setRemotePlayerDead(visual.id, dead)
        if (!dead && visual.movement.trim() && !visual.movementRunning) {
          void runNpcMovement(visual, npcLoadGeneration)
        }
        game3d.setRemotePlayerTilt(visual.id, visual.tilt)
      }
      return targets.length > 0
    },
    getNpcVars: (nameOrId: string): ScriptOptions | null => {
      const visual = findNpcVisual(nameOrId)
      if (!visual) return null
      return { ...visual.vars } as ScriptOptions
    },
    getNpcName: (nameOrId: string): string | null =>
      findNpcVisual(nameOrId)?.displayName ?? null,
    npcPortrait: async (nameOrId?: string): Promise<string> => {
      const target = nameOrId ? findNpcVisual(nameOrId) : undefined
      return target ? loadCharacterPortrait(target.npc.appearance, map.data.game) : ''
    },
    setNpcVar: async (nameOrId: string, property: string, value: ScriptValue): Promise<boolean> => {
      const visual = findNpcVisual(nameOrId)
      if (!visual || !property.trim()) return false
      const nextValue = typeof value === 'number'
        ? property === 'hp'
          ? Math.max(0, Math.min(gameConsts.lifeMax, Math.round(value)))
          : property === 'attack' || property === 'magicAttack' || property === 'defense'
            ? clampEntityStat(value)
            : value
        : value
      await saveNpcVars(visual, { ...visual.vars, [property]: nextValue as VarValue })
      return true
    },
    faceNpcTowardPlayer: (nameOrId: string): boolean => {
      const query = nameOrId.trim().toLowerCase()
      const targets = [...npcVisuals.values()].filter((visual) => npcMatchesQuery(visual, query))
      for (const visual of targets) faceNpcToward(visual, player.cell)
      return targets.length > 0
    },
    approachNpcToPlayer: async (nameOrId: string): Promise<boolean> => {
      const query = nameOrId.trim().toLowerCase()
      const visual = [...npcVisuals.values()].find((item) => npcMatchesQuery(item, query))
      if (!visual) return false
      if (visual.movementPause > 0) return moveNpcAdjacentToPlayerForCombat(visual)
      return moveNpcAdjacentToPlayer(visual)
    },
    stepNpcAway: async (nameOrId: string, distance = 16): Promise<boolean> => {
      const query = nameOrId.trim().toLowerCase()
      const targets = [...npcVisuals.values()].filter((visual) => npcMatchesQuery(visual, query))
      for (const visual of targets) {
        visual.cancelMovementScript()
        faceNpcToward(visual, player.cell)
        visual.clearPause()
        try {
          await stepAwayNpc(visual, distance, npcLoadGeneration)
        } catch {
          // Un déplacement en cours annule simplement le retrait.
        }
      }
      return targets.length > 0
    },
    screenPosition: () => {
      const bottomRow = Math.floor(
        (camera.y + camera.viewHeight - 1) / TILE,
      )
      return {
        x: Math.floor(camera.x / TILE),
        y: map.height - 1 - bottomRow,
        width: camera.viewWidth / TILE,
        height: camera.viewHeight / TILE,
      }
    },
    translate: (text: string, key?: string): string => translateText(text, key),
    getNamedTile: (name: string): TileRef | undefined => {
      const tile = map.namedTile(name)
      return tile
        ? { x: tile.x, y: tile.y, floor: tile.floor, map: map.data.id }
        : undefined
    },
    moduleId: gameId,
    getVar: (name: string, scope?: 'game' | 'player' | 'map'): ScriptValue | TileRef | undefined =>
      getVarForWorld(gameId, name, scope),
    setVar: async (
      name: string,
      value: ScriptValue | TileRef,
      scope?: 'game' | 'player' | 'map',
    ): Promise<void> => {
      if ((scope === undefined || scope === 'map') && map.namedTile(name)) {
        throw new Error(`Constante non modifiable : ${name}.`)
      }
      if (scope === 'player' && (name === 'x' || name === 'y' || name === 'floor')) {
        ; (scriptPlayer as unknown as Record<string, unknown>)[name] = Number(value)
        return
      }
      if (scope === 'player' && name === 'map') {
        throw new Error('player.map est en lecture seule. Utilise teleport().')
      }
      if (scope === 'player' && (name === 'face' || name === 'facing')) {
        scriptPlayer.face = String(value)
        return
      }
      if (scope === 'player' && name === 'tilt') {
        scriptPlayer.tilt = Number(value)
        return
      }
      if (scope === 'player' && name === 'paused') {
        scriptPlayer.paused = Boolean(value)
        return
      }
      await setVarForWorld(gameId, name, value, scope)
    },
    forWorld: (worldId: string): ScriptRuntime => runtimeForWorld(worldId),
    functionsForWorld: (worldId: string): Map<string, import('./scriptLanguage').ScriptFunction> =>
      scriptRunner.getVisibleFunctionsForWorld(worldId),
    resolveLibraryAlias: (alias: string): string | undefined => libraryAliasTarget(gameId, alias),
    getLibraryVar: (alias: string, name: string): ScriptValue | TileRef | undefined =>
      getLibraryVarForWorld(gameId, alias, name),
    setLibraryVar: (alias: string, name: string, value: ScriptValue | TileRef): Promise<void> =>
      setLibraryVarForWorld(gameId, alias, name, value),
    getLibraryVarFlow: (alias: string, name: string): ScriptVarFlow | undefined =>
      getLibraryVarFlowForWorld(gameId, alias, name),
    getLibraryFunction: (alias: string, name: string) =>
      getLibraryFunctionForWorld(gameId, alias, name),
    getGameFunction: (name: string) =>
      scriptRunner.getVisibleFunctionsForWorld(gameId).get(name),
    setLibraryFunction: (
      alias: string,
      name: string,
      fn: import('./scriptLanguage').ScriptFunction,
    ) => setLibraryFunctionForWorld(gameId, alias, name, fn),
    ask: (text: string, choices?: string[]): Promise<boolean | number | null> =>
      dialogue.ask(text, choices),
    prompt: (text: string): Promise<string | null> => dialogue.prompt(text),
    complete: (n: number): void => {
      const index = Math.round(n) - 1
      if (!Number.isInteger(index) || index < 0) {
        throw new Error('complete attend un numéro de niveau positif.')
      }
      const current = Array.isArray(playerVars.niveauxTermines) ? playerVars.niveauxTermines : []
      const next = [...current]
      next[index] = true
      playerVars.niveauxTermines = next
      persistUserGame()
    },
    estTermine: (n: number): boolean => {
      const index = Math.round(n) - 1
      if (!Number.isInteger(index) || index < 0) return false
      const current = Array.isArray(playerVars.niveauxTermines) ? playerVars.niveauxTermines : []
      return current[index] === true
    },
    send: (type: string): void => {
      sendPlayerEvent(type)
    },
    readEvent: (...types: string[]) => readPlayerEvent(types),
    openIde: () => openGameIde(),
    quit: () => leaveGameToStart(),
    isVariant: (x: number, y: number, variant: number, floor?: number): boolean =>
      map.decorVariantAt(x, y, floor ?? player.floor) === variant,
  }

  /** Champs du runtime script communs aux scripts de déplacement et de dialogue d'un PNJ. */
  function npcScriptRuntime(visual: NpcVisual) {
    return {
      ...api,
      beforeStep: async (statement?: ScriptStatement, runtime?: ScriptRuntime): Promise<void> => {
        await waitWhileIdeOpen()
        await breakpointBeforeStep(statement, runtime)
      },
      message: (text: string) => messageAsNpc(visual, text),
      say: (text: string, options?: ScriptBubbleOptions) => sayAsNpc(visual, text, options),
      think: (text: string, options?: ScriptBubbleOptions) => thinkAsNpc(visual, text, options),
      notice: api.notice,
      tileSay: api.tileSay,
      tileThink: api.tileThink,
      tileNotice: api.tileNotice,
      playerMessage: api.playerMessage,
      playerSay: api.playerSay,
      playerThink: api.playerThink,
      playerInput: api.playerInput,
      createDialog: (title: string | null, options?: ScriptDialogOptions) =>
        createNpcDialog(visual, title, options),
      createHud: api.createHud,
      getVarFlow: api.getVarFlow,
      watch: api.watch,
      give: api.give,
      teleport: api.teleport,
      play: api.play,
      npcPlay: (id: string, options?: ScriptOptions) => playAssetFollowing(id, options, () => {
        if (npcVisuals.get(visual.id) !== visual) return null
        return {
          x: visual.x / TILE - 0.5,
          y: map.height - 0.5 - visual.y / TILE,
          floor: visual.floor,
          map: map.data.id,
        }
      }),
      stop: api.stop,
      getVolume: api.getVolume,
      setVolume: api.setVolume,
      setAssetVolume: api.setAssetVolume,
      getTileProperty: api.getTileProperty,
      setTileProperty: api.setTileProperty,
      getTileData: api.getTileData,
      setTileData: api.setTileData,
      revertTile: api.revertTile,
      mapTiles: api.mapTiles,
      currentFloor: api.currentFloor,
      now: api.now,
      has: api.has,
      take: api.take,
      playerPosition: api.playerPosition,
      gameConsts: scriptGameConsts,
      playerObject: api.playerObject,
      playerPortrait: api.playerPortrait,
      spawnNpc: api.spawnNpc,
      despawnNpc: api.despawnNpc,
      setNpcPaused: api.setNpcPaused,
      stepNpcAway: api.stepNpcAway,
      facePlayerToward: api.facePlayerToward,
      faceNpcTowardPlayer: api.faceNpcTowardPlayer,
      approachNpcToPlayer: api.approachNpcToPlayer,
      resetNpcHome: api.resetNpcHome,
      tiltNpc: api.tiltNpc,
      setNpcDead: api.setNpcDead,
      getNpcVars: api.getNpcVars,
      getNpcName: api.getNpcName,
      setNpcVar: api.setNpcVar,
      playerStepAway: api.playerStepAway,
      playerWalkTo: api.playerWalkTo,
      bagGet: api.bagGet,
      itemsWithTag: api.itemsWithTag,
      item: api.item,
      setPlayerPaused: api.setPlayerPaused,
      tiltPlayer: api.tiltPlayer,
      npcTilt: (degrees: number) => {
        visual.tilt = Number(degrees)
        game3d.setRemotePlayerTilt(visual.id, visual.tilt)
      },
      npcGetProperty: (name: string) => npcGetProperty(visual, name),
      npcSetProperty: (name: string, value: ScriptValue) => npcSetProperty(visual, name, value),
      saveSlot: api.saveSlot,
      loadSlot: api.loadSlot,
      deleteSave: api.deleteSave,
      screenPosition: api.screenPosition,
      getVar: api.getVar,
      getNamedTile: api.getNamedTile,
      origin: npcOriginTile(visual),
      setVar: api.setVar,
      ask: api.ask,
      prompt: api.prompt,
      complete: api.complete,
      estTermine: api.estTermine,
      isVariant: api.isVariant,
      npcReboot: () => visual.reboot(),
      npcRemove: () => actorHandle(visual).remove(),
    }
  }

  let currentEventResolvers: Array<() => void> | null = null

  function clearPlayerEvents(): void {
    for (const event of playerEvents) event.resolve?.()
    playerEvents.length = 0
  }

  function npcApproachCell(visual: NpcVisual): Cell | null {
    const current = npcCellOf(visual)
    if (Math.abs(current.x - player.cell.x) + Math.abs(current.y - player.cell.y) <= 1) {
      return current
    }
    const blocked = (x: number, y: number): boolean =>
      actorOccupiesCell(x, y, visual.floor, visual.id)
    let path = findPath(map, current, player.cell, visual.floor, blocked, walkCostAt)
    if (!path) {
      path = findApproachPath(
        map,
        current,
        player.cell,
        visual.floor,
          blocked,
        walkCostAt,
      )
    }
    return path && path.length ? path[path.length - 1]! : null
  }

  function moveNpcAdjacentToPlayerForCombat(visual: NpcVisual): boolean {
    const target = npcApproachCell(visual)
    if (!target) return false
    const current = npcCellOf(visual)
    if (current.x === target.x && current.y === target.y) return true
    const px = (target.x + 0.5) * TILE
    const py = map.standY(target.x, target.y, visual.floor)
    visual.x = px
    visual.y = py
    visual.dz = map.dzAtPoint(px, py, visual.floor)
    visual.frame = 1
    visual.walkTime = 0
    game3d.setRemotePlayer(
      visual.id,
      visual.x,
      visual.y,
      visual.floor,
      visual.dz,
      visual.facing,
      visual.frame,
    )
    map.syncOccupant(visual)
    return true
  }

  function eventNpcHandle(visual: NpcVisual): ScriptActor {
    const base = actorHandle(visual)
    const target: Record<string, unknown> = { __codefunHandle: true }
    return new Proxy(target, {
      get(_target, property) {
        if (property === '__codefunHandle') return true
        if (typeof property !== 'string') return undefined
        if (property === 'move') return base.walkTo
        const value = npcGetProperty(visual, property)
        if (value !== undefined) return value
        if (property in base) return (base as unknown as Record<string, unknown>)[property]
        return undefined
      },
      set(_target, property, value) {
        if (typeof property !== 'string' || property === '__codefunHandle') return false
        npcSetProperty(visual, property, value as ScriptValue)
        return true
      },
      has(_target, property) {
        if (property === '__codefunHandle' || property === 'move') return true
        if (typeof property !== 'string') return false
        return npcGetProperty(visual, property) !== undefined || property in base
      },
    }) as unknown as ScriptActor
  }

  function eventValue(event: PlayerScriptEvent): ScriptOptions {
    return {
      type: event.type,
      npc: event.npc ? eventNpcHandle(event.npc) : null,
    } as unknown as ScriptOptions
  }

  function readPlayerEvent(types: string[]): ScriptOptions | null {
    const index = playerEvents.findIndex(
      (event) => types.length === 0 || types.includes(event.type),
    )
    if (index < 0) return null
    const event = playerEvents.splice(index, 1)[0]!
    if (event.resolve) {
      if (currentEventResolvers) currentEventResolvers.push(event.resolve)
      else event.resolve()
    }
    return eventValue(event)
  }

  function playerEventRuntime(): ScriptRuntime {
    return {
      ...api,
      readEvent: (...types: string[]) => readPlayerEvent(types),
    }
  }

  function sendPlayerEvent(
    type: string,
    sender?: NpcVisual,
    wait = false,
  ): Promise<void> | undefined {
    let resolve: (() => void) | undefined
    const done = wait
      ? new Promise<void>((done) => {
        resolve = done
      })
      : undefined
    playerEvents.push({
      type,
      ...(sender ? { npc: sender } : {}),
      ...(resolve ? { resolve } : {}),
    })
    void runPlayerEvent()
    return done
  }

  async function runPlayerEvent(): Promise<void> {
    if (playerEventRunning || playerEvents.length === 0) return
    playerEventRunning = true
    const resolvers: Array<() => void> = []
    currentEventResolvers = resolvers
    try {
      await scriptRunner.runHook('on_event', playerEventRuntime(), [])
    } catch (error) {
      if (!(error instanceof ScriptContextCancelled)) {
        reportScriptError('événement joueur', error)
      }
    } finally {
      currentEventResolvers = null
      playerEventRunning = false
      for (const resolve of resolvers) resolve()
    }
  }

  let lastTouchCell = ''
  let mapScriptGeneration = 0

  async function runGameEntryHooks(): Promise<void> {
    const firstTime = !userGame.enteredGame
    await scriptRunner.runHook('on_enter_game', api, [firstTime])
    userGame.enteredGame = true
    persistUserGame()
  }

  async function runMapEntryHooks(): Promise<void> {
    const mapId = map.data.id
    const generation = ++mapScriptGeneration
    const firstTime = !userGame.visitedMaps[mapId]
    await scriptRunner.runHook(
      'on_enter_map',
      { ...api, isValid: () => generation === mapScriptGeneration },
      [firstTime],
    )
    userGame.visitedMaps[mapId] = true
    persistUserGame()
  }

  scriptRunner.compile(map, gameCode)
  showCompileErrors()
  void runGameEntryHooks()
    .then(() => runMapEntryHooks())
    .catch((error) => {
      if (error instanceof ScriptContextCancelled) return
      reportScriptError('entrée du jeu', error)
    })

  /** Évite de spammer la console et le panneau à chaque frame. */
  const reportedScriptErrors = new Set<string>()
  function reportScriptError(context: string, error: unknown, identity = ''): void {
    const message = error instanceof Error ? error.message : String(error)
    const key = `${context}\n${identity}\n${message}`
    if (reportedScriptErrors.has(key)) return
    reportedScriptErrors.add(key)
    console.error(`[script] ${context} : ${message}`)
    options.onScriptLog?.({ level: 'error', message: `${context}: ${message}` })
    hud.showScriptError(
      canEdit
        ? `Erreur de script - ${context}\n${message}`
        : 'Un script du jeu a un problème.\nPréviens le créateur.',
    )
  }

  function showCompileErrors(): void {
    const errors = scriptRunner.getCompileErrors()
    if (!errors.length) return
    for (const error of errors) {
      options.onScriptLog?.({ level: 'error', message: error })
    }
    hud.showScriptError(
      canEdit
        ? `Erreur de script\n${errors.join('\n\n')}`
        : 'Un script du jeu a un problème.\nPréviens le créateur.',
    )
  }

  function runScript(script: MapScriptEntry, runner: ScriptRunner = scriptRunner): Promise<void> {
    if (DEBUG.SCRIPTS) {
      const preview = script.code.replace(/\s+/g, ' ').trim()
      console.log('[debug][script] trigger', {
        on: script.on,
        x: script.at[0],
        y: script.at[1],
        floor: script.floor ?? 0,
        code: preview.length > 140 ? `${preview.slice(0, 137)}...` : preview,
      })
    }
    return runner.run(script, api).catch((error) => {
      if (error instanceof ScriptContextCancelled) return
      reportScriptError(
        `${script.on} ${script.at[0]},${script.at[1]},${script.floor ?? 0}`,
        error,
        script.code,
      )
    })
  }

  function facingCell(): { x: number; y: number } {
    const [vx, vy] = FACING_VECTORS[player.facing]
    return map.cellAt(player.px + vx * 20, player.py - 16 + vy * 20)
  }

  /**
   * Acteur à afficher : le plus proche dans un couloir devant le joueur.
   * Si personne n'est visible, on retombe sur le joueur.
   */
  function focusedActorId(): string {
    const [vx, vy] = FACING_VECTORS[player.facing]
    let best = localNameVisible ? 'local' : ''
    let bestDistance = Number.POSITIVE_INFINITY
    const consider = (id: string, x: number, y: number, floor: number): void => {
      if (floor !== player.floor) return
      const targetCell = cellFromGamePoint(x, y)
      if (!hasLineOfSight(player.cell, targetCell, floor)) return
      const dx = x - player.px
      const dy = y - player.py
      const forward = dx * vx + dy * vy
      if (forward <= 0) return
      const lateral = Math.abs(dx * vy - dy * vx)
      if (lateral > TILE * 0.8) return
      const distance = Math.hypot(dx, dy)
      if (distance > TILE * 6 || distance >= bestDistance) return
      best = id
      bestDistance = distance
    }
    for (const [id, remote] of remoteStates) {
      consider(id, remote.x, remote.y, remote.floor)
    }
    for (const [id, visual] of npcVisuals) {
      consider(id, visual.x, visual.y, visual.floor)
    }
    return best
  }

  function npcVisualAt(
    cell: { x: number; y: number },
    requireInteract = true,
  ): NpcVisual | null {
    for (const visual of npcVisuals.values()) {
      if (visual.dead) continue
      if (requireInteract && !visual.interact.trim()) continue
      const position = npcCellOf(visual)
      if (position.x === cell.x && position.y === cell.y && visual.floor === player.floor) {
        return visual
      }
    }
    return null
  }

  function cellFromGamePoint(px: number, py: number): { x: number; y: number } {
    const row = Math.floor(py / TILE - 0.5)
    return { x: Math.floor(px / TILE), y: map.height - 1 - row }
  }

  function cellHasDoor(cell: { x: number; y: number }, floor: number): boolean {
    const decor = map.decorAt(cell.x, cell.y, floor)
    return decor !== null && tiles.get(decor)?.meta.role === 'door'
  }

  /** Vrai si une arête de mur sépare deux cases cardinalement voisines. */
  function wallBetweenAdjacent(
    from: { x: number; y: number },
    to: { x: number; y: number },
    floor: number,
  ): boolean {
    const fromSides = map.sidesAt(from.x, from.y, floor)
    const toSides = map.sidesAt(to.x, to.y, floor)
    if (to.x === from.x + 1) {
      return fromSides?.e === true || toSides?.w === true
    }
    if (to.x === from.x - 1) {
      return fromSides?.w === true || toSides?.e === true
    }
    if (to.y === from.y + 1) {
      return fromSides?.n === true || toSides?.s === true
    }
    if (to.y === from.y - 1) {
      return fromSides?.s === true || toSides?.n === true
    }
    return false
  }

  /**
   * Ligne de vue entre deux centres de cases. Les murs sont testés à chaque
   * franchissement d'arête ; un coin traversé exactement est bloqué dès
   * qu'une des deux arêtes adjacentes porte un mur.
   */
  function hasLineOfSight(
    from: { x: number; y: number },
    to: { x: number; y: number },
    floor: number,
  ): boolean {
    if (from.x === to.x && from.y === to.y) return true
    const dx = to.x - from.x
    const dy = to.y - from.y
    const adx = Math.abs(dx)
    const ady = Math.abs(dy)
    const sx = Math.sign(dx)
    const sy = Math.sign(dy)
    let x = from.x
    let y = from.y
    const tDeltaX = adx === 0 ? Number.POSITIVE_INFINITY : 1 / adx
    const tDeltaY = ady === 0 ? Number.POSITIVE_INFINITY : 1 / ady
    let tMaxX = adx === 0 ? Number.POSITIVE_INFINITY : 0.5 / adx
    let tMaxY = ady === 0 ? Number.POSITIVE_INFINITY : 0.5 / ady
    while (x !== to.x || y !== to.y) {
      if (tMaxX < tMaxY) {
        const next = { x: x + sx, y }
        if (wallBetweenAdjacent({ x, y }, next, floor)) return false
        x = next.x
        tMaxX += tDeltaX
      } else if (tMaxY < tMaxX) {
        const next = { x, y: y + sy }
        if (wallBetweenAdjacent({ x, y }, next, floor)) return false
        y = next.y
        tMaxY += tDeltaY
      } else {
        const nextX = { x: x + sx, y }
        const nextY = { x, y: y + sy }
        if (
          wallBetweenAdjacent({ x, y }, nextX, floor) ||
          wallBetweenAdjacent({ x, y }, nextY, floor)
        ) {
          return false
        }
        x = nextX.x
        y = nextY.y
        tMaxX += tDeltaX
        tMaxY += tDeltaY
      }
    }
    return true
  }

  /** Une interaction est possible si la cible n'est pas derrière un mur. */
  function canInteractAcross(
    target: { x: number; y: number },
    floor: number,
  ): boolean {
    if (hasLineOfSight(player.cell, target, floor)) return true
    const door = cellHasDoor(target, floor)
    if (DEBUG.INTERACTION) {
      console.log('[debug][interaction] wall blocks target', {
        player: player.cell,
        target,
        doorAllowed: door,
      })
    }
    // Une porte fait partie du mur : on peut l'actionner depuis son côté.
    return door
  }

  function faceToward(cell: Cell): void {
    const current = player.cell
    if (cell.x > current.x) player.facing = 'right'
    else if (cell.x < current.x) player.facing = 'left'
    else if (cell.y > current.y) player.facing = 'up'
    else if (cell.y < current.y) player.facing = 'down'
  }

  /** Vrai si une case est dans le cône de vision du PNJ (90°, bord inclus). */
  function npcInVisionCone(visual: NpcVisual, tx: number, ty: number): boolean {
    if (visual.engage <= 0) return false
    const cell = npcCellOf(visual)
    const dx = tx - cell.x
    const dy = ty - cell.y
    if (dx === 0 && dy === 0) return false
    if (dx * dx + dy * dy > visual.engage * visual.engage) return false
    const [vx, vy] = FACING_VECTORS[visual.facing]
    // FACING_VECTORS est dans le repère jeu ; les cellules inversent Y.
    const fx = vx
    const fy = -vy
    const dot = dx * fx + dy * fy
    if (dot <= 0) return false
    // cos²(45°) = 0.5 : le bord du cône est inclus.
    return dot * dot * 2 >= dx * dx + dy * dy
  }

  /** Vrai si le joueur est dans le cône de vision du PNJ, avec ligne de vue. */
  function playerInNpcSight(visual: NpcVisual): boolean {
    if (visual.engage <= 0 || visual.floor !== player.floor) return false
    if (!visual.interact.trim()) return false
    const cell = npcCellOf(visual)
    if (!hasLineOfSight(cell, player.cell, visual.floor)) return false
    return npcInVisionCone(visual, player.cell.x, player.cell.y)
  }

  /** Fait approcher un PNJ jusqu'à une case adjacente au joueur. */
  async function moveNpcAdjacentToPlayer(visual: NpcVisual): Promise<boolean> {
    visual.cancelMovementScript()
    const generation = npcLoadGeneration
    const run = visual.movementRun
    let attempts = 0
    while (
      npcVisuals.get(visual.id) === visual &&
      generation === npcLoadGeneration &&
      run === visual.movementRun &&
      visual.floor === player.floor
    ) {
      if (visual.path || visual.stepAway) {
        await wait(50)
        continue
      }
      const cell = npcCellOf(visual)
      const distance = Math.abs(cell.x - player.cell.x) + Math.abs(cell.y - player.cell.y)
      if (distance <= 1) return true
      if (attempts >= 30) return false
      attempts += 1
      try {
        visual.clearPause()
        await walkNpcTo(visual, player.cell.x, player.cell.y, generation, {}, run)
      } catch {
        await wait(50)
      }
    }
    if (
      npcVisuals.get(visual.id) === visual &&
      generation === npcLoadGeneration &&
      !visual.dead &&
      visual.movement.trim() &&
      !visual.movementRunning
    ) {
      void runNpcMovement(visual, generation)
    }
    return false
  }

  function updateNpcEngagement(): void {
    for (const visual of npcVisuals.values()) {
      if (visual.dead) {
        visual.engaged = false
        continue
      }
      if (visual.engage <= 0) {
        visual.engaged = false
        continue
      }
      const inSight = playerInNpcSight(visual)
      if (!inSight) {
        visual.engaged = false
        continue
      }
      if (visual.engaged) continue
      visual.engaged = true
      const cell = npcCellOf(visual)
      if (DEBUG.INTERACTION) {
        console.log('[debug][interaction] auto engage', {
          npc: visual.id,
          cell,
          player: player.cell,
        })
      }
      const dialog = activeScriptDialog
      if (dialog?.open) {
        faceNpcToward(visual, player.cell)
        sendPlayerEvent('join', visual)
        // Wake the script loop so it can consume the queued join event now.
        dialog.resolveEvent()
        continue
      }
      interactAt(cell.x, cell.y, true)
      return
    }
  }

  async function interactAt(x: number, y: number, auto = false): Promise<void> {
    if (DEBUG.INTERACTION) {
      console.log('[debug][interaction] interactAt', {
        player: player.cell,
        target: { x, y, floor: player.floor },
        facing: player.facing,
        auto,
      })
    }
    const script = map.scriptsAt(x, y, player.floor).find((item) => item.on === 'interact')
    if (script) {
      stopWalk()
      return runScript(script)
    }
    for (const visual of npcVisuals.values()) {
      if (visual.dead) continue
      const position = npcCellOf(visual)
      if (position.x !== x || position.y !== y || visual.floor !== player.floor) continue
      if (visual.engage > 0) visual.engaged = true
      const originalFacing = visual.facing
      const originalCell = npcCellOf(visual)
      const originalFloor = visual.floor
      const interactionGeneration = npcLoadGeneration
      const interactionRun = ++visual.interactionRun
      visual.pause('interactAt')
      faceNpcToward(visual, player.cell)
      const restoreFacing = (): void => {
        if (
          interactionRun !== visual.interactionRun ||
          interactionGeneration !== npcLoadGeneration ||
          npcVisuals.get(visual.id) !== visual
        ) {
          return
        }
        const current = npcCellOf(visual)
        if (
          current.x === originalCell.x &&
          current.y === originalCell.y &&
          visual.floor === originalFloor
        ) {
          visual.setFacing(originalFacing)
        }
        visual.resume('interactAt')
      }
      try {
        const ast = parseScript(visual.interact)
        return interpretScript(ast, {
          ...npcScriptRuntime(visual),
          breakpointKey: `map:${map.data.id}:npc:${visual.home.x},${visual.home.y},${visual.home.floor}:interact`,
          translate: npcTranslate(visual, 'interact'),
          playAtTile: api.playAtTile,
          setTitle: api.setTitle,
          wait: api.wait,
          npcPortrait: async (nameOrId?: string) => {
            const target = nameOrId ? findNpcVisual(nameOrId) : visual
            return target ? loadCharacterPortrait(target.npc.appearance, map.data.game) : ''
          },
          send: (type: string) => sendPlayerEvent(type, visual, true),
          // Le dialogue peut aussi déplacer le PNJ. On retire la pause
          // d'interaction le temps du déplacement.
          walk: (dx, dy, options) => {
            visual.clearPause()
            return walkNpcDirect(visual, dx, dy, npcLoadGeneration, options)
          },
          walkTo: (targetX, targetY, options) => {
            visual.clearPause()
            return walkNpcTo(visual, targetX, targetY, npcLoadGeneration, options)
          },
          stepAway: (distance) => {
            visual.clearPause()
            return stepAwayNpc(visual, distance, npcLoadGeneration)
          },
          npcPause: () => visual.pause('pnj.pause'),
          npcResume: () => visual.resume('pnj.resume'),
          isValid: () =>
            interactionRun === visual.interactionRun &&
            interactionGeneration === npcLoadGeneration &&
            npcVisuals.get(visual.id) === visual,
        }, { functions: scriptRunner.getFunctions(), variables: { auto } })
          .catch((error: unknown) => {
            if (error instanceof ScriptContextCancelled) return
            reportScriptError(
              `dialogue PNJ ${visual.displayName}`,
              error,
              visual.interact,
            )
          })
          .finally(restoreFacing)
      } catch (error) {
        if (!(error instanceof ScriptContextCancelled)) {
          reportScriptError(
            `dialogue PNJ ${visual.displayName}`,
            error,
            visual.interact,
          )
        }
        restoreFacing()
      }
      return
    }
    // La pelle ne connaît aucun asset : le sol déclare ce qu'il devient creusé.
    const ground = map.groundAt(x, y, player.floor)
    const decor = map.decorAt(x, y, player.floor)
    const decorSolid = decor ? Boolean(map.getGameAsset(decor)?.solid) : false
    const digInto = ground ? tiles.get(ground)?.meta.digInto : undefined
    if (state.activeTool === 'shovel' && digInto && !decorSolid) {
      map.setGround(x, y, digInto, player.floor)
      game.setGround(x, y)
      mapEditing.refreshSurfaceVariantsAround(x, y, player.floor)
      scheduleSave()
    }
  }

  /** Une tuile ou un personnage interactif sur cette case ? */
  function hasInteractAt(cell: { x: number; y: number }): boolean {
    if (map.scriptsAt(cell.x, cell.y, player.floor).some((script) => script.on === 'interact')) {
      return true
    }
    return npcVisualAt(cell) !== null
  }

  /** Interaction depuis le bord d'une case adjacente, sans y entrer. */
  function interactsFromEdge(from: Cell, tile: Cell): boolean {
    return (
      map.blockedStep(from, tile, player.floor) ||
      walkCostAt(tile.x, tile.y, player.floor) > 1
    )
  }

  function interact(): void {
    const here = player.cell
    let cell: Cell | null = null
    // Une tuile walkable s'actionne quand le joueur est dessus.
    if (hasInteractAt(here)) {
      cell = here
    } else {
      // Une cible bloquée, ou coûteuse à fouler (trou, buisson...), s'actionne
      // de devant dans la bonne direction sans y entrer.
      const ahead = facingCell()
      if (
        map.isInside(ahead.x, ahead.y) &&
        interactsFromEdge(here, ahead) &&
        hasInteractAt(ahead) &&
        canInteractAcross(ahead, player.floor)
      ) {
        cell = ahead
      }
    }
    if (DEBUG.INTERACTION) {
      console.log('[debug][interaction] key', {
        player: here,
        facing: player.facing,
        cell,
        promptNpcId,
      })
    }
    if (!cell) {
      promptNpcId = null
      return
    }
    if (cell !== here && !npcVisualAt(cell) && promptNpcId) {
      const visual = npcVisuals.get(promptNpcId)
      if (visual) {
        const position = npcCellOf(visual)
        if (position.x === cell.x && position.y === cell.y) {
          interactAt(position.x, position.y)
          return
        }
      }
    }
    interactAt(cell.x, cell.y)
  }

  /** Appelé uniquement quand le joueur vient d'atteindre le centre d'une tile. */
  function checkTouch(): void {
    const cell = player.cell
    const key = `${cell.x},${cell.y}`
    if (key === lastTouchCell) return
    lastTouchCell = key
    for (const script of map.scriptsAt(cell.x, cell.y, player.floor)) {
      if (script.on !== 'walk') continue
      // Le trigger part une fois le centre de la tile atteint, mais il
      // n'annule pas le trajet en cours : le joueur continue vers sa
      // destination. Si le script ouvre un dialogue, la boucle de jeu met
      // simplement le déplacement en pause jusqu'à sa fermeture.
      runScript(script)
      // Le décor n'est plus supprimé implicitement : un trou, un panneau ou
      // une plaque interactive doit rester en place après le script.
    }
  }

  function npcLookCell(visual: NpcVisual): Cell {
    const cell = npcCellOf(visual)
    const [dx, dy] = FACING_VECTORS[visual.lookFacing]
    return { x: cell.x + dx, y: cell.y - dy }
  }

  function npcInteractionTarget(visual: NpcVisual): Cell {
    const look = npcLookCell(visual)
    return map.isInside(look.x, look.y) && !map.blocked(look.x, look.y, visual.floor)
      ? look
      : npcCellOf(visual)
  }

  function walkToNpc(visual: NpcVisual): void {
    const current = player.cell
    const target = npcInteractionTarget(visual)
    const path =
      findPath(map, current, target, player.floor, playerPathBlocked, walkCostAt) ??
      findClosestPath(map, current, target, player.floor, playerPathBlocked, walkCostAt)
    if (!path) return
    const npcCell = npcCellOf(visual)
    const stand = path.at(-1) ?? current
    const approach = interactionApproachPoint(npcCell, stand)
    stopWalk()
    walk = {
      path,
      approach: approach ?? undefined,
      interact: visual.interact.trim() ? { ...npcCell } : null,
      lookAt: { ...npcCell },
      npcId: visual.id,
      npcTargetKey: `${target.x},${target.y}`,
    }
  }

  /** Point d'arrêt contre une case interactive, sans entrer dedans. */
  function interactionApproachPoint(tile: Cell, from: Cell): { x: number; y: number } | null {
    const box = player.hitbox
    const centerX = (tile.x + 0.5) * TILE
    const top = (map.height - 1 - tile.y) * TILE
    const bottom = (map.height - tile.y) * TILE
    // Le rectangle joueur est : x = px - TILE/2 + box.x, y = py - box.y - box.h.
    // On le colle au bord de la case cible sans le faire chevaucher.
    if (from.x === tile.x && from.y < tile.y) {
      return { x: centerX, y: bottom + box.y + box.h }
    }
    if (from.x === tile.x && from.y > tile.y) {
      return { x: centerX, y: top + box.y }
    }
    const sameY = map.standY(from.x, from.y, player.floor)
    if (from.y === tile.y && from.x < tile.x) {
      return { x: tile.x * TILE + TILE / 2 - box.x - box.w, y: sameY }
    }
    if (from.y === tile.y && from.x > tile.x) {
      return { x: (tile.x + 1) * TILE + TILE / 2 - box.x, y: sameY }
    }
    return null
  }

  function handleTap(tile: Cell): void {
    if (paused) return
    if (dialogue.open) {
      dialogue.hide()
      return
    }
    if (inventory.open) return

    const current = player.cell
    const interactScript = map.scriptsAt(tile.x, tile.y, player.floor).find((script) => script.on === 'interact')

    if (tile.x === current.x && tile.y === current.y) {
      stopWalk()
      if (hasInteractAt(current)) interactAt(current.x, current.y)
      return
    }

    const clickedNpc = npcVisualAt(tile, false)
    if (clickedNpc) {
      walkToNpc(clickedNpc)
      return
    }

    if (interactScript) {
      // On calcule un chemin classique jusqu'à la case. Si la dernière étape
      // coûte cher (buisson, fleur, etc.), on s'arrête au bord de la case au
      // lieu d'y entrer, puis on déclenche l'interaction.
      const directPath = findPath(map, current, tile, player.floor, playerPathBlocked, walkCostAt)
      if (directPath && directPath.length > 0) {
        stopWalk()
        const stand = directPath.length > 1 ? directPath[directPath.length - 2]! : current
        if (interactsFromEdge(stand, tile)) {
          const approach = interactionApproachPoint(tile, stand)
          walk = {
            path: directPath.slice(0, -1),
            approach: approach ?? undefined,
            interact: { x: tile.x, y: tile.y },
            lookAt: { x: tile.x, y: tile.y },
          }
        } else {
          walk = {
            path: directPath,
            interact: { x: tile.x, y: tile.y },
            lookAt: { x: tile.x, y: tile.y },
            interactOnTile: true,
          }
        }
        return
      }

      // Case non atteignable directement : on s'approche au plus près.
      const path = findApproachPath(map, current, tile, player.floor, playerPathBlocked, walkCostAt)
      if (!path) {
        if (Math.abs(tile.x - current.x) <= 1 && Math.abs(tile.y - current.y) <= 1) {
          stopWalk()
          faceToward(tile)
          if (canInteractAcross(tile, player.floor)) interactAt(tile.x, tile.y)
        }
        return
      }
      stopWalk()
      if (path.length === 0) {
        faceToward(tile)
        if (canInteractAcross(tile, player.floor)) interactAt(tile.x, tile.y)
        return
      }
      const stand = path.at(-1) ?? current
      const approach = interactionApproachPoint(tile, stand)
      walk = {
        path,
        approach: approach ?? undefined,
        interact: { x: tile.x, y: tile.y },
        lookAt: { x: tile.x, y: tile.y },
      }
      return
    }

    // Destination bloquée ou isolée : on va à la case atteignable la plus
    // proche, puis on regarde la cible.
    const path =
      findPath(map, current, tile, player.floor, playerPathBlocked, walkCostAt) ??
      findClosestPath(map, current, tile, player.floor, playerPathBlocked, walkCostAt)
    if (!path) return
    stopWalk()
    if (path.length === 0) {
      faceToward(tile)
      return
    }
    walk = { path, interact: null, lookAt: { x: tile.x, y: tile.y } }
  }

  function finishWalk(): void {
    if (!walk) return
    clearTemporarySelection()
    const npcId = walk.npcId
    const target = walk.interact
    const lookAt = walk.lookAt
    const interactOnTile = walk.interactOnTile === true
    stopWalk()

    if (npcId) {
      const npc = npcVisuals.get(npcId)
      if (!npc) return
      if (DEBUG.INTERACTION) {
        console.log('[debug][interaction] finishWalk npc', {
          npc: npcId,
          player: player.cell,
          npcCell: npcCellOf(npc),
        })
      }
      const npcCell = npcCellOf(npc)
      faceToward(npcCell)
      if (
        isCardinalNeighbor(player.cell, npcCell) &&
        npc.interact.trim() &&
        canInteractAcross(npcCell, player.floor)
      ) {
        interactAt(npcCell.x, npcCell.y)
      }
      return
    }

    if (lookAt) faceToward(lookAt)
    if (!target) return
    const onTarget = player.cell.x === target.x && player.cell.y === target.y
    const inRange = interactOnTile
      ? onTarget
      : Math.abs(target.x - player.cell.x) <= 1 && Math.abs(target.y - player.cell.y) <= 1
    if (inRange && canInteractAcross(target, player.floor)) {
      interactAt(target.x, target.y)
    }
  }

  /** Suit un PNJ qui bouge pendant que le joueur marche vers lui. */
  function refreshNpcWalkTarget(): boolean {
    if (!walk?.npcId) return true
    const npc = npcVisuals.get(walk.npcId)
    if (!npc) {
      stopWalk()
      return false
    }
    const target = npcInteractionTarget(npc)
    const targetKey = `${target.x},${target.y}`
    if (walk.npcTargetKey === targetKey) {
      walk.lookAt = npcCellOf(npc)
      walk.interact = npc.interact.trim() ? npcCellOf(npc) : null
      return true
    }

    const path =
      findPath(map, player.cell, target, player.floor, playerPathBlocked, walkCostAt) ??
      findClosestPath(map, player.cell, target, player.floor, playerPathBlocked, walkCostAt)
    if (!path) {
      stopWalk()
      return false
    }
    walk.path = path
    walk.approach = interactionApproachPoint(npcCellOf(npc), path.at(-1) ?? player.cell) ?? undefined
    walk.npcTargetKey = targetKey
    walk.lookAt = npcCellOf(npc)
    walk.interact = npc.interact.trim() ? npcCellOf(npc) : null
    walkIndex = 0
    return true
  }

  /** Actionne le script d'interaction d'une porte sans interrompre le trajet. */
  function activateDoorForWalk(cell: Cell): Promise<void> | null {
    const script = map
      .scriptsAt(cell.x, cell.y, player.floor)
      .find((item) => item.on === 'interact')
    if (!script) return null
    return runScript(script)
  }

  /**
   * Avance le long du chemin. Renvoie `true` quand une tile vient d'être
   * atteinte en son centre, pour que l'appelant teste son trigger une fois.
   */
  function advanceWalk(dt: number): boolean {
    if (!walk) return false
    if (doorActivation) return false
    if (!refreshNpcWalkTarget()) return false
    let node = walk.path[walkIndex]
    if (node && playerPathBlocked(node.x, node.y)) {
      // Un acteur occupe la case suivante : on attend une seconde puis on
      // recalcule un chemin vers le même objectif.
      walk.waitTime = (walk.waitTime ?? 0) + dt
      if (walk.waitTime < 1) return false
      walk.waitTime = 0
      const goal = walk.path[walk.path.length - 1]
      const path = goal
        ? findPath(map, player.cell, goal, player.floor, playerPathBlocked, walkCostAt)
        : null
      if (!path) return false
      walk.path = path
      walkIndex = 0
      node = walk.path[walkIndex]
      if (node && playerPathBlocked(node.x, node.y)) return false
    } else if (walk.waitTime) {
      walk.waitTime = 0
    }
    if (node) {
      // Sortie par une porte fermée : on actionne la tuile, puis on retente
      // le même pas au frame suivant si elle s'est ouverte.
      const closedDoor = map.closedDoorOnExitStep(player.cell, node, player.floor)
      if (closedDoor) {
        const key = `${closedDoor.x},${closedDoor.y}`
        const attempts = (walk.doorAttempts ??= new Set())
        if (attempts.has(key)) {
          stopWalk()
          return false
        }
        attempts.add(key)
        const activation = activateDoorForWalk(closedDoor)
        if (!activation) {
          stopWalk()
          return false
        }
        const activeWalk = walk
        doorActivation = { walk: activeWalk }
        void activation.finally(() => {
          if (doorActivation?.walk === activeWalk) doorActivation = null
        })
        return false
      }
      const targetX = (node.x + 0.5) * TILE
      const targetY = map.standY(node.x, node.y, player.floor)
      if (!player.stepToward(targetX, targetY, dt, map)) return false
      // `stepToward` renvoie aussi vrai quand l'axe est bloqué : ne pas
      // sauter la case tant que le joueur n'y est pas réellement arrivé.
      if (Math.abs(player.px - targetX) > 2.5 || Math.abs(player.py - targetY) > 2.5) {
        stopWalk()
        return false
      }
      walkIndex += 1
      return true
    }
    if (walk.approach) {
      if (!player.stepToward(walk.approach.x, walk.approach.y, dt, map)) return false
      if (
        Math.abs(player.px - walk.approach.x) > 2.5 ||
        Math.abs(player.py - walk.approach.y) > 2.5
      ) {
        stopWalk()
        return false
      }
      walk.approach = undefined
    }
    finishWalk()
    return false
  }

  let paused = false

  let paintSaveTimer: ReturnType<typeof setTimeout> | undefined
  let selectedTile: Cell | null = null
  let selectionTimer: ReturnType<typeof setTimeout> | undefined

  function layoutUi(width = screen.viewport.width, height = screen.viewport.height): void {
    const area = ideOpen ? editorFocusArea() : null
    dialogue.layout(width, height, area ?? undefined)
    inventory.layout(width, height)
    hud.layout(width, height)
  }

  function editorFocusArea(): { x: number; y: number; width: number; height: number } | null {
    // L'IDE réduit désormais la taille réelle du host : plus besoin de
    // réserver une moitié de viewport à l'intérieur du canvas.
    return null
  }

  let lastFocusKey = ''

  function applyFocusArea(): void {
    const blocked = [...hud.getReservedRects()]
    for (const scriptHud of scriptHuds) {
      const rect = scriptHud.getReservedRect()
      if (rect) blocked.push(rect)
    }
    if (activeScriptDialog?.open) {
      const rect = activeScriptDialog.getReservedRect()
      if (rect) blocked.push(rect)
    } else if (dialogue.open) {
      const height = dialogue.view.offsetHeight + 16
      blocked.push({ x: 0, y: VIEW_H - height, width: VIEW_W, height })
    }
    const focus = largestFreeRect(VIEW_W, VIEW_H, blocked)
    const zoom = camera.currentZoom
    camera.setVisibleRect({
      x: focus.x / zoom,
      y: focus.y / zoom,
      width: focus.width / zoom,
      height: focus.height / zoom,
    })
    const focusKey = `${Math.round(focus.x)}:${Math.round(focus.y)}:${Math.round(focus.width)}:${Math.round(focus.height)}`
    if (focusKey !== lastFocusKey) {
      lastFocusKey = focusKey
      // Avoid snapping the camera when the UI appears or disappears.
      if (gameActive && cameraFollowPlayer && !player.paused) {
        camera.centerOn(player.px, player.py - 16, true, CAMERA_DIALOG_SMOOTHING)
      }
    }
  }

  function updateSelection(): void {
    if (!selectedTile) return
    // La projection ortho à 45° tourne le plan du sol d'autant de yaw, puis
    // l'étire verticalement de ZOOM_Y : on projette les quatre coins.
    const x0 = selectedTile.x * TILE
    const y0 = (map.height - 1 - selectedTile.y) * TILE
    selectionPoints = [
      projectMapPoint(x0, y0),
      projectMapPoint(x0 + TILE, y0),
      projectMapPoint(x0 + TILE, y0 + TILE),
      projectMapPoint(x0, y0 + TILE),
    ]
    drawSelection()
  }

  /** Aligne le canvas 3D et la caméra sur l'étage actif. */
  function syncCamera(): void {
    const currentFloor = gameActive ? player.floor : editorFloor.value
    game3d.setCenter(
      camera.x + camera.viewWidth / 2,
      camera.y + camera.viewHeight / 2,
      currentFloor * FLOOR_HEIGHT + (gameActive ? player.dz : 0),
    )
  }

  function scrollCameraToPixels(px: number, py: number, duration = 0): void {
    cameraFollowPlayer = false
    if (duration > 0) {
      camera.centerOn(px, py, true, 6 / Math.max(0.05, duration))
    } else {
      camera.centerOn(px, py, false)
    }
    syncCamera()
  }

  function scrollCameraToTile(x: number, y: number, duration = 0): void {
    scrollCameraToPixels((x + 0.5) * TILE, (map.height - 0.5 - y) * TILE, duration)
  }

  function scrollCameraByTiles(dx: number, dy: number, duration = 0): void {
    const centerX = camera.x + camera.viewWidth / 2
    const centerY = camera.y + camera.viewHeight / 2
    scrollCameraToPixels(centerX + dx * TILE, centerY - dy * TILE, duration)
  }

  /** L'étage actif est celui du joueur, sauf pendant l'édition/peinture. */
  function updateActiveZ(): void {
    markMapDirty()
    syncCamera()
    updateSelection()
  }

  function setPaintFloor(floor: number): void {
    editorFloor.value = Math.trunc(floor)
    updateActiveZ()
  }

  function centerOnSelected(smooth = true): void {
    if (!selectedTile) return
    camera.centerOn(
      (selectedTile.x + 0.5) * TILE,
      (map.height - 0.5 - selectedTile.y) * TILE,
      smooth,
    )
    syncCamera()
    updateSelection()
  }

  function clearSelectionTimer(): void {
    if (selectionTimer === undefined) return
    clearTimeout(selectionTimer)
    selectionTimer = undefined
  }

  function clearTemporarySelection(): void {
    if (ideOpen) return
    clearSelectionTimer()
    selectedTile = null
    selectionVisible = false
    renderOverlay()
  }

  function scheduleSelectionExpiry(): void {
    clearSelectionTimer()
    if (ideOpen || !selectedTile) return
    selectionTimer = setTimeout(() => {
      selectionTimer = undefined
      if (ideOpen) return
      selectedTile = null
      selectionVisible = false
      renderOverlay()
    }, 2000)
  }

  function selectTile(tile: Cell | null): void {
    selectedTile = tile
    selectionVisible = tile !== null
    scheduleSelectionExpiry()
    renderOverlay()
    if (!tile) return
    applyFocusArea()
    if (gameActive) updateSelection()
    else centerOnSelected()
  }

  function setActive(active: boolean): void {
    const changed = gameActive !== active
    gameActive = active
    if (active) {
      paintPreviewCells = null
      setPaintGhost(null)
    } else {
      chat?.close()
    }
    updateActiveZ()
    // Le liseré n'a de sens que quand l'IDE a le focus.
    selectionVisible = selectedTile !== null
    renderOverlay()
    if (!changed) return
    input.setEnabled(active)
    input.reset()
    if (active) {
      applyFocusArea()
      if (!paused) {
        cameraFollowPlayer = true
        camera.centerOn(player.px, player.py - 16, true)
        syncCamera()
        updateSelection()
      }
      screen.canvas.focus()
    } else {
      centerOnSelected()
    }
  }

  /** Sauvegarde différée : un trait de peinture touche beaucoup de cases. */
  function schedulePaintSave(): void {
    if (paintSaveTimer) clearTimeout(paintSaveTimer)
    paintSaveTimer = setTimeout(() => {
      paintSaveTimer = undefined
      scheduleSave()
    }, 250)
  }

  function flushPaintSave(): void {
    if (!paintSaveTimer) return
    clearTimeout(paintSaveTimer)
    paintSaveTimer = undefined
    scheduleSave()
  }

  function focusCanvas(): void {
    screen.canvas.focus()
  }

  function setSelectionFocus(focused: boolean): void {
    if (selectionFocused === focused) return
    selectionFocused = focused
    drawSelection()
  }

  function setIdeWallsVisible(visible: boolean): void {
    ideWallsVisible = visible
    game3d.setIdeWallsVisible(visible)
    for (const preview of mapPreviewRenderers) preview.setWallsVisible(visible)
  }

  function rotateCamera(delta: number): void {
    const max = Math.PI / 2
    cameraYaw = Math.min(max, Math.max(-max, cameraYaw + delta))
    game3d.setCameraYaw(cameraYaw)
    updateSelection()
  }

  function startCameraShake(shake: { duration: number; amplitude: number; frequency: number }): void {
    cameraShake = {
      elapsed: 0,
      duration: Math.max(0.01, shake.duration),
      amplitude: Math.max(0, shake.amplitude),
      frequency: Math.max(0.01, shake.frequency),
      baseYaw: cameraYaw,
    }
  }

  function updateCameraShake(dt: number): void {
    if (!cameraShake) return
    cameraShake.elapsed += dt
    const t = Math.min(1, cameraShake.elapsed / cameraShake.duration)
    if (t >= 1) {
      cameraYaw = cameraShake.baseYaw
      cameraShake = null
      game3d.setCameraYaw(cameraYaw)
      updateSelection()
      return
    }
    const envelope = 1 - t
    const offset =
      Math.sin(cameraShake.elapsed * cameraShake.frequency * Math.PI * 2) *
      cameraShake.amplitude *
      envelope
    game3d.setCameraYaw(cameraYaw + offset)
    updateSelection()
  }

  /**
   * Outil de l'IDE. `picker` lit une case sans écrire, `paint` laisse peindre,
   * `game` rend les commandes au joueur pendant que l'IDE reste ouvert.
   */


  function getSurface(cell: Cell): PaintSurface {
    return {
      groundId: map.groundIdAt(cell.x, cell.y, editorFloor.value),
      groundVariant: map.groundVariantAt(cell.x, cell.y, editorFloor.value),
      surfaceId: map.surfaceAt(cell.x, cell.y, editorFloor.value),
      surfaceVariant: map.surfaceVariantAt(cell.x, cell.y, editorFloor.value),
      decorId: map.decorAt(cell.x, cell.y, editorFloor.value),
      decorVariant: map.decorVariantAt(cell.x, cell.y, editorFloor.value),
      wallId: map.wallExtAt(cell.x, cell.y, editorFloor.value),
      wallVariant: map.wallExtVariantAt(cell.x, cell.y, editorFloor.value),
      wallIntId: map.wallIntAt(cell.x, cell.y, editorFloor.value),
      wallIntVariant: map.wallIntVariantAt(cell.x, cell.y, editorFloor.value),
      roofId: map.roofAt(cell.x, cell.y, editorFloor.value),
      roofVariant: map.roofVariantAt(cell.x, cell.y, editorFloor.value),
      indoor: map.indoorAt(cell.x, cell.y, editorFloor.value),
      sides: map.sidesAt(cell.x, cell.y, editorFloor.value) ?? {},
    }
  }

  /**
 * GOD ne reste pas coincé dans un décor : si une case solide vient d'être
 * posée sous le joueur, on le déplace vers la case libre la plus proche.
 */
  function movePlayerOff(cell: Cell, floor: number): void {
    if (player.floor !== floor || player.cell.x !== cell.x || player.cell.y !== cell.y) return
    for (let radius = 1; radius <= 4; radius++) {
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue
          const x = cell.x + dx
          const y = cell.y + dy
          if (!map.isInside(x, y) || map.blocked(x, y, floor)) continue
          player.teleport(x, y, map, floor)
          return
        }
      }
    }
  }

  function setPaintPreview(cells: Cell[] | null, erase: boolean): void {
    paintPreviewCells = cells && cells.length ? cells : null
    paintPreviewErase = erase
    renderOverlay()
  }

  function setPaintGhost(
    items: Array<{ x: number; y: number; tileId: string; variant: number }> | null,
  ): void {
    paintGhostItems = items && items.length ? items : null
    renderOverlay()
  }

  function panBy(dx: number, dy: number): void {
    camera.panBy(dx, dy)
    syncCamera()
    updateSelection()
  }

  /** PNJ ciblé par le prompt de la frame précédente, pour les PNJ mobiles. */
  let promptNpcId: string | null = null

  // La carte vit sur le serveur : chaque édition y est renvoyée, groupée pour
  // ne pas écrire le fichier à chaque pas de peinture.

  /** Applique l'état serveur sans recharger la page. */
  async function resyncMapFromServer(): Promise<void> {
    try {
      if (!(await gameData.reloadCurrentMap())) return
      lastSavedMap = structuredClone(map.toData())
      markMapDirty()
      player.followTerrain(map)
      if (map.blocked(player.cell.x, player.cell.y, player.floor)) {
        player.teleport(map.data.spawn.x, map.data.spawn.y, map, map.spawnFloor)
      }
      selectedTile = null
      updateSelection()
      syncCamera()
      options.onMapReloaded?.()
    } catch (error) {
      console.warn('[jeu] synchronisation de carte impossible', error)
      window.location.reload()
    }
  }

  async function persistMap(): Promise<boolean> {
    if (!mapReady || !canEdit) return true
    const draft = map.toData()
    if (lastSavedMap && JSON.stringify(draft) === JSON.stringify(lastSavedMap)) {
      if (DEBUG.SAVE) console.log('[debug][save] map unchanged, skip')
      return true
    }
    if (saving) {
      saveAgain = true
      return true
    }
    saving = true
    if (DEBUG.SAVE) console.log('[debug][save] map...')
    const result = await gameData.save()
    saving = false
    if (DEBUG.SAVE) console.log(`[debug][save] map: ${result ? 'ok' : 'failed'}`)
    if (!result) {
      // Le serveur a refusé : rollback immédiat sur le dernier état confirmé.
      console.warn('[jeu] enregistrement refusé : restauration du dernier état serveur')
      if (lastSavedMap) {
        try {
          map.replaceFrom(lastSavedMap)
          markMapDirty()
          player.followTerrain(map)
          if (map.blocked(player.cell.x, player.cell.y, player.floor)) {
            player.teleport(map.data.spawn.x, map.data.spawn.y, map, map.spawnFloor)
          }
          selectedTile = null
          updateSelection()
          syncCamera()
        } catch (error) {
          console.warn('[jeu] rollback impossible', error)
          if (!resyncRequested) {
            resyncRequested = true
            window.setTimeout(() => window.location.reload(), 150)
          }
        }
      }
      return false
    }
    const savedSnapshot = structuredClone(draft)
    if (result.map?.version !== undefined) savedSnapshot.version = result.map.version
    lastSavedMap = savedSnapshot
    if (saveAgain) {
      saveAgain = false
      return persistMap()
    }
    return true
  }

  /** Remplace le contenu de la carte affichée par celle d'une autre carte. */
  async function loadMapForEditor(mapId: string): Promise<boolean> {
    const started = performance.now()
    const remoteMap = await gameData.loadMapData(mapId, { fresh: true })
    const fetchMs = performance.now() - started
    if (!remoteMap) return false
    const incoming = new GameMap(remoteMap)
    const ids = incoming.collectTileIds()
    const tilesStart = performance.now()
    await gameData.ensureTilesLoaded([...ids.grounds, ...ids.decors])
    const tilesMs = performance.now() - tilesStart
    const applyStart = performance.now()
    gameData.cacheMapData(map.toData())
    map.replaceFrom(remoteMap)
    map.setGameAssets(gameData.gameAssets)
    gameData.syncMapTileMetas()
    map.setInstanceOverrides(instanceData.maps[mapId]?.tiles ?? {})
    lastSavedMap = structuredClone(map.toData())
    scriptRunner.compile(map, gameCode)
    showCompileErrors()
    mapVars = mapVarsFor()
    selectedTile = null
    updateSelection()
    fitUiToMap()
    void loadMapNpcs()
    markMapDirty()
    if (DEBUG.MAP_LOAD_TIME) {
      console.log('[debug][map-load] loadMapForEditor', {
        map: mapId,
        fetchMs: Math.round(fetchMs),
        tilesMs: Math.round(tilesMs),
        applyMs: Math.round(performance.now() - applyStart),
        totalMs: Math.round(performance.now() - started),
        tileCount: gameData.tiles.tiles.size,
      })
    }
    return true
  }

  /**
   * L'éditeur peut afficher une autre carte que celle du joueur. La carte du
   * joueur reste en place : position, sauvegarde et visite ne changent pas.
   */
  async function openEditingMap(mapId: string): Promise<boolean> {
    if (mapId === map.data.id) return true
    const playerMapId = editingDetachedFromId ?? map.data.id
    const original = detachedPlayer ?? {
      x: player.cell.x,
      y: player.cell.y,
      floor: player.floor,
      facing: player.facing,
    }
    const returningToPlayerMap = editingDetachedFromId !== null && mapId === playerMapId
    if (!(await flushMapBeforeSwitch())) return false
    if (!(await loadMapForEditor(mapId))) return false
    if (returningToPlayerMap) {
      editingDetachedFromId = null
      detachedPlayer = null
      player.teleport(original.x, original.y, map, original.floor)
      player.facing = original.facing
    } else {
      detachedPlayer = original
      editingDetachedFromId = playerMapId
      const spawn = map.data.spawn
      player.teleport(spawn.x, spawn.y, map, spawn.floor)
    }
    syncCamera()
    return true
  }

  /** Revient sur la carte du joueur après une édition sur une autre carte. */
  async function closeEditingMap(): Promise<boolean> {
    if (!editingDetachedFromId) return true
    const playerMapId = editingDetachedFromId
    const original = detachedPlayer
    if (!(await flushMapBeforeSwitch())) return false
    if (!(await loadMapForEditor(playerMapId))) return false
    editingDetachedFromId = null
    detachedPlayer = null
    if (original) {
      player.teleport(original.x, original.y, map, original.floor)
      player.facing = original.facing
    }
    syncCamera()
    return true
  }

  async function duplicateMapOption(mapId: string, rawName: string): Promise<string | null> {
    if (!canEdit) return null
    const name = rawName.trim().slice(0, 80)
    if (!name) return null
    const document = gameData.getLoadedMapDocument(mapId)
    const source = document
      ? document.map.toData()
      : mapId === map.data.id
        ? map.toData()
        : await gameData.loadMapData(mapId)
    if (!source) return null
    const newId = await gameData.createMapRecord({
      name,
      size: { x: source.size.x, y: source.size.y },
    })
    if (!newId) return null
    const copy: MapData = structuredClone(source)
    copy.game = map.data.game
    copy.id = newId
    copy.name = name
    copy.version = gameData.getMapData(newId)?.version ?? 0
    const saved = await gameData.saveMapData(copy)
    if (!saved) {
      await gameData.deleteMapRecord(newId)
      return null
    }
    return newId
  }

  function hasUnsavedMapChanges(): boolean {
    if (!mapReady) return false
    const draft = map.toData()
    if (!lastSavedMap) return true
    return JSON.stringify(draft) !== JSON.stringify(lastSavedMap)
  }

  async function saveMapNow(): Promise<boolean> {
    if (!mapReady || !canEdit) return false
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = undefined
    }
    if (paintSaveTimer) {
      clearTimeout(paintSaveTimer)
      paintSaveTimer = undefined
    }
    return persistMap()
  }

  function discardMapChanges(): void {
    if (!lastSavedMap) return
    map.replaceFrom(lastSavedMap)
    map.setGameAssets(gameData.gameAssets)
    gameData.syncMapTileMetas()
    scriptRunner.compile(map, gameCode)
    markMapDirty()
    player.followTerrain(map)
    selectedTile = null
    updateSelection()
    syncCamera()
  }

  /**
   * Attend la fin d'une sauvegarde éventuellement en cours, puis enregistre
   * l'état courant. Utilisé avant de charger une autre carte.
   */
  async function flushMapBeforeSwitch(): Promise<boolean> {
    if (!mapReady || !canEdit) return true
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = undefined
    }
    while (saving) {
      await new Promise((resolve) => window.setTimeout(resolve, 20))
    }
    return persistMap()
  }

  function scheduleSave(): void {
    // The map document is shared with the editor: GameData monitors and
    // persists its source data.
    gameData.notifyCurrentMapChanged()
  }

  function flushSave(): void {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = undefined
    }
    void persistMap()
  }

  // Pas de sauvegarde sur `pagehide` : recharger ou fermer l'onglet ne doit pas
  // réécrire la carte depuis la mémoire (édition externe, réparation, autre
  // onglet). Chaque édition est déjà enregistrée par le debounce.

  let escapeMenuRunning = false

  function leaveGameToStart(): void {
    activeScriptDialog?.close()
    stopWalk()
    if (options.onExitToStart) options.onExitToStart()
    else window.location.href = '/'
  }

  function openGameIde(): void {
    activeScriptDialog?.close()
    stopWalk()
    options.onOpenIde?.()
  }

  function runEscapeMenu(): void {
    stopWalk()
    if (!scriptRunner.hasFunction('escape_menu')) {
      leaveGameToStart()
      return
    }
    if (escapeMenuRunning) return
    escapeMenuRunning = true
    void scriptRunner.runFunction('escape_menu', api)
      .catch((error) => {
        if (!(error instanceof ScriptContextCancelled)) {
          reportScriptError('menu Échap', error)
        }
      })
      .finally(() => {
        escapeMenuRunning = false
      })
  }

  const update = (dt: number): void => {
    if (paused) {
      // Le message de démarrage est affiché alors que la simulation est en
      // pause : il faut quand même recadrer et animer la caméra.
      applyFocusArea()
      if (camera.update(dt)) syncCamera()
      input.endFrame()
      return
    }
    if (ideOpen) {
      input.endFrame()
      return
    }
    applyFocusArea()
    if (chat?.open) {
      input.endFrame()
      return
    }
    if (activeScriptDialog?.open) {
      hud.setUiOpen(true)
      updateNpcEngagement()
      hud.update(dt)
      if (camera.update(dt)) syncCamera()
      input.endFrame()
      return
    }

    if (!dialogue.open && !inventory.open && input.wasPressed('chat')) {
      openChat('')
      input.endFrame()
      return
    }
    if (!dialogue.open && !inventory.open && input.wasPressed('slash')) {
      openChat('/')
      input.endFrame()
      return
    }

    if (menu.open) {
      menu.update(dt, input)
    } else {
      if (input.wasPressed('cancel')) {
        if (dialogue.open) dialogue.hide()
        else if (inventory.open) inventory.close()
        else {
          runEscapeMenu()
          input.endFrame()
          return
        }
      }

      if (!dialogue.open && !inventory.open && !menu.open && input.wasPressed('editor')) {
        setActive(false)
        options.onOpenEditor?.()
        return
      }

      if (dialogue.open) {
        if (input.wasPressed('interact')) dialogue.hide()
      } else if (inventory.open) {
        if (input.wasPressed('inventory')) inventory.close()
      } else if (menu.open) {
        // Le menu vient d'être ouvert par Échap dans cette frame.
      } else if (input.wasPressed('inventory') && gameVars.menuEnabled !== false) {
        stopWalk()
        inventory.toggle()
      } else if (!player.paused) {
        const moving =
          input.isDown('up') || input.isDown('down') || input.isDown('left') || input.isDown('right')
        if (moving) stopWalk()
        const previousFrame = player.frame
        const previousCell = moving ? player.cell : null
        updatePlayerWalkSpeed()
        let reachedTileCenter = false
        if (stepAway) advanceStepAway(dt)
        else if (walk) reachedTileCenter = advanceWalk(dt)
        else reachedTileCenter = player.update(dt, input, map)
        playFootstepIfNeeded(previousFrame)
        if (
          moving &&
          reachedTileCenter &&
          previousCell &&
          (player.cell.x !== previousCell.x || player.cell.y !== previousCell.y)
        ) {
          options.onTileTargeted?.({ ...player.cell, floor: player.floor })
        }
        if (reachedTileCenter) checkTouch()
        if (input.wasPressed('interact')) {
          stopWalk()
          interact()
        }
      }

      if (inventory.open) inventory.update(dt, input)
    }

    if (gameActive && cameraFollowPlayer) camera.follow(player.px, player.py)
    syncCamera()
    updateSelection()

    dialogue.update(dt)
    if (
      gameActive &&
      !dialogue.open &&
      !inventory.open &&
      !menu.open &&
      !player.paused
    ) {
      updateNpcEngagement()
    }
    hud.setUiOpen(dialogue.open || inventory.open || menu.open)
    const facing = facingCell()
    const candidateNpc =
      gameActive && !dialogue.open && !inventory.open && !menu.open
        ? npcVisualAt(facing)
        : null
    const interactVisual =
      candidateNpc && canInteractAcross(npcCellOf(candidateNpc), player.floor)
        ? candidateNpc
        : null
    const nextPromptNpcId = interactVisual?.id ?? null
    if (DEBUG.INTERACTION && nextPromptNpcId !== promptNpcId) {
      console.log('[debug][interaction] prompt', {
        previous: promptNpcId,
        next: nextPromptNpcId,
        facing,
        candidate: candidateNpc?.id ?? null,
      })
    }
    promptNpcId = nextPromptNpcId
    hud.setPrompt(
      interactVisual
        ? `(espace) ${interactVisual.action} ${interactVisual.hostile ? interactVisual.displayName : aPersonne(interactVisual.displayName)}`
        : null,
    )
    hud.update(dt)
    input.endFrame()
  }

  const applyLayout = (width: number, height: number): void => {
    camera.setViewport(width, height)
    game3d.setViewport(width, height)
    applyFocusArea()
    if (!paused) {
      if (gameActive && cameraFollowPlayer) camera.follow(player.px, player.py)
      else if (selectedTile) centerOnSelected(false)
    }
    syncCamera()
    updateSelection()
    layoutUi(width, height)
  }

  screen.onResize(({ width, height }) => applyLayout(width, height))
  applyLayout(screen.viewport.width, screen.viewport.height)
  inventory.refresh()

  let lastPresenceSent = 0
  let lastPresenceKey = ''
  let localNameVisible = true
  let lastNameLevel = ''
  let lastNameX = player.px
  let lastNameY = player.py
  let presenceSuspended = false
  let lastFrameTime = performance.now()
  let animationFrame = 0
  const tick = (): void => {
    const nowFrame = performance.now()
    const dt = Math.min((nowFrame - lastFrameTime) / 1000, 0.05)
    lastFrameTime = nowFrame
    const now = performance.now()
    const presenceState: Parameters<typeof presence.send>[0] = {
      map: map.data.id,
      x: player.px,
      y: player.py,
      floor: player.floor,
      dz: player.dz,
      facing: player.facing,
      frame: player.frame,
    }
    const appearanceKey = `${localAppearance.set}|${Object.entries(localAppearance.layers)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([folder, file]) => `${folder}:${file}`)
      .join('|')}`
    // L'apparence fait partie de chaque état : un join peut être manqué ou
    // arriver avant que les frames distantes soient prêtes. Sans cela, un
    // client peut garder une ancienne tête/corps pour l'autre joueur.
    presenceState.appearance = localAppearance
    if (localPlayerName) presenceState.name = localPlayerName
    const presenceKey = `${presenceState.map}|${presenceState.x}|${presenceState.y}|${presenceState.floor}|${presenceState.dz}|${presenceState.facing}|${presenceState.frame}|${localPlayerName}|${appearanceKey}`
    // N'envoie que les changements, à 10 Hz maximum. Au repos, plus aucun
    // paquet : le serveur garde le dernier état connu.
    if (!presenceSuspended && now - lastPresenceSent >= 100 && presenceKey !== lastPresenceKey) {
      lastPresenceSent = now
      lastPresenceKey = presenceKey
      if (DEBUG.PRESENCE) {
        console.log('[debug][presence] send', {
          map: presenceState.map,
          x: presenceState.x,
          y: presenceState.y,
          floor: presenceState.floor,
        })
      }
      presence.send(presenceState)
    }
    updatePlayerZoom(dt)
    if (camera.update(dt)) {
      syncCamera()
      updateSelection()
    }
    updateCameraShake(dt)
    update(dt)
    // Le pseudo local s'affiche à l'arrivée dans un niveau, puis disparaît
    // dès que le joueur bouge. Il revient au changement de carte ou d'étage.
    const nameLevel = `${map.data.id}|${player.floor}`
    if (nameLevel !== lastNameLevel) {
      localNameVisible = true
      lastNameLevel = nameLevel
      lastNameX = player.px
      lastNameY = player.py
    } else if (gameActive && (player.px !== lastNameX || player.py !== lastNameY)) {
      localNameVisible = false
      lastNameX = player.px
      lastNameY = player.py
    }
    // Chaque PNJ gère sa propre pause de mouvement. Un dialogue ne fige que
    // le PNJ avec lequel on parle, pas les autres.
    if (!paused && !ideOpen && !inventory.open && !menu.open) updateNpcMovements(dt)
    // La découpe intérieur/extérieur ne sert qu'au jeu. Dans l'IDE, les murs de
    // l'étage édité sont affichés ou cachés par le bouton, sans test DEDANS.
    if (gameActive) {
      const indoors = map.indoorAt(player.cell.x, player.cell.y, player.floor)
      game3d.setIndoorCut(indoors ? player.floor : null, indoors ? player.cell.y : null)
    } else {
      game3d.setIndoorCut(null, null)
    }
    game3d.setPlayer(player.px, player.py, player.floor, player.dz, player.facing, player.frame)
    game3d.render()
    updateNpcVisionDebug()
    audio.update(dt)
    screenEffects.update(dt)
    screenEffects.render()
    if (nameplates) {
      const headHeight = playerFrames.frames.frameHeight * player.scaleY
      const actors = [
        {
          id: 'local',
          x: player.px,
          y: player.py,
          z: player.floor * FLOOR_HEIGHT + player.dz + headHeight,
          footZ: player.floor * FLOOR_HEIGHT + player.dz,
        },
        ...[...remoteStates.values()].map((remote) => ({
          id: remote.id,
          x: remote.x,
          y: remote.y,
          z: remote.floor * FLOOR_HEIGHT + remote.dz + headHeight,
        })),
        ...[...npcVisuals.entries()].map(([id, npc]) => ({
          id,
          x: npc.x,
          y: npc.y,
          z: npc.floor * FLOOR_HEIGHT + npc.dz + headHeight,
        })),
      ]
      nameplates.update(
        game3d.projectToScreen,
        screen.viewport.width,
        screen.viewport.height,
        actors,
        focusedActorId(),
      )
    }
    renderOverlay()
    animationFrame = requestAnimationFrame(tick)
  }
  animationFrame = requestAnimationFrame(tick)

  function tileAtClient(clientX: number, clientY: number): Cell {
    const rect = screen.canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return { x: -1, y: -1 }
    const width = screen.viewport.width
    const height = screen.viewport.height
    const logicalX = ((clientX - rect.left) / rect.width) * width
    const logicalY = ((clientY - rect.top) / rect.height) * height
    // Le plan du sol est tourné par le yaw (F7/F8) : on applique la rotation
    // inverse autour du centre de l'écran pour retomber sur les pixels carte.
    const cos = Math.cos(cameraYaw)
    const sin = Math.sin(cameraYaw)
    const zoom = camera.currentZoom
    const dx = (logicalX - width / 2) / zoom
    const dy = (logicalY - height / 2) / GAME_ZOOM_Y / zoom
    return map.cellAt(
      camera.x + camera.viewWidth / 2 + dx * cos + dy * sin,
      camera.y + camera.viewHeight / 2 - dx * sin + dy * cos,
    )
  }

  // The browser blocks the first track until a user gesture. When the initial
  // play attempt is refused, show a welcome message whose button unlocks it.
  const gameName = gameData.manifest?.name ?? map.data.name
  const gameAuthor = gameData.manifest?.author?.trim() ?? ''
  let musicWelcome: HTMLDivElement | null = null
  const dismissMusicWelcome = (): void => {
    if (!musicWelcome) return
    musicWelcome.remove()
    musicWelcome = null
    void audio.unlock()
    screen.canvas.focus()
  }
  const showMusicWelcome = (): void => {
    if (musicWelcome) return
    musicWelcome = document.createElement('div')
    musicWelcome.id = 'game-music-welcome'
    musicWelcome.style.cssText = [
      'position:absolute',
      'inset:0',
      'z-index:20',
      'display:flex',
      'flex-direction:column',
      'align-items:center',
      'justify-content:center',
      'gap:18px',
      'box-sizing:border-box',
      'padding:24px',
      'background:rgba(5,8,24,.82)',
      `font-family:"${GAME_FONT}",monospace`,
      'color:#f4f4ff',
      'text-align:center',
    ].join(';')
    const title = document.createElement('div')
    title.textContent = `${t('Welcome to', 'game.welcome.title')} ${gameName}`
    title.style.cssText = [
      `font-size:${GAME_FONT_SIZE + 8}px`,
      'color:#f5d76e',
      'text-shadow:2px 2px 0 #101a44',
    ].join(';')
    if (gameAuthor) {
      const author = document.createElement('div')
      author.textContent =
        `${t('This game was made by', 'game.welcome.author')} ${gameAuthor}.`
      author.style.cssText = `font-size:${GAME_FONT_SIZE}px`
      musicWelcome.append(title, author)
    } else {
      musicWelcome.append(title)
    }
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = t('Continue', 'game.welcome.continue')
    button.style.cssText = [
      'pointer-events:auto',
      'padding:10px 22px',
      'background:#101a44',
      'border:3px solid #e8eeff',
      'box-shadow:4px 4px 0 rgba(5,5,10,.5)',
      `font-family:"${GAME_FONT}",monospace`,
      `font-size:${GAME_FONT_SIZE}px`,
      'color:#f4f4ff',
      'cursor:pointer',
    ].join(';')
    button.addEventListener('click', dismissMusicWelcome)
    musicWelcome.append(button)
    gameViewport.appendChild(musicWelcome)
    button.focus()
  }
  void initialMusicPlay.then((playing) => {
    if (!playing) showMusicWelcome()
  })

  function getNpcPlacements(characterId: string): Array<{ x: number; y: number; floor: number; map: string }> {
    const placements: Array<{ x: number; y: number; floor: number; map: string }> = []
    map.forEachNpc((x, y, floor, placement) => {
      if (placement.char === characterId || placement.npc === characterId) {
        placements.push({ x, y, floor, map: map.data.id })
      }
    })
    return placements
  }

  function getPlayerPlacement(): { x: number; y: number; floor: number; map: string } {
    if (editingDetachedFromId && detachedPlayer) {
      return {
        x: detachedPlayer.x,
        y: detachedPlayer.y,
        floor: detachedPlayer.floor,
        map: editingDetachedFromId,
      }
    }
    return { x: player.cell.x, y: player.cell.y, floor: player.floor, map: map.data.id }
  }

  async function applyCurrentVariable(
    namespace: 'game' | 'player' | 'map',
    name: string,
    value: VarValue,
    mapId?: string,
  ): Promise<void> {
    const next = cloneSaveValue(value)
    if (namespace === 'game') {
      await commitInstancePatch({ gamevars: { [name]: next } })
      return
    }
    if (namespace === 'player') {
      playerVars[name] = next
      if (hasGoldVariable && name === 'gold') {
        const gold = typeof next === 'number' && Number.isFinite(next)
          ? Math.max(0, Math.round(next))
          : 0
        state.gold = gold
        inventory.refresh()
      } else if (name === 'inventory' && Array.isArray(next)) {
        state.items = cloneSaveValue(next) as unknown as ItemStack[]
        playerVars.inventory = state.items as unknown as VarValue
        inventory.refresh()
      }
      userGame.playervars = { ...playerVars }
      return
    }
    const targetMap = mapId ?? map.data.id
    await commitInstancePatch({ maps: { [targetMap]: { vars: { [name]: next } } } })
  }

  async function deleteCurrentVariable(
    namespace: 'game' | 'player' | 'map',
    name: string,
    mapId?: string,
  ): Promise<void> {
    if (namespace === 'game') {
      await commitInstancePatch({ deleteGamevars: [name] })
      return
    }
    if (namespace === 'player') {
      delete playerVars[name]
      userGame.playervars = { ...playerVars }
      playerDirty = true
      return
    }
    const targetMap = mapId ?? map.data.id
    await commitInstancePatch({ maps: { [targetMap]: { deleteVars: [name] } } })
  }

  function applyCurrentInventory(stacks: ItemStack[]): void {
    state.items = cloneSaveValue(stacks)
    playerVars.inventory = state.items as unknown as VarValue
    userGame.inventory = state.items
    userGame.playervars = { ...playerVars }
    inventory.refresh()
  }

  const pointer = new Pointer({
    canvas: screen.canvas,
    toTile: tileAtClient,
    onTap(tile): void {
      if (paused || !gameActive || ideOpen) return
      selectedTile = tile
      selectionVisible = true
      scheduleSelectionExpiry()
      updateSelection()
      renderOverlay()
      if (map.isInside(tile.x, tile.y)) {
        options.onTileTargeted?.({ ...tile, floor: player.floor })
      }
      handleTap(tile)
    },
  })

  function createMapPreviewRendererWithMap(
    canvas: HTMLCanvasElement,
    previewMap: GameMap,
    previewTiles: Tile3DMap,
  ): MapViewRenderer {
    const preview = createGame3D(previewMap, previewTiles, canvas, () => editorFloor.value)
    preview.setCheckerboardBackground(true)
    preview.setViewport(previewMap.gameW, previewMap.gameH)
    preview.setCenter(previewMap.gameW / 2, previewMap.gameH / 2, editorFloor.value * FLOOR_HEIGHT)
    preview.setIdeWallsVisible(ideWallsVisible)
    let dirty = true
    const previewNpcIds = new Set<string>()
    const syncPreviewNpcs = (): void => {
      if (previewMap !== map) return
      const active = new Set<string>()
      for (const [id, visual] of npcVisuals) {
        active.add(id)
        if (!previewNpcIds.has(id)) {
          preview.addRemotePlayer(id, visual.frames, player.scaleX, player.scaleY)
          previewNpcIds.add(id)
        }
        const home = visual.home
        const px = (home.x + 0.5) * TILE
        const py = map.standY(home.x, home.y, home.floor)
        const dz = map.dzAtPoint(px, py, home.floor)
        preview.setRemotePlayer(id, px, py, home.floor, dz, 'down', 1)
      }
      for (const id of [...previewNpcIds]) {
        if (active.has(id)) continue
        preview.removeRemotePlayer(id)
        previewNpcIds.delete(id)
      }
    }
    const previewTilesConsumer = {
      setTiles(next: Tile3DMap): void {
        preview.setTiles(next)
        dirty = true
      },
    }
    previewTilesConsumers.add(previewTilesConsumer)
    const renderer: MapViewRenderer = {
      render(): void {
        if (!dirty) return
        dirty = false
        syncPreviewNpcs()
        preview.setViewport(previewMap.gameW, previewMap.gameH)
        preview.setCenter(previewMap.gameW / 2, previewMap.gameH / 2, editorFloor.value * FLOOR_HEIGHT)
        preview.markDirty()
        preview.render()
      },
      markDirty(): void {
        dirty = true
      },
      setWallsVisible(visible: boolean): void {
        preview.setIdeWallsVisible(visible)
        dirty = true
      },
      setLayersVisible(layers: IdeLayerVisibility): void {
        preview.setIdeLayersVisible(layers)
        dirty = true
      },
      setHiddenPreview(cell: { x: number; y: number; layer: 'decor' | 'wallExt' | 'wallInt' } | null): void {
        preview.setHiddenPreview(cell)
        dirty = true
      },
      setPreviewTile(cell: { x: number; y: number; tileId: string; variant: number; layer: 'ground' | 'surface' } | null): void {
        preview.setPreviewTile(cell)
        dirty = true
      },
      destroy(): void {
        previewTilesConsumers.delete(previewTilesConsumer)
        mapPreviewRenderers.delete(renderer)
        preview.destroy()
      },
    }
    mapPreviewRenderers.add(renderer)
    return renderer
  }

  const gameHandle: GameHandle = {
    destroy(): void {
      flushSave()
      gameData.setInstanceCommitter(null)
      gameData.setInstanceTilesProvider(null)
      floatingWindow.destroy()
      saveMusicOnExit()
      window.clearInterval(musicSaveTimer)
      window.removeEventListener('pagehide', saveMusicOnExit)
      window.removeEventListener('pagehide', saveInstanceOnExit)
      musicWelcome?.remove()
      musicWelcome = null
      audio.destroy()
      presence.close()
      pointer.destroy()
      cancelAnimationFrame(animationFrame)
      input.destroy()
      chat?.destroy()
      nameplates?.destroy()
      dialogue.destroy()
      activeScriptDialog?.destroy()
      inventory.destroy()
      menu.destroy()
      hud.destroy()
      screenEffects.destroy()
      game3d.destroy()
      disposeTiles3D(tiles3d)
      releasePlayerFrames(playerFrames)
      viewportObserver?.disconnect()
      window.removeEventListener('resize', resizeGameViewport)
      gameViewport.remove()
      screen.destroy()
    },
    start(): void {
      screen.canvas.focus()
    },
    resume(): void {
      clearSelectionTimer()
      paintPreviewCells = null
      flushPaintSave()
      gameActive = true
      input.setEnabled(true)
      input.reset()
      updateActiveZ()
      applyFocusArea()
      selectTile(null)
      cameraFollowPlayer = true
      camera.centerOn(player.px, player.py - 16, true)
      syncCamera()
      layoutUi()
      screen.canvas.focus()
    },
    setActive,
    setIdeWallsVisible,
    focusCanvas,
    setSelectionFocus,
    rotateCamera,
    setPaintFloor,
    cellAtClient: tileAtClient,
    panBy,
    getSurface,
    paintCells: (cells) => mapEditing.paintCells(cells),
    paintClone: (cells, layers) => mapEditing.paintClone(cells, layers),
    paintSurface: (cells, id) => mapEditing.paintSurface(cells, id),
    paintFence: (cells, id) => mapEditing.paintFence(cells, id),
    paintWall: (cells, id, side) => mapEditing.paintWall(cells, id, side),
    setPaintPreview,
    setPaintGhost,
    saveNow(): void {
      flushSave()
    },
    getGameData(): GameData {
      return gameData
    },
    hasUnsavedMapChanges(): boolean {
      return hasUnsavedMapChanges()
    },
    saveMapNow(): Promise<boolean> {
      return saveMapNow()
    },
    discardMapChanges(): void {
      discardMapChanges()
    },
    async setPlayerAppearance(appearance: NpcAppearance): Promise<void> {
      if (DEBUG.ASSETS) {
        console.log('[debug][assets] setPlayerAppearance', { set: appearance.set, layers: appearance.layers })
      }
      const loaded = await loadPlayerFrames(appearance, map.data.game)
      localAppearance = appearance
      playerFrames = loaded
      player.setExclusionZone(loaded.frames.footprint)
      game3d.addPlayer(loaded.frames, player.scaleX, player.scaleY)
    },
    setPlayerName(name: string): void {
      localPlayerName = name.trim().slice(0, 40)
      nameplates?.setName('local', localPlayerName || 'Moi')
    },
    setSelectedTile(tile: Cell | null): void {
      selectTile(tile)
    },
    getTileScripts: (cell: Cell): { walk: string; interact: string } => mapEditing.getTileScripts(cell),
    setTileScripts: (cell: Cell, slots: { walk: string; interact: string }): void => mapEditing.setTileScripts(cell, slots),
    paintScripts: (entries: Array<{ x: number; y: number; walk?: string; interact?: string }>): void => mapEditing.paintScripts(entries),
    async testTileScript(cell: Cell, floor: number, kind: 'walk' | 'interact'): Promise<boolean> {
      const script = (editorRunnerMap ?? map)
        .scriptsAt(cell.x, cell.y, floor)
        .find((item) => item.on === kind)
      if (!script) return false
      await runScript(script, editorRunner ?? scriptRunner)
      return true
    },
    setScriptBreakpoints,
    resumeScriptBreakpoint,
    stepScriptBreakpoint,
    stopScriptBreakpoint,
    async testFunction(
      name: string,
      args: Array<string | number | boolean | null> = [],
    ): Promise<boolean> {
      const runner = editorRunner ?? scriptRunner
      if (!runner.hasFunction(name)) return false
      try {
        return await runner.runFunction(name, api, args)
      } catch (error) {
        if (!(error instanceof ScriptContextCancelled)) {
          reportScriptError(`test ${name}`, error)
        }
        return true
      }
    },
    async runExpression(source: string): Promise<{ ok: boolean; value?: unknown; error?: string }> {
      try {
        const value = await (editorRunner ?? scriptRunner).runExpression(source, api)
        return { ok: true, value }
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }
      }
    },
    async testNpcScript(
      cell: Cell,
      floor: number,
      kind: 'npc-spawn' | 'npc-interact',
    ): Promise<boolean> {
      const visual = [...npcVisuals.values()].find((item) => {
        const position = npcCellOf(item)
        return position.x === cell.x && position.y === cell.y && item.floor === floor
      })
      if (!visual) return false
      if (kind === 'npc-spawn') {
        await runNpcMovement(visual, npcLoadGeneration)
        return true
      }
      await interactAt(cell.x, cell.y)
      return true
    },
    getScriptTiles: () => mapEditing.getScriptTiles(),
    getTitleTiles: () => mapEditing.getTitleTiles(),
    getSourceTiles: () => mapEditing.getSourceTiles(),
    getMapStartup: (): string => mapEditing.getMapStartup(),
    setMapStartup: (code: string): void => mapEditing.setMapStartup(code),
    setEditorMap: (editorMap: GameMap | null): void => {
      editorRunnerMap = editorMap
      compileEditorRunner()
    },
    getMapSource: (): string => mapEditing.getMapSource(),
    validateMapSource: (source: string): string | null => mapEditing.validateMapSource(source),
    applyMapSource: (source: string): string | null => mapEditing.applyMapSource(source),
    setIdeOpen(open: boolean): void {
      // The IDE can stay open on the original page while the game keeps
      // running in the floating window.
      if (open && floatingWindow.active) open = false
      ideOpen = open
      clearSelectionTimer()
      map.setInstanceVisible(!open)
      game3d.markDirty()
      gameActive = !open
      input.setEnabled(!open)
      input.reset()
      selectionVisible = selectedTile !== null
      updateActiveZ()
      renderOverlay()
      applyFocusArea()
      layoutUi()
      if (open) return
      releaseIdeWaiters()
      if (dirtyRuntimeWatches.size) scheduleRuntimeWatches()
      scheduleSelectionExpiry()
    },
    setGameplayHost(target: HTMLElement | null): void {
      const nextHost = target ?? host
      if (gameViewport.parentElement !== nextHost) nextHost.appendChild(gameViewport)
      viewportHost = nextHost
      observeViewportHost(viewportHost)
      resizeGameViewport()
      game3d.markDirty()
      if (!target) return
      ideOpen = false
      clearSelectionTimer()
      map.setInstanceVisible(true)
      gameActive = true
      input.setEnabled(true)
      input.reset()
      selectionVisible = selectedTile !== null
      updateActiveZ()
      renderOverlay()
      applyFocusArea()
      layoutUi()
      screen.canvas.focus()
    },
    getGameScript(): string {
      return gameCode
    },
    setGameScript(code: string): void {
      gameCode = code
      scriptRunner.compile(map, gameCode)
      compileEditorRunner()
    },
    async saveGameScript(code: string): Promise<boolean> {
      const parsed = parseGameSource(code, { player: playerVars, map: mapVars })
      if (parsed.error || !parsed.value) return false
      const payload = {
        script: parsed.value.script ? parsed.value.script.split('\n') : [],
        gamevars: parsed.value.gamevars,
        playervars: gameData.manifest?.playervars ?? {},
      }
      const fingerprint = canonicalJson(payload)
      if (fingerprint === lastScriptSaveFingerprint) return true
      const saved = await GameData.saveGameScriptFor(map.data.game, payload)
      if (!saved) return false
      lastScriptSaveFingerprint = fingerprint
      if (gameData.manifest) {
        gameData.manifest.gamevars = parsed.value.gamevars
        gameData.manifest.script = payload.script
      }
      for (const [name, value] of Object.entries(parsed.value.gamevars)) {
        if (!Object.prototype.hasOwnProperty.call(gameVars, name)) {
          gameVars[name] = value
        }
      }
      gameCode = buildGameSource(parsed.value.gamevars, parsed.value.script)
      scriptRunner.compile(map, gameCode)
      compileEditorRunner()
      return true
    },
    getUserSource(): string {
      return userCode
    },
    validateGameSource(code: string): string | null {
      return parseGameSource(code, { player: playerVars, map: mapVars }).error ?? null
    },
    validateUserSource(code: string): string | null {
      return parseUserSource(code, { game: gameVars, map: mapVars }).error ?? null
    },
    applyCurrentVariable,
    deleteCurrentVariable,
    applyCurrentInventory,
    async saveUserSource(code: string): Promise<boolean> {
      const parsed = parseUserSource(code, { game: gameVars, map: mapVars })
      if (parsed.error || !parsed.value) return false
      const payload = {
        script: gameData.manifest?.script ?? [],
        gamevars: gameData.manifest?.gamevars ?? {},
        playervars: parsed.value.playervars,
      }
      const fingerprint = canonicalJson(payload)
      if (fingerprint === lastScriptSaveFingerprint) return true
      const saved = await GameData.saveGameScriptFor(map.data.game, payload)
      if (!saved) return false
      lastScriptSaveFingerprint = fingerprint
      if (gameData.manifest) gameData.manifest.playervars = parsed.value.playervars
      for (const [name, value] of Object.entries(parsed.value.playervars)) {
        if (!Object.prototype.hasOwnProperty.call(playerVars, name)) playerVars[name] = value
      }
      userCode = buildUserSource(parsed.value.playervars)
      return true
    },
    getTileTitle: (cell: Cell): string => mapEditing.getTileTitle(cell),
    setTileSides: (cell: Cell, sides: CellSides): void => mapEditing.setTileSides(cell, sides),
    setTileIndoor: (cell: Cell, indoor: boolean): void => mapEditing.setTileIndoor(cell, indoor),
    setTileTitle: (cell: Cell, title: string): void => mapEditing.setTileTitle(cell, title),
    getPlayerCell(): { x: number; y: number } {
      return { x: player.cell.x, y: player.cell.y }
    },
    getNpcPlacements,
    getPlayerPlacement,
    getGameSize(): { width: number; height: number } {
      return { width: map.width, height: map.height }
    },
    getCurrentMap(): string {
      return map.data.id
    },
    getMapSpawn(): { x: number; y: number; floor: number } {
      return { ...map.data.spawn }
    },
    openEditingMap,
    closeEditingMap,
    getMaps(): Array<{ id: string; name: string }> {
      return gameData.maps.map((map) => ({ id: map.id, name: map.name }))
    },
    async createMapOption(input): Promise<string | null> {
      return gameData.createMapRecord(input)
    },
    duplicateMapOption(mapId, rawName) {
      return duplicateMapOption(mapId, rawName)
    },
    async deleteMapOption(mapId: string): Promise<boolean> {
      if (mapId === map.data.id) {
        const next = gameData.maps.find((item) => item.id !== mapId)
        if (!next) return false
        if (!(await switchMap(next.id, Number.NaN, Number.NaN))) return false
      }
      return gameData.deleteMapRecord(mapId)
    },
    async updateMapOption(input): Promise<boolean> {
      if (!canEdit) return false
      const name = input.name.trim()
      if (!name || name.length > 80) return false
      if (
        !Number.isInteger(input.width) || !Number.isInteger(input.height) ||
        input.width < 1 || input.width > 256 ||
        input.height < 1 || input.height > 256
      ) return false
      const apply = (source: MapData): MapData => {
        const base =
          input.width === source.size.x && input.height === source.size.y
            ? structuredClone(source)
            : resizeMapData(source, input.width, input.height, input.anchor).map
        base.name = name
        const music = input.music.trim()
        if (music) base.music = music
        else delete base.music
        if ('category' in input) {
          const category = input.category?.trim()
          if (category) base.category = category
          else delete base.category
        }
        if ('tags' in input) {
          const tags = (input.tags ?? []).map((tag) => tag.trim().toLowerCase()).filter(Boolean)
          if (tags.length) base.tags = [...new Set(tags)]
          else delete base.tags
        }
        if ('custom' in input) {
          if (input.custom && Object.keys(input.custom).length) base.custom = structuredClone(input.custom)
          else delete base.custom
        }
        return base
      }
      if (input.mapId === map.data.id) {
        if (!(await flushMapBeforeSwitch())) return false
        return Boolean(await gameData.saveMapData(apply(map.toData())))
      }
      const remoteMap = await gameData.loadMapData(input.mapId, { fresh: true })
      if (!remoteMap) return false
      return Boolean(await gameData.saveMapData(apply(remoteMap)))
    },
    markMapDocumentDirty(): void {
      markMapDirty()
    },
    teleportToMap(mapId: string, x: number, y: number, floor?: number): Promise<boolean> {
      if (DEBUG.PLAYER_MOVEMENT) {
        console.log('[debug][teleport] teleportToMap', {
          fromMap: map.data.id,
          fromX: player.cell.x,
          fromY: player.cell.y,
          fromFloor: player.floor,
          toMap: mapId,
          toX: x,
          toY: y,
          toFloor: floor,
        })
      }
      return switchMap(mapId, x, y, floor)
    },
    createTilePreviewRenderer(canvas: HTMLCanvasElement): TilePreviewRenderer {
      let cell: Cell = { x: 0, y: 0 }
      let previewFloor = 0
      let previewViewW = 96
      let previewViewH = 96
      const PREVIEW_VIEW_HEIGHT = 160
      const preview = createGame3D(map, tiles3d, canvas, () => previewFloor)
      const previewTilesConsumer = {
        setTiles(next: Tile3DMap): void {
          preview.setTiles(next)
        },
      }
      previewTilesConsumers.add(previewTilesConsumer)
      const resizePreview = (width: number, height: number): void => {
        const aspect = Math.max(0.1, width / Math.max(1, height))
        previewViewH = PREVIEW_VIEW_HEIGHT
        previewViewW = Math.max(96, Math.round(previewViewH * aspect))
        preview.setViewport(Math.round(previewViewW), Math.round(previewViewH))
      }
      resizePreview(96, 96)
      preview.addPlayer(playerFrames.frames, player.scaleX, player.scaleY)
      const previewNpcs = new Set<string>()
      const syncNpcs = (): void => {
        for (const [id, visual] of npcVisuals) {
          if (!previewNpcs.has(id)) {
            preview.addRemotePlayer(id, visual.frames, player.scaleX, player.scaleY)
            previewNpcs.add(id)
          }
          // L'aperçu éditeur montre la case de départ, jamais l'état runtime.
          const home = visual.home
          const px = (home.x + 0.5) * TILE
          const py = map.standY(home.x, home.y, home.floor)
          const dz = map.dzAtPoint(px, py, home.floor)
          preview.setRemotePlayer(id, px, py, home.floor, dz, 'down', 1)
        }
      }
      const apply = (): void => {
        syncNpcs()
        preview.setCenter(
          (cell.x + 0.5) * TILE,
          (map.height - 0.5 - cell.y) * TILE,
          previewFloor * FLOOR_HEIGHT,
        )
        preview.setPlayer(player.px, player.py, player.floor, player.dz, player.facing, player.frame)
        preview.render()
      }
      apply()
      return {
        setCell(next: Cell, nextFloor: number): void {
          cell = { x: next.x, y: next.y }
          previewFloor = nextFloor
          preview.markDirty()
          apply()
        },
        render(): void {
          syncNpcs()
          preview.render()
        },
        destroy(): void {
          previewTilesConsumers.delete(previewTilesConsumer)
          preview.destroy()
        },
        project(x: number, y: number, z: number): { x: number; y: number; visible: boolean } {
          return preview.projectToScreen(x, y, z)
        },
        resize(width: number, height: number): void {
          resizePreview(width, height)
        },
        cellAt(clientX: number, clientY: number, target: HTMLCanvasElement): Cell {
          const rect = target.getBoundingClientRect()
          if (rect.width <= 0 || rect.height <= 0) return { x: -1, y: -1 }
          const nx = (clientX - rect.left) / rect.width
          const ny = (clientY - rect.top) / rect.height
          const wx = (cell.x + 0.5) * TILE + (nx - 0.5) * previewViewW
          const wy =
            (map.height - 0.5 - cell.y) * TILE +
            ((ny - 0.5) * previewViewH) / GAME_ZOOM_Y
          return map.cellAt(wx, wy)
        },
      }
    },
    createMapPreviewRenderer(canvas: HTMLCanvasElement): MapViewRenderer {
      return createMapPreviewRendererWithMap(canvas, map, tiles3d)
    },
    async createMapPreviewRendererForMap(
      canvas: HTMLCanvasElement,
      mapId: string,
      mapData?: MapData,
    ): Promise<MapViewRenderer | null> {
      let document = gameData.getLoadedMapDocument(mapId)
      if (!document && mapId === map.data.id) {
        const ids = map.collectTileIds()
        await ensureTilesLoadedAndRefresh([...new Set([...ids.grounds, ...ids.decors])])
        return createMapPreviewRendererWithMap(canvas, map, tiles3d)
      }
      if (!document) document = await gameData.loadMapDocument(mapId) ?? undefined
      const started = performance.now()
      const loadStart = performance.now()
      const loaded = document?.map.toData() ?? mapData ?? await gameData.loadMapData(mapId)
      const loadMs = performance.now() - loadStart
      if (!loaded) return null
      const previewMap = document?.map ?? new GameMap(loaded)
      previewMap.setGameAssets(gameData.gameAssets)
      const ids = previewMap.collectTileIds()
      const neededIds = [...new Set([...ids.grounds, ...ids.decors])]
      const ensureStart = performance.now()
      await ensureTilesLoadedAndRefresh(neededIds)
      const ensureMs = performance.now() - ensureStart
      previewMap.setTileMetas(gameData.getTileMetas())
      if (DEBUG.MAP_LOAD_TIME) {
        console.log('[debug][map-load] preview renderer', {
          map: mapId,
          tileCount: gameData.tiles.tiles.size,
          loadMs: Math.round(loadMs),
          ensureMs: Math.round(ensureMs),
          totalMs: Math.round(performance.now() - started),
        })
      }
      return createMapPreviewRendererWithMap(canvas, previewMap, tiles3d)
    },
    getTileNpcs: (cell: Cell) => mapEditing.getTileNpcs(cell),
    setTileNpcHostile: (cell: Cell, hostile: boolean): void => mapEditing.setTileNpcHostile(cell, hostile),
    setTileNpcEngagement: (cell: Cell, engage: number, action: string): void => mapEditing.setTileNpcEngagement(cell, engage, action),
    setTileNpc: (cell: Cell, characterId: string): void => mapEditing.setTileNpc(cell, characterId),
    paintNpcs: (cells: Cell[], characterId: string | null, options = {}): void => mapEditing.paintNpcs(cells, characterId, options),
    removeTileNpc: (cell: Cell): void => mapEditing.removeTileNpc(cell),
    setTileNpcScripts: (cell: Cell, slots: { interact: string; movement: string }): void => mapEditing.setTileNpcScripts(cell, slots),
    refreshNpcs: (): Promise<void> => mapEditing.refreshNpcs(),
    getTileInfo: (cell: Cell): TileInfo => mapEditing.getTileInfo(cell),
    setTileStartData: (cell: Cell, key: string, value: unknown): void => mapEditing.setTileStartData(cell, key, value),
    setTileCategory: (cell: Cell, category: string | undefined): void => mapEditing.setTileCategory(cell, category),
    setTileTags: (cell: Cell, tags: string[]): void => mapEditing.setTileTags(cell, tags),
    setTileCustom: (cell: Cell, custom: Record<string, unknown> | undefined): void => mapEditing.setTileCustom(cell, custom),
    paintTileData: (cells: Cell[], data: Record<string, unknown> | null): void => mapEditing.paintTileData(cells, data),
    removeTileStartData: (cell: Cell, key: string): void => mapEditing.removeTileStartData(cell, key),
    setTileData: (cell: Cell, key: string, value: unknown): Promise<void> =>
      mapEditing.setTileData(cell, key, value),
    removeTileData: (cell: Cell, key: string): Promise<void> =>
      mapEditing.removeTileData(cell, key),
    removeRuntimeDecor: (cell: Cell): Promise<void> =>
      mapEditing.removeRuntimeDecor(cell),
    getGameTiles: (): GameTileSummary[] => mapEditing.getGameTiles(),
    getEffectAssets() {
      return screenEffects.list()
    },
    registerGameEffect(effect) {
      screenEffects.registerGameEffect(effect)
    },
    unregisterGameEffect(id) {
      screenEffects.unregisterGameEffect(id)
    },
    getScriptItems() {
      return gameData.items.map((item) => ({
        id: item.id,
        name: item.name,
        desc: item.desc,
        category: item.category,
        iconUrl: assets.icons[parseIconRef(item.icon ?? item.id).id],
      }))
    },
    getScriptVariables(): ScriptVariableOption[] {
      const variables: ScriptVariableOption[] = []
      const add = (
        group: string,
        value: string,
        label = value,
        description?: string,
        currentValue?: string,
      ): void => {
        variables.push({ group, value, label, description, currentValue })
      }
      const sortedNames = (record: Record<string, unknown>): string[] =>
        Object.keys(record).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }))
      const valuePreview = (value: unknown): string => {
        const type = value === null
          ? 'null'
          : Array.isArray(value)
            ? 'list'
            : typeof value === 'number'
              ? 'number'
              : typeof value === 'string'
                ? 'string'
                : typeof value === 'boolean'
                  ? 'boolean'
                  : 'object'
        let rendered: string
        try {
          rendered = JSON.stringify(value) ?? String(value)
        } catch {
          rendered = String(value)
        }
        if (rendered.length > 64) rendered = `${rendered.slice(0, 61)}...`
        return `${type} ${rendered}`
      }

      for (const name of sortedNames(gameVars)) {
        if (name === 'savedSlots') continue
        const current = valuePreview(gameVars[name])
        add(
          'Game',
          `game.${name}`,
          name,
          `Game variable\nShared by all players.\nCurrent value: ${current}`,
          current,
        )
      }
      for (const name of sortedNames(playerVars)) {
        if (name === 'player') continue
        const current = valuePreview(playerVars[name])
        add(
          'Player',
          `player.${name}`,
          name,
          `Player variable\nCurrent value: ${current}`,
          current,
        )
      }
      for (const name of sortedNames(mapVars)) {
        const current = valuePreview(mapVars[name])
        add(
          'Map',
          `map.${name}`,
          name,
          `Map variable\nFor this map.\nCurrent value: ${current}`,
          current,
        )
      }
      for (const name of sortedNames(scriptGameConsts)) {
        const current = valuePreview(scriptGameConsts[name])
        add(
          'Constants',
          `gameConsts.${name}`,
          name,
          `Game constant\nNever changes.\nValue: ${current}`,
          current,
        )
      }
      for (const [name, tile] of Object.entries(map.data.namedTiles ?? {}).sort(([a], [b]) =>
        a.localeCompare(b, 'en', { sensitivity: 'base' }),
      )) {
        add(
          'Constants',
          name,
          name,
          `Named tile\nPosition: (${tile.x}, ${tile.y}), floor ${tile.floor}\nRead with: tile.x, tile.y, tile.floor`,
        )
      }
      for (const npc of [...(gameData.npcs ?? [])].sort((a, b) =>
        (a.name || a.id).localeCompare(b.name || b.id, 'en', { sensitivity: 'base' }),
      )) {
        if (!npc.id) continue
        const kind = npc.kind === 'char' ? 'Unique character' : 'Monster / NPC'
        add(
          'Characters',
          npc.id,
          npc.name || npc.id,
          `${kind} "${npc.name || npc.id}"\nId: ${npc.id}\nRead variables with getNpcVars("${npc.id}")`,
        )
      }
      for (const item of [...gameData.items].sort((a, b) =>
        (a.name || a.id).localeCompare(b.name || b.id, 'en', { sensitivity: 'base' }),
      )) {
        const quantity = state.items.find((entry) => entry.id === item.id)?.qty ?? 0
        const label = item.name || item.id
        const itemText = item.desc || label
        add(
          'Items',
          `bag.${item.id}`,
          label,
          `bag.${item.id} (Item: ${itemText})\ncount in the inventory (${quantity} currently)`,
          valuePreview(quantity),
        )
      }
      return variables
    },
    play(id, options) {
      playAsset(id, options)
    },
    stop(id, options) {
      stopAsset(id, options)
    },
    async loadGameCatalog(): Promise<boolean> {
      const loaded = await gameData.loadAssetCatalog()
      if (loaded) await refreshGameTiles()
      return loaded
    },
    hasAssetCatalog(): boolean {
      return gameData.hasAssetCatalog()
    },
    async ensureGameTilesLoaded(ids): Promise<void> {
      await ensureTilesLoadedAndRefresh(ids)
    },
    getAudioAssets(): GameAudioAsset[] {
      return gameData.audio
    },
    nextAudioId(kind: GameAudioKind): string {
      const taken = new Set(gameData.audio.map((asset) => asset.id))
      let index = 1
      while (taken.has(`${kind}_${index}`)) index += 1
      return `${kind}_${index}`
    },
    async saveAudioAsset(meta: GameAudioAsset): Promise<GameAudioAsset | null> {
      const saved = await gameData.saveAudio(meta)
      if (!saved) return null
      audio.setAssets(gameData.audio)
      return saved
    },
    async deleteAudioAsset(kind: GameAudioKind, id: string): Promise<boolean> {
      const deleted = await gameData.deleteAudio(kind, id)
      if (!deleted) return false
      audio.setAssets(gameData.audio)
      return true
    },
    getLoadedTiles() {
      return [...tiles.tiles.values()].map((tile) =>
        gameTileInfoFromMeta(tile.meta, assetUrl(tile.meta.id)),
      )
    },
    getTileCatalog() {
      return gameData.getTileCatalog()
    },
    getGameAssets(): GameAsset[] {
      return map.getGameAssets()
    },
    nextAssetId(kind): string {
      return map.nextAssetId(kind, tiles.tiles.keys())
    },
    async createGameAsset(input): Promise<GameAsset | null> {
      const id = map.nextAssetId(input.kind, tiles.tiles.keys())
      const width = input.width ?? TILE
      const height = input.height ?? TILE
      const nextKind = input.mapUsages?.[0]?.type ?? input.kind
      const variantCollisions =
        nextKind === 'ground' || !input.variantCollisions?.length
          ? undefined
          : input.variantCollisions
      const meta: CodefunTileMeta = {
        format: 'codefun-tile@1',
        id,
        name: input.name.trim().slice(0, 40) || id,
        kind: nextKind,
        ...(input.layer ? { layer: input.layer } : {}),
        ...(input.role ? { role: input.role } : {}),
        ...(input.autotile ? { autotile: input.autotile } : {}),
        collision: nextKind === 'ground' ? false : input.collision ?? false,
        ...(variantCollisions ? { variantCollisions } : {}),
        orientation:
          input.orientation ??
          (nextKind === 'ground' ? 'horizontal' : 'vertical'),
        ...(input.mapUsages ? { mapUsages: input.mapUsages } : {}),
        ...(input.tags?.length ? { tags: input.tags } : {}),
        ...(input.category ? { category: input.category } : {}),
        ...(input.custom && Object.keys(input.custom).length ? { custom: input.custom } : {}),
        ...(input.mapUsage === false ? { mapUsage: false } : {}),
        tileCenter: input.tileCenter
          ? { ...input.tileCenter }
          : { x: TILE / 2, y: TILE / 2 },
        footprint: [Math.ceil(width / TILE), Math.ceil(height / TILE)],
        w: width,
        h: height,
        anim: 1,
        variants: input.variants ?? 1,
        ...(input.kind === 'ground' && input.walkSound ? { walkSound: input.walkSound } : {}),
        ...(input.walkCost !== undefined
          ? { walkCost: Math.min(1000, Math.max(1, Math.round(input.walkCost))) }
          : {}),
        ...(input.fps ? { fps: input.fps } : {}),
        ...(input.loop !== undefined ? { loop: input.loop } : {}),
        ...(input.dither ? { dither: input.dither } : {}),
        ...(input.shadow ? { shadow: input.shadow } : {}),
        ...(input.shoreFoam ? { shoreFoam: input.shoreFoam } : {}),
      }
      if (DEBUG.ASSETS) {
        console.log('[debug][assets] createGameAsset', { id, meta })
      }
      const saved = await gameData.saveAsset(meta, input.png)
      if (!saved) return null
      bumpAsset(id)
      registerTile(await gameData.reloadTile(id) ?? await loadCodefunTile(assetDir(), id))
      syncMapTileMetas()
      // Le renderer 3D garde ses propres textures : on les reconstruit.
      void refreshGameTiles()
      return map.addGameAsset({
        id,
        name: saved.name,
        tags: meta.tags,
        colors: saved.colors,
        solid: saved.solid,
        kind: saved.kind,
      })
    },
    async updateGameAsset(id, input): Promise<GameAsset | null> {
      const current = map.getGameAsset(id)
      if (!current) return null
      const tile = tiles.get(id) ?? ((await gameData.ensureTileLoaded(id)) ? tiles.get(id) : undefined)
      if (!tile) return null

      const meta = tile.meta
      const nextW = input.width ?? meta.w
      const nextH = input.height ?? meta.h
      const nextKind = input.mapUsages?.[0]?.type ?? input.kind ?? current.kind
      const nextVariantCollisions =
        nextKind === 'ground'
          ? undefined
          : input.variantCollisions !== undefined
            ? input.variantCollisions.length
              ? input.variantCollisions
              : undefined
            : meta.variantCollisions
      if (DEBUG.ASSETS) {
        console.log('[debug][assets] updateGameAsset', { id, input })
      }
      const nextMeta: CodefunTileMeta = {
        ...meta,
        w: nextW,
        h: nextH,
        footprint: [Math.ceil(nextW / TILE), Math.ceil(nextH / TILE)],
        name: (input.name ?? current.name).trim().slice(0, 40) || id,
        kind: nextKind,
        ...(input.layer !== undefined ? { layer: input.layer || undefined } : {}),
        ...(input.role !== undefined ? { role: input.role || undefined } : {}),
        ...(input.autotile !== undefined ? { autotile: input.autotile || undefined } : {}),
        collision:
          nextKind === 'ground' ? false : input.collision ?? meta.collision ?? false,
        variantCollisions: nextVariantCollisions,
        ...(input.variants ? { variants: input.variants } : {}),
        ...(input.orientation
          ? { orientation: input.orientation }
          : nextKind === 'ground'
            ? { orientation: 'horizontal' as const }
            : {}),
        ...(input.tags !== undefined ? { tags: input.tags } : {}),
        ...(input.category !== undefined ? { category: input.category || undefined } : {}),
        ...(input.custom !== undefined
          ? { custom: input.custom && Object.keys(input.custom).length ? input.custom : undefined }
          : {}),
        ...(input.mapUsage !== undefined ? { mapUsage: input.mapUsage } : {}),
        ...(input.mapUsages ? { mapUsages: input.mapUsages } : {}),
        ...(input.tileCenter !== undefined
          ? { tileCenter: input.tileCenter ? { ...input.tileCenter } : undefined }
          : {}),
        ...(nextKind === 'ground' && input.walkSound !== undefined
          ? { walkSound: input.walkSound || undefined }
          : {}),
        ...(input.walkCost !== undefined
          ? { walkCost: Math.min(1000, Math.max(1, Math.round(input.walkCost))) }
          : {}),
        ...(input.fps !== undefined ? { fps: input.fps } : {}),
        ...(input.loop !== undefined ? { loop: input.loop } : {}),
        ...(input.dither ? { dither: input.dither } : {}),
        shadow: input.shadow,
        shoreFoam: input.shoreFoam || undefined,
      }
      const saved = await gameData.saveAsset(nextMeta, input.png ?? tile.blob)
      if (!saved) return null

      // Ne pas détruire l'ancienne texture : les sprites en cours la remplacent,
      // et l'ancienne est libérée au prochain rebuild du rendu.
      bumpAsset(id)
      tiles.tiles.delete(id)
      registerTile(await gameData.reloadTile(id) ?? await loadCodefunTile(assetDir(), id))
      syncMapTileMetas()
      game.refresh()
      return map.updateGameAsset(id, {
        name: saved.name,
        tags: nextMeta.tags,
        colors: saved.colors,
        solid: saved.solid,
      })
    },
    async deleteGameAsset(id: string): Promise<boolean> {
      const current = map.getGameAsset(id)
      const tile = tiles.get(id)
      if (!current && !tile) return false
      const deleted = await gameData.deleteAsset(id)
      if (!deleted) return false
      bumpAsset(id)
      tiles.tiles.delete(id)
      map.removeGameAsset(id)
      syncMapTileMetas()
      game.refresh()
      return true
    },
    setDz: (cell: Cell, dz: DzValue | null): void => mapEditing.setDz(cell, dz),
    paintDz: (cells: Cell[], dz: DzValue | null): void => mapEditing.paintDz(cells, dz),
    setGround: (cell: Cell, ground: string): void => mapEditing.setGround(cell, ground),
    setDecor: (cell: Cell, decor: string | null): void => mapEditing.setDecor(cell, decor),
    setWallExt: (cell: Cell, wall: string | null): void => mapEditing.setWallExt(cell, wall),
    setWallInt: (cell: Cell, wall: string | null): void => mapEditing.setWallInt(cell, wall),
    setRoof: (cell: Cell, roof: string | null): void => mapEditing.setRoof(cell, roof),
    setSurface: (cell: Cell, surface: string | null): void => mapEditing.setSurface(cell, surface),
    setSurfaceVariant: (cell: Cell, variant: number): void => mapEditing.setSurfaceVariant(cell, variant),
    setGroundVariant: (cell: Cell, variant: number): void => mapEditing.setGroundVariant(cell, variant),
    setDecorVariant: (cell: Cell, variant: number): void => mapEditing.setDecorVariant(cell, variant),
    setDecorTint: (cell: Cell, tint: string | null): void => mapEditing.setDecorTint(cell, tint),
    setDecorFlip: (cell: Cell, flip: FlipMode | null): void => mapEditing.setDecorFlip(cell, flip),
    setLayerTint: (cell: Cell, layer: MapLayer, tint: string | null): void => mapEditing.setLayerTint(cell, layer, tint),
    setLayerFlip: (cell: Cell, layer: MapLayer, flip: FlipMode | null): void => mapEditing.setLayerFlip(cell, layer, flip),
    setLayerOffset: (cell: Cell, layer: MapLayer, offset: TileOffset | null): void => mapEditing.setLayerOffset(cell, layer, offset),
    setLayerVariant: (cell: Cell, layer: MapLayer, variant: number): void => mapEditing.setLayerVariant(cell, layer, variant),
    removeLayer: (cell: Cell, layer: MapLayer): void => mapEditing.removeLayer(cell, layer),
    setWallExtVariant: (cell: Cell, variant: number): void => mapEditing.setWallExtVariant(cell, variant),
    setWallIntVariant: (cell: Cell, variant: number): void => mapEditing.setWallIntVariant(cell, variant),
    setRoofVariant: (cell: Cell, variant: number): void => mapEditing.setRoofVariant(cell, variant),
  }

  if (import.meta.env.DEV) {
    ;(window as Window & { __codefun?: unknown }).__codefun = Object.assign(gameHandle, {
      player,
      map,
      bag: state,
      gamevars: gameVars,
      playervars: playerVars,
      inventory,
      snapshot: () => ({
        map: map.data.id,
        player: {
          x: player.cell.x,
          y: player.cell.y,
          floor: player.floor,
          facing: player.facing,
        },
        bag: {
          items: state.items.map((item) => ({ ...item })),
          gold: state.gold,
          activeTool: state.activeTool,
        },
        gamevars: { ...gameVars },
        playervars: { ...playerVars },
      }),
      playerCell: () => player.cell,
      walking: () => walk !== null,
      dialogueOpen: () => dialogue.open,
      camera: () => ({ x: camera.x, y: camera.y }),
      selectedTile: () => selectedTile,
      selectionVisible: () => selectionVisible,
      surface: (x: number, y: number) => getSurface({ x, y }),
      paintMode: () => ideOpen,
      cellAt: (x: number, y: number) => tileAtClient(x, y),
    })
  }

  return gameHandle
}
