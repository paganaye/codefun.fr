import type {
  InkBlockNode,
  InkChoiceNode,
  InkCommentNode,
  InkConditionalSegment,
  InkDeclarationNode,
  InkDivertNode,
  InkDivertTarget,
  InkDocument,
  InkExpressionSegment,
  InkGatherNode,
  InkInlineSegment,
  InkLogicNode,
  InkNode,
  InkSection,
  InkSequenceSegment,
  InkSubsection,
  InkTagNode,
  InkTextNode,
} from './inkTypes.ts'

const SECTION = /^={3,}\s*(.+?)(?:\s*={3,})?\s*(?:\/\/.*)?$/
const SUBSECTION = /^=(?!=)\s*(.+?)\s*(?:\/\/.*)?$/
const DECLARATION = /^(VAR|CONST|LIST|EXTERNAL|INCLUDE)\b\s*(.*)$/
const HEADING = /^(?:function\s+)?([A-Za-z_]\w*)\s*(?:\((.*)\))?$/
const CHOICE = /^(([*+])(?:\s*\2)*)\s*(.*)$/
const GATHER = /^(-(?:\s+-(?!>))*)\s*(.*)$/
const LABEL = /^\(([^()]*)\)\s*/
const TARGET = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*(?:\(.*\))?$/

type LeafNode =
  | InkTextNode
  | InkCommentNode
  | InkDeclarationNode
  | InkLogicNode
  | InkDivertNode
  | InkTagNode

type ChoiceToken = Omit<InkChoiceNode, 'content'>
type GatherToken = Omit<InkGatherNode, 'content'>

type Token =
  | LeafNode
  | ChoiceToken
  | GatherToken
  | { type: 'block-start'; line: number; text: string }
  | { type: 'block-end'; line: number }

interface Heading {
  name: string
  parameters: string | null
}

interface DecodedChoice {
  label: string | null
  condition: string | null
  before: InkInlineSegment[]
  inside: InkInlineSegment[]
  after: InkInlineSegment[]
  divert: InkDivertTarget | null
}

function parseHeading(text: string): Heading {
  const match = HEADING.exec(text)
  if (!match) return { name: text, parameters: null }
  return { name: match[1], parameters: match[2]?.trim() || null }
}

function braceDelta(text: string): number {
  let delta = 0
  let inString = false
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '\\') {
      index++
      continue
    }
    if (char === '"') {
      inString = !inString
      continue
    }
    if (inString) continue
    if (char === '{') delta++
    else if (char === '}') delta--
  }
  return delta
}

function unclosedBraceStart(text: string): number | null {
  const open: number[] = []
  let inString = false
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '\\') {
      index++
      continue
    }
    if (char === '"') {
      inString = !inString
      continue
    }
    if (inString) continue
    if (char === '{') open.push(index)
    else if (char === '}') open.pop()
  }
  return open.length > 0 ? open[0] : null
}

function splitBlock(text: string, line: number): { before: string; block: Token | null } {
  const start = unclosedBraceStart(text)
  if (start === null) return { before: text, block: null }
  return {
    before: text.slice(0, start).trim(),
    block: { type: 'block-start', line, text: text.slice(start).trim() },
  }
}

function matchBrace(text: string, start: number): number {
  let depth = 0
  for (let index = start; index < text.length; index++) {
    const char = text[index]
    if (char === '\\') {
      index++
      continue
    }
    if (char === '{') depth++
    else if (char === '}') {
      depth--
      if (depth === 0) return index
    }
  }
  return -1
}

function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = []
  let start = 0
  let depth = 0
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '\\') {
      index++
      continue
    }
    if (char === '{') depth++
    else if (char === '}') depth--
    else if (depth === 0 && char === separator) {
      parts.push(text.slice(start, index))
      start = index + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

function findTopLevel(text: string, target: string): number {
  let depth = 0
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '\\') {
      index++
      continue
    }
    if (char === '{') depth++
    else if (char === '}') depth--
    else if (depth === 0 && char === target) return index
  }
  return -1
}

function parseInline(text: string): InkInlineSegment[] {
  const segments: InkInlineSegment[] = []
  let plain = ''
  let index = 0
  while (index < text.length) {
    const char = text[index]
    if (char === '\\') {
      plain += text.slice(index, index + 2)
      index += 2
      continue
    }
    if (char !== '{') {
      plain += char
      index++
      continue
    }
    const end = matchBrace(text, index)
    if (end === -1) {
      plain += text.slice(index)
      break
    }
    if (plain) {
      segments.push({ type: 'text', text: plain })
      plain = ''
    }
    segments.push(parseBraceGroup(text.slice(index + 1, end)))
    index = end + 1
  }
  if (plain) segments.push({ type: 'text', text: plain })
  return segments
}

