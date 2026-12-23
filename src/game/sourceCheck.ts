import type { Statement } from '@/lang/ast'

/** First invalid statement in a parsed tree, if any. */
export function findInvalidStatement(statements: Statement[]): Statement | null {
  for (const statement of statements) {
    if (statement.kind === 'InvalidStatement') return statement
    if (statement.kind === 'BlockStatement') {
      const nested = findInvalidStatement(statement.statements)
      if (nested) return nested
    }
    if (statement.kind === 'FunctionDeclaration') {
      const nested = findInvalidStatement(statement.body.statements)
      if (nested) return nested
    }
    if (statement.kind === 'IfStatement') {
      const nested =
        findInvalidStatement(statement.consequent.statements) ||
        (statement.alternate ? findInvalidStatement(statement.alternate.statements) : null)
      if (nested) return nested
    }
    if (statement.kind === 'WhileStatement') {
      const nested = findInvalidStatement(statement.body.statements)
      if (nested) return nested
    }
    if (statement.kind === 'ForOfStatement') {
      const nested = findInvalidStatement(statement.body.statements)
      if (nested) return nested
    }
    if (statement.kind === 'SwitchStatement') {
      for (const item of statement.cases) {
        const nested = findInvalidStatement(item.body.statements)
        if (nested) return nested
      }
    }
  }
  return null
}

/** 1-based line number for a character offset. */
export function lineAt(source: string, index: number): number {
  return source.slice(0, Math.max(0, index)).split('\n').length
}
