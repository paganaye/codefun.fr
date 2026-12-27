# Libraries

Status: implemented MVP. This document describes the library model used by the
runtime, the save format and the IDE.

## Manifest

A world declares the libraries it uses in its `game.json`:

```json
{
  "libraries": [
    { "name": "A", "as": "libA" },
    { "name": "B", "as": "libB" }
  ]
}
```

The manifest format is strictly `{ name, as }`. The legacy string format
(`libraries: ["g1"]`) is not accepted anymore.

- `name` is the canonical library identifier. It is the stable identity used
  for resolution and persistence.
- `as` is the local alias used to qualify accesses in scripts.
- The order of the array is the fallback order for unqualified names in scripts
  owned by that world.
- Libraries are reachable recursively: a world also sees the libraries declared
  by its libraries, each library and its own dependencies before the next
  declared library, without duplicates.
- Libraries are a game-level declaration. There is no `import` syntax in the
  script language.

Validation rules:

- `name` and `as` must be valid identifiers;
- two entries cannot share the same canonical `name`;
- two entries cannot share the same `as`;
- a library cannot import itself, directly or indirectly;
- dependency cycles are rejected;
- a diamond dependency is allowed and deduplicated by canonical `name`;
- an imported library must exist.

## Qualified access

Qualified access uses the alias as a namespace:

```js
libA.a
libA.foo()
libB.a
```

`libA` is not a game variable. It is a namespace exposing the library's
variables and functions.

An alias is resolved in the manifest of the world that owns the running code.
A script owned by B uses B's alias table, not the host game's alias table.

## Exposed symbols

There is no explicit export list. A library exposes:

- all of its `gamevars`;
- all of its functions.

The library author does not need to declare anything else. Internal helper
functions are therefore public too.

## Resolution scopes

Each script and function executes with a static owner: the game or library
that declared it. The owning world determines the resolution chain. The dynamic
call stack is used for locals and runtime context, not for lexical lookup.

For code owned by the game:

```text
1. game variables/functions
2. libraries reachable from the game, recursively, in declaration order
3. map variables, then player variables (variables only)
```

For code owned by library B:

```text
1. B's own variables/functions
2. libraries reachable from B, recursively, in declaration order
3. map variables, then player variables (variables only)
```

Library B does not see a sibling library A just because the host game imports
both. B only sees A if B declares A in its own `libraries`. For unqualified
names, a library does not automatically see the host game's own `gamevars`.
`game.x` and `player.x` are different: they always target the host game's
gamevars and the current player's variables, not the library's own scope.

Transitive reachability does not expose siblings. If the host game imports A
and B, and A imports C, the host game sees A, C and B in that order, while B
only sees its own declarations unless it imports C itself.

The first matching name wins. An unqualified name that matches nothing is an
unknown identifier.

### Examples

Given:

```text
game.libraries = [A, B]
A.a = 1
B.a = "ABC"
```

In a game script:

```js
message(a)       // 1, from A, first in the game import order
message(libA.a)  // 1
message(libB.a)  // "ABC"
```

In a script owned by B:

```js
message(a)       // "ABC", from B's own scope
```

If B needs to read A, B must declare A in its own manifest:

```json
{
  "libraries": [
    { "name": "A", "as": "libA" }
  ]
}
```

Then B can write `libA.a`. Accessing `libA.a` does not make A's names part of
B's unqualified fallback chain unless B declares A.

The same resolution rules apply to functions and variables.

## Calls and contexts

Every compiled function carries its owner world. Calling `libA.foo()` from the
game pushes an execution context whose static scope is A. Unqualified names in
`foo` resolve against A, then A's declared libraries.

A library function called from another library keeps its own scope. A callback
or closure keeps the static context where it was created.

This prevents dynamic scoping: calling a function from B does not make it read
the caller's variables.

## Function overrides

A game can replace a library function for the current session:

```js
function myFoo() {
  return "custom"
}

libA.foo = myFoo
```

