# Roadmap

## Goal

Build a native dialogue language for a codefun.fr game in the style of RPG Maker, where every NPC can talk.

The project targets:

- a native model built from lists of identifiers and sections, with acts, interlocutors and time;
- an editor for that model;
- an interpreter that runs dialogues, lets the player leave an interlocutor, talk to another one, and come back later;
- a language that we can enrich over time.

The ink import (currently `TheIntercept.ink`) is kept as a secondary feature, not as the primary format.

Progress is incremental: one validated step at a time.

## Glossary

- **Identifier**: a named value of the language, either a variable (mutable) or a constant (immutable). It may carry a comment.
- **Act**: a narrative phase that can completely change the story (for example: youth, before the war, present, epilogue).
- **Interlocutor**: an NPC the player can talk to.
- **Section**: a part of the dialogue of an interlocutor. Its exact semantics are still to be defined.
- **Ink import**: conversion of an existing `.ink` file into the native model. Secondary feature.

## Decisions

- The line-oriented parse tree is abandoned. It is not part of the native model and is to be removed.
- The native model is made of lists (identifiers, sections, interlocutors, acts), not of source lines.
- Identifiers are variables and constants; each is listed with its kind (`const` or `var`) and an optional comment.
- Every NPC is an interlocutor and can talk. The language is the dialogue language of the game.
- An act is a narrative phase that can completely change the story.
- The player can leave an interlocutor at any time to talk to another one. A dialogue left this way is considered not concluded (to refine).
- The player can come back the next day to the original interlocutor.
- Time exists both inside the game and in the real world.
- Sections are most likely per interlocutor (to confirm).
- The ink import is kept as a secondary converter.

## Current state

- Vue 3 + Vite + TypeScript page listing and editing native identifiers, acts, interlocutors and sections.
- The ink import of `story.json` fills identifiers; acts, interlocutors and sections start empty.
- The editor saves the whole story to `story.json` through a dev-only `POST /api/story` endpoint.
- The ink parser remains only as ink importer internals; the line-based JSON artifact and its compile script were removed.
- `docs/native-language.md` still holds the proposed time model and the open decisions.
- `docs/interpreter.md` proposes a section content model and the interpreter transitions; it is awaiting review.

## Progress

- [x] Native identifier list: `name`, `kind` (`const` or `var`), optional `comment`; imported from ink into `story.json` and displayed in the page.
- [x] Identifier editor: edit name, kind and comment, add and remove identifiers, save to `story.json`.
- [x] Native acts and interlocutors: `id`, `name`, optional `comment`; editable in the page.
- [x] Native sections: `id`, `name`, optional act and interlocutor references, optional `comment`; editable in the page.
- [x] Editor for identifiers, acts, interlocutors and sections, saved as a whole story.
- [ ] Time in the native model.
- [ ] Interpreter.

## Open questions

- **Sections**: a section currently has `id`, `name`, optional `act` and `interlocutor`, and `comment`. Its content, end condition, and whether act and interlocutor are mandatory or enough are open.
- **Acts**: acts are named entities for now. How they restrict available sections or interlocutors, whether they are ordered, what triggers a change, and what happens to saved conversations are open.
- **Time**: how in-game time and real-world time are represented and how they advance; how "the next day" is determined.
- **Leaving a dialogue**: what "not concluded" means, where the conversation resumes, whether the player can return the same day, and what state is kept per interlocutor.
- **Native syntax**: a textual DSL to design, or direct structured editing in the UI.
- **Identifiers**: initial value and type are not in the model yet. Comment grouping is provisional: the ink import attaches the comment block of a blank-line-separated group to every identifier in that group.
- **Persistence**: the editor currently saves `story.json` through a dev-only endpoint; the final persistence (codefun API, file system, etc.) is open.
- **Interlocutors**: interlocutors are named entities for now. Whether they own their sections, and whether more fields are needed, are open.
- **Ink import**: how ink concepts (knots, stitches, choices, diverts) map to the native model.
- **Interpreter**: the content model and transitions are proposed in `docs/interpreter.md`; the decisions listed there must be settled before implementation.

## Next steps

1. Review `docs/native-language.md` and `docs/interpreter.md`, and decide section content, time model and native syntax.
2. Model time in the native story and runtime state.
3. Interpreter: run dialogues, handle questions, leaving and resuming an interlocutor, acts and time.
4. Enrich the language.
5. Ink import: convert the rest of the ink file (acts, interlocutors, sections) to the native model.
