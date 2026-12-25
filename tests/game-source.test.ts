import { describe, expect, it } from 'vitest'
import {
  buildGameSource,
  buildUserSource,
  parseGameSource,
  parseUserSource,
} from '../src/game/gameSource'

describe('source de jeu', () => {
  it('lit les variables de jeu comme des données', () => {
    const result = parseGameSource([
      'var gold = 123',
      'var inventaire = [1, 2, 3]',
      '',
      'function on_enter_game(firstTime) {',
      '  message("ok")',
      '}',
    ].join('\n'))
    expect(result.error).toBeUndefined()
    expect(result.value?.gamevars).toEqual({ gold: 123, inventaire: [1, 2, 3] })
    expect(result.value?.script).toContain('function on_enter_game(firstTime)')
  })

  it('génère un source stable', () => {
    const source = buildGameSource(
      { gold: 123 },
      'function on_enter_game(firstTime) {\n  message("ok")\n}',
    )
    expect(source).toContain('var gold = 123')
  })

  it('refuse le code à la racine', () => {
    expect(parseGameSource('message("bonjour")').error).toContain('top-level code is not allowed')
  })
})

describe('source joueur', () => {
  it('lit et génère les uservars avec var', () => {
    const parsed = parseUserSource('var nom = "pascal"\nvar vu = false')
    expect(parsed.error).toBeUndefined()
    expect(parsed.value?.playervars).toEqual({ nom: 'pascal', vu: false })
    expect(buildUserSource(parsed.value!.playervars)).toContain('var nom = "pascal"')
  })

  it('refuse les fonctions', () => {
    expect(parseUserSource('function f() { message("x") }').error).toContain('functions are not allowed')
  })

  it('refuse une collision avec game ou map', () => {
    const parsed = parseUserSource('var nom = "pascal"', {
      game: { nom: 'jeu' },
      map: {},
    })
    expect(parsed.error).toContain('already exists in game')
  })
})
