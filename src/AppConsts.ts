/** Vertical game zoom (Y only): 2 = twice as tall on screen. */
export const GAME_ZOOM_Y = 1

/** Player camera zoom range and default. */
export const PLAYER_ZOOM_MIN = 1
export const PLAYER_ZOOM_MAX = 4
export const PLAYER_ZOOM_DEFAULT = 2

/** Tiles guaranteed on the shorter screen side at the default zoom. */
export const GAME_TILES_DEFAULT = 7

export const PLAYER_SCALEX = 1.
// Les frames joueur sont désormais en 32×64 : 1 conserve la taille visible.
export const PLAYER_SCALEY = 1.

/** Debug output is only allowed on a local development host. */
function isLocalDebugHost(): boolean {
  if (typeof window === 'undefined') return false
  const host = window.location.hostname
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]'
}

const DEBUG_HOST = isLocalDebugHost()
const DEBUG_ALL = false
const debugSwitch = (enabled: boolean): boolean => DEBUG_HOST && (DEBUG_ALL || enabled)

/** Central debug switches. Keep false in normal play unless investigating. */
export const DEBUG = {
  PATHFINDING: debugSwitch(false),
  PLAYER_MOVEMENT: debugSwitch(false),
  SCRIPTS: debugSwitch(false),
  INTERACTION: debugSwitch(false),
  NPC: debugSwitch(false),
  COLLISION: debugSwitch(false),
  Z_ORDER: debugSwitch(false),
  PRIMITIVES: debugSwitch(false),
  PRESENCE: debugSwitch(false),
  NETWORK: debugSwitch(false),
  ASSETS: debugSwitch(false),
  MAP_LOAD_TIME: debugSwitch(false),
  SAVE: debugSwitch(false),
  EXCLUSION_ZONES: debugSwitch(false),
  PNJ_VISION: debugSwitch(false),
  LOG_NPC_PAUSE_RESUME: debugSwitch(false),
  AST: debugSwitch(false),
  PARSING: debugSwitch(false),
  SHADOW: debugSwitch(false),
  PIP: debugSwitch(false),
  VERBOSE_STARTUP: debugSwitch(true),
}

export type DebugFlags = typeof DEBUG;

export const TILE = 32

/** Common range for character combat stats and current HP/mana. */
export const MAX_ENTITY_STAT = 100

/** Single game font (outside the IDE). */
export const GAME_FONT = 'Pixel Operator'
export const GAME_FONT_FILE = 'fonts/PixelOperator8.ttf'
/** Shared UI size for HUD, dialogs, inventory, menu and chat. */
export const GAME_FONT_SIZE = 10

/** Hard outline for text drawn directly over the game (floating names). */
export const PIXEL_TEXT_SHADOW =
  '1px 0 0 #050710, -1px 0 0 #050710, 0 1px 0 #050710, 0 -1px 0 #050710, 1px 1px 0 #050710, -1px -1px 0 #050710, 1px -1px 0 #050710, -1px 1px 0 #050710'

/** Floor height in game units (2 tiles). */
export const FLOOR_HEIGHT = 64

/** Wall thickness in game pixels, shared by rendering and collision. */
export const WALL_WIDTH = 6

/** Default tile-middle line for vertical sprites (pixels from the frame bottom). */
export const DEFAULT_TILE_MIDDLE_VERTICAL = 16

/** Default tile-middle line for horizontal placement. */

/** Default image-space exclusion zone for every character skin. */
export const DEFAULT_CHAR_EXCLUSION_ZONE = { x: 8, y: 0, w: 17, h: 17 }

/** Default tile-middle line for character skins. */
export const DEFAULT_CHAR_TILE_MIDDLE = 3

/** Per-tile visual/geometry offset bounds, in pixels/game units. */
export const TILE_OFFSET_MIN = -16
export const TILE_OFFSET_MAX = 16

/** Local ground elevation step in game units (quarter tile). */
export const DZ_STEP = 8

/** Échelle horizontale du preview d'enveloppe sonore : 1 seconde = 600 px. */
export const SOUND_ENVELOPE_PX_PER_SECOND = 600

/** Échelle verticale du preview d'enveloppe sonore : 1 unité de volume = 100 px. */
export const SOUND_ENVELOPE_PX_PER_VOLUME = 100

/** Amplitude maximale des paramètres de volume ZzFX. */
export const SOUND_VOLUME_MAX = 2

/** Minimum local elevation in game units (five tiles below the floor). */
export const MIN_DZ = -160

/** Maximum local elevation in game units (five tiles above the floor). */
export const MAX_DZ = 160

/** Floor label: five basements, ground floor, five upper floors. */
export function floorLabel(floor: number): string {
  if (floor === 0) return 'Ground floor'
  if (floor < 0) return `Basement ${-floor}`
  return floor === 1 ? '1st' : `${floor}th`
}

/** Floors offered in the IDE, from deepest to highest. */
export const EDIT_FLOORS = Array.from({ length: 11 }, (_, index) => {
  const floor = 5 - index
  return { value: floor, label: floorLabel(floor) }
})

/**
 * Logical view size for a host aspect ratio. At PLAYER_ZOOM_DEFAULT, the
 * shorter side shows GAME_TILES_DEFAULT tiles and the longer side follows
 * the host aspect ratio.
 */
export function resolveViewSize(
  hostWidth: number,
  hostHeight: number,
): { width: number; height: number } {
  const shortSide = GAME_TILES_DEFAULT * TILE * PLAYER_ZOOM_DEFAULT
  const aspect = hostWidth > 0 && hostHeight > 0 ? hostWidth / hostHeight : 1
  return aspect >= 1
    ? { width: Math.round(shortSide * aspect), height: shortSide }
    : { width: shortSide, height: Math.round(shortSide / aspect) }
}

const screenWidth = typeof window !== 'undefined' && window.screen.width > 0
  ? window.screen.width
  : 1
const screenHeight = typeof window !== 'undefined' && window.screen.height > 0
  ? window.screen.height
  : 1
const screenSize = resolveViewSize(screenWidth, screenHeight)

/** Screen-aspect view used by previews and Picture-in-Picture. */
export const SCREEN_VIEW_W = screenSize.width
export const SCREEN_VIEW_H = screenSize.height

/** Runtime view for the current game host, updated on resize and host change. */
export let VIEW_W = SCREEN_VIEW_W
export let VIEW_H = SCREEN_VIEW_H

export function setViewSize(width: number, height: number): void {
  VIEW_W = Math.max(1, Math.round(width))
  VIEW_H = Math.max(1, Math.round(height))
}



/**
 * Pixel-art rendering: nearest filtering, no antialiasing and
 * `image-rendering: pixelated` canvases. Set to false for smooth rendering.
 */
export const PIXEL_ART = true

/** Character display scale in tiles: width (x) and height (y). */

export const PLAYER_SPEED = 84
/** Camera convergence speed behind the player. */
export const CAMERA_FOLLOW_SMOOTHING = 5
/** Transition speed when a dialog changes the camera framing. */
export const CAMERA_DIALOG_SMOOTHING = 2
/** Delay before walking when the requested direction differs from facing. */
export const TURN_IN_PLACE_DELAY = 0.12
/** Maximum lateral nudge to step around an obstacle a few pixels wide. */
export const PLAYER_LATERAL_NUDGE = 12

/** Corpses stay passable, but paths avoid walking over them when possible. */
export const CORPSE_WALK_COST = 40

/** Visual offset applied to dead actor sprites. */
export const CORPSE_OFFSET = { x: 0, y: -16, z: 0 }
