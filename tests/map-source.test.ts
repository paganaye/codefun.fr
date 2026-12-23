import { describe, expect, it } from 'vitest'
import { parseMapSource } from '../src/game/mapSource'

describe('source de carte', () => {
  it('lit les tuiles comme des mapvars', () => {
    const result = parseMapSource(
      [
        'var porte = tile(3, 4, 0)',
        'var sage = tile(5, 6)',
        '',
        'function on_enter_map(firstTime) {',
        '  message("ok")',
        '}',
      ].join('\n'),
      10,
      10,
    )
    expect(result.error).toBeUndefined()
    expect(result.value?.mapvars).toEqual({
      porte: { x: 3, y: 4, floor: 0 },
      sage: { x: 5, y: 6, floor: 0 },
    })
    expect(result.value?.script).toContain('function on_enter_map(firstTime)')
  })

  it('refuse le code à la racine', () => {
    const result = parseMapSource('message("bonjour")', 10, 10)
    expect(result.error).toContain('Code à la racine interdit')
  })

  it('refuse let et une affectation nue à la racine', () => {
    expect(parseMapSource('let xx = 10', 10, 10).error).toContain('Code à la racine interdit')
    expect(parseMapSource('xx = 10', 10, 10).error).toContain('Code à la racine interdit')
  })
})

describe('mapvars', () => {
  it('accepte un tableau JSON', () => {
    const result = parseMapSource('var xx = [1, 2, 3, 4]', 10, 10)
    expect(result.error).toBeUndefined()
    expect(result.value?.mapvars.xx).toEqual([1, 2, 3, 4])
  })

  it('refuse une valeur calculée', () => {
    const result = parseMapSource('var xx = 10 + 5', 10, 10)
    expect(result.error).toContain('valeur de carte invalide')
  })

  it('accepte les collisions locales', () => {
    const result = parseMapSource([
      'var xx = 10',
      'function f() {',
      '  let xx = 5',
      '  message(xx)',
      '}',
    ].join('\n'), 10, 10)
    expect(result.error).toBeUndefined()
  })

  it('refuse une collision avec game ou user', () => {
    const result = parseMapSource('var xx = 10', 10, 10, {
      game: { xx: 1 },
      user: {},
    })
    expect(result.error).toContain('Ligne 1')
    expect(result.error).toContain('existe déjà dans game')
  })

  it('donne la ligne des erreurs de déclaration', () => {
    const result = parseMapSource('var ok = 1\nvar ok = 2', 10, 10)
    expect(result.error).toContain('Ligne 2')
  })
})
