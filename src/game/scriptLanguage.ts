import { formatScriptBuiltinName, isScriptBuiltinName } from './scriptBuiltins.ts'

import { sourceOccurrenceKey, type TranslationContext, type TranslationEntry } from './i18n.ts'

/**
 * Mini-langage de scripts Codefun.
 *
 * Syntaxe actuelle : appels, variables, fonctions de carte, `if`/`else`
 * et affectations `tile.*`.
 * Les fonctions asynchrones (`message`, `give`, `teleport`, `wait`) sont attendues
 * automatiquement par l'interpréteur.
 */

export type ScriptScalar = string | number | boolean | null
export interface ScriptOptions {
  [key: string]: ScriptValue
}
export type ScriptValue = ScriptScalar | ScriptValue[] | ScriptOptions

export interface TileRef {
  x: number
  y: number
  floor: number
  /** Identifiant de carte ; absent = carte courante. */
  map?: string
}

/** Valeur dynamique exposée par un composant de dialogue (champ, bouton). */
export interface ScriptFlow {
  readonly __codefunFlow: true
  read(): unknown
}

/** Référence vivante vers une variable persistée (player/game/map). */
export interface ScriptVarFlow extends ScriptFlow {
  readonly __codefunVarScope: 'player' | 'game' | 'map' | 'library'
  readonly __codefunVarName: string
  /** Monde canonique quand la variable appartient à une librairie. */
  readonly __codefunVarModule?: string
}

/** Handle opaque d'un composant de dialogue. */
export interface ScriptHandle {
  readonly __codefunHandle: true
}

export type ScriptDialogAlign =
  | 'top-left' | 'top' | 'top-right'
  | 'left' | 'center' | 'right'
  | 'bottom-left' | 'bottom' | 'bottom-right'

export interface ScriptDialogOptions {
  /** Ancrage du panneau. `bottom` par défaut. */
  align?: ScriptDialogAlign
  /** Largeur du panneau en pixels logiques. */
  width?: number
  /** Hauteur du panneau en pixels logiques. */
  height?: number
  /** Marge en pixels logiques autour du panneau. */
  margin?: number
  /** `null` masque la barre de titre. */
  title?: string | null
  /** Conserve le HUD du joueur visible pendant la fenêtre. `false` par défaut. */
  playerHud?: boolean
}

export interface ScriptBubbleOptions {
  /** Display duration in seconds. Defaults to the reading time. */
  duration?: number
}

/** Objet du catalogue exposé en lecture aux scripts. */
export interface ScriptItem {
  readonly __codefunItem: true
  id: string
  name: string
  desc: string
  category?: string
  icon?: string
  /** URL résolue de l'icône, utilisable dans les composants de dialogue. */
  iconUrl?: string
  price?: number
  sellPrice?: number
  tags: string[]
  custom: Record<string, unknown>
}

/** Asset de tuile exposé en lecture aux scripts. */
export interface ScriptAsset {
  readonly __codefunAsset: true
  id: string
  name: string
  kind: string
  tags: string[]
  solid: boolean
  w?: number
  h?: number
  anim?: number
  variants?: number
}

/** Acteur PNJ manipulable depuis un script. */
export interface ScriptActor {
  id: string
  name: string
  x: number
  y: number
  floor: number
  map: string
  walkTo(x: number, y: number, options?: { speed?: number; face?: string; from?: string }): Promise<void>
  teleport(x: number, y: number, options?: { floor?: number; face?: string }): void
  face(direction: string): void
  /** Rotation du sprite dans son plan, en degres horaires. */
  tilt(degrees: number): void
  remove(): void
}

/** Portée explicite d'une variable racine. */
export type VariableScope = 'game' | 'player' | 'map'

export interface TeleportOptions {
  floor?: number
  map?: string
  /** Son à jouer au départ ; `null` pour silence. */
  sound?: string | null
}

export interface WalkOptions {
  /** Multiplicateur de vitesse, 1 par défaut. */
  speed?: number
  /** Orientation à prendre en arrivant. */
  face?: 'n' | 's' | 'e' | 'w' | 'up' | 'down' | 'left' | 'right'
}

export interface ScriptRef {
  ref: string
}

export type ScriptArg = ScriptValue | ScriptRef

export interface ScriptCall {
  name: string
  args: ScriptArg[]
}

export interface ScriptTest {
  call?: ScriptCall
  variable?: string
  tileProperty?: string
  negated?: boolean
  equals?: ScriptValue
}

export type ScriptExpr =
  | { kind: 'literal'; value: ScriptValue; start?: number }
  | { kind: 'variable'; name: string }
  | { kind: 'scopedVariable'; scope: VariableScope; name: string }
  | { kind: 'tile' }
  | { kind: 'tileProperty'; property: string }
  | { kind: 'tileData'; key: string }
  | { kind: 'member'; object: ScriptExpr; property: string }
  | { kind: 'index'; object: ScriptExpr; index: ScriptExpr }
  | { kind: 'array'; items: ScriptExpr[] }
  | { kind: 'object'; properties: Array<{ key: string; value: ScriptExpr }> }
  | { kind: 'call'; name: string; args: ScriptExpr[] }
  | { kind: 'method'; object: ScriptExpr; method: string; args: ScriptExpr[] }
  | { kind: 'unary'; operator: '!' | '-'; value: ScriptExpr }
  | { kind: 'binary'; operator: string; left: ScriptExpr; right: ScriptExpr }
  | { kind: 'ternary'; test: ScriptExpr; consequent: ScriptExpr; alternate: ScriptExpr }

export interface ScriptIf {
  type: 'if'
  condition: ScriptExpr
  then: ScriptStatement[]
  else?: ScriptStatement[]
}

export interface ScriptForOf {
  type: 'forOf'
  variable: string
  iterable: ScriptExpr
  body: ScriptStatement[]
}

export interface ScriptExprStatement {
  type: 'expr'
  expr: ScriptExpr
}

export interface ScriptReturn {
  type: 'return'
  value?: ScriptExpr
}

export interface ScriptBreak {
  type: 'break'
}

export interface ScriptContinue {
  type: 'continue'
}

export interface ScriptWhile {
  type: 'while'
  condition: ScriptExpr
  body: ScriptStatement[]
}

export interface ScriptSwitchCase {
  tests: ScriptExpr[]
  body: ScriptStatement[]
}

export interface ScriptSwitch {
  type: 'switch'
  value: ScriptExpr
  cases: ScriptSwitchCase[]
}

export interface ScriptDeclaration {
  type: 'declare'
  declaration: 'let' | 'const' | 'var'
  name: string
  value: ScriptExpr
}

export interface ScriptUpdate {
  type: 'update'
  name: string
  scope?: VariableScope
  operator: '+=' | '-=' | '*=' | '/=' | '++' | '--'
  value?: ScriptExpr
}

export interface ScriptTileAssignment {
  type: 'assignTile'
  property: string
  value: ScriptExpr
}

export interface ScriptTileDataAssignment {
  type: 'assignTileData'
  key: string
  value: ScriptExpr
}

export interface ScriptVarAssignment {
  type: 'assignVar'
  name: string
  scope?: VariableScope
  value: ScriptExpr
}

export interface ScriptNpcAssignment {
  type: 'assignNpc'
  property: string
  value: ScriptExpr
}

export type ScriptAssignmentOperator = '=' | '+=' | '-=' | '*=' | '/=' | '++' | '--'

export interface ScriptMemberAssignment {
  type: 'assignMember'
  object: ScriptExpr
  property: string
  operator: ScriptAssignmentOperator
  value?: ScriptExpr
}

export interface ScriptIndexAssignment {
  type: 'assignIndex'
  object: ScriptExpr
  index: ScriptExpr
  operator: ScriptAssignmentOperator
  value?: ScriptExpr
}

export interface ScriptFunction {
  type: 'function'
  name: string
  params: string[]
  body: ScriptStatement[]
  /** Monde qui a déclaré la fonction. Renseigné au chargement du script. */
  moduleId?: string
  /** Source runtime propriétaire, utilisée pour les breakpoints. */
  sourceKey?: string
  /** Environment captured when a function value is assigned as an override. */
  closureEnv?: ScriptEnvironment
}

type ScriptStatementNode =
  | ScriptCall
  | ScriptIf
  | ScriptForOf
  | ScriptWhile
  | ScriptSwitch
  | ScriptExprStatement
  | ScriptReturn
  | ScriptBreak
  | ScriptContinue
  | ScriptDeclaration
  | ScriptUpdate
  | ScriptTileAssignment
  | ScriptTileDataAssignment
  | ScriptVarAssignment
  | ScriptNpcAssignment
  | ScriptMemberAssignment
  | ScriptIndexAssignment
  | ScriptFunction

export type ScriptStatement = ScriptStatementNode & { line?: number }
export type ScriptAst = ScriptStatement[]

/** Le script a continué après un changement de contexte (PNJ déchargé, map changée). */
export class ScriptContextCancelled extends Error {
  constructor() {
    super('Invalid script context')
    this.name = 'ScriptContextCancelled'
  }
}

export interface ScriptRuntime {
  /** Clé de la source en cours d'exécution, pour les breakpoints. */
  breakpointKey?: string
  /** Manual console expression: run even while the IDE is open. */
  manual?: boolean
  message(text: string): Promise<void>
  /** Shows a temporary speech bubble above the current actor. */
  say?(text: string, options?: ScriptBubbleOptions): void
  /** Shows a temporary thought bubble above the current actor. */
  think?(text: string, options?: ScriptBubbleOptions): void
  /** Shows a temporary third-person action message under the player. */
  notice?(text: string, options?: ScriptBubbleOptions): void
  /** Writes a diagnostic message to the IDE log panel. */
  log?(text: string): void
  /** Shows a temporary speech bubble anchored above a tile. */
  tileSay?(tile: TileRef, text: string, options?: ScriptBubbleOptions): void
  /** Shows a temporary thought bubble anchored above a tile. */
  tileThink?(tile: TileRef, text: string, options?: ScriptBubbleOptions): void
  /** Shows a temporary square action message under a tile. */
  tileNotice?(tile: TileRef, text: string, options?: ScriptBubbleOptions): void
  /** Crée une fenêtre de formulaire utilisable par le script. */
  createDialog?(title: string | null, options?: ScriptDialogOptions): ScriptHandle
  /** Crée un HUD runtime non persistant, manipulable par le script. */
  createHud?(options?: ScriptOptions): ScriptHandle
  /** Renvoie une référence vivante vers une variable persistée. */
  getVarFlow?(scope: 'player' | 'game' | 'map', name: string): ScriptVarFlow | undefined
  /** Surveille des références de variables et rappelle le callback à chaque changement. */
  watch?(deps: ScriptFlow[], callback: () => void | Promise<void>): ScriptHandle
  give(
    id: string,
    options?: number | { qty?: number; message?: string; showName?: boolean },
  ): Promise<void>
  teleport(target: TileRef, options?: TeleportOptions): Promise<void>
  /** Joue un asset : audio, effet écran ou effet jeu. */
  play?(id: string, options?: number | ScriptOptions): void
  /** Current user volume for music or sound, from 0 to 1. */
  getVolume?(kind: 'music' | 'sound'): number
  /** Sets the user volume for music or sound, clamped to 0..1. */
  setVolume?(kind: 'music' | 'sound', value: number): void
  /** Changes the live volume override of a playing audio asset. */
  setAssetVolume?(id: string, value: number, options?: ScriptOptions): boolean
  /** Joue un effet ancré sur une case. */
  playAtTile?(tile: TileRef, id: string, options?: ScriptOptions): void
  /** Joue un effet jeu qui suit le joueur. */
  playerPlay?(id: string, options?: ScriptOptions): void
  /** Affiche un dialogue avec le portrait du joueur. */
  playerMessage?(text: string): Promise<void>
  /** Shows a temporary speech bubble above the player. */
  playerSay?(text: string, options?: ScriptBubbleOptions): void
  /** Shows a temporary thought bubble above the player. */
  playerThink?(text: string, options?: ScriptBubbleOptions): void
  /** Saisie libre avec le portrait du joueur. */
  playerInput?(text: string): Promise<string | null>
  /** Joue un effet jeu qui suit le PNJ courant. */
  npcPlay?(id: string, options?: ScriptOptions): void
  stop?(id?: string, options?: ScriptOptions): void
  /** Affiche un titre HUD persistant. Chaîne vide = masquer. */
  setTitle?(text: string): void
  currentFloor(): number
  /** Constantes globales de la partie, exposées comme `gameConsts`. */
  gameConsts?: Record<string, ScriptValue>
  /** Monde propriétaire du code en cours d'exécution. */
  moduleId?: string
  /** Runtime lié au monde d'une fonction appelée depuis un autre module. */
  forWorld?(worldId: string): ScriptRuntime
  /** Fonctions visibles depuis un monde : les siennes puis ses librairies. */
  functionsForWorld?(worldId: string): Map<string, ScriptFunction>
  /** Résout un alias de librairie déclaré par le monde courant. */
  resolveLibraryAlias?(alias: string): string | undefined
  /** Variable d'une librairie ciblée par un alias qualifié. */
  getLibraryVar?(alias: string, name: string): ScriptValue | TileRef | undefined
  setLibraryVar?(alias: string, name: string, value: ScriptValue | TileRef): Promise<void>
  getLibraryVarFlow?(alias: string, name: string): ScriptVarFlow | undefined
  /** Fonction d'une librairie ciblée par un alias qualifié. */
  getLibraryFunction?(alias: string, name: string): ScriptFunction | undefined
  /** Remplace une fonction de librairie pour la session en cours. */
  setLibraryFunction?(alias: string, name: string, fn: ScriptFunction): void
  getTileProperty(tile: TileRef, property: string): ScriptValue | ScriptAsset | undefined
  setTileProperty(tile: TileRef, property: string, value: ScriptValue | ScriptAsset): Promise<void>
  getTileData(tile: TileRef, key: string): ScriptValue | null
  setTileData(tile: TileRef, key: string, value: ScriptValue): Promise<void>
  revertTile(tile: TileRef): Promise<void>
  mapTiles(): TileRef[]
  now(): number
  getVar(name: string, scope?: VariableScope): ScriptValue | TileRef | undefined
  /** Tuile nommée de la carte courante, exposée comme constante. */
  getNamedTile?(name: string): TileRef | undefined
  /** Case de départ du PNJ courant, exposée comme `origin` dans ses scripts. */
  origin?: TileRef
  setVar(name: string, value: ScriptValue | TileRef, scope?: VariableScope): Promise<void>
  wait(seconds: number): Promise<void>
  /** Écarte l'acteur courant de `distance` pixels depuis le centre de sa case. */
  stepAway?(distance: number): Promise<void>
  /** Déplacement relatif d'un PNJ ; disponible seulement dans son script de déplacement. */
  walk?(dx: number, dy: number, options?: WalkOptions): Promise<void>
  /** Déplacement absolu d'un PNJ vers une case (coordonnées ou TileRef). */
  walkTo?(x: number, y: number, options?: WalkOptions): Promise<void>
  /** Contrôle du script de déplacement du PNJ courant. */
  npcPause?(): void
  npcResume?(): void
  npcReboot?(): Promise<void>
  /** Lecture d'une propriété du PNJ courant. */
  npcGetProperty?(name: string): ScriptValue | undefined
  /** Écriture d'une propriété du PNJ courant. */
  npcSetProperty?(name: string, value: ScriptValue): Promise<void>
  /** Variables runtime d'un PNJ, par nom ou id. */
  getNpcVars?(nameOrId: string): ScriptOptions | null
  /** Nom affiché d'un PNJ, par nom ou id runtime. */
  getNpcName?(nameOrId: string): string | null
  /** Écrit une variable runtime d'un PNJ, par nom ou id. */
  setNpcVar?(nameOrId: string, property: string, value: ScriptValue): Promise<boolean>
  /** Rotation du sprite du PNJ courant. */
  npcTilt?(degrees: number): void
  /** Retire le PNJ courant de la carte. */
  npcRemove?(): void
  /** Recrée le PNJ placé sur une case, même après un `pnj.remove()`. */
  spawnNpc?(x: number, y: number, floor?: number): Promise<boolean>
  /** Retire tous les PNJ correspondant à un personnage. */
  despawnNpc?(characterId: string): number
  /** Met en pause ou relance le script de déplacement d'un PNJ. */
  setNpcPaused?(
    nameOrId: string,
    paused: boolean,
    options?: { savePosition?: boolean },
  ): boolean
  /** Écarte un PNJ de sa case, face au joueur. */
  stepNpcAway?(nameOrId: string, distance?: number): Promise<boolean>
  /** Fait regarder le joueur vers un PNJ. */
  facePlayerToward?(nameOrId: string): boolean
  /** Fait regarder un PNJ vers le joueur. */
  faceNpcTowardPlayer?(nameOrId: string): boolean
  /** Déplace un PNJ jusqu'à une case adjacente au joueur. */
  approachNpcToPlayer?(nameOrId: string): Promise<boolean>
  /** Remet un PNJ survivant sur sa case de départ. */
  resetNpcHome?(nameOrId: string): Promise<boolean>
  /** Oriente le sprite d'un PNJ dans son plan, en degrés horaires. */
  tiltNpc?(nameOrId: string, degrees: number): boolean
  /** Marque un PNJ comme mort ou vivant. */
  setNpcDead?(nameOrId: string, dead: boolean): Promise<boolean>
  /** Attente de reprise entre deux instructions d'un script de déplacement. */
  beforeStep?(statement?: ScriptStatement, runtime?: ScriptRuntime, depth?: number): Promise<void>
  /** Vérifié avant chaque instruction : false annule proprement le script. */
  isValid?(): boolean
  has(id: string, qty?: number): boolean
  take(id: string, qty?: number): void
  /** Position courante du joueur, exposée comme `player.x/y/floor/map`. */
  playerPosition(): TileRef
  /** Data URL du portrait du joueur. */
  playerPortrait?(): Promise<string>
  /** Data URL du portrait du PNJ courant ou d'un PNJ ciblé. */
  npcPortrait?(nameOrId?: string): Promise<string>
  /** Envoie un événement au joueur local. */
  send?(type: string): void | Promise<void>
  /** Ouvre l'IDE. */
  openIde?(): void
  /** Quitte la partie et revient à l'écran de démarrage. */
  quit?(): void
  /** Redémarre la partie courante depuis le début. */
  restartGame?(): Promise<void>
  /** Lit le premier événement en attente correspondant aux types donnés. */
  readEvent?(...types: string[]): ScriptOptions | null
  /** Variables du joueur, fusionnées dans l'objet `player`. */
  playerVariables?(): Record<string, ScriptValue>
  /** Façade scriptable de `player`. */
  playerObject?(): unknown
  /** Déplacement du joueur vers une case, awaitable par le script. */
  playerWalkTo?(target: TileRef, options?: WalkOptions): Promise<void>
  /** Écarte le joueur de sa case dans la direction opposée à son regard. */
  playerStepAway?(distance?: number): Promise<void>
  /** Met le joueur en pause ou lui rend les commandes. */
  setPlayerPaused?(paused: boolean): void
  /** Rotation du sprite joueur dans son plan, en degres horaires. */
  tiltPlayer?(degrees: number): void
  /** Quantité d'un objet dans le sac. */
  bagGet?(id: string): number
  /** Identifiants des objets portant un tag. */
  itemsWithTag?(tag: string): string[]
  /** Objet du catalogue, ou null s'il n'existe pas. */
  item?(id: string): ScriptItem | null
  /** Sauvegarde nommée, stockée dans la gamevar `savedSlots`. */
  saveSlot?(name: string): Promise<boolean>
  /** Restaure une sauvegarde nommée. */
  loadSlot?(name: string): Promise<boolean>
  /** Supprime une sauvegarde nommée. */
  deleteSave?(name: string): Promise<boolean>
  /** Résout un alias de PNJ : `sage`, `garde`, etc. */
  getActor?(name: string): ScriptActor | ScriptActor[] | undefined
  /** Origine et taille de la vue, exposées comme `screen.x/y/width/height`. */
  screenPosition(): { x: number; y: number; width: number; height: number }
  /** Script handle for camera movement controls. */
  cameraObject?(): unknown
  /** Fonction visible depuis le monde racine du jeu, pour `game.foo()`. */
  getGameFunction?(name: string): ScriptFunction | undefined
  /** Traduit un texte. La clé explicite est optionnelle. */
  translate?(text: string, key?: string, occurrenceStart?: number, role?: string): string
  /** Sans tableau : oui/non booléen. Avec tableau : index 1..N. */
  ask(text: string, choices?: string[]): Promise<boolean | number | null>
  /** Saisie libre ; renvoie null si le joueur annule. */
  prompt(text: string): Promise<string | null>
  /** Marque un niveau terminé dans la variable joueur `niveauxTermines`. */
  complete(n: number): void
  /** Indique si un niveau est marqué terminé. */
  estTermine(n: number): boolean
  isVariant(x: number, y: number, variant: number, floor?: number): boolean
}

