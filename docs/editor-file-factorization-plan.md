# Editor file factorization plan

> Historical plan. Current names: `CodeOverlay.vue` became `IdeWorkspace.vue`,
> `MapEditor.vue` and `VariableEditor.vue` were replaced by the unified workspace,
> and `gameSession.ts` was replaced by `gameData.ts`.

Status: implemented (phases 0 to 4), with the documented exceptions below.

Goal: make the file-backed editor families share one file-editor model:
Images, Character sets, Music & Sounds, Items, Characters, Maps and Effects.
One tab = one file. The main issue to solve is data loss on tab close, then
the duplicated Open/Save/Save As/Delete UI and APIs.

This is a general uniformity framework, not a straitjacket: a family that
does not fit is documented as an exception instead of being forced.

## Decisions already made

- One tab = one file. Pages open on the left by default; element editors open
  on the right in their own workspace tab.
- Storage is one file per element: Images (`tiles/<id>.png` + `.json`),
  Effects (`effects/<id>.json`), Maps (`maps/<id>.json`), audio files, Items
  (`items/<id>.json`), Characters (`npcs/<id>.json`). Character sets are an
  exception for this pass: left-page management only, no file editor tab.
- Opening a file is **not** a toolbar action. Files/elements are opened from
  the left list pages or from the workspace add menu.
- The editor toolbar contains only file actions:
  `Save`, `Save As`, `Delete` when relevant.
- `Open`, `Load` and `New` are **not** toolbar actions, and `New` is never in
  the element editor page. Files/elements are opened from the left list pages
  or the workspace add menu; creating a new element lives in the left list
  page that owns that list (for example the Images page, the Sounds page, the
  Effects page `+ Filter`, the Items page, the Characters page, the Maps page).
- The existing left-to-right order is kept: pages on the left, files on the
  right.
- Delete can be done from the left list or from the editor toolbar. In both
  cases, after confirmation it closes the editor tab and removes the list row.
  Whether the element is currently selected or open means nothing.
- Save As copies the file/element to a new id and selects the copy in its tab.
- Every file editor tracks its dirty state and participates in the close
  guard. Autosave is removed for Maps like the other editors: explicit Save.
- To close the active workspace tab: `Alt+W`. `Ctrl+W` is reserved by browsers
  and cannot be intercepted reliably.
- Reuse existing components first: `EditorToolbar`, `EditorSaveAsDialog`,
  `ConfirmDialog`, `DiscardChangesDialog` (replaced by one shared
  Save / Discard / Cancel dialog), `AddMenu`, `AccordionSection`,
  `RowActionButton`, `PaletteColorPanel`, `PaletteColorPicker`, and
  `useDebouncedSave`.

## Implementation status

- Shared `EditorDocument` registry and close guard in `src/editor/editorDocuments.ts`:
  Save / Discard / Cancel prompt, pending save flush, tab-switch guard, forced
  close after delete, `Alt+W`.
- `EditorToolbar` is the only file action bar (Save / Save As / Delete) for
  Images, Sounds, Filter presets, Items, Characters and Maps; Load and New were
  removed from it. Shared `EditorSaveAsDialog` and `ConfirmDialog` are used
  everywhere; `DiscardChangesDialog` and `EditorLoadDialog` were removed.
- Images and Sounds have New entry points in their left list pages.
- Items and Characters use one tab and one file per element; deleting from the
  list or the editor closes the tab and removes the row.
- Maps use explicit Save, Save As and Delete in the map editor toolbar; the
  debounced map autosave was removed. Save As opens a preview tab of the copy.
- Effects have `DELETE /api/games/:id/effects/:id` and filter presets can be
  deleted from their toolbar.
- Character sets stay a left-page management screen; JS/image effects keep
  create dialogs only.
- Map `assetBundle` files were removed: maps no longer cache assets, and the
  client syncs the files it needs (versions by mtime) into IndexedDB via
  `POST /api/games/:id/assets/sync`.

## Current state

