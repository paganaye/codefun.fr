export type IdentifierKind = 'const' | 'var'

export interface Identifier {
  name: string
  kind: IdentifierKind
  comment: string | null
}

export interface NamedEntity {
  id: string
  name: string
  comment: string | null
}

export type Act = NamedEntity
export type Interlocutor = NamedEntity

export interface Section {
  id: string
  name: string
  act: string | null
  interlocutor: string | null
  comment: string | null
}

export interface Story {
  identifiers: Identifier[]
  acts: Act[]
  interlocutors: Interlocutor[]
  sections: Section[]
}