export interface ScriptEnvironment {
  tile?: TileRef
  values: Map<string, ScriptRuntimeValue>
  /** Environnement lexical parent pour les closures. */
  parent?: ScriptEnvironment
  /** Current function call depth, used by the debugger. */
  callDepth?: number
}

/** Fonction locale qui capture son environnement de définition. */
export interface ScriptClosure {
  readonly __codefunClosure: true
  readonly fn: ScriptFunction
  readonly env: ScriptEnvironment
}

function syntaxError(source: string, index: number, message: string): never {
  const line = source.slice(0, index).split('\n').length
  throw new Error(`Script line ${line}: ${message}`)
}

function skip(source: string, index: number): number {
  while (index < source.length) {
    const char = source[index]!
    if (/\s/.test(char) || char === ';') {
      index++
      continue
    }
    if (char === '/' && source[index + 1] === '/') {
      index += 2
      while (index < source.length && source[index] !== '\n') index++
      continue
    }
    break
  }
  return index
}

function readString(source: string, index: number): { value: string; next: number } {
  const quote = source[index]!
  if (quote !== "'" && quote !== '"' && quote !== '`') syntaxError(source, index, 'string expected')
  index++
  let value = ''
  while (index < source.length) {
    const char = source[index]!
    if (char === quote) return { value, next: index + 1 }
    if (char === '\\') {
      const escaped = source[index + 1]
      if (escaped === undefined) syntaxError(source, index, 'incomplete escape')
      if (escaped === 'n') { value += '\n'; index += 2; continue }
      if (escaped === 'r') { value += '\r'; index += 2; continue }
      if (escaped === 't') { value += '\t'; index += 2; continue }
      if (escaped === '0') { value += '\0'; index += 2; continue }
      if (escaped === '\\') { value += '\\'; index += 2; continue }
      if (escaped === "'" || escaped === '"' || escaped === '`') {
        value += escaped
        index += 2
        continue
      }
      if (escaped === 'x') {
        const hex = source.slice(index + 2, index + 4)
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) syntaxError(source, index, '\\xNN expected')
        value += String.fromCharCode(Number.parseInt(hex, 16))
        index += 4
        continue
      }
      if (escaped === 'u') {
        if (source[index + 2] === '{') {
          const close = source.indexOf('}', index + 3)
          if (close < 0) syntaxError(source, index, '\\u{...} unterminated')
          const hex = source.slice(index + 3, close)
          if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) syntaxError(source, index, '\\u{...} invalid')
          value += String.fromCodePoint(Number.parseInt(hex, 16))
          index = close + 1
          continue
        }
        const hex = source.slice(index + 2, index + 6)
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) syntaxError(source, index, '\\uNNNN expected')
        value += String.fromCharCode(Number.parseInt(hex, 16))
        index += 6
        continue
      }
      syntaxError(source, index, `unknown escape: \\${escaped}`)
    }
    value += char
    index++
  }
  syntaxError(source, index, 'unterminated string')
}

function readNumber(source: string, index: number): { value: number; next: number } {
  const match = /^-?(?:\d+\.?\d*|\.\d+)/.exec(source.slice(index))
  if (!match) syntaxError(source, index, 'number expected')
  return { value: Number(match[0]), next: index + match[0].length }
}

function startsWithWord(source: string, index: number, word: string): boolean {
  if (!source.startsWith(word, index)) return false
  const next = source[index + word.length]
  return next === undefined || !/[A-Za-z0-9_$]/.test(next)
}

function readIdentifier(source: string, index: number): { value: string; next: number } {
  const match = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(source.slice(index))
  if (!match) syntaxError(source, index, 'identifier expected')
  return { value: match[0], next: index + match[0].length }
}

function startsIdentifier(source: string, index: number): boolean {
  const char = source[index]
  return char !== undefined && /[A-Za-z_$]/.test(char)
}

function readLiteralPrefix(
  source: string,
  index: number,
): { value: ScriptValue; next: number } | null {
  if (startsWithWord(source, index, 'true')) return { value: true, next: index + 4 }
  if (startsWithWord(source, index, 'false')) return { value: false, next: index + 5 }
  const char = source[index]
  if (char === "'" || char === '"' || char === '`') return readString(source, index)
  if (char === '[') return parseArray(source, index)
  if (char === '{') return parseObject(source, index)
  if (char === '-' || (char !== undefined && /\d/.test(char))) return readNumber(source, index)
  return null
}

function readValue(source: string, index: number): { value: ScriptValue; next: number } {
  const literal = readLiteralPrefix(source, index)
  if (literal) return literal
  syntaxError(source, index, 'literal value expected')
}

function parseArray(source: string, index: number): { value: string[]; next: number } {
  const values: string[] = []
  index = skip(source, index + 1)
  while (index < source.length && source[index] !== ']') {
    index = skip(source, index)
    const char = source[index]
    if (char !== "'" && char !== '"' && char !== '`') {
      syntaxError(source, index, 'string expected in array')
    }
    const value = readString(source, index)
    values.push(value.value)
    index = skip(source, value.next)
    if (source[index] === ',') {
      index = skip(source, index + 1)
      continue
    }
    if (source[index] !== ']') syntaxError(source, index, 'expected `,` or `]`')
  }
  if (source[index] !== ']') syntaxError(source, index, 'expected `]`')
  return { value: values, next: index + 1 }
}

function parseObject(source: string, index: number): { value: ScriptOptions; next: number } {
  const value: ScriptOptions = {}
  index = skip(source, index + 1)
  while (index < source.length && source[index] !== '}') {
    index = skip(source, index)
    const char = source[index]
    let key: string
    if (char === "'" || char === '"' || char === '`') {
      const parsed = readString(source, index)
      key = parsed.value
      index = skip(source, parsed.next)
    } else {
      const parsed = readIdentifier(source, index)
      key = parsed.value
      index = skip(source, parsed.next)
    }
    if (source[index] !== ':') syntaxError(source, index, 'expected `:` in object')
    index = skip(source, index + 1)
    const parsedValue = readValue(source, index)
    value[key] = parsedValue.value
    index = skip(source, parsedValue.next)
    if (source[index] === ',') {
      index = skip(source, index + 1)
      continue
    }
    if (source[index] !== '}') syntaxError(source, index, 'expected `,` or `}`')
  }
  if (source[index] !== '}') syntaxError(source, index, 'expected `}`')
  return { value, next: index + 1 }
}

const BINARY_PRECEDENCE: Record<string, number> = {
  '||': 1,
  '&&': 2,
  '==': 3,
  '!=': 3,
  'in': 3,
  '<': 3,
  '<=': 3,
  '>': 3,
  '>=': 3,
  '+': 4,
  '-': 4,
  '*': 5,
  '/': 5,
  '%': 5,
}

function parsePrimaryExpression(source: string, index: number): { expr: ScriptExpr; next: number } {
  index = skip(source, index)
  const char = source[index]
  if (char === '!') {
    const value = parsePrimaryExpression(source, index + 1)
    return { expr: { kind: 'unary', operator: '!', value: value.expr }, next: value.next }
  }
  if (char === '-') {
    const value = parsePrimaryExpression(source, index + 1)
    return { expr: { kind: 'unary', operator: '-', value: value.expr }, next: value.next }
  }

  let expr: ScriptExpr
  let cursor: number
  if (char === '(') {
    const inner = parseExpression(source, index + 1)
    cursor = skip(source, inner.next)
    if (source[cursor] !== ')') syntaxError(source, cursor, 'expected `)`')
    expr = inner.expr
    cursor += 1
  } else if (char === '[') {
    const items: ScriptExpr[] = []
    cursor = skip(source, index + 1)
    if (source[cursor] !== ']') {
      for (;;) {
        const item = parseExpression(source, cursor)
        items.push(item.expr)
        cursor = skip(source, item.next)
        if (source[cursor] === ',') {
          cursor = skip(source, cursor + 1)
          continue
        }
        break
      }
    }
    if (source[cursor] !== ']') syntaxError(source, cursor, 'expected `]`')
    expr = { kind: 'array', items }
    cursor += 1
  } else if (char === '{') {
    const properties: Array<{ key: string; value: ScriptExpr }> = []
    cursor = skip(source, index + 1)
    while (cursor < source.length && source[cursor] !== '}') {
      const keyChar = source[cursor]
      let key: string
      if (keyChar === "'" || keyChar === '"' || keyChar === '`') {
        const parsed = readString(source, cursor)
        key = parsed.value
        cursor = skip(source, parsed.next)
      } else {
        const parsed = readIdentifier(source, cursor)
        key = parsed.value
        cursor = skip(source, parsed.next)
      }
      if (source[cursor] !== ':') syntaxError(source, cursor, 'expected `:` in object')
      const value = parseExpression(source, cursor + 1)
      properties.push({ key, value: value.expr })
      cursor = skip(source, value.next)
      if (source[cursor] === ',') {
        cursor = skip(source, cursor + 1)
        continue
      }
      break
    }
    if (source[cursor] !== '}') syntaxError(source, cursor, 'expected `}`')
    expr = { kind: 'object', properties }
    cursor += 1
  } else if (char === "'" || char === '"' || char === '`') {
    const value = readString(source, index)
    expr = { kind: 'literal', value: value.value, start: index }
    cursor = value.next
  } else if (char !== undefined && /\d/.test(char)) {
    const value = readNumber(source, index)
    expr = { kind: 'literal', value: value.value, start: index }
    cursor = value.next
  } else if (startsWithWord(source, index, 'true')) {
    expr = { kind: 'literal', value: true, start: index }
    cursor = index + 4
  } else if (startsWithWord(source, index, 'false')) {
    expr = { kind: 'literal', value: false, start: index }
    cursor = index + 5
  } else if (startsWithWord(source, index, 'null')) {
    expr = { kind: 'literal', value: null, start: index }
    cursor = index + 4
  } else {
    const identifier = readIdentifier(source, index)
    cursor = skip(source, identifier.next)
    if (
      (identifier.value === 'game' || identifier.value === 'map' || identifier.value === 'user') &&
      source[cursor] === '.'
    ) {
      const property = readIdentifier(source, skip(source, cursor + 1))
      cursor = skip(source, property.next)
      if (identifier.value === 'game' && source[cursor] === '(') {
        const call = parseCallArgs(source, cursor)
        expr = {
          kind: 'method',
          object: { kind: 'variable', name: 'game' },
          method: property.value,
          args: call.args,
        }
        cursor = call.next
      } else {
        expr = {
          kind: 'scopedVariable',
          scope: identifier.value === 'user' ? 'player' : identifier.value as VariableScope,
          name: property.value,
        }
      }
    } else if (source[cursor] === '(') {
      const call = parseCallArgs(source, cursor)
      expr = { kind: 'call', name: identifier.value, args: call.args }
      cursor = call.next
    } else {
      expr = { kind: 'variable', name: identifier.value }
    }
  }

  for (;;) {
    cursor = skip(source, cursor)
    if (source[cursor] === '.') {
      const property = readIdentifier(source, skip(source, cursor + 1))
      cursor = skip(source, property.next)
      if (source[cursor] === '(') {
        const call = parseCallArgs(source, cursor)
        expr = { kind: 'method', object: expr, method: property.value, args: call.args }
        cursor = call.next
      } else {
        expr = { kind: 'member', object: expr, property: property.value }
      }
      continue
    }
    if (source[cursor] === '[') {
      const indexExpr = parseExpression(source, cursor + 1)
      cursor = skip(source, indexExpr.next)
      if (source[cursor] !== ']') syntaxError(source, cursor, 'expected `]`')
      expr = { kind: 'index', object: expr, index: indexExpr.expr }
      cursor += 1
      continue
    }
    break
  }
  return { expr, next: cursor }
}

function parseCallArgs(source: string, open: number): { args: ScriptExpr[]; next: number } {
  const args: ScriptExpr[] = []
  let cursor = skip(source, open + 1)
  if (source[cursor] !== ')') {
    for (;;) {
      const arg = parseExpression(source, cursor)
      args.push(arg.expr)
      cursor = skip(source, arg.next)
      if (source[cursor] === ',') {
        cursor = skip(source, cursor + 1)
        continue
      }
      break
    }
  }
  if (source[cursor] !== ')') syntaxError(source, cursor, 'expected `)`')
  return { args, next: cursor + 1 }
}

function parseExpression(source: string, index: number, minPrecedence = 0): { expr: ScriptExpr; next: number } {
  let left = parsePrimaryExpression(source, index)
  for (;;) {
    const cursor = skip(source, left.next)
    if (minPrecedence === 0 && source[cursor] === '?') {
      const consequent = parseExpression(source, cursor + 1)
      let after = skip(source, consequent.next)
      if (source[after] !== ':') syntaxError(source, after, 'expected `:` in ternary')
      const alternate = parseExpression(source, after + 1)
      left = {
        expr: {
          kind: 'ternary',
          test: left.expr,
          consequent: consequent.expr,
          alternate: alternate.expr,
        },
        next: alternate.next,
      }
      continue
    }
    const two = source.slice(cursor, cursor + 2)
    const one = source[cursor]
    const inOperator =
      two === 'in' &&
      !/[A-Za-z0-9_]/.test(source[cursor - 1] ?? '') &&
      !/[A-Za-z0-9_]/.test(source[cursor + 2] ?? '')
    const operator =
      two === '||' || two === '&&' || two === '==' || two === '!=' || two === '<=' || two === '>='
        ? two
        : inOperator
          ? 'in'
          : one === '<' || one === '>' || one === '+' || one === '-' || one === '*' || one === '/' || one === '%'
            ? one
            : undefined
    if (!operator) break
    const precedence = BINARY_PRECEDENCE[operator] ?? 0
    if (precedence < minPrecedence) break
    const right = parseExpression(source, cursor + operator.length, precedence + 1)
    left = { expr: { kind: 'binary', operator, left: left.expr, right: right.expr }, next: right.next }
  }
  return left
}