| Type | Storage | Current editor | Toolbar today | Main gaps |
|---|---|---|---|---|
| Images | `tiles/<id>.png` + `.json` | `BitmapEditor.vue` | custom asset bar: Open/New/Save/Save As + menu Delete | Open/New not wired in the workspace; custom Save As dialog; Delete has no confirmation in the workspace; no close guard |
| Character sets | `chars/<set>/...` | `CharsetLibrary.vue` | New charset / Delete set in the list page | clicking a set does not open an editor; layer-editing code is not wired as a file editor |
| Music & Sounds | `musics/`, `sounds/` | `ZzfxEditor.vue` for zzfx only | custom sound bar: Open/New/Save/Save As + menu Delete | Open/New not wired; file audio is not editable in this editor; custom Save As dialog; no close guard |
| Items | `items.json` (catalog) | `ItemEditorScreen.vue` | `EditorToolbar`: Load/Save/Save As | single catalog file and single fixed tab; to migrate to `items/<id>.json`; Load duplicates left-page selection; Delete only in the list page; autosave |
| Characters | `npcs.json` (catalog) | `CharacterEditorScreen.vue` | `EditorToolbar`: Load/Save/Save As | same as Items; to migrate to `npcs/<id>.json` |
| Maps | `maps/<id>.json` | inline map editor tab + `MapEditor.vue` | no file toolbar | autosave via GameScreen; delete/settings live in the Maps page; no explicit save state; no Save As/Delete in the editor toolbar |
| Effects | `effects/<id>.json` (+ `.png`) | JS/image: create dialogs only; filter: `FilterPresetEditor.vue` | filter: custom Save/Save As bar and local dialog | no Load/Delete for filter presets; no editor for JS/image effects; effect API has no DELETE; no close guard |

Other findings:

- `FilterPresetEditor.vue`, `BitmapEditor.vue` and `ZzfxEditor.vue` each have
  their own toolbar/dialog implementation; Items and Characters already use
  `EditorToolbar`.
- Closing a workspace tab in `CodeOverlay.vue` removes it immediately. There is
  no dirty check, no save prompt and no autosave flush.
- `Ctrl+W` now closes the active workspace tab, but browsers reserve it; the
  shortcut must change and uses the same unconditional close path.
- `DiscardChangesDialog.vue` currently exists, but a Save / Discard / Cancel
  choice is needed for a dirty file close. It is only used by `BitmapEditor`
  and `ZzfxEditor` today.
- Items and Characters are catalogs read by several consumers
  (`loadItems`/`loadNpcs` in `BitmapEditor`, `ItemEditor`, `NpcEditor`,
  `VariableEditor`, `CharacterEditorScreen`, `CodeOverlay`, `gameSession`).
  The list read path can keep returning the assembled list while writes and
  deletes become per element.
- Moving Items and Characters to one file per element also affects:
  - library merging of NPC catalogs along the game chain
    (`store.getNpcs`, docs/libraries.md:279), which must merge the `npcs/`
    directories and keep `private: true` behavior; `getItems` does not merge
    libraries;
  - `scripts/compileI18n.mjs`, which reads the game data through DeltaStore;
  - the old `ItemEditor.vue` and `NpcEditor.vue` screens (still mounted in
    `CodeOverlay.vue:6695` and `6705`), which save the whole catalog through
    `saveItems`/`saveNpcs`;
  - the format docs (`codefun-format.md`, `server.md`, `custom-vars-and-tags.md`,
    `script-language.md`, `characters-mobs.md`) that describe `items.json` and
    `npcs.json`;
  - list order, currently carried by the array order of the catalog file.
- Images, Sounds and Filter presets use different API shapes and missing
  endpoints; Effects has create/update but no delete.

## Target model

### 1. `EditorDocument` contract

Each file edited in a tab exposes the same small contract, either directly or
through a composable:

```ts
interface EditorDocument {
  id: string
  title: string
  subtitle?: string
  dirty: boolean
  status: 'idle' | 'saving' | 'saved' | 'error'
  error: string
  save(): Promise<boolean>
  saveAs(name: string): Promise<boolean>
  remove(): Promise<boolean>
  flush(): Promise<boolean>
}
```

