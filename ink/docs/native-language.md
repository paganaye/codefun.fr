# Native language: model proposal

Status: draft for discussion. Identifiers, acts, interlocutors and section metadata are implemented; section content, time and runtime state remain proposals.

## Entities

The story is a set of flat lists. Entities reference each other by id.

```ts
export type IdentifierKind = 'const' | 'var'

export interface Identifier {
  name: string
  kind: IdentifierKind
  comment: string | null
  // Open: initial value and type.
}

export interface Act {
  id: string
  name: string
  comment: string | null
}

export interface Interlocutor {
  id: string
  name: string
  comment: string | null
}

export interface Section {
  id: string
  name: string
  act: string | null          // act id, or null
  interlocutor: string | null // interlocutor id, or null (narration)
  comment: string | null
  // Open: content representation and end condition.
}

export interface Story {
  identifiers: Identifier[]
  acts: Act[]
  interlocutors: Interlocutor[]
  sections: Section[]
}
```

## Runtime state

The interpreter keeps one conversation state per interlocutor. Leaving a dialogue saves it; returning resumes it.

```ts
export interface ConversationState {
  section: string | null
  position: number | null
  concluded: boolean
}

export interface GameState {
  act: string | null
  day: number
  variables: Record<string, unknown>
  conversations: Record<string, ConversationState>
  currentInterlocutor: string | null
}
```

## Proposed flow

- A section is the dialogue of one interlocutor (tentative).
- At a question, the player can answer or leave. Leaving saves the conversation as not concluded, with its current section and position.
- The player can talk to another interlocutor; each interlocutor keeps its own conversation state.
- Returning to an interlocutor resumes its saved conversation, when the game allows it (for example the next day).
- Reaching the end of a section concludes the conversation.

## Example

```json
{
  "identifiers": [
    { "name": "forceful", "kind": "var", "comment": "Character variable" }
  ],
  "acts": [
    { "id": "present", "name": "Present", "comment": null }
  ],
  "interlocutors": [
    { "id": "harris", "name": "Commander Harris", "comment": null }
  ],
  "sections": [
    {
      "id": "interrogation",
      "name": "Interrogation",
      "act": "present",
      "interlocutor": "harris",
      "comment": null
    }
  ]
}
```

## Open decisions

1. Section content: how are statements, questions and choices represented? What ends a section? Is an interlocutor mandatory (can a section be narration)?
2. Acts: does an act restrict the available sections or interlocutors? Are acts ordered? What triggers an act change? Does an act change discard saved conversations?
3. Time: which clock drives "the next day" (game days, real-world time, both)? How do they advance?
4. Leaving: what exactly is saved when the player leaves a question? Can the player resume the same day?
5. Native syntax: a textual DSL or structured editing in the UI? If a DSL, is it ink-like?
6. Identifier fields: initial value and type.