function parseFunction(
  source: string,
  index: number,
): { fn: ScriptFunction; next: number } {
  index = skip(source, index + 'function'.length)
  const name = readIdentifier(source, index)
  if (isScriptBuiltinName(name.value)) {
    syntaxError(source, index, `name reserved by the language: ${formatScriptBuiltinName(name.value)}`)
  }
  index = skip(source, name.next)
  if (source[index] !== '(') syntaxError(source, index, 'expected `(` after function')
  index = skip(source, index + 1)
  const params: string[] = []
  while (index < source.length && source[index] !== ')') {
    const param = readIdentifier(source, index)
    params.push(param.value)
    index = skip(source, param.next)
    if (source[index] === ',') {
      index = skip(source, index + 1)
      continue
    }
    if (source[index] !== ')') syntaxError(source, index, 'expected `,` or `)`')
  }
  if (source[index] !== ')') syntaxError(source, index, 'expected `)`')
  index = skip(source, index + 1)
  if (source[index] !== '{') syntaxError(source, index, 'expected `{` after function')
  const body = parseStatements(source, index + 1, true)
  return {
    fn: { type: 'function', name: name.value, params, body: body.statements },
    next: body.next,
  }
}

function parseBody(
  source: string,
  index: number,
  context: string,
): { statements: ScriptStatement[]; next: number } {
  index = skip(source, index)
  if (source[index] === '{') return parseStatements(source, index + 1, true)
  const body = parseStatements(source, index, false, false, 1)
  if (!body.statements.length) syntaxError(source, index, `statement expected after ${context}`)
  return body
}

function parseIfStatement(source: string, index: number): { statement: ScriptIf; next: number } {
  index = skip(source, index + 2)
  if (source[index] !== '(') syntaxError(source, index, 'expected `(` after if')
  const condition = parseExpression(source, index + 1)
  index = skip(source, condition.next)
  if (source[index] !== ')') syntaxError(source, index, 'expected `)` after condition')
  index = skip(source, index + 1)
  const thenBlock = parseBody(source, index, 'if')
  index = skip(source, thenBlock.next)
  let elseBlock: ScriptStatement[] | undefined
  if (startsWithWord(source, index, 'else')) {
    index = skip(source, index + 4)
    if (startsWithWord(source, index, 'if')) {
      const nested = parseIfStatement(source, index)
      elseBlock = [nested.statement]
      index = skip(source, nested.next)
    } else {
      const parsedElse = parseBody(source, index, 'else')
      elseBlock = parsedElse.statements
      index = skip(source, parsedElse.next)
    }
  }
  return {
    statement: {
      type: 'if',
      condition: condition.expr,
      then: thenBlock.statements,
      ...(elseBlock ? { else: elseBlock } : {}),
    },
    next: index,
  }
}

function parseLValue(
  source: string,
  index: number,
): { expr: ScriptExpr; next: number } | null {
  let cursor = skip(source, index)
  if (!startsIdentifier(source, cursor)) return null
  const identifier = readIdentifier(source, cursor)
  if (!identifier.value) return null
  let expr: ScriptExpr = { kind: 'variable', name: identifier.value }
  cursor = skip(source, identifier.next)
  let chained = false
  for (;;) {
    cursor = skip(source, cursor)
    if (source[cursor] === '.') {
      const property = readIdentifier(source, skip(source, cursor + 1))
      if (!property.value) return null
      expr = { kind: 'member', object: expr, property: property.value }
      cursor = skip(source, property.next)
      chained = true
      continue
    }
    if (source[cursor] === '[') {
      const indexExpr = parseExpression(source, cursor + 1)
      cursor = skip(source, indexExpr.next)
      if (source[cursor] !== ']') return null
      expr = { kind: 'index', object: expr, index: indexExpr.expr }
      cursor = skip(source, cursor + 1)
      chained = true
      continue
    }
    break
  }
  return chained ? { expr, next: cursor } : null
}

function readAssignmentOperator(
  source: string,
  index: number,
): { operator: ScriptAssignmentOperator; next: number } | null {
  const cursor = skip(source, index)
  for (const operator of ['+=', '-=', '*=', '/=', '++', '--'] as const) {
    if (source.startsWith(operator, cursor)) {
      return { operator, next: cursor + operator.length }
    }
  }
  if (source[cursor] === '=' && source[cursor + 1] !== '=') {
    return { operator: '=', next: cursor + 1 }
  }
  return null
}

function parseStatements(
  source: string,
  start: number,
  untilBrace: boolean,
  untilCase = false,
  maxStatements = Number.POSITIVE_INFINITY,
): { statements: ScriptStatement[]; next: number } {
  const statements: ScriptStatement[] = []
  let index = skip(source, start)
  let statementStart = index
  const pushStatement = (statement: ScriptStatement): void => {
    statement.line = source.slice(0, statementStart).split('\n').length
    statements.push(statement)
  }
  while (index < source.length) {
    statementStart = index
    if (statements.length >= maxStatements) return { statements, next: index }
    if (untilBrace && source[index] === '}') return { statements, next: index + 1 }
    if (untilCase && (startsWithWord(source, index, 'case') || startsWithWord(source, index, 'default') || source[index] === '}')) {
      return { statements, next: index }
    }
    if (startsWithWord(source, index, 'function')) {
      const parsed = parseFunction(source, index)
      pushStatement(parsed.fn)
      index = skip(source, parsed.next)
      continue
    }
    if (startsWithWord(source, index, 'return')) {
      index = skip(source, index + 6)
      if (source[index] === '}' || index >= source.length) {
        pushStatement({ type: 'return' })
      } else {
        const value = parseExpression(source, index)
        pushStatement({ type: 'return', value: value.expr })
        index = skip(source, value.next)
      }
      continue
    }
    if (startsWithWord(source, index, 'break')) {
      pushStatement({ type: 'break' })
      index = skip(source, index + 5)
      continue
    }
    if (startsWithWord(source, index, 'continue')) {
      pushStatement({ type: 'continue' })
      index = skip(source, index + 8)
      continue
    }
    if (startsWithWord(source, index, 'switch')) {
      index = skip(source, index + 6)
      if (source[index] !== '(') syntaxError(source, index, 'expected `(` after switch')
      const value = parseExpression(source, index + 1)
      index = skip(source, value.next)
      if (source[index] !== ')') syntaxError(source, index, 'expected `)` after switch')
      index = skip(source, index + 1)
      if (source[index] !== '{') syntaxError(source, index, 'expected `{` after switch')
      index = skip(source, index + 1)
      const cases: ScriptSwitchCase[] = []
      let pendingTests: ScriptExpr[] = []
      while (index < source.length && source[index] !== '}') {
        index = skip(source, index)
        if (startsWithWord(source, index, 'case')) {
          index = skip(source, index + 4)
          const test = parseExpression(source, index)
          index = skip(source, test.next)
          if (source[index] !== ':') syntaxError(source, index, 'expected `:` after case')
          index = skip(source, index + 1)
          pendingTests.push(test.expr)
          if (startsWithWord(source, index, 'case') || startsWithWord(source, index, 'default') || source[index] === '}') {
            continue
          }
          const body = parseStatements(source, index, false, true)
          const statements = body.statements
          const last = statements.at(-1)
          if (last && (!('type' in last) || (last.type !== 'break' && last.type !== 'return'))) {
            syntaxError(source, body.next, 'break expected at the end of each non-empty case')
          }
          cases.push({ tests: pendingTests, body: statements })
          pendingTests = []
          index = skip(source, body.next)
          continue
        }
        if (startsWithWord(source, index, 'default')) {
          index = skip(source, index + 7)
          if (source[index] !== ':') syntaxError(source, index, 'expected `:` after default')
          index = skip(source, index + 1)
          const body = parseStatements(source, index, false, true)
          const last = body.statements.at(-1)
          if (last && (!('type' in last) || (last.type !== 'break' && last.type !== 'return'))) {
            syntaxError(source, body.next, 'break expected at the end of each non-empty case')
          }
          cases.push({ tests: [], body: body.statements })
          index = skip(source, body.next)
          continue
        }
        syntaxError(source, index, 'expected `case` or `default`')
      }
      if (source[index] !== '}') syntaxError(source, index, 'expected `}` after switch')
      pushStatement({ type: 'switch', value: value.expr, cases })
      index = skip(source, index + 1)
      continue
    }
    if (startsWithWord(source, index, 'while')) {
      index = skip(source, index + 5)
      if (source[index] !== '(') syntaxError(source, index, 'expected `(` after while')
      const condition = parseExpression(source, index + 1)
      index = skip(source, condition.next)
      if (source[index] !== ')') syntaxError(source, index, 'expected `)` after while')
      index = skip(source, index + 1)
      const body = parseBody(source, index, 'while')
      pushStatement({ type: 'while', condition: condition.expr, body: body.statements })
      index = skip(source, body.next)
      continue
    }
    if (
      startsWithWord(source, index, 'let') ||
      startsWithWord(source, index, 'const') ||
      startsWithWord(source, index, 'var')
    ) {
      const declaration = readIdentifier(source, index).value as 'let' | 'const' | 'var'
      index = skip(source, index + declaration.length)
      const name = readIdentifier(source, index)
      if (isScriptBuiltinName(name.value)) {
        syntaxError(source, index, `name reserved by the language: ${formatScriptBuiltinName(name.value)}`)
      }
      index = skip(source, name.next)
      if (source[index] !== '=') syntaxError(source, index, 'expected `=` after declaration')
      const value = parseExpression(source, index + 1)
      pushStatement({ type: 'declare', declaration, name: name.value, value: value.expr })
      index = skip(source, value.next)
      continue
    }
    if (startsWithWord(source, index, 'tile') && source[skip(source, index + 4)] === '.') {
      let cursor = skip(source, index + 4)
      const property = readIdentifier(source, skip(source, cursor + 1))
      cursor = skip(source, property.next)
      if (property.value === 'data') {
        if (source[cursor] !== '.') syntaxError(source, cursor, 'expected `.` after tile.data')
        const key = readIdentifier(source, skip(source, cursor + 1))
        cursor = skip(source, key.next)
        if (source[cursor] !== '=' || source[cursor + 1] === '=') {
          syntaxError(source, cursor, 'expected `=` after tile.data')
        }
        const value = parseExpression(source, skip(source, cursor + 1))
        pushStatement({ type: 'assignTileData', key: key.value, value: value.expr })
        index = skip(source, value.next)
        continue
      }
      if (source[cursor] === '(') {
        cursor = skip(source, cursor + 1)
        if (source[cursor] !== ')') syntaxError(source, cursor, 'expected `)` after tile')
        pushStatement({
          type: 'expr',
          expr: { kind: 'method', object: { kind: 'tile' }, method: property.value, args: [] },
        })
        index = skip(source, cursor + 1)
        continue
      }
      if (source[cursor] !== '=' || source[cursor + 1] === '=') {
        syntaxError(source, cursor, 'expected `=` after property')
      }
      const value = parseExpression(source, skip(source, cursor + 1))
      pushStatement({ type: 'assignTile', property: property.value, value: value.expr })
      index = skip(source, value.next)
      continue
    }
    if (startsWithWord(source, index, 'for')) {
      index = skip(source, index + 3)
      if (source[index] !== '(') syntaxError(source, index, 'expected `(` after for')
      index = skip(source, index + 1)
      if (startsWithWord(source, index, 'const') || startsWithWord(source, index, 'let')) {
        index = skip(source, index + (startsWithWord(source, index, 'const') ? 5 : 3))
      }
      const variable = readIdentifier(source, index)
      index = skip(source, variable.next)
      let iterable: ScriptExpr
      if (source[index] === '=') {
        const from = parseExpression(source, index + 1)
        index = skip(source, from.next)
        if (!startsWithWord(source, index, 'to')) syntaxError(source, index, 'expected `to` in for')
        index = skip(source, index + 2)
        const to = parseExpression(source, index)
        index = skip(source, to.next)
        iterable = {
          kind: 'call',
          name: 'range',
          args: [
            from.expr,
            {
              kind: 'binary',
              operator: '+',
              left: to.expr,
              right: { kind: 'literal', value: 1 },
            },
          ],
        }
      } else {
        if (!startsWithWord(source, index, 'of')) syntaxError(source, index, 'expected `of` or `= ... to ...` in for')
        index = skip(source, index + 2)
        const parsed = parseExpression(source, index)
        iterable = parsed.expr
        index = skip(source, parsed.next)
      }
      if (source[index] !== ')') syntaxError(source, index, 'expected `)` after for')
      index = skip(source, index + 1)
      const body = parseBody(source, index, 'for')
      pushStatement({ type: 'forOf', variable: variable.value, iterable, body: body.statements })
      index = skip(source, body.next)
      continue
    }
    if (startsWithWord(source, index, 'if')) {
      const parsed = parseIfStatement(source, index)
      pushStatement(parsed.statement)
      index = skip(source, parsed.next)
      continue
    }
    // Affectation de variable nue et opérateurs composés.
    if (startsIdentifier(source, index)) {
      const identifier = readIdentifier(source, index)
      let name = identifier.value
      let scope: VariableScope | undefined
      let afterIdentifier = skip(source, identifier.next)
      if (name === 'pnj' && source[afterIdentifier] === '.') {
        const property = readIdentifier(source, skip(source, afterIdentifier + 1))
        const afterProperty = skip(source, property.next)
        if (source.startsWith('=', afterProperty) && !source.startsWith('==', afterProperty)) {
          const value = parseExpression(source, skip(source, afterProperty + 1))
          pushStatement({ type: 'assignNpc', property: property.value, value: value.expr })
          index = skip(source, value.next)
          continue
        }
      }
      if (
        (name === 'game' || name === 'player' || name === 'map' || name === 'user') &&
        source[afterIdentifier] === '.'
      ) {
        scope = (name === 'user' ? 'player' : name) as VariableScope
        const property = readIdentifier(source, skip(source, afterIdentifier + 1))
        name = property.value
        afterIdentifier = skip(source, property.next)
      }
      if (source.startsWith('++', afterIdentifier) || source.startsWith('--', afterIdentifier)) {
        pushStatement({
          type: 'update',
          name,
          ...(scope === undefined ? {} : { scope }),
          operator: source.startsWith('++', afterIdentifier) ? '++' : '--',
        })
        index = skip(source, afterIdentifier + 2)
        continue
      }
      const compound = (['+=', '-=', '*=', '/='] as const).find((operator) =>
        source.startsWith(operator, afterIdentifier),
      )
      if (compound) {
        const value = parseExpression(source, skip(source, afterIdentifier + 2))
        pushStatement({ type: 'update', name, ...(scope === undefined ? {} : { scope }), operator: compound, value: value.expr })
        index = skip(source, value.next)
        continue
      }
      if (source[afterIdentifier] === '=' && source[afterIdentifier + 1] !== '=') {
        const value = parseExpression(source, skip(source, afterIdentifier + 1))
        pushStatement({ type: 'assignVar', name, ...(scope === undefined ? {} : { scope }), value: value.expr })
        index = skip(source, value.next)
        continue
      }
    }
    const target = parseLValue(source, index)
    if (target) {
      const assignment = readAssignmentOperator(source, target.next)
      if (assignment && (target.expr.kind === 'member' || target.expr.kind === 'index')) {
        let value: ScriptExpr | undefined
        if (assignment.operator !== '++' && assignment.operator !== '--') {
          const parsed = parseExpression(source, assignment.next)
          value = parsed.expr
          index = skip(source, parsed.next)
        } else {
          index = skip(source, assignment.next)
        }
        if (target.expr.kind === 'member') {
          pushStatement({
            type: 'assignMember',
            object: target.expr.object,
            property: target.expr.property,
            operator: assignment.operator,
            ...(value ? { value } : {}),
          })
        } else {
          pushStatement({
            type: 'assignIndex',
            object: target.expr.object,
            index: target.expr.index,
            operator: assignment.operator,
            ...(value ? { value } : {}),
          })
        }
        continue
      }
    }
    const expr = parseExpression(source, index)
    pushStatement({ type: 'expr', expr: expr.expr })
    index = skip(source, expr.next)
  }
  if (untilBrace) syntaxError(source, index, 'expected `}`')
  return { statements, next: index }
}

export function parseScript(source: string): ScriptAst {
  return parseStatements(source, 0, false).statements
}

