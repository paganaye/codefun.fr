import { describe, expect, it } from 'vitest'
import {
  collectFunctions,
  collectTranslations,
  interpretFunction,
  parseScript,
  type ScriptRuntime,
} from '../src/game/scriptLanguage'

function runtimeWith(catalog: Record<string, string>) {
  const said: string[] = []
  const translated: Array<[string, string | undefined]> = []
  const runtime: ScriptRuntime = {
    message: async (text) => { said.push(text) },
    give: async () => {},
    gold: () => 0,
    teleport: async () => {},
    currentFloor: () => 0,
    getTileProperty: () => undefined,
    setTileProperty: () => {},
    getTileData: () => null,
    setTileData: () => {},
    revertTile: () => {},
    mapTiles: () => [],
    now: () => 0,
    getVar: () => { throw new Error('variable inconnue') },
    setVar: () => {},
    wait: async () => {},
    has: () => false,
    take: () => {},
    playerName: () => 'Pascal',
    ask: async () => true,
    isVariant: () => false,
    translate(text, key) {
      translated.push([text, key])
      return catalog[key ?? text] ?? text
    },
  }
  return { runtime, said, translated }
}

describe('traductions', () => {
  it('traduit avant interpolation avec une clé explicite', async () => {
    const ast = parseScript([
      'function f() {',
      '  let count = 3',
      '  const msg = t("Donne-moi ${count} chocolats", "give_x_chocolate")',
      '  message(msg)',
      '}',
    ].join('\n'))
    const { runtime, said, translated } = runtimeWith({
      give_x_chocolate: 'Give me ${count} chocolates',
    })
    const functions = collectFunctions(ast)
    await interpretFunction(functions.get('f')!, runtime, [], functions)
    expect(translated[0]).toEqual(['Donne-moi ${count} chocolats', 'give_x_chocolate'])
    expect(said).toEqual(['Give me 3 chocolates'])
  })

  it('extrait les textes et leurs clés sans les identifiants', () => {
    const entries = collectTranslations([
      'message("Bonjour")',
      't("Donne-moi ${n} chocolats", "give_x_chocolate")',
      'ask("Continuer ?", ["Oui", "Non"])',
      'give("fleur-lune")',
    ].join('\n'))
    expect(entries).toEqual([
      { key: 'Bonjour', source: 'Bonjour' },
      { key: 'give_x_chocolate', source: 'Donne-moi ${n} chocolats' },
      { key: 'Continuer ?', source: 'Continuer ?' },
      { key: 'Oui', source: 'Oui' },
      { key: 'Non', source: 'Non' },
    ])
  })
})
