/** Concise English reference exposed by the MCP `script_guide` tool. */
export const SCRIPT_GUIDE = `# Codefun scripting

Codefun scripts use a small interpreted language with JavaScript-like syntax.
They are not JavaScript and are never evaluated with eval. The full reference
is docs/script-language.md in the Codefun checkout.

## Where scripts live

- Game script: the game "script" field, visible from every map. It holds shared
  functions, game root variables and hooks such as on_enter_game(firstTime).
- Map script: the map "script" field. It holds shared functions, map root
  variables, named tile constants and on_enter_map(firstTime).
- Cell scripts: a cell's scripts.walk(tile) and scripts.interact(tile). The
  engine passes the current tile.
- NPC scripts: a cell NPC placement's movement (spawn, receives pnj) and
  interact (receives pnj, auto). auto is true for NPC-initiated engagement.
- Map source and the editor generate callback names for cell and NPC scripts:
  on_tile_<x>_<y>[_m<floor>]_walk(tile), ..._interact(tile),
  on_pnj_<x>_<y>[_m<floor>]_spawn(pnj) and ..._interact(pnj, auto).
  The spawn wrapper is the movement script. These wrappers dispatch to the
  function in the map script.

Game, map, cell and NPC code share the functions visible from the root world.
Never duplicate a long block. Define the logic once as a named function in the
game or map script, and keep each cell or NPC handler to a simple dispatch call.

## Hooks

on_enter_game(firstTime), on_enter_map(firstTime) and on_event(playerEvent).
Declare them as functions. Root code other than declarations is not allowed.

## Variables and data

Declare root variables with var at the top level of the game, player or map
script. Read and write them explicitly as game.name, user.name and map.name.
A plain name works only when it is unique across those scopes. Inside a
function, let, const and var declare local variables. game.name reads or writes
a game variable; game.name() calls the function name. Use parentheses to call.

Persistent player values are exposed as user.*, game values as game.* and map
values as map.*. A tile reference is tile(x, y) or tile(x, y, floor) or
tile(x, y, floor, map). A cell script also receives tile and an NPC script
receives pnj and origin. Coordinates use the south-west origin: x grows east,
y grows north, north is y + 1, south is y - 1, and floor is the floor index.

tile fields: ground, surface, decor, wallExt, wallInt, roof, variant and floor.
floor selects the level, not a ground asset. Decor transformations are
decorTint, decorFlip ("x", "y", "xy" or null) and decorOffset ({ x, y, z }
or null). Writing tile fields applies the change through the map mode.

## Syntax

JavaScript subset: functions and closures, let/const/var, if/else, loops,
arrays, objects, property access and assignment, comparisons, arithmetic and
// comments. No classes, new, this or eval.

Slow actions are awaited automatically: do not write await.

## Common built-ins

- Dialogs and UI: message(text) opens a blocking dialog; say(text), think(text)
  and notice(text) show non-blocking feedback; ask(...) asks a question;
  hud(...) creates a script HUD; watch(dependencies, callback) reacts to
  player, user or game variable changes; setTitle(text) sets the title banner.
- Inventory: give(id, options), take(id), has(id) and item details via bag.
- Movement: teleport(x, y, options) or teleport(tile, options). In NPC
  movement and interact scripts, walk(dx, dy), walkTo(x, y, options),
  pause(), resume() and reboot() act on the current NPC. walkTo accepts a tile
  such as origin.offset(dx, dy).
- Time and sound: wait(seconds), now(), play(id, options), stop(id, options)
  and volume(kind[, value]).
- World: player, camera (scrollTo, scrollBy, followPlayer), pnj in NPC
  scripts, tile(x, y).play(id), player.play(id), mapTiles(), setDecor(...),
  spawnNpc(...), despawnNpc(...) and log(text).

Arguments and less common helpers are documented in docs/script-language.md.

## Editing workflow

1. Read the existing game and map scripts with game_script_get and
   map_script_get, and search cell scripts with map_cells_search.
2. Write shared logic to the game or map script with game_script_set or
   map_script_set. Both accept a string or an array of lines.
3. Set cell or NPC script lines through map_cells_patch.
4. Validate every change with game_check before relying on it.
`