function isTileRef(value: unknown): value is TileRef {
  if (!value || typeof value !== 'object') return false
  if ('__codefunHandle' in value) return false
  return 'x' in value && 'y' in value && 'floor' in value
}

function teleportOptionsFrom(value: unknown): TeleportOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const raw = value as Record<string, unknown>
  const options: TeleportOptions = {}
  if (typeof raw.floor === 'number' && Number.isFinite(raw.floor)) options.floor = Math.round(raw.floor)
  if (typeof raw.map === 'string' && raw.map) options.map = raw.map
  if (raw.sound === null) options.sound = null
  else if (typeof raw.sound === 'string' && raw.sound) options.sound = raw.sound
  return options
}

interface TileDataView {
  __tileData: TileRef
}

function isTileDataView(value: unknown): value is TileDataView {
  return Boolean(value && typeof value === 'object' && '__tileData' in value)
}

function isScriptRef(arg: ScriptArg): arg is ScriptRef {
  return Boolean(
    arg &&
      typeof arg === 'object' &&
      !Array.isArray(arg) &&
      typeof (arg as ScriptRef).ref === 'string',
  )
}

function resolveArg(
  arg: ScriptArg,
  env: ScriptEnvironment,
): ScriptRuntimeValue {
  if (isScriptRef(arg)) {
    if (arg.ref === 'tile') {
      if (!env.tile) throw new Error('`tile` is not available in this script.')
      return env.tile
    }
    const binding = findEnvBinding(env, arg.ref)
    if (!binding || binding.value === undefined) throw new Error(`Unknown variable: ${arg.ref}`)
    return binding.value
  }
  return arg as ScriptValue
}

function activeTile(env: ScriptEnvironment): TileRef {
  let current: ScriptEnvironment | undefined = env
  while (current) {
    const value = current.values.get('tile')
    if (isTileRef(value)) return value
    current = current.parent
  }
  if (env.tile) return env.tile
  throw new Error('`tile` is not available in this script.')
}

function isScriptAsset(value: unknown): value is ScriptAsset {
  return Boolean(value && typeof value === 'object' && '__codefunAsset' in value)
}

function asText(value: unknown): string {
  if (isScriptAsset(value)) return value.id
  return typeof value === 'string' ? value : String(value)
}

function asNumber(value: unknown): number {
  return typeof value === 'number' ? value : Number(value)
}

function isScriptFlow(value: unknown): value is ScriptFlow {
  return Boolean(value && typeof value === 'object' && '__codefunFlow' in value)
}

function isScriptHandle(value: unknown): value is ScriptHandle {
  return Boolean(value && typeof value === 'object' && '__codefunHandle' in value)
}

function isScriptClosure(value: unknown): value is ScriptClosure {
  return Boolean(value && typeof value === 'object' && '__codefunClosure' in value)
}

function overrideFunctionFromClosure(closure: ScriptClosure): ScriptFunction {
  if (closure.fn.closureEnv) return closure.fn
  return { ...closure.fn, closureEnv: closure.env }
}

/** Cherche une variable dans la portée locale puis dans ses parents. */
function findEnvBinding(
  env: ScriptEnvironment,
  name: string,
): { env: ScriptEnvironment; value: ScriptRuntimeValue } | undefined {
  let current: ScriptEnvironment | undefined = env
  while (current) {
    if (current.values.has(name)) {
      return { env: current, value: current.values.get(name) as ScriptRuntimeValue }
    }
    current = current.parent
  }
  return undefined
}

function createClosure(fn: ScriptFunction, env: ScriptEnvironment): ScriptClosure {
  return { __codefunClosure: true, fn, env }
}

/** Déballe les flows de dialogue avant toute lecture par le script. */
function unboxValue(value: ScriptRuntimeValue | undefined): ScriptRuntimeValue | undefined {
  let current = value
  while (isScriptFlow(current)) {
    current = current.read() as ScriptRuntimeValue | undefined
  }
  return current
}

/** Égalité Codefun : coercition limitée booléen/nombre/asset, sinon stricte. */
function codefunEqual(left: ScriptRuntimeValue | undefined, right: ScriptRuntimeValue | undefined): boolean {
  if (isScriptAsset(left)) left = left.id
  if (isScriptAsset(right)) right = right.id
  if (left === null || right === null) return left === right
  if (typeof left === 'boolean' && typeof right === 'number') return (left ? 1 : 0) === right
  if (typeof left === 'number' && typeof right === 'boolean') return left === (right ? 1 : 0)
  if (typeof left === 'string' && typeof right === 'string') return left === right
  if (typeof left === 'number' && typeof right === 'number') return left === right
  if (typeof left === 'boolean' && typeof right === 'boolean') return left === right
  return left === right
}

type ScriptRuntimeValue = ScriptValue | TileRef | TileRef[] | ScriptFlow | ScriptHandle | ScriptAsset | ScriptItem | ScriptClosure
type Flow =
  | { type: 'normal' }
  | { type: 'return'; value?: ScriptRuntimeValue }
  | { type: 'break' }
  | { type: 'continue' }

async function interpolateText(
  text: string,
  runtime: ScriptRuntime,
  env: ScriptEnvironment,
  functions: Map<string, ScriptFunction>,
): Promise<string> {
  if (!text.includes('${')) return text
  let output = ''
  let index = 0
  while (index < text.length) {
    const start = text.indexOf('${', index)
    if (start < 0) {
      output += text.slice(index)
      break
    }
    output += text.slice(index, start)
    let depth = 1
    let cursor = start + 2
    while (cursor < text.length && depth > 0) {
      if (text[cursor] === '{') depth++
      else if (text[cursor] === '}') depth--
      cursor++
    }
    if (depth !== 0) throw new Error('Unterminated interpolation')
    const source = text.slice(start + 2, cursor - 1)
    const expr = parseExpression(source, 0)
    const value = await evaluateExpression(expr.expr, runtime, env, functions)
    output += asText(value ?? '')
    index = cursor
  }
  return output
}

function bubbleOptionsFromValue(value: unknown): ScriptBubbleOptions | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const duration = Number((value as ScriptOptions).duration)
  return Number.isFinite(duration) && duration > 0 ? { duration } : {}
}

/** `say(options?, ...)`, `think(options?, ...)` and `notice(options?, ...)` keep options first. */
async function evaluateBubbleArgs(
  args: ScriptExpr[],
  runtime: ScriptRuntime,
  env: ScriptEnvironment,
  functions: Map<string, ScriptFunction>,
): Promise<{ text: string; options?: ScriptBubbleOptions }> {
  let start = 0
  let options: ScriptBubbleOptions | undefined
  if (args[0]?.kind === 'object') {
    options = bubbleOptionsFromValue(await evaluateExpression(args[0], runtime, env, functions))
    start = 1
  }
  const texts: string[] = []
  for (let index = start; index < args.length; index++) {
    const arg = args[index]!
    if (arg.kind === 'literal' && typeof arg.value === 'string') {
      const translated = runtime.translate?.(arg.value, undefined, arg.start, 'message') ?? arg.value
      texts.push(await interpolateText(translated, runtime, env, functions))
    } else {
      texts.push(asText(await evaluateExpression(arg, runtime, env, functions)))
    }
  }
  return { text: texts.join('\n'), options }
}

async function evaluateWatchDependencies(
  expr: ScriptExpr,
  runtime: ScriptRuntime,
  env: ScriptEnvironment,
  functions: Map<string, ScriptFunction>,
): Promise<ScriptVarFlow[]> {
  if (expr.kind === 'array') {
    const deps: ScriptVarFlow[] = []
    for (const item of expr.items) {
      const flow = await evaluateWatchDependency(item, runtime, env, functions)
      if (!flow) throw new Error('watch expects variables only.')
      deps.push(flow)
    }
    return deps
  }
  const flow = await evaluateWatchDependency(expr, runtime, env, functions)
  if (!flow) throw new Error('watch expects variables only.')
  return [flow]
}

async function evaluateWatchDependency(
  expr: ScriptExpr,
  runtime: ScriptRuntime,
  env: ScriptEnvironment,
  functions: Map<string, ScriptFunction>,
): Promise<ScriptVarFlow | undefined> {
  if (!runtime.getVarFlow) return undefined
  if (expr.kind === 'member' && expr.object.kind === 'variable' && expr.object.name === 'player') {
    return runtime.getVarFlow('player', expr.property)
  }
  if (
    expr.kind === 'member' &&
    expr.object.kind === 'variable' &&
    runtime.resolveLibraryAlias?.(expr.object.name)
  ) {
    return runtime.getLibraryVarFlow?.(expr.object.name, expr.property)
  }
  if (expr.kind === 'scopedVariable') {
    return runtime.getVarFlow(expr.scope, expr.name)
  }
  if (expr.kind === 'variable') {
    const local = findEnvBinding(env, expr.name)
    if (local && isScriptFlow(local.value)) {
      const value = local.value as ScriptRuntimeValue
      return value && typeof value === 'object' && '__codefunVarName' in value
        ? value as unknown as ScriptVarFlow
        : undefined
    }
    return undefined
  }
  // Les expressions calculées ne sont pas des références surveillables.
  void functions
  return undefined
}

