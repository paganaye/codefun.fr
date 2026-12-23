import { describe, expect, it } from 'vitest'
import {
  collectFunctions,
  interpretFunction,
  parseScript,
  type ScriptRuntime,
} from '../src/game/scriptLanguage'

function runtimeWith(vars: Record<'game' | 'player' | 'map', Record<string, unknown>>) {
  const writes: Array<[string, string, unknown]> = []
  const runtime: ScriptRuntime = {
    message: async () => {},
    give: async () => {},
    gold: () => {},
    teleport: async () => {},
    currentFloor: () => 0,
    getTileProperty: () => undefined,
    setTileProperty: () => {},
    getTileData: () => null,
    setTileData: () => {},
    revertTile: () => {},
    mapTiles: () => [],
    now: () => 0,
    getVar(name, scope) {
      if (scope) return vars[scope][name] as never
      for (const key of ['map', 'player', 'game'] as const) {
        if (name in vars[key]) return vars[key][name] as never
      }
      throw new Error(`Variable inconnue : ${name}`)
    },
    setVar(name, value, scope) {
      writes.push([scope ?? 'bare', name, value])
    },
    wait: async () => {},
    has: () => false,
    take: () => {},
    playerName: () => 'Pascal',
    ask: async () => true,
    isVariant: () => false,
  }
  return { runtime, writes }
}

describe('portées des variables', () => {
  it('lit et écrit game, user et map', async () => {
    const ast = parseScript([
      'function f() {',
      '  let or = 3',
      '  message(or)',
      '  game.or = 11',
      '  user.nom = "Mira"',
      '  map.tuto = tile(5, 6, 0)',
      '}',
    ].join('\n'))
    const { runtime, writes } = runtimeWith({ game: { or: 10 }, player: {}, map: {} })
    const functions = collectFunctions(ast)
    await interpretFunction(functions.get('f')!, runtime, [], functions)
    expect(writes).toEqual([
      ['game', 'or', 11],
      ['player', 'nom', 'Mira'],
      ['map', 'tuto', { x: 5, y: 6, floor: 0 }],
    ])
  })
})
