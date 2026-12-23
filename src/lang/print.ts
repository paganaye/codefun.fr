import type {
  AstNode,
  BinaryOperator,
  BlockStatement,
  Expression,
  FileNode,
  Statement,
} from './ast'

type PrintLanguage = 'js' | 'python'

const BINARY_PRECEDENCE: Record<BinaryOperator, number> = {
  or: 1,
  and: 2,
  '==': 3,
  '!=': 3,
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

function binaryOperator(operator: BinaryOperator, language: PrintLanguage): string {
  if (language === 'js') {
    if (operator === 'and') return '&&'
    if (operator === 'or') return '||'
    return operator
  }
  return operator
}

function printString(value: string, _preferredQuote: string, language: PrintLanguage): string {
  const quote = '"'
  const interpolated = language === 'python' && value.includes('${')
  const content = interpolated
    ? value.replace(/\$\{([^}]*)\}/g, '{ $1 }').replace(/\{ /g, '{').replace(/ }/g, '}')
    : value
  const escaped = content
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
  return `${interpolated ? 'f' : ''}${quote}${escaped}${quote}`
}

function printExpression(expression: Expression, language: PrintLanguage, parentPrecedence = 0): string {
  switch (expression.kind) {
    case 'StringLiteral':
      return printString(expression.value, expression.quote, language)
    case 'NumberLiteral':
      return String(expression.value)
    case 'BooleanLiteral':
      return language === 'js' ? String(expression.value) : expression.value ? 'True' : 'False'
    case 'NullLiteral':
      return language === 'js' ? 'null' : 'None'
    case 'Identifier':
      return expression.name
    case 'MemberExpression':
      return `${printExpression(expression.object, language, 7)}.${expression.property}`
    case 'IndexExpression':
      return `${printExpression(expression.object, language, 7)}[${printExpression(expression.index, language)}]`
    case 'ArrayLiteral':
      return `[${expression.items.map((item) => printExpression(item, language)).join(', ')}]`
    case 'ObjectLiteral': {
      const properties = expression.properties.map((property) => {
        const key = language === 'js' ? property.key : JSON.stringify(property.key)
        return `${key}: ${printExpression(property.value, language)}`
      })
      return `{ ${properties.join(', ')} }`
    }
    case 'CallExpression': {
      const args = expression.args.map((arg) => printExpression(arg, language)).join(', ')
      return `${printExpression(expression.callee, language, 7)}(${args})`
    }
    case 'UnaryExpression': {
      const operator = expression.operator === 'not' ? (language === 'js' ? '!' : 'not') : '-'
      const separator = expression.operator === 'not' && language === 'python' ? ' ' : ''
      const text = `${operator}${separator}${printExpression(expression.argument, language, 6)}`
      return 6 < parentPrecedence ? `(${text})` : text
    }
    case 'BinaryExpression': {
      const precedence = BINARY_PRECEDENCE[expression.operator]
      const text = `${printExpression(expression.left, language, precedence)} ${binaryOperator(expression.operator, language)} ${printExpression(expression.right, language, precedence + 1)}`
      return precedence < parentPrecedence ? `(${text})` : text
    }
    case 'ConditionalExpression': {
      const test = printExpression(expression.test, language, 1)
      const consequent = printExpression(expression.consequent, language)
      const alternate = printExpression(expression.alternate, language)
      const text =
        language === 'js'
          ? `${test} ? ${consequent} : ${alternate}`
          : `${consequent} if ${test} else ${alternate}`
      return 0 < parentPrecedence ? `(${text})` : text
    }
  }
}

function commentSuffix(node: AstNode, language: PrintLanguage): string {
  if (!node.lineComment) return ''
  return language === 'js' ? ` // ${node.lineComment}` : `  # ${node.lineComment}`
}

function printBlockComment(text: string, language: PrintLanguage, indent: string): string {
  const lines = text.split(/\r?\n/)
  return lines.map((line) => language === 'js' ? `${indent}// ${line}`.trimEnd() : `${indent}# ${line}`.trimEnd()).join('\n')
}

function printBlock(block: BlockStatement, language: PrintLanguage, level: number): string {
  return block.statements.map((statement) => printStatement(statement, language, level)).join('\n')
}

function printIfStatement(
  statement: Extract<Statement, { kind: 'IfStatement' }>,
  language: PrintLanguage,
  level: number,
  keyword: 'if' | 'elif' = 'if',
): string {
  const unit = language === 'js' ? '  ' : '    '
  const indent = unit.repeat(level)
  const suffix = commentSuffix(statement, language)
  const nested =
    statement.alternate?.statements.length === 1 &&
    statement.alternate.statements[0]?.kind === 'IfStatement'
      ? statement.alternate.statements[0]
      : null
  if (language === 'js') {
    const elsePart = nested
      ? ` else ${printIfStatement(nested, 'js', level).slice(indent.length)}`
      : statement.alternate
        ? ` else {\n${printBlock(statement.alternate, language, level + 1)}\n${indent}}`
        : ''
    return `${indent}if (${printExpression(statement.test, language)}) {\n${printBlock(statement.consequent, language, level + 1)}\n${indent}}${elsePart}${suffix}`
  }
  const elsePart = nested
    ? `\n${printIfStatement(nested, 'python', level, 'elif')}`
    : statement.alternate
      ? `\n${indent}else:\n${printBlock(statement.alternate, language, level + 1)}`
      : ''
  return `${indent}${keyword} ${printExpression(statement.test, language)}:\n${printBlock(statement.consequent, language, level + 1)}${elsePart}${suffix}`
}