async function evaluateExpression(
  expr: ScriptExpr,
  runtime: ScriptRuntime,
  env: ScriptEnvironment,
  functions: Map<string, ScriptFunction>,
): Promise<ScriptRuntimeValue | undefined> {
  switch (expr.kind) {
    case 'literal':
      return typeof expr.value === 'string'
        ? interpolateText(expr.value, runtime, env, functions)
        : expr.value
    case 'variable': {
      if (expr.name === 'player') {
        return (runtime.playerObject?.() ?? {
          ...runtime.playerPosition(),
          ...(runtime.playerVariables?.() ?? {}),
        }) as ScriptRuntimeValue
      }
      if (expr.name === 'screen') return runtime.screenPosition()
      if (expr.name === 'camera') {
        return (runtime.cameraObject?.() ?? null) as ScriptRuntimeValue
      }
      if (expr.name === 'pnj') return {} as ScriptValue
      if (expr.name === 'bag') return {} as ScriptValue
      if (expr.name === 'gameConsts') return (runtime.gameConsts ?? {}) as ScriptValue
      const local = findEnvBinding(env, expr.name)
      if (local) return unboxValue(local.value)
      if (expr.name === 'origin' && runtime.origin) return runtime.origin
      const actor = runtime.getActor?.(expr.name)
      if (actor) return actor as unknown as ScriptRuntimeValue
      const namedTile = runtime.getNamedTile?.(expr.name)
      if (namedTile) return namedTile
      return unboxValue(runtime.getVar(expr.name))
    }
    case 'scopedVariable': {
      if (expr.scope === 'map') {
        const namedTile = runtime.getNamedTile?.(expr.name)
        if (namedTile) return namedTile
      }
      return unboxValue(runtime.getVar(expr.name, expr.scope))
    }
    case 'tile':
      return activeTile(env)
    case 'tileProperty':
      return runtime.getTileProperty(activeTile(env), expr.property)
    case 'tileData':
      return runtime.getTileData(activeTile(env), expr.key)
    case 'array': {
      const values: ScriptRuntimeValue[] = []
      for (const item of expr.items) {
        const value = unboxValue(await evaluateExpression(item, runtime, env, functions))
        if (value !== undefined) values.push(value)
      }
      return values as ScriptRuntimeValue
    }
    case 'object': {
      const value: ScriptOptions = {}
      for (const property of expr.properties) {
        const item = unboxValue(await evaluateExpression(property.value, runtime, env, functions))
        if (item !== undefined) value[property.key] = item as ScriptValue
      }
      return value
    }
    case 'member': {
      // `libA.x` lit une variable de la librairie A.
      if (
        expr.object.kind === 'variable' &&
        runtime.resolveLibraryAlias?.(expr.object.name)
      ) {
        if (!runtime.getLibraryVar) throw new Error('Libraries are unavailable in this context.')
        try {
          const value = runtime.getLibraryVar(expr.object.name, expr.property)
          if (value !== undefined) return unboxValue(value) as ScriptValue
        } catch (error) {
          const fn = runtime.getLibraryFunction?.(expr.object.name, expr.property)
          if (fn) {
            return createClosure(fn, { values: new Map() }) as unknown as ScriptValue
          }
          throw error
        }
        const fn = runtime.getLibraryFunction?.(expr.object.name, expr.property)
        if (fn) return createClosure(fn, { values: new Map() }) as unknown as ScriptValue
        throw new Error(`Unknown variable: ${expr.object.name}.${expr.property}`)
      }
      // `player.x` lit la position, mais `player.nom` lit un playervar.
      // Il ne faut donc pas traiter l'objet fusionné comme une TileRef.
      if (expr.object.kind === 'variable' && expr.object.name === 'bag') {
        return runtime.bagGet?.(expr.property) ?? 0
      }
      if (expr.object.kind === 'variable' && expr.object.name === 'player') {
        const playerObject = runtime.playerObject?.() as Record<string, unknown> | undefined
        if (playerObject) return (playerObject[expr.property] ?? null) as ScriptValue
        const position = runtime.playerPosition() as unknown as Record<string, ScriptValue>
        if (expr.property in position) return position[expr.property] ?? null
        return runtime.playerVariables?.()[expr.property] ?? null
      }
      if (expr.object.kind === 'variable' && expr.object.name === 'pnj') {
        if (!runtime.npcGetProperty) throw new Error('pnj is unavailable in this context.')
        return (runtime.npcGetProperty(expr.property) ?? null) as ScriptValue
      }
      const object = await evaluateExpression(expr.object, runtime, env, functions)
      if (isTileRef(object)) {
        if (expr.property === 'data') {
          return { __tileData: object } as unknown as ScriptValue
        }
        return runtime.getTileProperty(object, expr.property)
      }
      if (isTileDataView(object)) {
        return runtime.getTileData(object.__tileData, expr.property)
      }
      if (Array.isArray(object) && expr.property === 'length') return object.length
      if (typeof object === 'string' && expr.property === 'length') return object.length
      if (object && typeof object === 'object' && !Array.isArray(object)) {
        return unboxValue(
          (object as ScriptOptions)[expr.property] as ScriptRuntimeValue | undefined,
        ) as ScriptValue ?? null
      }
      return null
    }
    case 'index': {
      if (expr.object.kind === 'variable' && expr.object.name === 'bag') {
        const key = asText(await evaluateExpression(expr.index, runtime, env, functions))
        return runtime.bagGet?.(key) ?? 0
      }
      const object = await evaluateExpression(expr.object, runtime, env, functions)
      const index = await evaluateExpression(expr.index, runtime, env, functions)
      if (isTileDataView(object)) return runtime.getTileData(object.__tileData, asText(index))
      if (typeof object === 'string') return object[asNumber(index)] ?? ''
      if (Array.isArray(object)) {
        return unboxValue(object[asNumber(index)] as ScriptRuntimeValue | undefined) as ScriptValue
      }
      if (object && typeof object === 'object') return (object as ScriptOptions)[asText(index)] ?? null
      return null
    }
    case 'unary': {
      const value = await evaluateExpression(expr.value, runtime, env, functions)
      if (expr.operator === '!') return !Boolean(value)
      return -asNumber(value)
    }
    case 'ternary': {
      const test = await evaluateExpression(expr.test, runtime, env, functions)
      return Boolean(test)
        ? evaluateExpression(expr.consequent, runtime, env, functions)
        : evaluateExpression(expr.alternate, runtime, env, functions)
    }
    case 'binary': {
      if (expr.operator === '&&') {
        const left = await evaluateExpression(expr.left, runtime, env, functions)
        return Boolean(left) ? evaluateExpression(expr.right, runtime, env, functions) : left
      }
      if (expr.operator === '||') {
        const left = await evaluateExpression(expr.left, runtime, env, functions)
        return Boolean(left) ? left : evaluateExpression(expr.right, runtime, env, functions)
      }
      const left = await evaluateExpression(expr.left, runtime, env, functions)
      const right = await evaluateExpression(expr.right, runtime, env, functions)
      switch (expr.operator) {
        case '==': return codefunEqual(left, right)
        case '!=': return !codefunEqual(left, right)
        case 'in':
          if (Array.isArray(right)) return right.some((entry) => codefunEqual(entry, left))
          if (right && typeof right === 'object') {
            return Object.prototype.hasOwnProperty.call(right, asText(left))
          }
          return false
        case '<': return asNumber(left) < asNumber(right)
        case '<=': return asNumber(left) <= asNumber(right)
        case '>': return asNumber(left) > asNumber(right)
        case '>=': return asNumber(left) >= asNumber(right)
        case '+':
          return typeof left === 'string' || typeof right === 'string'
            ? `${asText(left)}${asText(right)}`
            : asNumber(left) + asNumber(right)
        case '-': return asNumber(left) - asNumber(right)
        case '*': return asNumber(left) * asNumber(right)
        case '/': return asNumber(left) / asNumber(right)
        case '%': return asNumber(left) % asNumber(right)
        default: throw new Error(`Unknown operator: ${expr.operator}`)
      }
    }
    case 'call': {
      // `t("texte", "clé")` traduit le modèle avant l'interpolation, puis
      // remplace les `${...}` avec les variables courantes.
      if (expr.name === 't') {
        const source = expr.args[0]
        if (!source || source.kind !== 'literal' || typeof source.value !== 'string') {
          throw new Error('t expects a string literal as first argument.')
        }
        const keyArg = expr.args[1]
        if (keyArg && (keyArg.kind !== 'literal' || typeof keyArg.value !== 'string')) {
          throw new Error('The t key must be a string literal.')
        }
        const key = keyArg && keyArg.kind === 'literal' ? String(keyArg.value) : undefined
        const translated = runtime.translate?.(source.value, key, source.start, 'message') ?? source.value
        return interpolateText(translated, runtime, env, functions)
      }

      // `raw("...")` protège un littéral de la traduction automatique.
      if (expr.name === 'raw') {
        const arg = expr.args[0]
        return arg ? evaluateExpression(arg, runtime, env, functions) : ''
      }

      // Les fonctions qui affichent du texte traduisent leurs littéraux
      // automatiquement. Une variable déjà traduite passe telle quelle.
      if (expr.name === 'say') {
        const { text, options } = await evaluateBubbleArgs(expr.args, runtime, env, functions)
        if (!runtime.say) throw new Error('say is unavailable in this context.')
        runtime.say(text, options)
        return undefined
      }

      if (expr.name === 'notice') {
        const { text, options } = await evaluateBubbleArgs(expr.args, runtime, env, functions)
        if (!runtime.notice) throw new Error('notice is unavailable in this context.')
        runtime.notice(text, options)
        return undefined
      }

      if (expr.name === 'log') {
        const texts: string[] = []
        for (const arg of expr.args) {
          texts.push(asText(await evaluateExpression(arg, runtime, env, functions)))
        }
        runtime.log?.(texts.join(' '))
        return undefined
      }

      if (expr.name === 'message') {
        const texts: string[] = []
        for (const arg of expr.args) {
          if (arg.kind === 'literal' && typeof arg.value === 'string') {
            const translated = runtime.translate?.(arg.value, undefined, arg.start, 'message') ?? arg.value
            texts.push(await interpolateText(translated, runtime, env, functions))
          } else {
            const value = await evaluateExpression(arg, runtime, env, functions)
            texts.push(asText(value))
          }
        }
        await runtime.message(texts.join('\n'))
        return undefined
      }

      if (expr.name === 'think') {
        const { text, options } = await evaluateBubbleArgs(expr.args, runtime, env, functions)
        if (!runtime.think) throw new Error('think is unavailable in this context.')
        runtime.think(text, options)
        return undefined
      }

      if (expr.name === 'ask') {
        const first = expr.args[0]
        const text =
          first?.kind === 'literal' && typeof first.value === 'string'
            ? await interpolateText(runtime.translate?.(first.value, undefined, first.start, 'message') ?? first.value, runtime, env, functions)
            : asText(await evaluateExpression(first!, runtime, env, functions))
        const choicesArg = expr.args[1]
        let choices: string[] | undefined
        if (choicesArg) {
          if (choicesArg.kind === 'array') {
            choices = []
            for (const item of choicesArg.items) {
              if (item.kind === 'literal' && typeof item.value === 'string') {
                choices.push(runtime.translate?.(item.value, undefined, item.start, 'choice') ?? item.value)
              } else {
                choices.push(asText(await evaluateExpression(item, runtime, env, functions)))
              }
            }
          } else {
            const value = await evaluateExpression(choicesArg, runtime, env, functions)
            if (Array.isArray(value)) choices = value.map((choice) => asText(choice))
          }
        }
        const answer = await runtime.ask(text, choices)
        if (answer === null) throw new ScriptContextCancelled()
        return answer
      }

      if (expr.name === 'prompt' || expr.name === 'input') {
        const first = expr.args[0]
        const text =
          first?.kind === 'literal' && typeof first.value === 'string'
            ? await interpolateText(runtime.translate?.(first.value, undefined, first.start, 'message') ?? first.value, runtime, env, functions)
            : asText(await evaluateExpression(first!, runtime, env, functions))
        return runtime.prompt(text)
      }

      if (expr.name === 'watch') {
        if (!runtime.watch || !runtime.getVarFlow) {
          throw new Error('watch is unavailable in this context.')
        }
        const depsExpr = expr.args[0]
        const callbackExpr = expr.args[1]
        if (!depsExpr || !callbackExpr) {
          throw new Error('watch expects a list of variables and a function.')
        }
        const deps = await evaluateWatchDependencies(depsExpr, runtime, env, functions)
        let callback: ScriptRuntimeValue | undefined
        if (callbackExpr.kind === 'variable') {
          const local = findEnvBinding(env, callbackExpr.name)
          if (local) callback = unboxValue(local.value)
          else {
            const fn = functions.get(callbackExpr.name)
            if (fn) callback = createClosure(fn, env)
          }
        }
        if (!callback) callback = await evaluateExpression(callbackExpr, runtime, env, functions)
        if (!isScriptClosure(callback)) {
          throw new Error('watch expects a function as second argument.')
        }
        const closure = callback
        return runtime.watch(deps, async () => {
          await invokeClosure(closure, runtime, [], functions, env)
        })
      }
      const args: ScriptRuntimeValue[] = []
      for (const arg of expr.args) {
        const value = unboxValue(await evaluateExpression(arg, runtime, env, functions))
        if (value !== undefined) args.push(value)
      }
      if (expr.name === 'hud') {
        if (!runtime.createHud) throw new Error('hud is unavailable in this context.')
        const options = args[0]
        return runtime.createHud(
          options && typeof options === 'object' && !Array.isArray(options)
            ? options as ScriptOptions
            : undefined,
        )
      }
      if (expr.name === 'dialog') {
        if (!runtime.createDialog) throw new Error('dialog is unavailable in this context.')
        const first = expr.args[0]
        const title = first?.kind === 'literal' && first.value === null
          ? null
          : first?.kind === 'literal' && typeof first.value === 'string'
            ? runtime.translate?.(first.value, undefined, first.start, 'message') ?? first.value
            : asText(args[0] ?? '')
        const options = args[1]
        return runtime.createDialog(
          title,
          options && typeof options === 'object' && !Array.isArray(options)
            ? options as ScriptDialogOptions
            : undefined,
        )
      }
      if (expr.name === 'send') {
        if (!runtime.send) throw new Error('send is unavailable in this context.')
        await runtime.send(asText(args[0] ?? ''))
        return undefined
      }
      if (expr.name === 'readEvent') {
        if (!runtime.readEvent) throw new Error('readEvent is unavailable in this context.')
        return runtime.readEvent(...args.map((arg) => asText(arg)))
      }
      if (expr.name === 'IDE') {
        runtime.openIde?.()
        return undefined
      }
      if (expr.name === 'quit') {
        runtime.quit?.()
        return undefined
      }
      if (expr.name === 'restartGame') {
        if (!runtime.restartGame) throw new Error('restartGame is unavailable in this context.')
        await runtime.restartGame()
        return undefined
      }
      if (expr.name === 'save') {
        if (!runtime.saveSlot) throw new Error('save is unavailable in this context.')
        return runtime.saveSlot(asText(args[0] ?? ''))
      }
      if (expr.name === 'load') {
        if (!runtime.loadSlot) throw new Error('load is unavailable in this context.')
        return runtime.loadSlot(asText(args[0] ?? ''))
      }
      if (expr.name === 'deleteSave') {
        if (!runtime.deleteSave) throw new Error('deleteSave is unavailable in this context.')
        return runtime.deleteSave(asText(args[0] ?? ''))
      }
      if (expr.name === 'spawnNpc') {
        if (!runtime.spawnNpc) throw new Error('spawnNpc is unavailable in this context.')
        return await runtime.spawnNpc(
          asNumber(args[0]),
          asNumber(args[1]),
          args[2] === undefined ? runtime.currentFloor() : asNumber(args[2]),
        )
      }
      if (expr.name === 'despawnNpc') {
        if (!runtime.despawnNpc) throw new Error('despawnNpc is unavailable in this context.')
        return runtime.despawnNpc(asText(args[0] ?? ''))
      }
      if (expr.name === 'setNpcPaused') {
        if (!runtime.setNpcPaused) throw new Error('setNpcPaused is unavailable in this context.')
        const rawOptions = args[2]
        const options =
          rawOptions && typeof rawOptions === 'object' && !Array.isArray(rawOptions)
            ? rawOptions as { savePosition?: boolean }
            : undefined
        return runtime.setNpcPaused(asText(args[0] ?? ''), Boolean(args[1]), options)
      }
      if (expr.name === 'stepNpcAway') {
        if (!runtime.stepNpcAway) throw new Error('stepNpcAway is unavailable in this context.')
        return await runtime.stepNpcAway(
          asText(args[0] ?? ''),
          args[1] === undefined ? 16 : asNumber(args[1]),
        )
      }
      if (expr.name === 'facePlayerToward') {
        if (!runtime.facePlayerToward) throw new Error('facePlayerToward is unavailable in this context.')
        return runtime.facePlayerToward(asText(args[0] ?? ''))
      }
      if (expr.name === 'faceNpcTowardPlayer') {
        if (!runtime.faceNpcTowardPlayer) throw new Error('faceNpcTowardPlayer is unavailable in this context.')
        return runtime.faceNpcTowardPlayer(asText(args[0] ?? ''))
      }
      if (expr.name === 'approachNpcToPlayer') {
        if (!runtime.approachNpcToPlayer) throw new Error('approachNpcToPlayer is unavailable in this context.')
        return await runtime.approachNpcToPlayer(asText(args[0] ?? ''))
      }
      if (expr.name === 'resetNpcHome') {
        if (!runtime.resetNpcHome) throw new Error('resetNpcHome is unavailable in this context.')
        return await runtime.resetNpcHome(asText(args[0] ?? ''))
      }
      if (expr.name === 'tiltNpc') {
        if (!runtime.tiltNpc) throw new Error('tiltNpc is unavailable in this context.')
        return runtime.tiltNpc(asText(args[0] ?? ''), asNumber(args[1] ?? 0))
      }
      if (expr.name === 'setNpcDead') {
        if (!runtime.setNpcDead) throw new Error('setNpcDead is unavailable in this context.')
        return await runtime.setNpcDead(asText(args[0] ?? ''), Boolean(args[1]))
      }
      if (expr.name === 'getNpcVars') {
        if (!runtime.getNpcVars) throw new Error('getNpcVars is unavailable in this context.')
        return runtime.getNpcVars(asText(args[0] ?? ''))
      }
      if (expr.name === 'getNpcName') {
        if (!runtime.getNpcName) throw new Error('getNpcName is unavailable in this context.')
        return runtime.getNpcName(asText(args[0] ?? ''))
      }
      if (expr.name === 'setNpcVar') {
        if (!runtime.setNpcVar) throw new Error('setNpcVar is unavailable in this context.')
        return await runtime.setNpcVar(
          asText(args[0] ?? ''),
          asText(args[1] ?? ''),
          args[2] as ScriptValue,
        )
      }
      const localCallable = findEnvBinding(env, expr.name)
      if (localCallable && isScriptClosure(localCallable.value)) {
        return await invokeClosure(localCallable.value, runtime, args, functions, env)
      }
      const userFunction = functions.get(expr.name)
      if (userFunction) {
        return await invokeUserFunction(userFunction, runtime, args, functions, env)
      }
      if (expr.name === 'playerPortrait') {
        if (!runtime.playerPortrait) throw new Error('playerPortrait is unavailable in this context.')
        return await runtime.playerPortrait()
      }
      if (expr.name === 'npcPortrait') {
        if (!runtime.npcPortrait) throw new Error('npcPortrait is unavailable in this context.')
        return await runtime.npcPortrait(args[0] === undefined ? undefined : asText(args[0]))
      }
      if (expr.name === 'now') return runtime.now()
      if (expr.name === 'mapTiles') return runtime.mapTiles()
      if (expr.name === 'has') {
        return runtime.has(asText(args[0] ?? ''), args[1] === undefined ? 1 : asNumber(args[1]))
      }
      if (expr.name === 'itemsWithTag') {
        return runtime.itemsWithTag?.(asText(args[0] ?? '')) ?? []
      }
      if (expr.name === 'item') {
        return runtime.item?.(asText(args[0] ?? '')) ?? null
      }
      if (expr.name === 'complete') {
        runtime.complete(asNumber(args[0] ?? 0))
        return undefined
      }
      if (expr.name === 'estTermine') {
        return runtime.estTermine(asNumber(args[0] ?? 0))
      }
      if (expr.name === 'setDecor') {
        const tile = args[0]
        if (!isTileRef(tile)) throw new Error('setDecor expects a tile as first argument.')
        await runtime.setTileProperty(tile, 'decor', asText(args[1] ?? ''))
        return undefined
      }
      if (expr.name === 'isVariant') {
        return runtime.isVariant(
          asNumber(args[0] ?? 0),
          asNumber(args[1] ?? 0),
          asNumber(args[2] ?? 0),
          args[3] === undefined ? undefined : asNumber(args[3]),
        )
      }
      if (expr.name === 'give') {
        const id = asText(args[0] ?? '')
        const second = args[1]
        if (second && typeof second === 'object' && !Array.isArray(second)) {
          await runtime.give(id, second as { qty?: number; message?: string; showName?: boolean })
        } else {
          await runtime.give(id, second === undefined ? 1 : Number(second))
        }
        return undefined
      }
      if (expr.name === 'play') {
        const id = asText(args[0] ?? '')
        const second = args[1]
        const options =
          second === undefined || typeof second === 'number'
            ? second
            : (second && typeof second === 'object' && !Array.isArray(second)
              ? second as ScriptOptions
              : undefined)
        runtime.play?.(id, options as ScriptOptions | number | undefined)
        // Handle utilisable comme `const x = play(...); x.stop()`.
        return {
          __codefunHandle: true,
          id,
          stop: (overrideOptions?: unknown) => {
            const stopOptions =
              overrideOptions && typeof overrideOptions === 'object' && !Array.isArray(overrideOptions)
                ? overrideOptions as ScriptOptions
                : typeof options === 'object'
                  ? options
                  : undefined
            runtime.stop?.(id, stopOptions)
          },
          setVolume: (value: unknown, volumeOptions?: unknown) => {
            const assetOptions =
              volumeOptions && typeof volumeOptions === 'object' && !Array.isArray(volumeOptions)
                ? volumeOptions as ScriptOptions
                : undefined
            return runtime.setAssetVolume?.(id, asNumber(value), assetOptions) ?? false
          },
        } as unknown as ScriptHandle
      }
      if (expr.name === 'stop') {
        const options = args[1]
        runtime.stop?.(
          args[0] === undefined ? undefined : asText(args[0]),
          options && typeof options === 'object' && !Array.isArray(options)
            ? options as ScriptOptions
            : undefined,
        )
        return undefined
      }
      if (expr.name === 'volume') {
        const kind = asText(args[0] ?? '')
        if (kind !== 'music' && kind !== 'sound') {
          throw new Error('volume expects "music" or "sound".')
        }
        if (args.length < 2) {
          if (!runtime.getVolume) throw new Error('volume is unavailable in this context.')
          return runtime.getVolume(kind)
        }
        if (!runtime.setVolume) throw new Error('volume is unavailable in this context.')
        runtime.setVolume(kind, asNumber(args[1]))
        return undefined
      }
      if (expr.name === 'setTitle') {
        const first = expr.args[0]
        const text = first?.kind === 'literal' && typeof first.value === 'string'
          ? runtime.translate?.(first.value, undefined, first.start, 'title') ?? first.value
          : asText(args[0] ?? '')
        runtime.setTitle?.(text)
        return undefined
      }
      if (expr.name === 'pause') {
        if (!runtime.npcPause) throw new Error('pause is available only in an NPC script.')
        runtime.npcPause()
        return undefined
      }
      if (expr.name === 'resume') {
        if (!runtime.npcResume) throw new Error('resume is available only in an NPC script.')
        runtime.npcResume()
        return undefined
      }
      if (expr.name === 'reboot') {
        if (!runtime.npcReboot) throw new Error('reboot is available only in an NPC script.')
        await runtime.npcReboot()
        return undefined
      }
      if (expr.name === 'tile') {
        return {
          x: asNumber(args[0]),
          y: asNumber(args[1]),
          floor: args[2] === undefined ? runtime.currentFloor() : asNumber(args[2]),
          ...(args[3] === undefined ? {} : { map: asText(args[3]) }),
        }
      }
      if (expr.name === 'teleport') {
        if (isTileRef(args[0])) {
          const options = teleportOptionsFrom(args[1])
          await runtime.teleport(args[0], options)
          return undefined
        }
        const options = teleportOptionsFrom(args[2])
        await runtime.teleport({
          x: asNumber(args[0]),
          y: asNumber(args[1]),
          floor: options.floor ?? runtime.currentFloor(),
          ...(options.map === undefined ? {} : { map: options.map }),
        }, options)
        return undefined
      }
      if (expr.name === 'wait') {
        await runtime.wait(asNumber(args[0] ?? 0))
        return undefined
      }
      if (expr.name === 'stepAway') {
        if (!runtime.stepAway) throw new Error('stepAway is unavailable in this context.')
        await runtime.stepAway(args[0] === undefined ? 16 : asNumber(args[0]))
        return undefined
      }
      if (expr.name === 'walk') {
        if (!runtime.walk) throw new Error('walk is available only in an NPC movement script.')
        await runtime.walk(
          asNumber(args[0] ?? 0),
          asNumber(args[1] ?? 0),
          args[2] && typeof args[2] === 'object' && !Array.isArray(args[2]) ? args[2] as WalkOptions : undefined,
        )
        return undefined
      }
      if (expr.name === 'walkTo') {
        if (!runtime.walkTo) throw new Error('walkTo is available only in an NPC movement script.')
        const target = args[0]
        if (isTileRef(target)) {
          const rawOptions = args[1]
          await runtime.walkTo(
            target.x,
            target.y,
            rawOptions && typeof rawOptions === 'object' && !Array.isArray(rawOptions)
              ? rawOptions as WalkOptions
              : undefined,
          )
          return undefined
        }
        await runtime.walkTo(
          asNumber(args[0] ?? 0),
          asNumber(args[1] ?? 0),
          args[2] && typeof args[2] === 'object' && !Array.isArray(args[2]) ? args[2] as WalkOptions : undefined,
        )
        return undefined
      }
      if (expr.name === 'take') {
        runtime.take(asText(args[0] ?? ''), args[1] === undefined ? 1 : asNumber(args[1]))
        return undefined
      }
      if (expr.name === 'len') {
        const value = args[0]
        if (typeof value === 'string') return value.length
        if (Array.isArray(value)) return value.length
        if (value && typeof value === 'object') return Object.keys(value).length
        return 0
      }
      if (expr.name === 'range') {
        const start = args.length > 1 ? asNumber(args[0]) : 0
        const end = args.length > 1 ? asNumber(args[1]) : asNumber(args[0])
        const step = args[2] === undefined ? 1 : asNumber(args[2])
        const values: number[] = []
        if (step !== 0) {
          for (let i = start; step > 0 ? i < end : i > end; i += step) values.push(i)
        }
        return values
      }
      if (expr.name === 'ceil') return Math.ceil(asNumber(args[0] ?? 0))
      if (expr.name === 'floor') return Math.floor(asNumber(args[0] ?? 0))
      if (expr.name === 'round') return Math.round(asNumber(args[0] ?? 0))
      if (expr.name === 'min' || expr.name === 'max') {
        const values = args.length === 1 && Array.isArray(args[0])
          ? (args[0] as ScriptValue[]).map(asNumber)
          : args.map(asNumber)
        if (!values.length) return null
        return expr.name === 'min' ? Math.min(...values) : Math.max(...values)
      }
      if (expr.name === 'random') {
        if (args.length >= 2) {
          const min = asNumber(args[0])
          const max = asNumber(args[1])
          return min + Math.random() * (max - min)
        }
        return Math.random()
      }
      throw new Error(`Unknown function: ${expr.name}()`)
    }
    case 'method': {
      // `libA.foo()` appelle une fonction exposée par la librairie A.
      if (
        expr.object.kind === 'variable' &&
        runtime.resolveLibraryAlias?.(expr.object.name)
      ) {
        if (!runtime.getLibraryFunction) throw new Error('Libraries are unavailable in this context.')
        const fn = runtime.getLibraryFunction(expr.object.name, expr.method)
        if (!fn) throw new Error(`Unknown function: ${expr.object.name}.${expr.method}()`)
        const args: ScriptRuntimeValue[] = []
        for (const arg of expr.args) {
          const value = unboxValue(await evaluateExpression(arg, runtime, env, functions))
          if (value !== undefined) args.push(value)
        }
        return await invokeUserFunction(fn, runtime, args, functions, env)
      }
      // `game.foo()` appelle une fonction du monde racine, pas une variable.
      if (expr.object.kind === 'variable' && expr.object.name === 'game') {
        if (!runtime.getGameFunction) {
          throw new Error('game.foo() is unavailable in this context.')
        }
        const fn = runtime.getGameFunction(expr.method)
        if (!fn) throw new Error(`Unknown game function: game.${expr.method}()`)
        const args: ScriptRuntimeValue[] = []
        for (const arg of expr.args) {
          const value = unboxValue(await evaluateExpression(arg, runtime, env, functions))
          if (value !== undefined) args.push(value)
        }
        return await invokeUserFunction(fn, runtime, args, functions, env)
      }
      const handle = await evaluateExpression(expr.object, runtime, env, functions)
      if (isScriptHandle(handle)) {
        const member = (handle as unknown as Record<string, unknown>)[expr.method]
        if (typeof member !== 'function') {
          throw new Error(`Unknown method on ${expr.method}()`)
        }
        const args: ScriptRuntimeValue[] = []
        for (const arg of expr.args) {
          const value = unboxValue(await evaluateExpression(arg, runtime, env, functions))
          if (value !== undefined) args.push(value)
        }
        return await (member as (...values: ScriptRuntimeValue[]) => unknown).apply(handle, args) as ScriptRuntimeValue
      }
      if (
        expr.object.kind === 'variable' &&
        expr.object.name === 'player' &&
        expr.method === 'walkTo'
      ) {
        const args: ScriptRuntimeValue[] = []
        for (const arg of expr.args) {
          const value = await evaluateExpression(arg, runtime, env, functions)
          if (value !== undefined) args.push(value)
        }
        const first = args[0]
        let target: TileRef | null = null
        if (
          first &&
          typeof first === 'object' &&
          !Array.isArray(first) &&
          typeof (first as Record<string, unknown>).x === 'number' &&
          typeof (first as Record<string, unknown>).y === 'number'
        ) {
          const raw = first as Record<string, unknown>
          target = {
            x: asNumber(raw.x),
            y: asNumber(raw.y),
            floor:
              typeof raw.floor === 'number' ? raw.floor : runtime.currentFloor(),
            ...(typeof raw.map === 'string' ? { map: raw.map } : {}),
          }
        } else if (args.length >= 2) {
          target = {
            x: asNumber(args[0]),
            y: asNumber(args[1]),
            floor: runtime.currentFloor(),
          }
        }
        if (!target) throw new Error('player.walkTo expects a tile or x, y.')
        if (!runtime.playerWalkTo) {
          throw new Error('player.walkTo is unavailable in this context.')
        }
        const rawOptions = args[first && typeof first === 'object' ? 1 : 2]
        const options =
          rawOptions && typeof rawOptions === 'object' && !Array.isArray(rawOptions)
            ? rawOptions as WalkOptions
            : undefined
        await runtime.playerWalkTo(target, options)
        return undefined
      }
      if (
        expr.object.kind === 'variable' &&
        expr.object.name === 'player' &&
        expr.method === 'stepAway'
      ) {
        const args: ScriptRuntimeValue[] = []
        for (const arg of expr.args) {
          const value = await evaluateExpression(arg, runtime, env, functions)
          if (value !== undefined) args.push(value)
        }
        if (!runtime.playerStepAway) {
          throw new Error('player.stepAway is unavailable in this context.')
        }
        await runtime.playerStepAway(args[0] === undefined ? 16 : asNumber(args[0]))
        return undefined
      }
      // `player` est une pseudo-valeur : `player.x` lit sa position, mais
      // `player.play()` doit viser un effet qui suit le joueur.
      if (
        expr.object.kind === 'variable' &&
        expr.object.name === 'player' &&
        expr.method === 'say'
      ) {
        const { text, options } = await evaluateBubbleArgs(expr.args, runtime, env, functions)
        if (!runtime.playerSay) throw new Error('player.say is unavailable in this context.')
        runtime.playerSay(text, options)
        return undefined
      }
      if (
        expr.object.kind === 'variable' &&
        expr.object.name === 'player' &&
        expr.method === 'message'
      ) {
        const first = expr.args[0]
        const text = first?.kind === 'literal' && typeof first.value === 'string'
          ? await interpolateText(
              runtime.translate?.(first.value, undefined, first.start, 'message') ?? first.value,
              runtime,
              env,
              functions,
            )
          : asText(await evaluateExpression(first!, runtime, env, functions))
        if (!runtime.playerMessage) throw new Error('player.message is unavailable in this context.')
        await runtime.playerMessage(text)
        return undefined
      }
      if (
        expr.object.kind === 'variable' &&
        expr.object.name === 'player' &&
        expr.method === 'think'
      ) {
        const { text, options } = await evaluateBubbleArgs(expr.args, runtime, env, functions)
        if (!runtime.playerThink) throw new Error('player.think is unavailable in this context.')
        runtime.playerThink(text, options)
        return undefined
      }
      if (
        expr.object.kind === 'variable' &&
        expr.object.name === 'player' &&
        (expr.method === 'input' || expr.method === 'prompt')
      ) {
        const first = expr.args[0]
        const text = first?.kind === 'literal' && typeof first.value === 'string'
          ? await interpolateText(
              runtime.translate?.(first.value, undefined, first.start, 'message') ?? first.value,
              runtime,
              env,
              functions,
            )
          : asText(await evaluateExpression(first!, runtime, env, functions))
        if (!runtime.playerInput) throw new Error('player.input is unavailable in this context.')
        return runtime.playerInput(text)
      }
      if (
        expr.object.kind === 'variable' &&
        expr.object.name === 'player' &&
        expr.method === 'tilt'
      ) {
        const args: ScriptRuntimeValue[] = []
        for (const arg of expr.args) {
          const value = await evaluateExpression(arg, runtime, env, functions)
          if (value !== undefined) args.push(value)
        }
        if (!runtime.tiltPlayer) throw new Error('player.tilt is unavailable in this context.')
        runtime.tiltPlayer(Number(args[0] ?? 0))
        return undefined
      }
      if (
        expr.object.kind === 'variable' &&
        expr.object.name === 'player' &&
        expr.method === 'play'
      ) {
        const args: ScriptRuntimeValue[] = []
        for (const arg of expr.args) {
          const value = await evaluateExpression(arg, runtime, env, functions)
          if (value !== undefined) args.push(value)
        }
        if (!runtime.playerPlay) throw new Error('player.play is unavailable in this context.')
        const options = args[1]
        runtime.playerPlay(
          asText(args[0] ?? ''),
          options && typeof options === 'object' && !Array.isArray(options)
            ? options as ScriptOptions
            : undefined,
        )
        return undefined
      }
      // `pnj` est un objet de contexte disponible dans les scripts de
      // déplacement. Il ne représente pas une variable utilisateur.
      if (expr.object.kind === 'variable' && expr.object.name === 'pnj') {
        if (expr.method === 'tilt') {
          if (!runtime.npcTilt) throw new Error('pnj.tilt is available only in an NPC script.')
          const args: ScriptRuntimeValue[] = []
          for (const arg of expr.args) {
            const value = await evaluateExpression(arg, runtime, env, functions)
            if (value !== undefined) args.push(value)
          }
          runtime.npcTilt(Number(args[0] ?? 0))
          return undefined
        }
        if (expr.method === 'play') {
          if (!runtime.npcPlay) throw new Error('pnj.play is available only in an NPC script.')
          const args: ScriptRuntimeValue[] = []
          for (const arg of expr.args) {
            const value = await evaluateExpression(arg, runtime, env, functions)
            if (value !== undefined) args.push(value)
          }
          const options = args[1]
          runtime.npcPlay(
            asText(args[0] ?? ''),
            options && typeof options === 'object' && !Array.isArray(options)
              ? options as ScriptOptions
              : undefined,
          )
          return undefined
        }
        if (expr.method === 'pause') {
          runtime.npcPause?.()
          return undefined
        }
        if (expr.method === 'resume') {
          runtime.npcResume?.()
          return undefined
        }
        if (expr.method === 'reboot') {
          await runtime.npcReboot?.()
          return undefined
        }
        if (expr.method === 'remove') {
          if (!runtime.npcRemove) throw new Error('pnj.remove is available only in an NPC script.')
          runtime.npcRemove()
          return undefined
        }
        throw new Error(`Unknown pnj method: ${expr.method}()`)
      }
      const object = await evaluateExpression(expr.object, runtime, env, functions)
      if (
        isTileRef(object) &&
        (expr.method === 'say' || expr.method === 'think' || expr.method === 'notice')
      ) {
        const { text, options } = await evaluateBubbleArgs(expr.args, runtime, env, functions)
        if (expr.method === 'say') {
          if (!runtime.tileSay) throw new Error('tile.say is unavailable in this context.')
          runtime.tileSay(object, text, options)
        } else if (expr.method === 'think') {
          if (!runtime.tileThink) throw new Error('tile.think is unavailable in this context.')
          runtime.tileThink(object, text, options)
        } else {
          if (!runtime.tileNotice) throw new Error('tile.notice is unavailable in this context.')
          runtime.tileNotice(object, text, options)
        }
        return undefined
      }
      const args: ScriptRuntimeValue[] = []
      for (const arg of expr.args) {
        const value = await evaluateExpression(arg, runtime, env, functions)
        if (value !== undefined) args.push(value)
      }
      if (isTileRef(object) && expr.method === 'offset') {
        const dx = args[0] === undefined ? 0 : asNumber(args[0])
        const dy = args[1] === undefined ? 0 : asNumber(args[1])
        return {
          x: object.x + dx,
          y: object.y + dy,
          floor: object.floor,
          ...(object.map === undefined ? {} : { map: object.map }),
        }
      }
      if (isTileRef(object) && expr.method === 'revert') {
        await runtime.revertTile(object)
        return true
      }
      if (isTileRef(object) && expr.method === 'play') {
        const options = args[1]
        runtime.playAtTile?.(
          object,
          asText(args[0] ?? ''),
          options && typeof options === 'object' && !Array.isArray(options)
            ? options as ScriptOptions
            : undefined,
        )
        return undefined
      }
      if (typeof object === 'string') {
        if (expr.method === 'upper') return object.toUpperCase()
        if (expr.method === 'lower') return object.toLowerCase()
        if (expr.method === 'trim') return object.trim()
        if (expr.method === 'length') return object.length
        if (expr.method === 'split') return object.split(asText(args[0] ?? ''))
        if (expr.method === 'replace') return object.replaceAll(asText(args[0] ?? ''), asText(args[1] ?? ''))
        if (expr.method === 'substring') return object.slice(asNumber(args[0] ?? 0), args[1] === undefined ? undefined : asNumber(args[1]))
        if (expr.method === 'contains') return object.includes(asText(args[0] ?? ''))
        if (expr.method === 'startsWith') return object.startsWith(asText(args[0] ?? ''))
        if (expr.method === 'endsWith') return object.endsWith(asText(args[0] ?? ''))
      }
      if (Array.isArray(object)) {
        const list = object as ScriptValue[]
        if (expr.method === 'length') return list.length
        if (expr.method === 'push') { list.push(...(args as ScriptValue[])); return list.length }
        if (expr.method === 'pop') return list.pop() ?? null
        if (expr.method === 'shift') return list.shift() ?? null
        if (expr.method === 'slice') return list.slice(asNumber(args[0] ?? 0), args[1] === undefined ? undefined : asNumber(args[1]))
        if (expr.method === 'join') return list.map(asText).join(asText(args[0] ?? ','))
        if (expr.method === 'contains') return list.includes(args[0] as ScriptValue)
        if (expr.method === 'indexOf') return list.indexOf(args[0] as ScriptValue)
      }
      if (object && typeof object === 'object') {
        if (expr.method === 'keys') return Object.keys(object)
        if (expr.method === 'values') return Object.values(object) as ScriptValue[]
        if (expr.method === 'has') return Object.prototype.hasOwnProperty.call(object, asText(args[0] ?? ''))
      }
      throw new Error(`Unknown method: ${expr.method}()`)
    }
  }
}

