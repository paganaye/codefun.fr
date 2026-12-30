import type {
  InkDeclarationLine,
  InkDocument,
  InkLine,
  InkSection,
  InkSubsection,
} from './inkTypes'

const SECTION = /^={3,}\s*(.+?)(?:\s*={3,})?\s*(?:\/\/.*)?$/
const SUBSECTION = /^=(?!=)\s*(.+?)\s*(?:\/\/.*)?$/
const DECLARATION = /^(VAR|CONST|LIST|EXTERNAL|INCLUDE)\b\s*(.*)$/
const HEADING = /^(?:function\s+)?([A-Za-z_]\w*)\s*(?:\((.*)\))?$/
const CHOICE = /^(([*+])(?:\s*\2)*)\s*(.*)$/
const GATHER = /^(-(?:\s*-)*)\s*(.*)$/

interface Heading {
  name: string
  parameters: string | null
}

function parseHeading(text: string): Heading {
  const match = HEADING.exec(text)
  if (!match) return { name: text, parameters: null }
  return { name: match[1], parameters: match[2]?.trim() || null }
}

function isFunctionHeading(text: string): boolean {
  return /^function\s+/.test(text)
}

function classifyLine(trimmed: string, line: number): InkLine {
  const declaration = DECLARATION.exec(trimmed)
  if (declaration) {
    return {
      type: 'declaration',
      line,
      keyword: declaration[1] as InkDeclarationLine['keyword'],
      text: declaration[2].trim(),
    }
  }

  if (trimmed.startsWith('->->')) {
    return { type: 'divert', line, kind: 'tunnel', target: trimmed.slice(4).trim() }
  }
  if (trimmed.startsWith('->')) {
    return { type: 'divert', line, kind: 'divert', target: trimmed.slice(2).trim() }
  }
  if (trimmed.startsWith('<-')) {
    return { type: 'divert', line, kind: 'thread', target: trimmed.slice(2).trim() }
  }

  const choice = CHOICE.exec(trimmed)
  if (choice) {
    return {
      type: 'choice',
      line,
      depth: choice[1].replace(/\s/g, '').length,
      sticky: choice[2] === '+',
      text: choice[3],
    }
  }

  const gather = GATHER.exec(trimmed)
  if (gather) {
    return {
      type: 'gather',
      line,
      depth: gather[1].replace(/\s/g, '').length,
      text: gather[2],
    }
  }

  if (trimmed.startsWith('~')) {
    return { type: 'logic', line, code: trimmed.slice(1).trim() }
  }
  if (trimmed.startsWith('#')) {
    return { type: 'tag', line, text: trimmed.slice(1).trim() }
  }
  if (trimmed.startsWith('{') || trimmed.startsWith('}')) {
    return { type: 'brace', line, text: trimmed }
  }

  return { type: 'text', line, text: trimmed }
}

export function parseInkDocument(source: string, sourceName: string): InkDocument {
  const document: InkDocument = { source: sourceName, preamble: [], sections: [] }
  let section: InkSection | undefined
  let subsection: InkSubsection | undefined
  let blockComment = false

  function addLine(inkLine: InkLine): void {
    if (subsection) subsection.lines.push(inkLine)
    else if (section) section.lines.push(inkLine)
    else document.preamble.push(inkLine)
  }

  const lines = source.split(/\r?\n/)
  for (let index = 0; index < lines.length; index++) {
    const line = index + 1
    const trimmed = lines[index].trim()

    if (blockComment) {
      addLine({ type: 'comment', line, text: trimmed })
      if (trimmed.includes('*/')) blockComment = false
      continue
    }

    if (trimmed === '') continue

    if (trimmed.startsWith('/*')) {
      addLine({ type: 'comment', line, text: trimmed })
      if (!trimmed.includes('*/')) blockComment = true
      continue
    }

    if (trimmed.startsWith('//')) {
      addLine({ type: 'comment', line, text: trimmed })
      continue
    }

    const sectionMatch = SECTION.exec(trimmed)
    if (sectionMatch) {
      const heading = parseHeading(sectionMatch[1].replace(/^function\s+/, ''))
      section = {
        kind: isFunctionHeading(sectionMatch[1]) ? 'function' : 'knot',
        name: heading.name,
        parameters: heading.parameters,
        line,
        lines: [],
        subsections: [],
      }
      subsection = undefined
      document.sections.push(section)
      continue
    }

    const subsectionMatch = SUBSECTION.exec(trimmed)
    if (subsectionMatch && section) {
      const heading = parseHeading(subsectionMatch[1])
      subsection = {
        name: heading.name,
        parameters: heading.parameters,
        line,
        lines: [],
      }
      section.subsections.push(subsection)
      continue
    }

    addLine(classifyLine(trimmed, line))
  }

  return document
}