- the target must already exist as a function of the library;
- the source files of the library are never modified;
- the override lasts for the session and survives script recompilation;
- it applies to `libA.foo()` as well as to calls made inside the library and
  by other libraries that import it;
- reading `libA.foo` returns a callable function value, which can be stored in
  a local variable to wrap the original function before replacing it.

`game.foo` without parentheses remains a host-game variable. `game.foo()` calls
the function `foo` visible from the root game world: game functions first, then
map/cell functions and the libraries declared by the game.

## Write semantics

Assignments follow the declared variables:

1. a local variable or captured closure variable is written locally;
2. otherwise the name is resolved in the static chain;
3. the assignment writes the variable where it is declared;
4. an undeclared name is an error.

Examples:

```js
// game.total and B.total both exist
total = 5       // writes game.total in game code
total = 42      // writes B.total in B code

// explicit qualified write
libA.x = 3

// local variable
var total = 1
total = 2       // writes only the local
```

`game.x` targets the host game's `gamevars`, even from library code.
`player.x` targets the current player's variables. A library's own variables
are the unqualified names (`x`) and remain accessible from the host game as
`libA.x`.

## Builtins

Builtin names cannot be declared as a variable, constant or function in a
script. The parser rejects redeclarations of names such as:

```text
player, pnj, bag, screen, tile, message, say, play, wait, teleport, give,
take, has, item, now, watch, ...
```

Builtins always take precedence over user names.

## Hooks

Hooks (`on_enter_game`, `on_enter_map`, `on_event`) from reachable libraries
are executed as well as the game's hooks.

The order is deterministic: dependencies first, then the world that uses them,
with manifest order as the tie-breaker. For:

```text
game -> [A, B]
A -> [C]
B -> [C]
```

the order is:

```text
C, A, B, game
```

The shared library C is instantiated once. Its state is shared by A and B, and
its hooks run only once.

## Variables and state

Variables from different libraries are never flattened into one map. Each
library owns a separate variable set:

```text
game: { ... }
A:    { a: 1 }
B:    { a: "ABC" }
C:    { ... }
```

All state lives in the same save file as the rest of the game instance, with a
namespace per canonical library name:

```json
{
  "shared": {
    "gamevars": { "level": 3 },
    "libraries": {
      "A": { "a": 1 },
      "B": { "a": "ABC" },
      "C": { "state": "ready" }
    }
  }
}
```

Rules:

- the key is the canonical `name`, never `as`;
- renaming an alias does not lose saved variables;
- a diamond dependency has one entry, keyed by C's canonical name;
- library defaults come from the library's `game.json`; saved values override
  them at load time;
- only variables are saved, not functions;
- writes to a library variable persist through the normal save mechanism.

## Assets and imports

Asset resolution uses the same world and library graph, with the world winning
over its libraries. The order remains the manifest order.

NPC catalogs follow the same chain: the `npcs/` directories are merged with the
game first, then its libraries. An NPC marked `private: true` in a library is
still resolved by id in maps and at runtime, but is omitted from the host game's
public NPC catalog.

The MVP does not automatically import asset dependencies. There is no
dependency manifest and no static analysis of scripts referenced by an asset.
Copying an asset into another game does not automatically copy:

- functions or variables used by its scripts;
- sounds, images, effects or other referenced assets;
- its library scope.

An asset that depends on a library script or variable is usable in a game that
references that library, or after manually copying/adapting its dependencies.
The copy must not flatten library variables into the destination game's global
variable map.

## IDE

The imported libraries page is available at:

```text
/g2/p1/s1/code/library/libraries
```

The shorter URL `/g2/p1/s1/code/library` redirects to it.

The page lists the imported libraries in resolution order and allows:

- adding an available library with an alias;
- removing an imported library;
- moving a library up or down to change the lookup order.

Changing the manifest preserves the canonical names. A later alias change does
not affect saved variable namespaces.

## Out of scope for the MVP

- automatic dependency tracking/import for assets;
- explicit export lists;
- importing the same canonical library twice under two aliases;
- versioned library names beyond the canonical identifier.