async function runStatements(
  statements: ScriptStatement[],
  runtime: ScriptRuntime,
  env: ScriptEnvironment,
  functions: Map<string, ScriptFunction>,
  result?: { value?: ScriptRuntimeValue },
): Promise<Flow> {
  for (const statement of statements) {
    if (runtime.isValid && !runtime.isValid()) throw new ScriptContextCancelled()
    await runtime.beforeStep?.(statement, runtime, env.callDepth ?? 0)
    if ('type' in statement) {
      if (statement.type === 'function') {
        if (!statement.moduleId && runtime.moduleId) statement.moduleId = runtime.moduleId
        env.values.set(statement.name, createClosure(statement, env))
        continue
      }
      if (statement.type === 'return') {
        return {
          type: 'return',
          ...(statement.value
            ? { value: await evaluateExpression(statement.value, runtime, env, functions) }
            : {}),
        }
      }
      if (statement.type === 'break') return { type: 'break' }
      if (statement.type === 'continue') return { type: 'continue' }
      if (statement.type === 'declare') {
        const value = await evaluateExpression(statement.value, runtime, env, functions)
        env.values.set(statement.name, value as ScriptRuntimeValue)
        continue
      }
      if (statement.type === 'update') {
        const binding = statement.scope === undefined ? findEnvBinding(env, statement.name) : undefined
        const local = binding?.value
        const current = local !== undefined ? unboxValue(local) : runtime.getVar(statement.name, statement.scope)
        let next = asNumber(current)
        if (statement.operator === '++') next += 1
        else if (statement.operator === '--') next -= 1
        else {
          const operand = asNumber(
            await evaluateExpression(statement.value!, runtime, env, functions),
          )
          if (statement.operator === '+=') next += operand
          else if (statement.operator === '-=') next -= operand
          else if (statement.operator === '*=') next *= operand
          else if (statement.operator === '/=') next /= operand
        }
        if (binding) binding.env.values.set(statement.name, next)
        else await runtime.setVar(statement.name, next, statement.scope)
        continue
      }
      if (statement.type === 'expr') {
        const value = await evaluateExpression(statement.expr, runtime, env, functions)
        if (result) result.value = value
        continue
      }
      if (statement.type === 'assignTile') {
        const value = await evaluateExpression(statement.value, runtime, env, functions)
        if (value === undefined || Array.isArray(value) || (typeof value === 'object' && value !== null)) {
          throw new Error('Expected scalar value for tile.' + statement.property)
        }
        await runtime.setTileProperty(activeTile(env), statement.property, value)
        continue
      }
      if (statement.type === 'assignTileData') {
        const value = await evaluateExpression(statement.value, runtime, env, functions)
        if (value === undefined || Array.isArray(value) || (typeof value === 'object' && value !== null)) {
          throw new Error('Expected scalar value for tile.data.' + statement.key)
        }
        await runtime.setTileData(activeTile(env), statement.key, value)
        continue
      }
      if (statement.type === 'assignVar') {
        const value = await evaluateExpression(statement.value, runtime, env, functions)
        if (value === undefined) throw new Error('Expected value for ' + statement.name)
        const binding = statement.scope === undefined ? findEnvBinding(env, statement.name) : undefined
        if (binding) {
          binding.env.values.set(statement.name, value as ScriptRuntimeValue)
        } else {
          await runtime.setVar(statement.name, value as ScriptValue | TileRef, statement.scope)
        }
        continue
      }
      if (statement.type === 'assignNpc') {
        const value = await evaluateExpression(statement.value, runtime, env, functions)
        if (value === undefined) throw new Error('Expected value for pnj.' + statement.property)
        if (!runtime.npcSetProperty) throw new Error('pnj is unavailable in this context.')
        await runtime.npcSetProperty(statement.property, value as ScriptValue)
        continue
      }
      if (statement.type === 'assignMember' || statement.type === 'assignIndex') {
        const libraryMember =
          statement.type === 'assignMember' &&
          statement.object.kind === 'variable' &&
          runtime.resolveLibraryAlias?.(statement.object.name)
            ? statement
            : null
        if (libraryMember) {
          if (!runtime.getLibraryVar || !runtime.setLibraryVar) {
            throw new Error('Libraries are unavailable in this context.')
          }
          const libraryAlias = (libraryMember.object as { name: string }).name
          const key = libraryMember.property
          if (statement.operator === '=' && statement.value) {
            if (statement.value.kind === 'variable') {
              const local = findEnvBinding(env, statement.value.name)
              if (local && isScriptClosure(local.value)) {
                if (!runtime.setLibraryFunction) {
                  throw new Error('Library overrides are unavailable in this context.')
                }
                runtime.setLibraryFunction(
                  libraryAlias,
                  key,
                  overrideFunctionFromClosure(local.value),
                )
                continue
              }
              if (!local) {
                const fn = functions.get(statement.value.name)
                if (fn) {
                  if (!runtime.setLibraryFunction) {
                    throw new Error('Library overrides are unavailable in this context.')
                  }
                  runtime.setLibraryFunction(libraryAlias, key, fn)
                  continue
                }
              }
            }
            const operand = await evaluateExpression(statement.value, runtime, env, functions)
            if (isScriptClosure(operand)) {
              if (!runtime.setLibraryFunction) {
                throw new Error('Library overrides are unavailable in this context.')
              }
              runtime.setLibraryFunction(
                libraryAlias,
                key,
                overrideFunctionFromClosure(operand),
              )
              continue
            }
            if (operand === undefined) throw new Error('Expected value for assignment.')
            await runtime.setLibraryVar(libraryAlias, key, operand as ScriptValue | TileRef)
            continue
          }
          const current = unboxValue(runtime.getLibraryVar(libraryAlias, key)) as ScriptRuntimeValue | undefined
          let next: ScriptRuntimeValue | undefined
          if (statement.operator === '++' || statement.operator === '--') {
            next = asNumber(current) + (statement.operator === '++' ? 1 : -1)
          } else {
            const operand = await evaluateExpression(statement.value!, runtime, env, functions)
            if (statement.operator === '=') {
              next = operand
            } else {
              const base = asNumber(current)
              const number = asNumber(operand)
              next = statement.operator === '+='
                ? base + number
                : statement.operator === '-='
                  ? base - number
                  : statement.operator === '*='
                    ? base * number
                    : base / number
            }
          }
          if (next === undefined) throw new Error('Expected value for assignment.')
          await runtime.setLibraryVar(libraryAlias, key, next as ScriptValue | TileRef)
          continue
        }
        const object = await evaluateExpression(statement.object, runtime, env, functions)
        let key = ''
        let current: ScriptRuntimeValue | undefined
        if (statement.type === 'assignMember') {
          key = statement.property
          if (object && typeof object === 'object' && !Array.isArray(object)) {
            current = (object as ScriptOptions)[key] as ScriptRuntimeValue | undefined
          }
        } else {
          const rawIndex = await evaluateExpression(statement.index, runtime, env, functions)
          if (Array.isArray(object)) {
            key = String(asNumber(rawIndex))
            current = object[asNumber(rawIndex)] as ScriptRuntimeValue | undefined
          } else {
            key = asText(rawIndex)
            if (object && typeof object === 'object') {
              current = (object as ScriptOptions)[key] as ScriptRuntimeValue | undefined
            }
          }
        }
        let next: ScriptRuntimeValue | undefined
        if (statement.operator === '++' || statement.operator === '--') {
          next = asNumber(unboxValue(current)) + (statement.operator === '++' ? 1 : -1)
        } else {
          const operand = await evaluateExpression(statement.value!, runtime, env, functions)
          if (statement.operator === '=') {
            next = operand
          } else {
            const base = asNumber(unboxValue(current))
            const number = asNumber(operand)
            next = statement.operator === '+='
              ? base + number
              : statement.operator === '-='
                ? base - number
                : statement.operator === '*='
                  ? base * number
                  : base / number
          }
        }
        if (next === undefined) throw new Error('Expected value for assignment.')
        if (Array.isArray(object)) {
          object[asNumber(key)] = next as ScriptValue
        } else if (object && typeof object === 'object') {
          ;(object as ScriptOptions)[key] = next as ScriptValue
        } else {
          throw new Error('Invalid assignment target.')
        }
        continue
      }
      if (statement.type === 'switch') {
        const value = await evaluateExpression(statement.value, runtime, env, functions)
        let matched: ScriptStatement[] | null = null
        for (const item of statement.cases) {
          if (item.tests.length === 0) {
            matched ??= item.body
            continue
          }
          for (const test of item.tests) {
            const candidate = await evaluateExpression(test, runtime, env, functions)
            if (candidate === value) {
              matched = item.body
              break
            }
          }
          if (matched) break
        }
        if (matched) {
          const flow = await runStatements(matched, runtime, env, functions)
          if (flow.type === 'break') continue
          if (flow.type !== 'normal') return flow
        }
        continue
      }
      if (statement.type === 'while') {
        while (Boolean(await evaluateExpression(statement.condition, runtime, env, functions))) {
          const flow = await runStatements(statement.body, runtime, env, functions)
          if (flow.type === 'break') break
          if (flow.type === 'return') return flow
        }
        continue
      }
      if (statement.type === 'forOf') {
        const iterable = await evaluateExpression(statement.iterable, runtime, env, functions)
        if (Array.isArray(iterable)) {
          const hadVariable = env.values.has(statement.variable)
          const previous = env.values.get(statement.variable)
          for (const item of iterable) {
            env.values.set(statement.variable, item as ScriptRuntimeValue)
            const flow = await runStatements(statement.body, runtime, env, functions)
            if (flow.type === 'break' || flow.type === 'return') {
              if (hadVariable) env.values.set(statement.variable, previous as ScriptRuntimeValue)
              else env.values.delete(statement.variable)
              if (flow.type === 'return') return flow
              break
            }
          }
          if (hadVariable) env.values.set(statement.variable, previous as ScriptRuntimeValue)
          else env.values.delete(statement.variable)
        }
        continue
      }
      if (statement.type === 'if') {
        const ok = Boolean(await evaluateExpression(statement.condition, runtime, env, functions))
        const flow = await runStatements(ok ? statement.then : (statement.else ?? []), runtime, env, functions)
        if (flow.type !== 'normal') return flow
        continue
      }
    }

    const args = statement.args.map((arg) => resolveArg(arg, env))
    const localCallable = findEnvBinding(env, statement.name)
    if (localCallable && isScriptClosure(localCallable.value)) {
      const value = await invokeClosure(localCallable.value, runtime, args, functions, env)
      if (value !== undefined) return { type: 'return', value }
      continue
    }
    const userFunction = functions.get(statement.name)
    if (userFunction) {
      const value = await invokeUserFunction(userFunction, runtime, args, functions, env)
      if (value !== undefined) return { type: 'return', value }
      continue
    }

    switch (statement.name) {
      case 'message': {
        const text = args.map((arg) => asText(arg)).join('\n')
        await runtime.message(text)
        break
      }
      case 'log': {
        const text = args.map((arg) => asText(arg)).join(' ')
        runtime.log?.(text)
        break
      }
      case 'say':
      case 'think':
      case 'notice': {
        let start = 0
        let options: ScriptBubbleOptions | undefined
        if (args[0] && typeof args[0] === 'object' && !Array.isArray(args[0])) {
          options = bubbleOptionsFromValue(args[0])
          start = 1
        }
        const text = args.slice(start).map((arg) => asText(arg)).join('\n')
        if (statement.name === 'say') {
          if (!runtime.say) throw new Error('say is unavailable in this context.')
          runtime.say(text, options)
        } else if (statement.name === 'think') {
          if (!runtime.think) throw new Error('think is unavailable in this context.')
          runtime.think(text, options)
        } else {
          if (!runtime.notice) throw new Error('notice is unavailable in this context.')
          runtime.notice(text, options)
        }
        break
      }
      case 'give': {
        const id = asText(args[0] ?? '')
        const second = args[1]
        if (second && typeof second === 'object' && !Array.isArray(second)) {
          await runtime.give(id, second as { qty?: number; message?: string; showName?: boolean })
        } else {
          await runtime.give(id, second === undefined ? 1 : Number(second))
        }
        break
      }
      case 'teleport': {
        if (isTileRef(args[0])) {
          const options = teleportOptionsFrom(args[1])
          await runtime.teleport(args[0], options)
          break
        }
        const options = teleportOptionsFrom(args[2])
        await runtime.teleport({
          x: Number(args[0]),
          y: Number(args[1]),
          floor: options.floor ?? runtime.currentFloor(),
          ...(options.map === undefined ? {} : { map: options.map }),
        }, options)
        break
      }
      case 'play': {
        const second = args[1]
        runtime.play?.(
          asText(args[0] ?? ''),
          second === undefined || typeof second === 'number'
            ? second
            : (second && typeof second === 'object' && !Array.isArray(second)
              ? second as ScriptOptions
              : undefined),
        )
        break
      }
      case 'stop': {
        const options = args[1]
        runtime.stop?.(
          args[0] === undefined ? undefined : asText(args[0]),
          options && typeof options === 'object' && !Array.isArray(options)
            ? options as ScriptOptions
            : undefined,
        )
        break
      }
      case 'volume': {
        const kind = asText(args[0] ?? '')
        if (kind !== 'music' && kind !== 'sound') {
          throw new Error('volume expects "music" or "sound".')
        }
        if (args.length >= 2) {
          if (!runtime.setVolume) throw new Error('volume is unavailable in this context.')
          runtime.setVolume(kind, Number(args[1]))
        }
        break
      }
      case 'setTitle':
        runtime.setTitle?.(asText(args[0] ?? ''))
        break
      case 'IDE':
        runtime.openIde?.()
        break
      case 'quit':
        runtime.quit?.()
        break
      case 'restartGame':
        if (!runtime.restartGame) throw new Error('restartGame is unavailable in this context.')
        await runtime.restartGame()
        break
      case 'pause':
        if (!runtime.npcPause) throw new Error('pause is available only in an NPC script.')
        runtime.npcPause()
        break
      case 'resume':
        if (!runtime.npcResume) throw new Error('resume is available only in an NPC script.')
        runtime.npcResume()
        break
      case 'reboot':
        if (!runtime.npcReboot) throw new Error('reboot is available only in an NPC script.')
        await runtime.npcReboot()
        break
      case 'wait':
        await runtime.wait(Number(args[0] ?? 0))
        break
      case 'stepAway':
        if (!runtime.stepAway) throw new Error('stepAway is unavailable in this context.')
        await runtime.stepAway(args[0] === undefined ? 16 : Number(args[0]))
        break
      case 'take':
        runtime.take(asText(args[0] ?? ''), args[1] === undefined ? 1 : Number(args[1]))
        break
      case 'prompt':
        await runtime.prompt(asText(args[0] ?? ''))
        break
      case 'complete':
        runtime.complete(Number(args[0] ?? 0))
        break
      case 'estTermine':
        runtime.estTermine(Number(args[0] ?? 0))
        break
      case 'setDecor': {
        const tile = args[0]
        if (!isTileRef(tile)) throw new Error('setDecor expects a tile as first argument.')
        await runtime.setTileProperty(tile, 'decor', asText(args[1] ?? ''))
        break
      }
      default:
        throw new Error(`Unknown function: ${statement.name}()`)
    }
  }
  return { type: 'normal' }
}

