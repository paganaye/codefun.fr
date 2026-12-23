import type { SourceLanguage } from './ast'

export type TokenKind =
  | 'number'
  | 'string'
  | 'identifier'
  | 'keyword'
  | 'operator'
  | 'punctuation'
  | 'newline'
  | 'indent'
  | 'dedent'
  | 'comment'
  | 'block-comment'
  | 'unknown'
  | 'eof'

export interface Token {
  kind: TokenKind
  value: string
  start: number
  end: number
  line: number
  column: number
}

const KEYWORDS = new Set([
  'let',
  'const',
  'var',
  'if',
  'else',
  'elif',
  'while',
  'function',
  'def',
  'break',
  'continue',
  'true',
  'false',
  'null',
  'True',
  'False',
  'None',
  'and',
  'or',
  'not',
])

const TWO_CHAR_OPERATORS = new Set(['==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/='])
const ONE_CHAR_OPERATORS = new Set(['+', '-', '*', '/', '%', '=', '<', '>', '!', '|'])
const PUNCTUATION = new Set(['(', ')', '{', '}', '[', ']', ',', ':', ';'])

function isDigit(char: string): boolean {
  return char >= '0' && char <= '9'
}

function isIdentifierStart(char: string): boolean {
  return /[A-Za-z_]/.test(char)
}

function isIdentifierPart(char: string): boolean {
  return /[A-Za-z0-9_]/.test(char)
}

function isNewline(char: string): boolean {
  return char === '\n' || char === '\r'
}

export function tokenizeJs(source: string): Token[] {
  return tokenize(source, 'js')
}

export function tokenizePython(source: string): Token[] {
  return tokenize(source, 'python')
}

