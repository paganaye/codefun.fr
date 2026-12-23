import type { FileNode, FunctionDeclaration, Statement } from '@/lang/ast'
import { parseJsStrict } from '@/lang/parse'
import { printJs } from '@/lang/print'
import type { MapNpcScriptEntry, MapScriptEntry } from './GameMap'
import { extractRootVars, isTileValue, rootCollision, type RootNames } from './rootSource'
import type { VarRecord } from './variables'
import { findInvalidStatement, lineAt } from './sourceCheck'

const TILE_FUNCTION = /^on_tile_(\d+)_(\d+)(?:_(m?\d+))?_(walk|interact)$/
const NPC_FUNCTION = /^on_pnj_(\d+)_(\d+)(?:_(m?\d+))?_(spawn|interact)$/

export interface ParsedMapSource {
  script: string
  mapvars: VarRecord
  namedTiles: Record<string, { x: number; y: number; floor: number }>
  scripts: MapScriptEntry[]
  npcs: MapNpcScriptEntry[]
}

export interface MapSourceResult {
  value?: ParsedMapSource
  error?: string
}

/** Parse la vue source d'une carte. Toutes les variables racine sont des mapvars. */
export function parseMapSource(
  source: string,
  width: number,
  height: number,
  reserved?: RootNames,
): MapSourceResult {
  const extracted = extractRootVars(source, 'carte')
  if (extracted.error) return { error: extracted.error }
  const collision = rootCollision(extracted.declarations, reserved, { game: 'game', player: 'player' })
  if (collision) return { error: collision }
  for (const declaration of extracted.declarations) {
    if (!isTileValue(declaration.value) || declaration.value.map !== undefined) continue
    const { x, y } = declaration.value
    if (x < 0 || y < 0 || x >= width || y >= height) {
      return { error: `Ligne ${declaration.line} : tuile hors carte : ${declaration.name}` }
    }
  }
  const constLines = new Map(
    extracted.declarations
      .filter((declaration) => declaration.kind === 'const')
      .map((declaration) => [declaration.name, declaration.line]),
  )
  const namedTiles: Record<string, { x: number; y: number; floor: number }> = {}
  for (const [name, value] of Object.entries(extracted.consts)) {
    const line = constLines.get(name) ?? 0
    if (!isTileValue(value) || value.map !== undefined) {
      return { error: `Ligne ${line} : const de carte doit être une tuile de cette carte : ${name}` }
    }
    namedTiles[name] = { x: value.x, y: value.y, floor: value.floor }
  }

  const cleaned = extracted.source
  let file: FileNode
  try {
    file = parseJsStrict(cleaned)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const line = (error as { line?: number }).line
    const column = (error as { column?: number }).column
    const where = line ? `Ligne ${line}${column ? `, colonne ${column}` : ''} : ` : ''
    return { error: `${where}Erreur de syntaxe : ${message}` }
  }
  const invalid = findInvalidStatement(file.statements)
  if (invalid) {
    const line = invalid.span ? lineAt(cleaned, invalid.span.start) : 1
    return { error: `Ligne ${line} : ${(invalid as { text?: string }).text ?? 'ligne invalide'}` }
  }

  const root: Statement[] = []
  const scripts: MapScriptEntry[] = []
  const npcs: MapNpcScriptEntry[] = []
  const seen = new Set<string>()

  const readFloor = (raw: string | undefined): number =>
    raw ? (raw.startsWith('m') ? -Number(raw.slice(1)) : Number(raw)) : 0
  const validPosition = (name: string, x: number, y: number): string | null => {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= width || y >= height) {
      return `Case hors carte dans ${name}`
    }
    return null
  }
  const bodyOf = (statement: FunctionDeclaration): string => {
    const body: FileNode = {
      kind: 'File',
      language: 'js',
      statements: statement.body.statements,
    }
    return printJs(body).trim()
  }

  for (const statement of file.statements) {
    if (
      statement.kind === 'DirectiveComment' ||
      statement.kind === 'BlockComment' ||
      statement.kind === 'BlankLine'
    ) {
      continue
    }
    const printed = printJs({ kind: 'File', language: 'js', statements: [statement] }).trim()
    if (!printed) continue
    if (statement.kind !== 'FunctionDeclaration') {
      const line = statement.span ? lineAt(cleaned, statement.span.start) : 1
      return { error: `Ligne ${line} : Code à la racine interdit : ${printed}` }
    }

    const npcMatch = NPC_FUNCTION.exec(statement.name)
    if (npcMatch) {
      const x = Number(npcMatch[1])
      const y = Number(npcMatch[2])
      const floor = readFloor(npcMatch[3])
      const on = npcMatch[4] === 'spawn' ? 'movement' : 'interact'
      const invalid = validPosition(statement.name, x, y)
      if (invalid) return { error: invalid }
      const key = `${x},${y},${floor},npc,${on}`
      if (seen.has(key)) return { error: `Fonction en double : ${statement.name}` }
      seen.add(key)
      npcs.push({ at: [x, y], on, floor, code: bodyOf(statement) })
      continue
    }

    const tileMatch = TILE_FUNCTION.exec(statement.name)
    if (!tileMatch) {
      root.push(statement)
      continue
    }
    const x = Number(tileMatch[1])
    const y = Number(tileMatch[2])
    const floor = readFloor(tileMatch[3])
    const on = tileMatch[4] as 'walk' | 'interact'
    const invalid = validPosition(statement.name, x, y)
    if (invalid) return { error: invalid }
    const key = `${x},${y},${floor},${on}`
    if (seen.has(key)) return { error: `Fonction en double : ${statement.name}` }
    seen.add(key)
    scripts.push({ at: [x, y], on, floor, code: bodyOf(statement) })
  }

  return {
    value: {
      script: printJs({ kind: 'File', language: 'js', statements: root }).trim(),
      mapvars: extracted.vars,
      namedTiles,
      scripts,
      npcs,
    },
  }
}