function literalString(expr: ScriptExpr | undefined): string | null {
  return expr?.kind === 'literal' && typeof expr.value === 'string' ? expr.value : null
}

function walkExpressionForTranslations(expr: ScriptExpr, out: TranslationEntry[]): void {
  if (expr.kind === 'call') {
    if (expr.name === 't') {
      const source = literalString(expr.args[0])
      if (source !== null) {
        out.push({ key: literalString(expr.args[1]) ?? source, source })
      }
    } else if (expr.name === 'message') {
      for (const arg of expr.args) {
        const source = literalString(arg)
        if (source !== null) out.push({ key: source, source })
      }
    } else if (expr.name === 'say' || expr.name === 'think' || expr.name === 'notice') {
      const start = expr.args[0]?.kind === 'object' ? 1 : 0
      for (let index = start; index < expr.args.length; index++) {
        const source = literalString(expr.args[index])
        if (source !== null) out.push({ key: source, source })
      }
    } else if (expr.name === 'prompt' || expr.name === 'input') {
      const source = literalString(expr.args[0])
      if (source !== null) out.push({ key: source, source })
    } else if (expr.name === 'ask') {
      const source = literalString(expr.args[0])
      if (source !== null) out.push({ key: source, source })
      const choices = expr.args[1]
      if (choices?.kind === 'array') {
        for (const choice of choices.items) {
          const text = literalString(choice)
          if (text !== null) out.push({ key: text, source: text })
        }
      }
    }
    for (const arg of expr.args) walkExpressionForTranslations(arg, out)
    return
  }
  if (expr.kind === 'array') {
    for (const item of expr.items) walkExpressionForTranslations(item, out)
    return
  }
  if (expr.kind === 'object') {
    for (const property of expr.properties) walkExpressionForTranslations(property.value, out)
    return
  }
  if (expr.kind === 'binary') {
    walkExpressionForTranslations(expr.left, out)
    walkExpressionForTranslations(expr.right, out)
    return
  }
  if (expr.kind === 'unary') {
    walkExpressionForTranslations(expr.value, out)
    return
  }
  if (expr.kind === 'ternary') {
    walkExpressionForTranslations(expr.test, out)
    walkExpressionForTranslations(expr.consequent, out)
    walkExpressionForTranslations(expr.alternate, out)
    return
  }
  if (expr.kind === 'member') {
    walkExpressionForTranslations(expr.object, out)
    return
  }
  if (expr.kind === 'index') {
    walkExpressionForTranslations(expr.object, out)
    walkExpressionForTranslations(expr.index, out)
    return
  }
  if (expr.kind === 'method') {
    walkExpressionForTranslations(expr.object, out)
    const isBubble = expr.method === 'say' || expr.method === 'think' || expr.method === 'notice'
    const start = isBubble && expr.args[0]?.kind === 'object' ? 1 : 0
    for (let index = 0; index < expr.args.length; index++) {
      const arg = expr.args[index]!
      if (isBubble && index >= start) {
        const source = literalString(arg)
        if (source !== null) out.push({ key: source, source })
        else walkExpressionForTranslations(arg, out)
      } else {
        walkExpressionForTranslations(arg, out)
      }
    }
  }
}