function tokenize(source: string, language: SourceLanguage): Token[] {
  const tokens: Token[] = []
  const indents = [0]
  let index = 0
  let line = 1
  let column = 1
  let atLineStart = language === 'python'

  const token = (kind: TokenKind, value: string, start: number, startLine: number, startColumn: number): Token => ({
    kind,
    value,
    start,
    end: index,
    line: startLine,
    column: startColumn,
  })

  const emit = (kind: TokenKind, value: string, start: number, startLine: number, startColumn: number): void => {
    tokens.push(token(kind, value, start, startLine, startColumn))
  }

  const consumeNewline = (): void => {
    if (source[index] === '\r') index++
    if (source[index] === '\n') index++
    line++
    column = 1
    atLineStart = language === 'python'
  }

  const readEscape = (): string => {
    const escaped = source[index]
    index++
    column++
    switch (escaped) {
      case 'n': return '\n'
      case 'r': return '\r'
      case 't': return '\t'
      case '0': return '\0'
      case '\\': return '\\'
      case "'": return "'"
      case '"': return '"'
      case '`': return '`'
      case 'x': {
        const hex = source.slice(index, index + 2)
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw new Error('\\xNN attendu')
        index += 2
        column += 2
        return String.fromCharCode(Number.parseInt(hex, 16))
      }
      case 'u': {
        if (source[index] === '{') {
          const close = source.indexOf('}', index + 1)
          if (close < 0) throw new Error('\\u{...} non terminé')
          const hex = source.slice(index + 1, close)
          if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) throw new Error('\\u{...} invalide')
          index = close + 1
          column += hex.length + 2
          return String.fromCodePoint(Number.parseInt(hex, 16))
        }
        const hex = source.slice(index, index + 4)
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Error('\\uNNNN attendu')
        index += 4
        column += 4
        return String.fromCharCode(Number.parseInt(hex, 16))
      }
      default:
        throw new Error(`Échappement inconnu : \\${escaped ?? ''}`)
    }
  }

  while (index < source.length) {
    if (language === 'python' && atLineStart) {
      const startLine = line
      let cursor = index
      let width = 0
      while (source[cursor] === ' ') {
        cursor++
        width++
      }
      while (source[cursor] === '\t') {
        cursor++
        width += 4
      }
      const blank = source[cursor] === undefined || isNewline(source[cursor]!)
      const commentOnly = source[cursor] === '#'
      if (blank) {
        index = cursor
        column = width + 1
        atLineStart = false
      } else if (commentOnly) {
        // Une ligne de commentaire suit l'indentation réelle : elle peut
        // ouvrir un bloc, mais elle doit aussi fermer les blocs précédents.
        while (width < (indents[indents.length - 1] ?? 0)) {
          indents.pop()
          emit('dedent', '', cursor, startLine, width + 1)
        }
        if (width > (indents[indents.length - 1] ?? 0)) {
          indents.push(width)
          emit('indent', '', cursor, startLine, width + 1)
        }
        index = cursor
        column = width + 1
        atLineStart = false
      } else {
        while (width < (indents[indents.length - 1] ?? 0)) {
          indents.pop()
          emit('dedent', '', cursor, startLine, width + 1)
        }
        if (width > (indents[indents.length - 1] ?? 0)) {
          indents.push(width)
          emit('indent', '', cursor, startLine, width + 1)
        }
        index = cursor
        column = width + 1
        atLineStart = false
      }
    }

    const char = source[index]
    if (char === undefined) break
    const start = index
    const startLine = line
    const startColumn = column

    if (isNewline(char)) {
      emit('newline', '\n', start, startLine, startColumn)
      consumeNewline()
      continue
    }

    if (char === ' ' || char === '\t') {
      index++
      column++
      continue
    }

    if (language === 'js' && char === '/' && source[index + 1] === '/') {
      index += 2
      column += 2
      const contentStart = index
      while (index < source.length && !isNewline(source[index]!)) {
        index++
        column++
      }
      emit('comment', source.slice(contentStart, index).trim(), start, startLine, startColumn)
      continue
    }

    if (language === 'js' && char === '/' && source[index + 1] === '*') {
      index += 2
      column += 2
      const contentStart = index
      while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) {
        if (isNewline(source[index]!)) {
          consumeNewline()
        } else {
          index++
          column++
        }
      }
      const value = source.slice(contentStart, index).trim()
      if (source[index] === '*' && source[index + 1] === '/') {
        index += 2
        column += 2
      }
      emit('block-comment', value, start, startLine, startColumn)
      continue
    }

    if (language === 'python' && char === '#') {
      index++
      column++
      const contentStart = index
      while (index < source.length && !isNewline(source[index]!)) {
        index++
        column++
      }
      emit('comment', source.slice(contentStart, index).trim(), start, startLine, startColumn)
      continue
    }

    if (
      language === 'python' &&
      (char === 'f' || char === 'F') &&
      (source[index + 1] === '"' || source[index + 1] === "'")
    ) {
      index++
      column++
      const quote = source[index]!
      index++
      column++
      let value = ''
      while (index < source.length && source[index] !== quote) {
        if (source[index] === '\\') {
          index++
          column++
          value += readEscape()
        } else {
          value += source[index]
          index++
          column++
        }
      }
      if (source[index] === quote) {
        index++
        column++
      }
      value = value.replace(/\{([^{}]*)\}/g, '${$1}')
      emit('string', value, start, startLine, startColumn)
      continue
    }

    if (char === '"' || char === "'" || (language === 'js' && char === '`')) {
      const quote = char
      index++
      column++
      let value = ''
      while (index < source.length && source[index] !== quote) {
        if (source[index] === '\\') {
          index++
          column++
          value += readEscape()
        } else {
          value += source[index]
          index++
          column++
        }
      }
      if (source[index] === quote) {
        index++
        column++
      }
      emit('string', value, start, startLine, startColumn)
      continue
    }

    if (isDigit(char)) {
      index++
      column++
      while (index < source.length && isDigit(source[index]!)) {
        index++
        column++
      }
      if (source[index] === '.' && isDigit(source[index + 1] ?? '')) {
        index++
        column++
        while (index < source.length && isDigit(source[index]!)) {
          index++
          column++
        }
      }
      emit('number', source.slice(start, index), start, startLine, startColumn)
      continue
    }

    if (isIdentifierStart(char)) {
      index++
      column++
      while (index < source.length && isIdentifierPart(source[index]!)) {
        index++
        column++
      }
      const value = source.slice(start, index)
      emit(KEYWORDS.has(value) ? 'keyword' : 'identifier', value, start, startLine, startColumn)
      continue
    }

    const two = source.slice(index, index + 2)
    if (TWO_CHAR_OPERATORS.has(two)) {
      index += 2
      column += 2
      emit('operator', two, start, startLine, startColumn)
      continue
    }

    if (ONE_CHAR_OPERATORS.has(char)) {
      index++
      column++
      emit('operator', char, start, startLine, startColumn)
      continue
    }

    if (PUNCTUATION.has(char)) {
      index++
      column++
      emit('punctuation', char, start, startLine, startColumn)
      continue
    }

    index++
    column++
    emit('unknown', char, start, startLine, startColumn)
  }

  if (language === 'python') {
    while (indents.length > 1) {
      indents.pop()
      emit('dedent', '', index, line, column)
    }
  }

  tokens.push({
    kind: 'eof',
    value: '',
    start: index,
    end: index,
    line,
    column,
  })
  return tokens
}
