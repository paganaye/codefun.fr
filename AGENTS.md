# Collaboration rules

## Questions and scope

- **A question calls for an answer, not a change.** Never touch code, files, or the repository to answer a question. Wait for an explicit request ("fix", "do it", "apply"...) before acting.
- If a request is ambiguous between "explain" and "do it", answer first and ask for confirmation before acting.
- **Ask rather than assume.** If a choice, scope, or rule is unclear, ask a question; one more question is better than a guess.
- **One request = one scope.** Do not add a screen, editor, data format, or feature that was not requested. Prefer a small verifiable slice to a large guessed implementation.
- **Never code for 10 minutes on a guess.** When scope is not explicit, describe the plan in a few lines and wait for validation. Flag unknowns first: data source, expected behavior, empty case, what must remain unchanged.
- **Do not invent convenient behavior** (default values, automatic fallbacks, implicit disarming) to patch a vague request. Behavior is decided with the user, not around them.
- **A variable is enough, no function.** For simple readable mutable state, expose a variable (`user.gold`, `game.xxx`) instead of a builtin function (`gold()`). Keep functions for actions with their own effect (dialogue, teleportation, wait...).

## Uppercase NEVER constraints

- When the user states a rule with **NEVER** in uppercase, add it to this section immediately.
- **NEVER show a dialog for errors or notifications** (`window.alert`, `window.confirm`, `window.prompt`, or equivalent modal). Use inline UI state instead.
- **NEVER use French** in code, comments, identifiers, UI strings, API messages, or scripts. Everything is in English.

## Exceptions

- **The rules in this file are default constraints, not absolute prohibitions.**
- If a rule prevents properly fulfilling a request (checking the result, adding a test, touching a file being edited, etc.), **explicitly ask the user for an exception** before acting.
- State the rule concerned, why it blocks, and the proposed action. An exception applies only to the current request and only after explicit approval; never apply it implicitly.

## Code language and data

- **All code, comments, variable names, function names, scripts, and map files are in English.** Project and collaboration documentation are in English; replies to the user follow the user's language unless requested otherwise.
- **Map files (`data/games/<id>/maps/<map>.json`) are tracked in git and may be edited and saved directly by hand.** This is totally fine. The `PUT /api/games/:id/maps/:map` API remains the normal path used by the running editor: it requires `version === storedVersion + 1` and notifies open browsers.

## Alpha project

- **This project is alpha: no backward-compatibility fallbacks and no conversion code kept in the repository.**
- Either do not convert old data, or convert it once and delete the converter with the old format. Never keep both readers or a fallback path in the code.

## Scripting

- **Never duplicate a long script block across cells, NPCs, or maps.** Define one map-level function with an English name in `map.data.script`.
- Each `on_tile_...` or `on_pnj_...` callback is a simple dispatch to that function, passing the needed arguments (`tile`, `pnj`, etc.). Cell and NPC scripts contain only their own behavior or the dispatch.
- Example:
  ```js
  function take_marked_log(tile) {
    // logic once
  }

  function on_tile_4_7_interact(tile) {
    take_marked_log(tile)
  }
  ```

## UI behavior

- **Selectable bar buttons with a dropdown:** if the button's screen or mode is not active, the first click selects it; only once it is already active does a click open the dropdown. Never open the dropdown on the click that activates the button.

## While working

- **Shared components are the norm.** When the same UI is needed in more than one place, reuse or extract a single shared component instead of duplicating markup. Reuse existing components first; a new shared component is the default when none exists. If reuse is difficult or awkward, tell the user and decide together whether to create a new component or adapt the existing one.
- **Read before editing.** Inspect the relevant files and existing changes before modifying anything; never edit blind.
- **Never stage, commit, push, reset, rebase, switch branches, or rewrite history without an explicit request.** Never discard or overwrite unrelated worktree changes. Check `git status` and `git diff` before editing when the tree may be dirty.
- **Do not add tests without an explicit request** (unit, e2e, Cypress, Playwright). Otherwise verify with `pnpm type-check` and `pnpm build`. When tests are explicitly requested, add them (Vitest).
- **Do not look at the result** (browser, Playwright, screenshots) unless explicitly requested. The user tests it themselves.
- **Do not undo or replace an existing fix** without an explicit request.
- **Do not modify files the user is currently writing** (e.g. `src/AssetType.ts`) without explicit agreement.
- Stay direct and compact in replies.
- **Dashes: never use a typographic dash (U+2014 or U+2013).** Use only ASCII `-` and `_`.

## Commands and debug

```bash
pnpm dev              # API (3001) + Vite (5173)
pnpm build            # type-check + build
```

- Game libraries: `libraries: ["g1"]` in `game.json`; resolution checks the game first, then its libraries. `g1` holds the shared Pipoya library, `g2` is the playable game. Served by `/api/games/<id>/assets/*` (nearest game wins).
- Format: see [docs/codefun-format.md](docs/codefun-format.md).
- Debug switches are grouped in `DEBUG`, exported by `src/AppConsts.ts`, with one field per category (`DEBUG.PATHFINDING`, `DEBUG.Z_ORDER`, `DEBUG.EXCLUSION_ZONES`, etc.).
- Debug logs must be prefixed `[debug][category]` and guarded by a `DEBUG` field. Verbose debug such as `DEBUG.Z_ORDER` is fine behind its switch; when a bug is confirmed fixed, set the field back to `false` and keep the guarded code for future investigations.
  ```ts
  if (DEBUG.PATHFINDING) console.log('[debug][path]', ...)
  if (DEBUG.Z_ORDER) console.log('[debug][z-order]', ...)
  ```
- For runtime bugs, the browser console follows the same rule as above: ask for an explicit exception before using it. Server-side network logs use `DEBUG_NETWORK=1` (or `true`).

## Agent tooling

These tools exist to see, diagnose, test, and edit the world. The agent has
full freedom to extend, change, or add to them whenever it helps that work.

```bash
node tools/codefun.mjs help
node tools/codefun.mjs show g2 m3
node tools/codefun.mjs check g2
node tools/codefun.mjs render g2 m3 /tmp/m3.png
node tools/codefun.mjs set-tile g2 m3 5 3 decor tree_01
```

- `tools/codefun.mjs` reads and edits games, maps, scripts, and saves through
  the server store, renders 1:1 map PNGs, and checks assets and script syntax.
- `tools/chrome.mjs` launches headless Chrome through CDP and can wait, evaluate
  JS, take screenshots, or run a scenario module. Usage:
  `node tools/chrome.mjs --url http://127.0.0.1:5173/g2/p1/s1 --wait "window.__codefun?.playerCell" --eval "__codefun.snapshot()"`
- In DEV, `window.__codefun` is the game handle plus live `player`, `map`,
  `bag`, `gamevars`, `playervars`, `inventory`, and a JSON `snapshot()`. The
  chat accepts `/run <expression>` and direct `/function(args)` calls; these are
  evaluated by the script runtime and logged in the chat.
