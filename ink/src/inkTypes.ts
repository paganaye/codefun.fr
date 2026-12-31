export interface InkTextSegment {
  type: 'text'
  text: string
}

export interface InkExpressionSegment {
  type: 'expression'
  text: string
}

export interface InkConditionalSegment {
  type: 'conditional'
  condition: string
  then: InkInlineSegment[]
  else: InkInlineSegment[] | null
}

export interface InkSequenceSegment {
  type: 'sequence'
  kind: 'stopping' | 'cycle' | 'once' | 'shuffle'
  items: InkInlineSegment[][]
}

export type InkInlineSegment =
  | InkTextSegment
  | InkExpressionSegment
  | InkConditionalSegment
  | InkSequenceSegment

export interface InkTextNode {
  type: 'text'
  line: number
  segments: InkInlineSegment[]
}

export interface InkCommentNode {
  type: 'comment'
  line: number
  text: string
}

export interface InkDeclarationNode {
  type: 'declaration'
  line: number
  keyword: 'VAR' | 'CONST' | 'LIST' | 'EXTERNAL' | 'INCLUDE'
  text: string
}

export interface InkLogicNode {
  type: 'logic'
  line: number
  code: string
}

export interface InkDivertTarget {
  kind: 'divert' | 'tunnel' | 'thread'
  target: string
}

export interface InkDivertNode extends InkDivertTarget {
  type: 'divert'
  line: number
}

export interface InkTagNode {
  type: 'tag'
  line: number
  text: string
}

export interface InkChoiceNode {
  type: 'choice'
  line: number
  depth: number
  sticky: boolean
  label: string | null
  condition: string | null
  /** Text before the brackets: shown in the choice and in the output. */
  before: InkInlineSegment[]
  /** Text inside the brackets: shown only in the choice. */
  inside: InkInlineSegment[]
  /** Text after the brackets: shown only in the output. */
  after: InkInlineSegment[]
  divert: InkDivertTarget | null
  content: InkNode[]
}

export interface InkGatherNode {
  type: 'gather'
  line: number
  depth: number
  label: string | null
  segments: InkInlineSegment[]
  content: InkNode[]
}

export interface InkBlockNode {
  type: 'block'
  line: number
  text: string
  content: InkNode[]
}

export type InkNode =
  | InkTextNode
  | InkCommentNode
  | InkDeclarationNode
  | InkLogicNode
  | InkDivertNode
  | InkTagNode
  | InkChoiceNode
  | InkGatherNode
  | InkBlockNode

export interface InkSubsection {
  name: string
  parameters: string | null
  line: number
  content: InkNode[]
}

export interface InkSection {
  kind: 'knot' | 'function'
  name: string
  parameters: string | null
  line: number
  content: InkNode[]
  subsections: InkSubsection[]
}

export interface InkDocument {
  source: string
  preamble: InkNode[]
  sections: InkSection[]
}
