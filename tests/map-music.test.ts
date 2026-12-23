import { describe, expect, it } from 'vitest'
import { GameMap } from '../src/game/GameMap'

describe('musique de carte', () => {
  it('lit et conserve le champ music', () => {
    const map = new GameMap({
      format: 'codefun-map@5',
      game: 'g1',
      id: 'm1',
      name: 'Test',
      music: 'bensound-adventure',
      size: { x: 2, y: 2 },
      spawn: { x: 0, y: 0, floor: 0 },
      cells: {
        '0,0,0': { ground: 'grass-01' },
        '1,0,0': { ground: 'grass-01' },
        '0,1,0': { ground: 'grass-01' },
        '1,1,0': { ground: 'grass-01' },
      },
    })
    expect(map.data.music).toBe('bensound-adventure')
    expect(map.toData().music).toBe('bensound-adventure')
  })
})