The adapter owns API calls, id allocation and copy semantics. The editor only
handles the document UI. There is no `newDocument`: creation stays outside the
editor. Discard means "close without saving", not an in-place revert.

Use one adapter per storage family:

- **file-per-element**: Images, Effects, Maps, audio files, Items
  (`items/<id>.json`), Characters (`npcs/<id>.json`).

### 2. Shared toolbar

Extend `EditorToolbar.vue` to be the only editor action bar:

- actions: `Save`, `Save As`, optional `Delete`;
- no `Load`/`Open` action and no `New` action;
- status badge and error slot;
- consistent icons and disabled states.

Remove the local bars from:

- `BitmapEditor.vue`;
- `ZzfxEditor.vue`;
- `FilterPresetEditor.vue`.

Use `EditorSaveAsDialog.vue` for every `Save As`, and `ConfirmDialog.vue`
before every Delete. Replace the two-choice `DiscardChangesDialog` with one
shared three-choice `Save / Discard / Cancel` dialog.

### 3. Dirty state and close guard

Add a tab document registry in `CodeOverlay.vue`:

- an editor registers `{ dirty, save, flush, discard }` for its tab;
- `closeWorkspaceTab(tabId)` becomes async and calls the registry first;
- the close shortcut (`Alt+W`) uses the same close path;
- if dirty: prompt `Save / Discard / Cancel`;
- if `Save` fails: keep the tab open and show the error;
- autosave editors (Items, Characters) flush first; prompt only if the flush
  fails or changes remain unsaved;
- when Save As changes the tab id (`replaceWorkspaceTabId`), the registration
  moves to the new id;
- deleting the current file already asks confirmation, so the following tab
  close is forced and does not prompt again;
- closing a dirty tab is re-entrancy safe (ignore a second close shortcut
  while the prompt is open).

This is the generic fix for the filter preset data-loss case.

### 4. Storage and API normalization

- Items: one file per item, `items/<id>.json`, format `codefun-item@1`.
- Characters: one file per character, `npcs/<id>.json`, format `codefun-npc@1`.
- Existing `items.json` / `npcs.json` catalogs were migrated to per-element
  files; the legacy catalog fallback was removed. List reads return elements
  sorted by id (`getItems`, `getNpcs`).
- Keep the existing list reads (`loadItems`, `loadNpcs`) returning the
  assembled list so existing consumers keep working; add per-element
  write/delete routes and client functions through the adapter.
- Add `DELETE /api/games/:id/effects/:id` (and `GET` by id if useful);
  add delete support for filter presets in the client.
- Make save results consistently return the saved asset and its revision/version
  when available.
- Keep per-type endpoints, but expose them through one client adapter per type.

## Per-type action semantics

`New` is listed for clarity, but it is always owned by the left list page or a
creation menu, never by the editor toolbar or the element editor page.

| Type | New (outside toolbar) | Save | Save As | Delete |
|---|---|---|---|---|
| Images | create a new image asset from the Images page | write current asset | duplicate asset with a new id | delete asset file after confirmation; close tab; remove list row |
| Effects / filter presets | new preset from the Effects page | write current effect | duplicate preset with a new id | delete effect file after adding API + confirmation; close tab; remove list row |
| Music & Sounds | new zzfx asset from the Sounds page | write current sound/music | duplicate with a new id | delete file after confirmation; close tab; remove list row; file audio editing remains out of scope |
| Items | create an item file from the Items page | write current item file | duplicate item to a new file | delete item file after confirmation; close tab; remove list row |
| Characters | create a character file from the Characters page | write current character file | duplicate character to a new file | delete character file after confirmation; close tab; remove list row |
| Maps | create from the Maps page | explicit Save of current map | duplicate map file with a new id | delete map file after confirmation; close tab; remove list row; Maps page keeps settings |
| Character sets | new set from the Character sets page | left-page management only this pass | not applicable | delete set/layer from its page |

## Implementation phases

### Phase 0 - shared foundation

1. Add the `EditorDocument` contract and the dirty/close registry (tab id
   re-key on Save As, force close after delete, flush, discard semantics).
