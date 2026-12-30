import { parseInkDocument } from './inkParser.ts'
import type { Identifier, IdentifierKind, Story } from './model.ts'

function cleanComment(text: string): string {
  return text.replace(/^\s*\*+\s?/, '').trim()
}

export function importInkStory(source: string): Story {
  const document = parseInkDocument(source, 'story.ink')
  const declarations = new Map<number, { name: string; kind: IdentifierKind }>()

  for (const node of document.preamble) {
    if (node.type !== 'declaration') continue
    if (node.keyword !== 'VAR' && node.keyword !== 'CONST') continue
    const name = /^([A-Za-z_]\w*)/.exec(node.text)?.[1]
    if (!name) continue
    declarations.set(node.line, { name, kind: node.keyword === 'CONST' ? 'const' : 'var' })
  }

  const identifiers: Identifier[] = []
  const lines = source.split(/\r?\n/)
  let pending: string[] = []
  let group: string | null = null
  let inBlockComment = false
  let blockLines: string[] = []

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim()
    const lineNumber = index + 1

    if (inBlockComment) {
      const end = line.indexOf('*/')
      const content = end === -1 ? line : line.slice(0, end)
      const cleaned = cleanComment(content)
      if (cleaned) blockLines.push(cleaned)
      if (end !== -1) {
        if (blockLines.length > 0) pending.push(blockLines.join('\n'))
        blockLines = []
        inBlockComment = false
      }
      continue
    }

    if (line.startsWith('/*')) {
      const rest = line.slice(2)
      const end = rest.indexOf('*/')
      if (end === -1) {
        inBlockComment = true
        const cleaned = cleanComment(rest)
        blockLines = cleaned ? [cleaned] : []
      } else {
        const cleaned = cleanComment(rest.slice(0, end))
        if (cleaned) pending.push(cleaned)
      }
      continue
    }

    if (line.startsWith('//')) {
      const cleaned = cleanComment(line.slice(2))
      if (cleaned) pending.push(cleaned)
      continue
    }

    if (line === '') {
      pending = []
      group = null
      continue
    }

    const declaration = declarations.get(lineNumber)
    if (declaration) {
      if (pending.length > 0) {
        group = pending.join('\n')
        pending = []
      }
      identifiers.push({ ...declaration, comment: group })
      continue
    }

    group = null
    pending = []
  }

  return { identifiers, acts: [], interlocutors: [], sections: [] }
}
