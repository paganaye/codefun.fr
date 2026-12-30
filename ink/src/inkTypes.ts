export interface InkTextLine {
  type: 'text'
  line: number
  text: string
}

export interface InkCommentLine {
  type: 'comment'
  line: number
  text: string
}

export interface InkDeclarationLine {
  type: 'declaration'
  line: number
  keyword: 'VAR' | 'CONST' | 'LIST' | 'EXTERNAL' | 'INCLUDE'
  text: string
}

export interface InkChoiceLine {
  type: 'choice'
  line: number
  depth: number
  sticky: boolean
  text: string
}

export interface InkGatherLine {
  type: 'gather'
  line: number
  depth: number
  text: string
}

export interface InkDivertLine {
  type: 'divert'
  line: number
  kind: 'divert' | 'tunnel' | 'thread'
  target: string
}

export interface InkLogicLine {
  type: 'logic'
  line: number
  code: string
}

export interface InkTagLine {
  type: 'tag'
  line: number
  text: string
}

export interface InkBraceLine {
  type: 'brace'
  line: number
  text: string
}

export type InkLine =
  | InkTextLine
  | InkCommentLine
  | InkDeclarationLine
  | InkChoiceLine
  | InkGatherLine
  | InkDivertLine
  | InkLogicLine
  | InkTagLine
  | InkBraceLine

export interface InkSubsection {
  name: string
  parameters: string | null
  line: number
  lines: InkLine[]
}

export interface InkSection {
  kind: 'knot' | 'function'
  name: string
  parameters: string | null
  line: number
  lines: InkLine[]
  subsections: InkSubsection[]
}

export interface InkDocument {
  source: string
  preamble: InkLine[]
  sections: InkSection[]
}