2. Extend `EditorToolbar.vue` with optional `Delete`; keep `Load` removable only
   once Items and Characters stop using it, or migrate them in the same pass.
3. Add the shared three-choice `Save / Discard / Cancel` close prompt using
   `ConfirmDialog` conventions; replace `DiscardChangesDialog`.
4. Update `CodeOverlay.vue` tab close, the close shortcut (`Alt+W`) and the
   delete flows (`closeWorkspaceTab` forced) to use the registry.
5. Decide and document the per-item/per-character file envelope, path and list
   order (needed before Phase 1).

Acceptance: closing a tab with unsaved changes never drops them silently;
`Save`, `Discard` and `Cancel` work; `Alt+W` follows the same path; a second
shortcut while the prompt is open does nothing.

### Phase 1 - one file per Item and per Character

1. Define the per-element file format/version and preserve list order.
2. Update validators, store read/write (`server/store.mjs`) and API routes so
   Items and Characters are read as a list and written/deleted per element.
3. Update `loadItems`/`loadNpcs` consumers only where the shape changes; keep
   list reads returning the assembled list.
4. Migrate existing `items.json` / `npcs.json` into `items/` and `npcs/`, then
   remove the legacy catalog write path.
5. Check runtime loading (`gameSession`, `GameScreen`) and library games.

Acceptance: existing game data migrates without order or field loss; every
consumer sees the same list; editing one item/character writes only its file.

### Phase 2 - Filter presets, Images, Sounds

1. Migrate `FilterPresetEditor.vue` to `EditorToolbar` and the shared save-as
   dialog.
2. Add filter save state, delete API/action and dirty tracking.
3. Move Images and Sounds creation (`New`) to their left list page before
   removing it from `BitmapEditor.vue` / `ZzfxEditor.vue`.
4. Migrate `BitmapEditor.vue` and `ZzfxEditor.vue`: shared toolbar, save-as
   dialog, delete confirmation, close guard; remove the dead Open/New actions.

Acceptance: all three editors have the same bar, same Save As dialog, same
delete confirmation and same close guard.

### Phase 3 - Items and Characters editors on the shared model

1. Replace the single fixed catalog tab (`items-file`, `characters-file`)
   with one tab per item/character file.
2. Remove the `Load` action from `ItemEditorScreen.vue` and
   `CharacterEditorScreen.vue`; selection stays driven by the left list pages.
3. Move Save/Save As/Delete onto the shared toolbar contract. Creation stays
   in the left list page.
4. Reuse `useDebouncedSave` inside the shared document state and flush before
   closing; a left-page click opens or focuses that element's file tab.
5. Delete from list or toolbar closes the tab and removes the row.

Acceptance: no Load or New in the bar; Save/Save As/Delete work from the
toolbar; each element has its own tab and its own file; deleting closes it.

### Phase 4 - Maps and exceptions

1. Maps: remove autosave, add explicit Save plus Save As and Delete in the
   toolbar, with dirty state and close guard; the Maps page keeps settings and
   delete.
2. Character sets: keep set/layer management in the left page for this pass
   and document the exception; revisit later if a file editor is needed.
3. Check Effect JS/image editing separately: no editor in this pass, only
   create dialogs; filter presets are file editors.

## Non-goals for the first pass

- no new image/sound/effect format;
- no generic JSON editor for every asset;
- no Character set file editor, no JS/image effect editor;
- no changes to asset resolution, filters or map rendering.

## Open questions

- Character sets: decide later whether a set becomes a file editor with layers
  or stays a left-page management screen.
- Maps: Save As opens a preview of the copy; switching the current edited map
  to the copy can be revisited if needed.

## Suggested next-session entry point

Start with Phase 0 and Phase 1:

1. create the `EditorDocument` contract + dirty/close registry;
2. add the shared Save / Discard / Cancel dialog and `Alt+W`;
3. extend `EditorToolbar` without `Load` or `New`;
4. migrate Items and Characters to one file per element, then migrate
   `FilterPresetEditor`, `BitmapEditor` and `ZzfxEditor`;
5. verify with `pnpm type-check` and `pnpm build`.
