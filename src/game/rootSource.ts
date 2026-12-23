import { isVarValue, type VarRecord, type VarValue } from './variables'
import { formatScriptBuiltinName, isScriptBuiltinName } from './scriptBuiltins'

/** Portées racine connues du langage Codefun. */
export type RootScope = 'game' | 'player' | 'map'

export type RootNames = Partial<Record<RootScope, VarRecord>>

export interface RootDeclaration {
  name: string
  value: VarValue
  line: number
  kind: 'var' | 'const'
}

export interface ExtractRootVarsResult {
  source: string
  vars: VarRecord
  consts: VarRecord
  declarations: RootDeclaration[]
  error?: string
}

const ROOT_LINE = /^(var|const)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*(.+?)\s*$/
const TILE_VALUE =
  /^tile\(\s*(-?\d+)\s*,\s*(-?\d+)(?:\s*,\s*(-?\d+))?(?:\s*,\s*("[^"]*"|'[^']*'|-?\d+))?\s*\)$/

export function isTileValue(value: unknown): value is { x: number; y: number; floor: number; map?: string | number } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const tile = value as Record<string, unknown>
  if (typeof tile.x !== 'number' || typeof tile.y !== 'number' || typeof tile.floor !== 'number') {
    return false
  }
  return Object.keys(tile).every((key) => ['x', 'y', 'floor', 'map'].includes(key))
}

/** Source d'une valeur racine : littéral JSON, ou tile(x, y[, floor[, map]]). */
export function renderRootValue(value: VarValue): string {
  if (isTileValue(value)) {
    const map = value.map === undefined ? '' : `, ${JSON.stringify(value.map)}`
    return `tile(${value.x}, ${value.y}, ${value.floor}${map})`
  }
  return JSON.stringify(value)
}

/**
 * Extrait les déclarations `var` et `const` de racine. Celles qui sont dans
 * une fonction sont laissées au parser de script et restent locales.
 */
export function extractRootVars(source: string, kind: string): ExtractRootVarsResult {
  const vars: VarRecord = {}
  const consts: VarRecord = {}
  const declarations: RootDeclaration[] = []
  const lines = source.split('\n')
  const kept: string[] = []
  let depth = 0
  let inBlockComment = false
  let quote: string | null = null

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!
    const atRoot = depth === 0 && !inBlockComment && quote === null
    const match = atRoot ? ROOT_LINE.exec(line) : null
    if (!match) {
      kept.push(line)
      const state = scanLine(line, { depth, inBlockComment, quote })
      depth = state.depth
      inBlockComment = state.inBlockComment
      quote = state.quote
      continue
    }

    const declarationKind = match[1] as 'var' | 'const'
    const name = match[2]!
    const raw = match[3]!
    const lineNumber = index + 1
    if (isScriptBuiltinName(name)) {
      return { source, vars: {}, consts: {}, declarations: [], error: `Ligne ${lineNumber} : nom réservé : ${formatScriptBuiltinName(name)}` }
    }
    let value: unknown
    const tile = TILE_VALUE.exec(raw)
    if (tile) {
      const x = Number(tile[1])
      const y = Number(tile[2])
      const floor = tile[3] === undefined ? 0 : Number(tile[3])
      if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(floor)) {
        return { source, vars: {}, consts: {}, declarations: [], error: `Ligne ${lineNumber} : valeur de ${kind} invalide : ${name}` }
      }
      let map: string | number | undefined
      if (tile[4] !== undefined) {
        map = tile[4].startsWith('"') || tile[4].startsWith("'")
          ? tile[4].slice(1, -1)
          : Number(tile[4])
      }
      value = { x, y, floor, ...(map === undefined ? {} : { map }) }
    } else {
      try {
        value = JSON.parse(raw)
      } catch {
        return { source, vars: {}, consts: {}, declarations: [], error: `Ligne ${lineNumber} : valeur de ${kind} invalide : ${name}` }
      }
    }
    if (!isVarValue(value)) {
      return { source, vars: {}, consts: {}, declarations: [], error: `Ligne ${lineNumber} : valeur de ${kind} invalide : ${name}` }
    }
    if (
      Object.prototype.hasOwnProperty.call(vars, name) ||
      Object.prototype.hasOwnProperty.call(consts, name)
    ) {
      return { source, vars: {}, consts: {}, declarations: [], error: `Ligne ${lineNumber} : ${name} déclaré en double.` }
    }
    if (declarationKind === 'const') consts[name] = value as VarValue
    else vars[name] = value as VarValue
    declarations.push({ name, value: value as VarValue, line: lineNumber, kind: declarationKind })
    // On garde une ligne vide pour conserver les numéros de ligne des fonctions.
    kept.push('')
  }

  return { source: kept.join('\n'), vars, consts, declarations }
}

export function rootCollision(
  declarations: RootDeclaration[],
  reserved: RootNames | undefined,
  labels: Partial<Record<RootScope, string>> = {},
): string | null {
  if (!reserved) return null
  for (const declaration of declarations) {
    for (const scope of ['game', 'player', 'map'] as const) {
      if (!Object.prototype.hasOwnProperty.call(reserved[scope] ?? {}, declaration.name)) continue
      const label = labels[scope] ?? scope
      return `Ligne ${declaration.line} : ${declaration.name} existe déjà dans ${label}.`
    }
  }
  return null
}

function scanLine(
  line: string,
  state: { depth: number; inBlockComment: boolean; quote: string | null },
): { depth: number; inBlockComment: boolean; quote: string | null } {
  let { depth, inBlockComment, quote } = state
  for (let index = 0; index < line.length; index++) {
    const char = line[index]!
    const next = line[index + 1]
    if (inBlockComment) {
      if (char === '*' && next === '/') {
        inBlockComment = false
        index++
      }
      continue
    }
    if (quote !== null) {
      if (char === '\\') {
        index++
        continue
      }
      if (char === quote) quote = null
      continue
    }
    if (char === '/' && next === '/') break
    if (char === '/' && next === '*') {
      inBlockComment = true
      index++
      continue
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char
      continue
    }
    if (char === '{') depth++
    else if (char === '}') depth = Math.max(0, depth - 1)
  }
  return { depth, inBlockComment, quote }
}
