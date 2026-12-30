# Section content and interpreter: proposal

Status: proposal. Depends on decisions that are still open.

## What the interpreter must do

- Run the dialogue of one section for one interlocutor.
- Stop at a question and wait for the player.
- If the player leaves, remember the section and the position of the question, and mark the conversation as not concluded.
- If the player comes back (for example the next day), resume at the same question.
- When the section ends, conclude the conversation.
- Keep a separate conversation state per interlocutor.

## Proposed content model

A section contains a list of steps. A step is one of:

- text: printed as is;
- question: a prompt with options; the player picks one or leaves;
- set: assign a value to an identifier;
- if: run one of two step lists depending on a condition;
- goto: jump to another section;
- end: end the conversation.

The exact expression language is still open. A minimal JSON sketch:

```ts
type Step =
  | { type: 'text'; text: string }
  | { type: 'question'; prompt: string; options: Option[] }
  | { type: 'set'; name: string; value: unknown }
  | { type: 'if'; condition: string; then: Step[]; otherwise: Step[] | null }
  | { type: 'goto'; section: string }
  | { type: 'end' }

interface Option {
  text: string
  steps: Step[]
}
```

## Proposed runtime state

```ts
interface ConversationState {
  section: string | null
  cursor: number[]
  concluded: boolean
}
```

The cursor is the position of the waiting question in the section's step tree. An empty cursor with `concluded` false means the conversation has not started; `section` null means there is no conversation.

The game state also contains:

- current act;
- day (game time) and real time;
- variable values;
- conversations by interlocutor id;
- current interlocutor (or none while the player walks around).

## Proposed transitions

- Start a conversation with an interlocutor: if a saved conversation exists, resume it; otherwise start the section for the current act.
- Advance: execute steps until a question, a goto or an end.
- Choose an option: execute the option's steps, then continue with the next step after the question.
- Leave at a question: save section and cursor, set `concluded` false, return to the game.
- Return at a question: show the saved question again.
- End of section: set `concluded` true.

## Possible first slice

If the full model is too much for a first step, a smaller version could cover only:

- content: text, question with options, end;
- interpreter: run a section, stop at a question, save and resume at that question, one conversation state per interlocutor;
- no variables, conditions, acts or time yet.

## Open decisions

1. Does a section end by falling off its steps, by an explicit end, by a goto, or all?
2. Are questions the only pause points? Can the player leave during a text line?
3. After an option's steps finish, does execution continue after the question or must the option goto or end?
4. What is the expression language for set and if? What are the initial value and type of identifiers?
5. How do acts change the available sections and saved conversations?
6. What is the time model (game day, real time, waking up)?
7. What is the native syntax for authoring steps, or are steps edited as JSON in the UI first?