function parseBraceGroup(inner: string): InkInlineSegment {
  const colon = findTopLevel(inner, ':')
  const pipe = findTopLevel(inner, '|')

  if (colon !== -1 && (pipe === -1 || colon < pipe)) {
    const branches = splitTopLevel(inner.slice(colon + 1), '|')
    const segment: InkConditionalSegment = {
      type: 'conditional',
      condition: inner.slice(0, colon).trim(),
      then: parseInline(branches[0]),
      else: branches.length > 1 ? parseInline(branches.slice(1).join('|')) : null,
    }
    return segment
  }

  const first = inner[0]
  const marked = first === '&' || first === '!' || first === '~' || first === '|'
  if (marked || pipe !== -1) {
    const segment: InkSequenceSegment = {
      type: 'sequence',
      kind: first === '&' ? 'cycle' : first === '!' ? 'once' : first === '~' ? 'shuffle' : 'stopping',
      items: splitTopLevel(
        first === '&' || first === '!' || first === '~' ? inner.slice(1) : inner,
        '|',
      ).map((part) => parseInline(part)),
    }
    return segment
  }

  const segment: InkExpressionSegment = { type: 'expression', text: inner.trim() }
  return segment
}

function lastTopLevelArrow(text: string): { kind: InkDivertTarget['kind']; start: number; end: number } | null {
  let depth = 0
  let found: { kind: InkDivertTarget['kind']; start: number; end: number } | null = null
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '\\') {
      index++
      continue
    }
    if (char === '{') {
      depth++
      continue
    }
    if (char === '}') {
      depth--
      continue
    }
    if (depth !== 0) continue
    if (text.startsWith('->->', index)) {
      found = { kind: 'tunnel', start: index, end: index + 4 }
      index += 3
    } else if (text.startsWith('->', index)) {
      found = { kind: 'divert', start: index, end: index + 2 }
      index += 1
    } else if (text.startsWith('<-', index)) {
      found = { kind: 'thread', start: index, end: index + 2 }
      index += 1
    }
  }
  return found
}

function parsePart(text: string): InkInlineSegment[] {
  return text.trim() === '' ? [] : parseInline(text)
}

function decodeChoiceText(text: string): DecodedChoice {
  let rest = text
  let label: string | null = null
  const labelMatch = LABEL.exec(rest)
  if (labelMatch) {
    label = labelMatch[1].trim() || null
    rest = rest.slice(labelMatch[0].length)
  }

  let condition: string | null = null
  if (rest.startsWith('{')) {
    const end = matchBrace(rest, 0)
    if (end !== -1) {
      condition = rest.slice(1, end).trim()
      rest = rest.slice(end + 1).trimStart()
    }
  }

  let divert: InkDivertTarget | null = null
  const arrow = lastTopLevelArrow(rest)
  if (arrow) {
    const target = rest.slice(arrow.end).trim()
    if (TARGET.test(target)) {
      divert = { kind: arrow.kind, target }
      rest = rest.slice(0, arrow.start)
    }
  }

  const open = rest.indexOf('[')
  let beforeText = rest
  let insideText = ''
  let afterText = ''
  if (open !== -1) {
    const close = rest.indexOf(']', open + 1)
    beforeText = rest.slice(0, open)
    if (close === -1) {
      insideText = rest.slice(open + 1)
    } else {
      insideText = rest.slice(open + 1, close)
      afterText = rest.slice(close + 1)
    }
  }

  return {
    label,
    condition,
    before: parsePart(beforeText),
    inside: parsePart(insideText),
    after: parsePart(afterText),
    divert,
  }
}

