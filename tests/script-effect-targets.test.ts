import { describe, expect, it } from 'vitest'
import {
  collectFunctions,
  interpretFunction,
  parseScript,
  type ScriptRuntime,
} from '../src/game/scriptLanguage'

function baseRuntime(overrides: Partial<ScriptRuntime>): ScriptRuntime {
  return {
    message: async () => {},
    give: async () => {},
    teleport: async () => {},
    currentFloor: () => 0,
    getTileProperty: (tile, property) =>
      property === 'x' ? tile.x : property === 'y' ? tile.y : property === 'floor' ? tile.floor : undefined,
    setTileProperty: () => {},
    getTileData: () => null,
    setTileData: () => {},
    revertTile: () => {},
    mapTiles: () => [],
    now: () => 0,
    getVar: () => undefined,
    setVar: () => {},
    wait: async () => {},
    has: () => false,
    take: () => {},
    playerName: () => 'Pascal',
    playerPosition: () => ({ x: 4, y: 5, floor: 0 }),
    screenPosition: () => ({ x: 0, y: 0, width: 20, height: 15 }),
    ask: async () => true,
    prompt: async () => null,
    complete: () => {},
    estTermine: () => false,
    isVariant: () => false,
    ...overrides,
  }
}

async function run(source: string, runtime: ScriptRuntime): Promise<void> {
  const ast = parseScript(`function test() {\n${source}\n}`)
  const functions = collectFunctions(ast)
  await interpretFunction(functions.get('test')!, runtime, [], functions)
}

describe('effets attachés aux entités', () => {
  it('route player.play vers playerPlay', async () => {
    const calls: Array<[string, Record<string, unknown> | undefined]> = []
    await run('player.play("poussiere", { duration: 0.8 })', baseRuntime({
      playerPlay: (id, options) => calls.push([id, options as Record<string, unknown>]),
    }))
    expect(calls).toEqual([['poussiere', { duration: 0.8 }]])
  })

  it('route pnj.play vers npcPlay', async () => {
    const calls: Array<[string, Record<string, unknown> | undefined]> = []
    await run('pnj.play("explosion-pipoya", { sound: false })', baseRuntime({
      npcPlay: (id, options) => calls.push([id, options as Record<string, unknown>]),
    }))
    expect(calls).toEqual([['explosion-pipoya', { sound: false }]])
  })

  it('accepte un if sans accolades', async () => {
    const values: unknown[] = []
    await run('if (true) message("oui")', baseRuntime({
      message: async (text) => { values.push(text) },
    }))
    expect(values).toEqual(['oui'])
  })

  it('accepte un else sans accolades', async () => {
    const values: unknown[] = []
    await run('if (false) message("non")\nelse message("oui")', baseRuntime({
      message: async (text) => { values.push(text) },
    }))
    expect(values).toEqual(['oui'])
  })

  it('conserve player.x comme lecture de position', async () => {
    const values: unknown[] = []
    await run('message(player.x)', baseRuntime({
      message: async (text) => { values.push(text) },
    }))
    expect(values).toEqual(['4'])
  })
})