function walkStatementsForTranslations(statements: ScriptStatement[], out: TranslationEntry[]): void {
  for (const statement of statements) {
    if (!('type' in statement)) continue
    if (statement.type === 'expr') walkExpressionForTranslations(statement.expr, out)
    else if (statement.type === 'declare') walkExpressionForTranslations(statement.value, out)
    else if (statement.type === 'assignVar') walkExpressionForTranslations(statement.value, out)
    else if (statement.type === 'update' && statement.value) walkExpressionForTranslations(statement.value, out)
    else if (statement.type === 'if') {
      walkExpressionForTranslations(statement.condition, out)
      walkStatementsForTranslations(statement.then, out)
      if (statement.else) walkStatementsForTranslations(statement.else, out)
    } else if (statement.type === 'while') {
      walkExpressionForTranslations(statement.condition, out)
      walkStatementsForTranslations(statement.body, out)
    } else if (statement.type === 'forOf') {
      walkExpressionForTranslations(statement.iterable, out)
      walkStatementsForTranslations(statement.body, out)
    } else if (statement.type === 'switch') {
      walkExpressionForTranslations(statement.value, out)
      for (const item of statement.cases) {
        for (const test of item.tests) walkExpressionForTranslations(test, out)
        walkStatementsForTranslations(item.body, out)
      }
    } else if (statement.type === 'return' && statement.value) {
      walkExpressionForTranslations(statement.value, out)
    } else if (statement.type === 'function') {
      walkStatementsForTranslations(statement.body, out)
    } else if (statement.type === 'assignTile' || statement.type === 'assignTileData') {
      walkExpressionForTranslations(statement.value, out)
    }
  }
}


function lineColumnAt(source: string, index: number): { line: number; column: number } {
  const before = source.slice(0, Math.max(0, index))
  const line = before.split('\n').length
  const lastBreak = before.lastIndexOf('\n')
  return { line, column: index - lastBreak }
}

function roleForCallArg(name: string, argIndex: number): string | undefined {
  if (name === 'message' || name === 'say' || name === 'think' || name === 'notice') return 'message'
  if (name === 'ask' || name === 'prompt' || name === 'input') return argIndex === 0 ? 'input' : 'choice'
  if (name === 'setTitle') return 'title'
  if (name === 't') return argIndex === 0 ? 'message' : 'technical'
  if (name === 'give' || name === 'has' || name === 'take') return argIndex === 0 ? 'technical' : undefined
  if (name === 'play' || name === 'stop') return argIndex === 0 ? 'technical' : undefined
  if (name === 'teleport') return 'technical'
  if (name === 'tile') return argIndex === 3 ? 'technical' : undefined
  if (name === 'setDecor') return argIndex === 1 ? 'technical' : undefined
  if (name === 'raw') return 'technical'
  return undefined
}

function roleForProperty(property: string): string | undefined {
  if (property === 'message') return 'message'
  if (property === 'label') return 'label'
  if (property === 'title') return 'title'
  if (property === 'description' || property === 'desc') return 'description'
  if (property === 'input' || property === 'placeholder') return 'input'
  if (property === 'id' || property === 'map' || property === 'sound' || property === 'music' || property === 'face' || property === 'character') return 'technical'
  return undefined
}

function addLiteralTranslation(
  expr: Extract<ScriptExpr, { kind: 'literal' }>,
  source: string,
  owner: string,
  context: Omit<TranslationContext, 'line' | 'column'>,
  role: string | undefined,
  out: Map<string, TranslationEntry>,
  explicitKey?: string,
  raw = false,
): void {
  const literalType = typeof expr.value === 'number' ? 'number' : 'string'
  if (literalType === 'number') {
    const text = String(expr.value)
    const start = expr.start ?? 0
    const key = sourceOccurrenceKey(owner, start, text)
    if (!out.has(key)) {
      out.set(key, {
        key,
        source: text,
        literalType,
        role: role ?? 'unknown',
        translatable: false,
        context: { ...context, ...lineColumnAt(source, start) },
      })
    }
    return
  }
  if (typeof expr.value !== 'string') return
  const text = expr.value
  const start = expr.start ?? 0
  const key = explicitKey ?? sourceOccurrenceKey(owner, start, text)
  if (out.has(key)) return
  const resolvedRole = role ?? 'unknown'
  out.set(key, {
    key,
    source: text,
    literalType,
    role: resolvedRole,
    translatable: !raw && resolvedRole !== 'technical',
    context: { ...context, ...lineColumnAt(source, start) },
  })
}

function walkExpressionForOccurrences(
  expr: ScriptExpr,
  source: string,
  owner: string,
  context: Omit<TranslationContext, 'line' | 'column'>,
  out: Map<string, TranslationEntry>,
  inheritedRole?: string,
  raw = false,
): void {
  if (expr.kind === 'literal') {
    addLiteralTranslation(expr, source, owner, context, inheritedRole, out, undefined, raw)
    return
  }
  if (expr.kind === 'call') {
    if (expr.name === 'raw') {
      for (const arg of expr.args) {
        walkExpressionForOccurrences(arg, source, owner, context, out, 'technical', true)
      }
      return
    }
    if (expr.name === 't') {
      const first = expr.args[0]
      const keyArg = expr.args[1]
      const explicitKey = keyArg?.kind === 'literal' && typeof keyArg.value === 'string'
        ? keyArg.value
        : undefined
      if (first?.kind === 'literal' && typeof first.value === 'string') {
        addLiteralTranslation(first, source, owner, context, 'message', out, explicitKey)
      } else if (first) {
        walkExpressionForOccurrences(first, source, owner, context, out, 'message', raw)
      }
      if (keyArg) walkExpressionForOccurrences(keyArg, source, owner, context, out, 'technical', true)
      for (const arg of expr.args.slice(2)) {
        walkExpressionForOccurrences(arg, source, owner, context, out, undefined, raw)
      }
      return
    }
    for (let index = 0; index < expr.args.length; index++) {
      const role = roleForCallArg(expr.name, index)
      const arg = expr.args[index]!
      if (arg.kind === 'array') {
        for (const item of arg.items) {
          walkExpressionForOccurrences(item, source, owner, context, out, role ?? inheritedRole, raw)
        }
      } else {
        walkExpressionForOccurrences(arg, source, owner, context, out, role ?? inheritedRole, raw)
      }
    }
    return
  }
  if (expr.kind === 'array') {
    for (const item of expr.items) {
      walkExpressionForOccurrences(item, source, owner, context, out, inheritedRole, raw)
    }
    return
  }
  if (expr.kind === 'object') {
    for (const property of expr.properties) {
      const propertyRole = roleForProperty(property.key) ?? inheritedRole
      walkExpressionForOccurrences(property.value, source, owner, context, out, propertyRole, raw)
    }
    return
  }
  if (expr.kind === 'binary') {
    walkExpressionForOccurrences(expr.left, source, owner, context, out, inheritedRole, raw)
    walkExpressionForOccurrences(expr.right, source, owner, context, out, inheritedRole, raw)
    return
  }
  if (expr.kind === 'unary') {
    walkExpressionForOccurrences(expr.value, source, owner, context, out, inheritedRole, raw)
    return
  }
  if (expr.kind === 'ternary') {
    walkExpressionForOccurrences(expr.test, source, owner, context, out, inheritedRole, raw)
    walkExpressionForOccurrences(expr.consequent, source, owner, context, out, inheritedRole, raw)
    walkExpressionForOccurrences(expr.alternate, source, owner, context, out, inheritedRole, raw)
    return
  }
  if (expr.kind === 'member') {
    walkExpressionForOccurrences(expr.object, source, owner, context, out, inheritedRole, raw)
    return
  }
  if (expr.kind === 'index') {
    walkExpressionForOccurrences(expr.object, source, owner, context, out, inheritedRole, raw)
    walkExpressionForOccurrences(expr.index, source, owner, context, out, inheritedRole, raw)
    return
  }
  if (expr.kind === 'method') {
    walkExpressionForOccurrences(expr.object, source, owner, context, out, inheritedRole, raw)
    const isBubble = expr.method === 'say' || expr.method === 'think' || expr.method === 'notice'
    const start = isBubble && expr.args[0]?.kind === 'object' ? 1 : 0
    for (let index = 0; index < expr.args.length; index++) {
      const role = isBubble ? (index < start ? 'technical' : 'message') : inheritedRole
      walkExpressionForOccurrences(expr.args[index]!, source, owner, context, out, role, raw)
    }
  }
}

function walkStatementsForOccurrences(
  statements: ScriptStatement[],
  source: string,
  owner: string,
  context: Omit<TranslationContext, 'line' | 'column'>,
  out: Map<string, TranslationEntry>,
  functionName?: string,
): void {
  const scoped = { ...context, ...(functionName ? { function: functionName } : {}) }
  for (const statement of statements) {
    if (!('type' in statement)) continue
    if (statement.type === 'expr') {
      walkExpressionForOccurrences(statement.expr, source, owner, scoped, out)
    } else if (statement.type === 'declare') {
      walkExpressionForOccurrences(statement.value, source, owner, scoped, out)
    } else if (statement.type === 'assignVar' || statement.type === 'assignNpc') {
      walkExpressionForOccurrences(statement.value, source, owner, scoped, out)
    } else if (statement.type === 'update' && statement.value) {
      walkExpressionForOccurrences(statement.value, source, owner, scoped, out)
    } else if (statement.type === 'if') {
      walkExpressionForOccurrences(statement.condition, source, owner, scoped, out)
      walkStatementsForOccurrences(statement.then, source, owner, scoped, out, functionName)
      if (statement.else) walkStatementsForOccurrences(statement.else, source, owner, scoped, out, functionName)
    } else if (statement.type === 'while') {
      walkExpressionForOccurrences(statement.condition, source, owner, scoped, out)
      walkStatementsForOccurrences(statement.body, source, owner, scoped, out, functionName)
    } else if (statement.type === 'forOf') {
      walkExpressionForOccurrences(statement.iterable, source, owner, scoped, out)
      walkStatementsForOccurrences(statement.body, source, owner, scoped, out, functionName)
    } else if (statement.type === 'switch') {
      walkExpressionForOccurrences(statement.value, source, owner, scoped, out)
      for (const item of statement.cases) {
        for (const test of item.tests) walkExpressionForOccurrences(test, source, owner, scoped, out)
        walkStatementsForOccurrences(item.body, source, owner, scoped, out, functionName)
      }
    } else if (statement.type === 'return' && statement.value) {
      walkExpressionForOccurrences(statement.value, source, owner, scoped, out)
    } else if (statement.type === 'function') {
      walkStatementsForOccurrences(statement.body, source, owner, context, out, statement.name)
    } else if (statement.type === 'assignTile' || statement.type === 'assignTileData') {
      walkExpressionForOccurrences(statement.value, source, owner, scoped, out)
    }
  }
}

/**
 * Extrait toutes les occurrences de littéraux d'un script, avec une clé
 * automatique liée au propriétaire (game, map, case...) et à la position.
 */
export function collectTranslationOccurrences(
  source: string,
  owner: string,
  context: Omit<TranslationContext, 'line' | 'column'> = {},
): TranslationEntry[] {
  const entries = new Map<string, TranslationEntry>()
  const ast = parseScript(source)
  walkStatementsForOccurrences(ast, source, owner, context, entries)
  return [...entries.values()]
}

/** Extrait les textes traduisibles d'un source de script, sans doublon. */
export function collectTranslations(source: string): TranslationEntry[] {
  const entries: TranslationEntry[] = []
  walkStatementsForTranslations(parseScript(source), entries)
  const seen = new Set<string>()
  return entries.filter((entry) => {
    const id = `${entry.key}\u0000${entry.source}`
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

async function invokeUserFunction(
  fn: ScriptFunction,
  runtime: ScriptRuntime,
  args: ScriptRuntimeValue[],
  functions: Map<string, ScriptFunction>,
  callerEnv?: ScriptEnvironment,
): Promise<ScriptRuntimeValue | undefined> {
  const targetRuntime = fn.moduleId && runtime.forWorld
    ? runtime.forWorld(fn.moduleId)
    : runtime
  const targetFunctions = fn.moduleId && runtime.functionsForWorld
    ? runtime.functionsForWorld(fn.moduleId)
    : functions
  const scopedRuntime = {
    ...(fn.sourceKey ? { ...targetRuntime, breakpointKey: fn.sourceKey } : targetRuntime),
    ...(runtime.manual ? { manual: true } : {}),
  }
  const values = new Map<string, ScriptRuntimeValue>()
  fn.params.forEach((param, index) => {
    const value = args[index]
    if (value !== undefined) values.set(param, value as ScriptRuntimeValue)
  })
  const childEnv: ScriptEnvironment = {
    values,
    callDepth: (callerEnv?.callDepth ?? 0) + 1,
  }
  if (fn.closureEnv) childEnv.parent = fn.closureEnv
  const flow = await runStatements(fn.body, scopedRuntime, childEnv, targetFunctions)
  return flow.type === 'return' ? flow.value : undefined
}

async function invokeClosure(
  closure: ScriptClosure,
  runtime: ScriptRuntime,
  args: ScriptRuntimeValue[],
  functions: Map<string, ScriptFunction>,
  callerEnv?: ScriptEnvironment,
): Promise<ScriptRuntimeValue | undefined> {
  const fn = closure.fn
  const targetRuntime = fn.moduleId && runtime.forWorld
    ? runtime.forWorld(fn.moduleId)
    : runtime
  const targetFunctions = fn.moduleId && runtime.functionsForWorld
    ? runtime.functionsForWorld(fn.moduleId)
    : functions
  const scopedRuntime = {
    ...(fn.sourceKey ? { ...targetRuntime, breakpointKey: fn.sourceKey } : targetRuntime),
    ...(runtime.manual ? { manual: true } : {}),
  }
  const values = new Map<string, ScriptRuntimeValue>()
  fn.params.forEach((param, index) => {
    const value = args[index]
    if (value !== undefined) values.set(param, value)
  })
  const childEnv: ScriptEnvironment = {
    tile: closure.env.tile,
    values,
    parent: fn.closureEnv ?? closure.env,
    callDepth: (callerEnv?.callDepth ?? 0) + 1,
  }
  const flow = await runStatements(fn.body, scopedRuntime, childEnv, targetFunctions)
  return flow.type === 'return' ? flow.value : undefined
}

export async function interpretScript(
  ast: ScriptAst,
  runtime: ScriptRuntime,
  options: {
    tile?: TileRef
    functions?: Map<string, ScriptFunction>
    variables?: Record<string, ScriptValue>
  } = {},
): Promise<void> {
  const functions = options.functions ?? new Map<string, ScriptFunction>()
  for (const statement of ast) {
    if ('type' in statement && statement.type === 'function') {
      if (!statement.moduleId && runtime.moduleId) statement.moduleId = runtime.moduleId
      functions.set(statement.name, statement)
    }
  }
  const values = new Map<string, ScriptRuntimeValue>()
  if (options.tile) values.set('tile', options.tile)
  if (options.variables) {
    for (const [name, value] of Object.entries(options.variables)) values.set(name, value)
  }
  const env: ScriptEnvironment = { tile: options.tile, values }
  await runStatements(ast, runtime, env, functions)
}

/** Runs a console entry (expressions and statements) in the current runtime. */
export async function interpretExpression(
  source: string,
  runtime: ScriptRuntime,
  functions: Map<string, ScriptFunction>,
): Promise<unknown> {
  const ast = parseScript(source)
  const env: ScriptEnvironment = { values: new Map() }
  const result: { value?: ScriptRuntimeValue } = {}
  const flow = await runStatements(ast, runtime, env, functions, result)
  return flow.type === 'return' ? flow.value : result.value
}

export async function interpretFunction(
  fn: ScriptFunction,
  runtime: ScriptRuntime,
  args: ScriptRuntimeValue[],
  functions: Map<string, ScriptFunction>,
): Promise<ScriptRuntimeValue | undefined> {
  const targetRuntime = fn.moduleId && runtime.forWorld
    ? runtime.forWorld(fn.moduleId)
    : runtime
  const targetFunctions = fn.moduleId && runtime.functionsForWorld
    ? runtime.functionsForWorld(fn.moduleId)
    : functions
  const scopedRuntime = {
    ...(fn.sourceKey ? { ...targetRuntime, breakpointKey: fn.sourceKey } : targetRuntime),
    ...(runtime.manual ? { manual: true } : {}),
  }
  const values = new Map<string, ScriptRuntimeValue>()
  fn.params.forEach((param, index) => {
    const value = args[index]
    if (value !== undefined) values.set(param, value as ScriptRuntimeValue)
  })
  const env: ScriptEnvironment = { values }
  if (fn.closureEnv) env.parent = fn.closureEnv
  const flow = await runStatements(fn.body, scopedRuntime, env, targetFunctions)
  return flow.type === 'return' ? flow.value : undefined
}

export function collectFunctions(ast: ScriptAst): Map<string, ScriptFunction> {
  const functions = new Map<string, ScriptFunction>()
  for (const statement of ast) {
    if ('type' in statement && statement.type === 'function') {
      functions.set(statement.name, statement)
    }
  }
  return functions
}