function printStatement(statement: Statement, language: PrintLanguage, level: number): string {
  const unit = language === 'js' ? '  ' : '    '
  const indent = unit.repeat(level)
  const suffix = commentSuffix(statement, language)
  switch (statement.kind) {
    case 'BlankLine':
      return ''
    case 'DirectiveComment':
      return language === 'js' ? `${indent}/// ${statement.text}`.trimEnd() : `${indent}# /// ${statement.text}`.trimEnd()
    case 'BlockComment':
      return printBlockComment(statement.text, language, indent)
    case 'InvalidStatement':
      return `${indent}${statement.text}`
    case 'ExpressionStatement':
      return `${indent}${printExpression(statement.expression, language)}${suffix}`
    case 'AssignmentStatement':
      return `${indent}${statement.name} = ${printExpression(statement.value, language)}${suffix}`
    case 'PropertyAssignmentStatement':
      return `${indent}${statement.object}.${statement.property} = ${printExpression(statement.value, language)}${suffix}`
    case 'MemberAssignmentStatement':
      return `${indent}${statement.path.join('.')} = ${printExpression(statement.value, language)}${suffix}`
    case 'ForOfStatement': {
      if (language === 'js') {
        return `${indent}for (const ${statement.variable} of ${printExpression(statement.iterable, language)}) {\n${printBlock(statement.body, language, level + 1)}\n${indent}}${suffix}`
      }
      return `${indent}for ${statement.variable} in ${printExpression(statement.iterable, language)}:\n${printBlock(statement.body, language, level + 1)}${suffix}`
    }
    case 'VariableDeclaration':
      return language === 'js'
        ? `${indent}${statement.declaration} ${statement.name} = ${printExpression(statement.value, language)}${suffix}`
        : `${indent}${statement.name} = ${printExpression(statement.value, language)}${suffix}`
    case 'BreakStatement':
      return `${indent}break${suffix}`
    case 'ContinueStatement':
      return `${indent}continue${suffix}`
    case 'ReturnStatement':
      return `${indent}return${statement.value ? ` ${printExpression(statement.value, language)}` : ''}${suffix}`
    case 'BlockStatement':
      return `${indent}{\n${printBlock(statement, language, level + 1)}\n${indent}}`
    case 'IfStatement':
      return printIfStatement(statement, language, level)
    case 'SwitchStatement': {
      if (language === 'js') {
        const lines = [`${indent}switch (${printExpression(statement.expression, language)}) {`]
        for (const item of statement.cases) {
          if (item.tests.length === 0) {
            lines.push(`${indent}  default:`)
          } else {
            for (const test of item.tests) {
              lines.push(`${indent}  case ${printExpression(test, language)}:`)
            }
          }
          if (item.body.statements.length) {
            lines.push(printBlock(item.body, language, level + 2))
          }
        }
        lines.push(`${indent}}`)
        return `${lines.join('\n')}${suffix}`
      }
      const lines = [`${indent}match ${printExpression(statement.expression, language)}:`]
      for (const item of statement.cases) {
        const pattern =
          item.tests.length === 0
            ? '_'
            : item.tests.map((test) => printExpression(test, language)).join(' | ')
        lines.push(`${indent}    case ${pattern}:`)
        const body = {
          ...item.body,
          statements: item.body.statements.filter((child) => child.kind !== 'BreakStatement'),
        }
        if (body.statements.length) {
          lines.push(printBlock(body, language, level + 2))
        }
      }
      return `${lines.join('\n')}${suffix}`
    }
    case 'WhileStatement': {
      if (language === 'js') {
        return `${indent}while (${printExpression(statement.test, language)}) {\n${printBlock(statement.body, language, level + 1)}\n${indent}}${suffix}`
      }
      return `${indent}while ${printExpression(statement.test, language)}:\n${printBlock(statement.body, language, level + 1)}${suffix}`
    }
    case 'FunctionDeclaration': {
      const params = statement.params.join(', ')
      if (language === 'js') {
        return `${indent}function ${statement.name}(${params}) {\n${printBlock(statement.body, language, level + 1)}\n${indent}}${suffix}`
      }
      return `${indent}def ${statement.name}(${params}):\n${printBlock(statement.body, language, level + 1)}${suffix}`
    }
  }
}

export function printJs(file: FileNode): string {
  return file.statements.map((statement) => printStatement(statement, 'js', 0)).join('\n')
}

export function printPython(file: FileNode): string {
  return file.statements.map((statement) => printStatement(statement, 'python', 0)).join('\n')
}
