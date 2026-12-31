import { importInkStory } from './inkImport.ts'
import { parseInkDocument } from './inkParser.ts'
import type { InkNode } from './inkTypes.ts'

export interface InkStoryIdentifier {
  name: string
  kind: 'const' | 'var'
  value: string | null
  comment: string | null
}

export interface InkStoryEntity {
  id: string
  name: string
  comment: string | null
}

export interface InkKnot {
  name: string
  parameters: string | null
  line: number
  content: InkNode[]
  stitches: InkStitch[]
}

export interface InkStitch {
  name: string
  parameters: string | null
  line: number
  content: InkNode[]
}

export interface InkFunction {
  name: string
  parameters: string | null
  line: number
  content: InkNode[]
}

export interface InkStory {
  source: string
  acts: InkStoryEntity[]
  interlocutors: InkStoryEntity[]
  identifiers: InkStoryIdentifier[]
  preamble: InkNode[]
  knots: InkKnot[]
  functions: InkFunction[]
}

const ACT: InkStoryEntity = { id: 'the_intercept', name: 'The Intercept', comment: null }
const INTERLOCUTOR: InkStoryEntity = { id: 'narrator', name: 'Narrator', comment: null }

export function buildInkStory(source: string, sourceName = 'TheIntercept.ink'): InkStory {
  const document = parseInkDocument(source, sourceName)
  const imported = importInkStory(source)

  const values = new Map<string, string | null>()
  for (const node of document.preamble) {
    if (node.type !== 'declaration') continue
    if (node.keyword !== 'VAR' && node.keyword !== 'CONST') continue
    const match = /^([A-Za-z_]\w*)\s*(?:=\s*(.*))?$/.exec(node.text)
    if (!match) continue
    values.set(match[1], match[2]?.trim() ?? null)
  }

  const identifiers = imported.identifiers.map((identifier) => ({
    ...identifier,
    value: values.get(identifier.name) ?? null,
  }))

  const knots: InkKnot[] = []
  const functions: InkFunction[] = []
  for (const section of document.sections) {
    if (section.kind === 'function') {
      functions.push({
        name: section.name,
        parameters: section.parameters,
        line: section.line,
        content: section.content,
      })
      continue
    }
    knots.push({
      name: section.name,
      parameters: section.parameters,
      line: section.line,
      content: section.content,
      stitches: section.subsections.map((stitch) => ({
        name: stitch.name,
        parameters: stitch.parameters,
        line: stitch.line,
        content: stitch.content,
      })),
    })
  }

  return {
    source: sourceName,
    acts: [ACT],
    interlocutors: [INTERLOCUTOR],
    identifiers,
    preamble: document.preamble.filter((node) => node.type !== 'declaration'),
    knots,
    functions,
  }
}