function classifyLine(trimmed: string, line: number): Token[] {
  const declaration = DECLARATION.exec(trimmed)
  if (declaration) {
    return [
      {
        type: 'declaration',
        line,
        keyword: declaration[1] as InkDeclarationNode['keyword'],
        text: declaration[2].trim(),
      },
    ]
  }

  if (trimmed.startsWith('->->')) {
    return [{ type: 'divert', line, kind: 'tunnel', target: trimmed.slice(4).trim() }]
  }
  if (trimmed.startsWith('->')) {
    return [{ type: 'divert', line, kind: 'divert', target: trimmed.slice(2).trim() }]
  }
  if (trimmed.startsWith('<-')) {
    return [{ type: 'divert', line, kind: 'thread', target: trimmed.slice(2).trim() }]
  }

  const choice = CHOICE.exec(trimmed)
  if (choice) {
    const { before, block } = splitBlock(choice[3], line)
    const tokens: Token[] = [
      {
        type: 'choice',
        line,
        depth: choice[1].replace(/\s/g, '').length,
        sticky: choice[2] === '+',
        ...decodeChoiceText(before),
      },
    ]
    if (block) tokens.push(block)
    return tokens
  }

  const gather = GATHER.exec(trimmed)
  if (gather) {
    const { before, block } = splitBlock(gather[2], line)
    const labelMatch = LABEL.exec(before)
    const label = labelMatch?.[1].trim() || null
    const text = labelMatch ? before.slice(labelMatch[0].length) : before
    const tokens: Token[] = [
      {
        type: 'gather',
        line,
        depth: gather[1].replace(/\s/g, '').length,
        label,
        segments: parseInline(text),
      },
    ]
    if (block) tokens.push(block)
    return tokens
  }

  if (trimmed.startsWith('~')) {
    return [{ type: 'logic', line, code: trimmed.slice(1).trim() }]
  }
  if (trimmed.startsWith('#')) {
    return [{ type: 'tag', line, text: trimmed.slice(1).trim() }]
  }
  if (trimmed.startsWith('}')) {
    return [{ type: 'block-end', line }]
  }
  if (trimmed.startsWith('{') && braceDelta(trimmed) > 0) {
    return [{ type: 'block-start', line, text: trimmed }]
  }

  const { before, block } = splitBlock(trimmed, line)
  const tokens: Token[] = []
  if (before) tokens.push({ type: 'text', line, segments: parseInline(before) })
  if (block) tokens.push(block)
  return tokens
}

function buildTree(tokens: Token[]): InkNode[] {
  const stack: InkNode[][][] = [[[]]]

  function attach(node: InkChoiceNode | InkGatherNode): void {
    const frame = stack[stack.length - 1]
    const level = Math.min(Math.max(node.depth, 1), frame.length)
    frame.length = level
    frame[level - 1].push(node)
    frame.push(node.content)
  }

  for (const token of tokens) {
    const frame = stack[stack.length - 1]
    const current = frame[frame.length - 1]

    switch (token.type) {
      case 'block-start': {
        const block: InkBlockNode = { type: 'block', line: token.line, text: token.text, content: [] }
        current.push(block)
        stack.push([block.content])
        break
      }
      case 'block-end': {
        if (stack.length > 1) stack.pop()
        break
      }
      case 'choice': {
        attach({ ...token, content: [] })
        break
      }
      case 'gather': {
        attach({ ...token, content: [] })
        break
      }
      default: {
        current.push(token)
      }
    }
  }

  return stack[0][0]
}

export function parseInkDocument(source: string, sourceName: string): InkDocument {
  const document: InkDocument = { source: sourceName, preamble: [], sections: [] }
  const pending: { tokens: Token[]; assign: (nodes: InkNode[]) => void }[] = [
    {
      tokens: [],
      assign: (nodes) => {
        document.preamble = nodes
      },
    },
  ]
  let current = pending[0]
  let section: InkSection | undefined
  let blockComment = false

  const lines = source.split(/\r?\n/)
  for (let index = 0; index < lines.length; index++) {
    const line = index + 1
    const trimmed = lines[index].trim()

    if (trimmed === '') continue

    if (blockComment) {
      current.tokens.push({ type: 'comment', line, text: trimmed })
      if (trimmed.includes('*/')) blockComment = false
      continue
    }

    if (trimmed.startsWith('/*')) {
      current.tokens.push({ type: 'comment', line, text: trimmed })
      if (!trimmed.includes('*/')) blockComment = true
      continue
    }

    if (trimmed.startsWith('//')) {
      current.tokens.push({ type: 'comment', line, text: trimmed })
      continue
    }

    const sectionMatch = SECTION.exec(trimmed)
    if (sectionMatch) {
      const heading = parseHeading(sectionMatch[1].replace(/^function\s+/, ''))
      const created: InkSection = {
        kind: /^function\s+/.test(sectionMatch[1]) ? 'function' : 'knot',
        name: heading.name,
        parameters: heading.parameters,
        line,
        content: [],
        subsections: [],
      }
      section = created
      document.sections.push(created)
      const target = {
        tokens: [] as Token[],
        assign: (nodes: InkNode[]) => {
          created.content = nodes
        },
      }
      pending.push(target)
      current = target
      continue
    }

    const subsectionMatch = SUBSECTION.exec(trimmed)
    if (subsectionMatch && section) {
      const heading = parseHeading(subsectionMatch[1])
      const created: InkSubsection = {
        name: heading.name,
        parameters: heading.parameters,
        line,
        content: [],
      }
      section.subsections.push(created)
      const target = {
        tokens: [] as Token[],
        assign: (nodes: InkNode[]) => {
          created.content = nodes
        },
      }
      pending.push(target)
      current = target
      continue
    }

    for (const token of classifyLine(trimmed, line)) {
      current.tokens.push(token)
    }
  }

  for (const target of pending) {
    target.assign(buildTree(target.tokens))
  }

  return document
}
