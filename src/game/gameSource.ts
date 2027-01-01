import type { FileNode, Statement } from '@/lang/ast'
import { parseJsStrict } from '@/lang/parse'
import { printJs } from '@/lang/print'
import type { VarRecord } from './variables'
import { extractRootVars, renderRootValue, rootCollision, type RootNames } from './rootSource'
import { findInvalidStatement, lineAt } from './sourceCheck'

export interface ParsedGameSource {
  gamevars: VarRecord
  script: string
}

export interface ParsedUserSource {
  playervars: VarRecord
}

export interface GameSourceResult {
  value?: ParsedGameSource
  error?: string
}

export interface UserSourceResult {
  value?: ParsedUserSource
  error?: string
}

function parseFunctions(cleaned: string, keepComments = false): { script?: string; error?: string } {
  let file: FileNode
  try {
    file = parseJsStrict(cleaned)
  } catch (error) {
    return { error: `Syntax error: ${error instanceof Error ? error.message : String(error)}` }
  }
  const invalid = findInvalidStatement(file.statements)
  if (invalid) {
    const line = invalid.span ? lineAt(cleaned, invalid.span.start) : 1
    return { error: `Line ${line}: ${(invalid as { text?: string }).text ?? 'invalid line'}` }
  }

  const root: Statement[] = []
  for (const statement of file.statements) {
    if (statement.kind === 'DirectiveComment' || statement.kind === 'BlankLine') continue
    const printed = printJs({ kind: 'File', language: 'js', statements: [statement] }).trim()
    if (!printed) continue
    if (statement.kind === 'BlockComment') {
      if (keepComments) root.push(statement)
      continue
    }
    if (statement.kind !== 'FunctionDeclaration') {
      const line = statement.span ? lineAt(cleaned, statement.span.start) : 1
      return { error: `Line ${line}: top-level code is not allowed: ${printed}` }
    }
    root.push(statement)
  }
  return { script: printJs({ kind: 'File', language: 'js', statements: root }).trim() }
}

/** Parse l'éditeur Jeu : uniquement des variables de jeu et des fonctions. */
export function parseGameSource(source: string, reserved?: RootNames): GameSourceResult {
  const extracted = extractRootVars(source, 'game')
  if (extracted.error) return { error: extracted.error }
  const constant = extracted.declarations.find((declaration) => declaration.kind === 'const')
  if (constant) return { error: `Line ${constant.line}: const is not supported in the Game editor.` }
  const collision = rootCollision(extracted.declarations, reserved, { player: 'player', map: 'map' })
  if (collision) return { error: collision }
  const parsed = parseFunctions(extracted.source, true)
  if (parsed.error) return { error: parsed.error }
  return { value: { gamevars: extracted.vars, script: parsed.script ?? '' } }
}

/** Parse l'éditeur Joueur : uniquement des variables de joueur. */
export function parseUserSource(source: string, reserved?: RootNames): UserSourceResult {
  const extracted = extractRootVars(source, 'player')
  if (extracted.error) return { error: extracted.error }
  const constant = extracted.declarations.find((declaration) => declaration.kind === 'const')
  if (constant) return { error: `Line ${constant.line}: const is not supported in the Player editor.` }
  const collision = rootCollision(extracted.declarations, reserved, { game: 'game', map: 'map' })
  if (collision) return { error: collision }
  const parsed = parseFunctions(extracted.source)
  if (parsed.error) return { error: parsed.error }
  if (parsed.script?.trim()) {
    return { error: 'Line 1: functions are not allowed in the Player editor.' }
  }
  return { value: { playervars: extracted.vars } }
}

export function buildGameSource(gamevars: VarRecord, script: string): string {
  const lines = Object.entries(gamevars).map(([name, value]) => `var ${name} = ${renderRootValue(value)}`)
  if (lines.length && script.trim()) lines.push('')
  if (script.trim()) lines.push(script.trim())
  return lines.join('\n')
}

export function buildUserSource(playervars: VarRecord): string {
  return Object.entries(playervars)
    .map(([name, value]) => `var ${name} = ${renderRootValue(value)}`)
    .join('\n')
}
