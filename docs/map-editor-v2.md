# Map Editor v2

The new Map Editor replaces the previous map editor screen with a full-width
toolbar above the map preview and no sidebar.

## Lost UI compared with the previous Map Editor

Most of the underlying logic still exists in the codebase, but it is no longer
reachable from the Map Editor screen.

- `Pipette` and case inspection through `CaseLayersPanel`: inspect and edit a
  cell's layers, scripts, NPC, elevation and variables.
- Dedicated `Eraser` tool with per-layer checkboxes and `All`. `None` now erases
  one layer at a time, not every layer at once.
- `NPC`, `Elevation` and `Variables` tools.
- `House` and `Clone` tools, including the `Clone` button from the pipette.
- Explicit `Outer wall` / `Inner wall` picker.
- Roof stamp options: `gable` / `side`, width and height. Roofs are now painted
  cell by cell and their variants are recalculated from the column height.
- Brush shape picker (`free`, line, rectangle...).
- Manual tile variant selection in the palette.
- Visible `Undo` / `Redo` buttons. `Ctrl+Z`, `Ctrl+Shift+Z` and `Ctrl+Y` still
  work.
- Sidebar with active tool summary, palette groups and cell information.
- Cell title editing from `EditorCaseHeader`.

## Added in Map Editor v2

- Combined floor and layer selector.
- Layer-based rendering filter for the map preview.
- Tile picker popup with a `None` entry.
- Back walls painted on the N, E or O side according to where the user clicks.
- Roof clicks adjusted for `z = 64`.
- Automatic roof variants based on column height.
- Up/down stepping through the floor and layer stack.

## Notes

- The Script Editor keeps its own side panel and map preview toolbar.
- Several lost features are candidates for the next toolbar iterations:
  undo/redo, eraser, pipette, brush shapes and tile variants.
