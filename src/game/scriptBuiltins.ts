/**
 * Runtime names provided by the script language.
 * User variables, constants, and functions cannot redeclare them: builtins
 * always remain available.
 *
 * Descriptions are user-facing and appear in reserved-name error messages.
 */
export const SCRIPT_BUILTIN_DESCRIPTIONS = {
  player: "current player data",
  pnj: "current NPC in an NPC script",
  bag: "player inventory",
  screen: "player position on screen",
  camera: "moves and follows the camera",
  gameConsts: "global game constants",
  tile: "tile reference",
  game: "global game variables",
  map: "current map variables",
  user: "player variables",
  message: "shows a blocking dialog",
  say: "shows a temporary speech bubble",
  think: "shows a temporary thought bubble",
  notice: "shows a temporary action message",
  log: "writes a message to the code editor logs",
  play: "plays an audio or effect",
  stop: "stops one audio or all audios",
  volume: "reads or sets the user volume (music or sound)",
  wait: "waits for a delay in seconds",
  teleport: "teleports the player",
  give: "adds an item to the inventory",
  take: "removes an item from the inventory",
  has: "checks whether an item is present",
  item: "returns an item definition",
  itemsWithTag: "lists items with a tag",
  now: "returns the current timestamp in seconds",
  mapTiles: "lists the map tiles",
  setDecor: "changes a tile decor",
  setTitle: "shows a HUD title",
  readEvent: "reads a player event",
  send: "sends a player event",
  IDE: "opens the code editor",
  quit: "quits the game and returns to the start screen",
  restartGame: "restarts the current game from the beginning",
  t: 'translates text, e.g. t("text", "key")',
  raw: "protects text from automatic translation",
  prompt: "asks for text input",
  input: "asks for text input",
  ask: "asks a multiple-choice question",
  complete: "marks a level as complete",
  estTermine: "checks whether a level is complete",
  isVariant: "checks a tile variant",
  watch: "watches variables and calls a callback",
  hud: "creates a scriptable HUD",
  dialog: "creates a dynamic dialog window",
  random: "returns a random number",
  range: "generates a sequence of integers",
  len: "returns the length of a string or array",
  min: "returns the smallest value",
  max: "returns the largest value",
  ceil: "rounds up to the nearest integer",
  floor: "rounds down to the nearest integer",
  round: "rounds to the nearest integer",
  walk: "makes the NPC walk by an offset",
  walkTo: "makes the NPC walk to a tile",
  stepAway: "makes the player step back one tile",
  origin: "origin tile of the current NPC",
  deleteSave: "deletes the save",
  load: "loads the save",
  save: "saves the game",
  pause: "pauses the current NPC",
  reboot: "restarts the current NPC behavior",
  resume: "resumes the current NPC",
  spawnNpc: "spawns an NPC",
  despawnNpc: "removes an NPC",
  getNpcName: "returns an NPC name",
  getNpcVars: "returns an NPC's variables",
  setNpcVar: "sets an NPC variable",
  setNpcDead: "changes an NPC dead state",
  setNpcPaused: "pauses an NPC",
  resetNpcHome: "returns an NPC to its starting position",
  approachNpcToPlayer: "makes an NPC approach the player",
  faceNpcTowardPlayer: "turns an NPC toward the player",
  facePlayerToward: "turns the player toward a target",
  stepNpcAway: "makes an NPC step back",
  tiltNpc: "tilts an NPC",
  npcPortrait: "returns an NPC portrait",
  playerPortrait: "returns the player portrait",
} as const

export type ScriptBuiltinName = keyof typeof SCRIPT_BUILTIN_DESCRIPTIONS

export const SCRIPT_BUILTIN_NAMES = new Set(Object.keys(SCRIPT_BUILTIN_DESCRIPTIONS))

export function isScriptBuiltinName(name: string): name is ScriptBuiltinName {
  return Object.prototype.hasOwnProperty.call(SCRIPT_BUILTIN_DESCRIPTIONS, name)
}

export function getScriptBuiltinDescription(name: string): string | undefined {
  return isScriptBuiltinName(name) ? SCRIPT_BUILTIN_DESCRIPTIONS[name] : undefined
}

/** Formats a reserved name with its description for user-facing errors. */
export function formatScriptBuiltinName(name: string): string {
  const description = getScriptBuiltinDescription(name)
  return description ? `${name} (${description})` : name
}
