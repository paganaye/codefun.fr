import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  vi.stubGlobal('AudioContext', class {})
})
import { AudioManager } from '../src/game/audio'
import type { GameAudioAsset } from '../src/game/api'

class FakeAudio {
  static instances: FakeAudio[] = []
  currentTime = 0
  volume = 1
  loop = false
  readyState = 1
  dataset: Record<string, string> = {}
  private readonly listeners = new Map<string, Array<() => void>>()

  constructor(_src: string) {
    FakeAudio.instances.push(this)
  }

  addEventListener(type: string, listener: () => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(listener)
    this.listeners.set(type, list)
  }

  removeEventListener(type: string, listener: () => void): void {
    const list = this.listeners.get(type)
    if (!list) return
    const index = list.indexOf(listener)
    if (index >= 0) list.splice(index, 1)
  }

  play(): Promise<void> {
    return Promise.resolve()
  }

  pause(): void {}

  removeAttribute(_name: string): void {}

  load(): void {}
}

const music = (id: string): GameAudioAsset => ({
  format: 'codefun-audio@1',
  id,
  name: id,
  kind: 'music',
  volume: 1,
  loop: true,
  source: { type: 'file', file: `${id}.mp3` },
  license: 'tbd',
})

describe('mémoire de musique', () => {
  beforeEach(() => {
    FakeAudio.instances = []
    vi.stubGlobal('Audio', FakeAudio)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('reprend la position restaurée après un refresh', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    const manager = new AudioManager('g1', [music('track-a')])
    manager.restoreMusicState({ mapId: 'm1', assetId: 'track-a', startedAt: Date.now() - 42_000 })
    manager.enterMap('m1', 'track-a')
    expect(FakeAudio.instances[0]?.currentTime).toBe(42)
  })

  it('estime la position depuis l’heure de départ après un refresh', () => {
    const manager = new AudioManager('g1', [music('track-a')])
    manager.restoreMusicState({
      mapId: 'm1',
      assetId: 'track-a',
      position: 0,
      startedAt: Date.now() - 12_000,
    })
    manager.enterMap('m1', 'track-a')
    expect(FakeAudio.instances[0]?.currentTime).toBeGreaterThan(11)
    expect(FakeAudio.instances[0]?.currentTime).toBeLessThan(13)
  })

  it('mémorise la position en quittant une carte', () => {
    const manager = new AudioManager('g1', [music('track-a'), music('track-b')])
    manager.enterMap('m1', 'track-a')
    const first = FakeAudio.instances[0]!
    first.currentTime = 30
    manager.enterMap('m2', 'track-b')
    manager.enterMap('m1', 'track-a')
    expect(FakeAudio.instances.at(-1)?.currentTime).toBe(30)
  })
})
