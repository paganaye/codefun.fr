import type { GameAudioKind } from '@/game/api'
import { SOUND_VOLUME_MAX } from '@/AppConsts'
import { ZZFX_DEFAULT_PARAMS } from '../../shared/zzfxDefaults.mjs'

/** Payload échangé entre l'éditeur ZzFX et les assets audio du jeu. */
export interface ZzfxSavePayload {
  name: string
  kind: GameAudioKind
  /** Paramètres de la partie active (compatibilité un seul son ZzFX). */
  params: number[]
  /** Plusieurs parties jouées l'une après l'autre. */
  parts?: number[][]
  volume: number
  loop: boolean
  license: string
  category?: string
  tags?: string[]
  custom?: Record<string, unknown>
}

export interface ZzfxParamDef {
  id: string
  label: string
  min: number
  max: number
  step: number
  defaultValue: number
  /** Groupe d'affichage dans la grille des paramètres ZzFX. */
  group?: string
  type?: 'number' | 'select'
  options?: Array<{ value: number; label: string }>
}

/** Ordre des arguments de `ZZFX.buildSamples(...)`. */
export const ZZFX_PARAMS: ZzfxParamDef[] = [
  { id: 'volume', label: 'Volume', min: 0, max: SOUND_VOLUME_MAX, step: 0.05, defaultValue: ZZFX_DEFAULT_PARAMS[0]! },
  { id: 'randomness', label: 'Randomness', min: 0, max: 1, step: 0.01, defaultValue: ZZFX_DEFAULT_PARAMS[1]!, group: 'Pitch' },
  { id: 'frequency', label: 'Frequency', min: 0, max: 2000, step: 1, defaultValue: ZZFX_DEFAULT_PARAMS[2]!, group: 'Pitch' },
  { id: 'attack', label: 'Attack', min: 0, max: 1, step: 0.01, defaultValue: ZZFX_DEFAULT_PARAMS[3]! },
  { id: 'sustain', label: 'Sustain', min: 0, max: 1, step: 0.01, defaultValue: ZZFX_DEFAULT_PARAMS[4]! },
  { id: 'release', label: 'Release', min: 0, max: 1, step: 0.01, defaultValue: ZZFX_DEFAULT_PARAMS[5]! },
  {
    id: 'shape',
    label: 'Wave shape',
    min: 0,
    max: 5,
    step: 1,
    defaultValue: ZZFX_DEFAULT_PARAMS[6]!,
    group: 'Waveform',
    type: 'select',
    options: [
      { value: 0, label: 'Sine' },
      { value: 1, label: 'Triangle' },
      { value: 2, label: 'Saw' },
      { value: 3, label: 'Tan' },
      { value: 4, label: 'Noise' },
      { value: 5, label: 'Square' },
    ],
  },
  { id: 'shapeCurve', label: 'Shape curve', min: 0, max: 4, step: 0.1, defaultValue: ZZFX_DEFAULT_PARAMS[7]!, group: 'Waveform' },
  { id: 'slide', label: 'Slide', min: -1000, max: 1000, step: 0.1, defaultValue: ZZFX_DEFAULT_PARAMS[8]!, group: 'Pitch' },
  { id: 'deltaSlide', label: 'Delta slide', min: -1000, max: 1000, step: 0.1, defaultValue: ZZFX_DEFAULT_PARAMS[9]!, group: 'Pitch' },
  { id: 'pitchJump', label: 'Pitch jump', min: -1000, max: 5000, step: 1, defaultValue: ZZFX_DEFAULT_PARAMS[10]!, group: 'Pitch' },
  { id: 'pitchJumpTime', label: 'Pitch jump time', min: 0, max: 3, step: 0.01, defaultValue: ZZFX_DEFAULT_PARAMS[11]!, group: 'Pitch' },
  { id: 'repeatTime', label: 'Repeat time', min: 0, max: 3, step: 0.01, defaultValue: ZZFX_DEFAULT_PARAMS[12]!, group: 'Effects' },
  { id: 'noise', label: 'Noise', min: 0, max: 1, step: 0.01, defaultValue: ZZFX_DEFAULT_PARAMS[13]!, group: 'Waveform' },
  { id: 'modulation', label: 'Modulation', min: -1000, max: 1000, step: 1, defaultValue: ZZFX_DEFAULT_PARAMS[14]!, group: 'Pitch' },
  { id: 'bitCrush', label: 'Bit crush', min: 0, max: 1, step: 0.01, defaultValue: ZZFX_DEFAULT_PARAMS[15]!, group: 'Waveform' },
  { id: 'delay', label: 'Delay', min: 0, max: 1, step: 0.01, defaultValue: ZZFX_DEFAULT_PARAMS[16]!, group: 'Effects' },
  { id: 'sustainVolume', label: 'Sustain volume', min: 0, max: SOUND_VOLUME_MAX, step: 0.1, defaultValue: ZZFX_DEFAULT_PARAMS[17]! },
  { id: 'decay', label: 'Decay', min: 0, max: 1, step: 0.01, defaultValue: ZZFX_DEFAULT_PARAMS[18]! },
  { id: 'tremolo', label: 'Tremolo', min: 0, max: 1, step: 0.01, defaultValue: ZZFX_DEFAULT_PARAMS[19]!, group: 'Effects' },
  { id: 'filter', label: 'Filter', min: -2000, max: 2000, step: 1, defaultValue: ZZFX_DEFAULT_PARAMS[20]!, group: 'Effects' },
]

export { ZZFX_DEFAULT_PARAMS }

/** Complète les paramètres manquants (anciens assets) avec les valeurs par défaut. */
export function normalizeZzfxParams(
  params?: ReadonlyArray<number | null | undefined> | null,
): number[] {
  return ZZFX_PARAMS.map((param, index) => {
    const value = params?.[index]
    return typeof value === 'number' && Number.isFinite(value) ? value : param.defaultValue
  })
}

/** Générateur aléatoire inspiré du Sound Designer de ZzFX. */
export function randomZzfxParams(): number[] {
  const R = (): number => Math.random()
  const C = (): number => (R() < 0.5 ? R() : 0)
  const S = (): number => (C() ? 1 : -1)
  const attack = (R() ** 3 / 2) * 1
  const decay = (R() ** 3 / 2) * 1
  const sustain = (R() ** 3 / 2) * 1
  const release = (R() ** 3 / 2) * 1
  const length = attack + decay + sustain + release
  const filter = C() ? 0 : R() < 0.5 ? 99 + R() ** 2 * 900 : R() ** 2 * 1000 - 1500
  const frequency = 9 + R() ** 2 * 1000
  return [
    1,
    0.05,
    frequency,
    attack,
    sustain,
    release,
    Math.floor(R() * 6),
    R() * 4,
    C() ** 3 * 99 * S(),
    C() ** 3 * 99 * S(),
    C() ** 2 * 500 * S(),
    R() ** 2 * length,
    (C() * length) / 4,
    C() ** 4,
    R() * C() ** 2 * 500,
    C() ** 4,
    C() ** 3 / 2,
    1 - R() * 0.5,
    decay,
    C() ** 2 * 0.5,
    filter,
  ]
}

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min)
}

function pickOne<T>(values: T[]): T {
  return values[Math.floor(Math.random() * values.length)]!
}

function randomParams(overrides: Record<number, number>): number[] {
  return ZZFX_DEFAULT_PARAMS.map((value, index) => overrides[index] ?? value)
}

/** Variations aléatoires pensées pour les besoins concrets d'un RPG Codefun. */
export const ZZFX_RANDOM_PRESETS: Array<{
  id: string
  label: string
  build: () => number[]
}> = [
  {
    id: 'game-over',
    label: 'Game Over',
    build: () => randomParams({
      0: randomBetween(0.8, 1.2),
      1: randomBetween(0, 0.08),
      2: randomBetween(180, 420),
      3: randomBetween(0.01, 0.06),
      4: randomBetween(0.15, 0.35),
      5: randomBetween(0.35, 0.8),
      6: pickOne([0, 1, 2, 5]),
      7: randomBetween(1, 3),
      8: -randomBetween(120, 520),
      13: randomBetween(0, 0.08),
      15: randomBetween(0, 0.15),
      17: randomBetween(0.4, 0.9),
      18: randomBetween(0.08, 0.25),
    }),
  },
  {
    id: 'drum',
    label: 'Drum',
    build: () => randomParams({
      0: randomBetween(0.8, 1.6),
      1: randomBetween(0, 0.15),
      2: randomBetween(50, 180),
      3: randomBetween(0.001, 0.02),
      4: randomBetween(0, 0.03),
      5: randomBetween(0.04, 0.18),
      6: pickOne([1, 2, 4, 5]),
      7: randomBetween(0.5, 2),
      8: randomBetween(-120, 80),
      13: randomBetween(0.2, 1),
      15: randomBetween(0, 0.35),
      17: randomBetween(0.15, 0.6),
      18: randomBetween(0.02, 0.18),
      20: pickOne([0, 0, 200, 600]),
    }),
  },
  {
    id: 'walk',
    label: 'Walk',
    build: () => randomParams({
      0: randomBetween(0.35, 0.8),
      1: randomBetween(0, 0.12),
      2: randomBetween(60, 180),
      3: randomBetween(0.001, 0.008),
      4: randomBetween(0.005, 0.03),
      5: randomBetween(0.015, 0.06),
      6: pickOne([0, 1, 4, 5]),
      7: randomBetween(0.5, 1.5),
      8: randomBetween(-40, 40),
      13: randomBetween(0.03, 0.3),
      15: randomBetween(0, 0.15),
      17: randomBetween(0.3, 0.7),
      18: randomBetween(0.01, 0.05),
    }),
  },
  {
    id: 'sword',
    label: 'Sword',
    build: () => randomParams({
      0: randomBetween(0.8, 1.4),
      1: randomBetween(0, 0.12),
      2: randomBetween(500, 1500),
      3: randomBetween(0.001, 0.02),
      4: randomBetween(0.02, 0.08),
      5: randomBetween(0.06, 0.2),
      6: pickOne([1, 2, 4, 5]),
      7: randomBetween(0.8, 2.5),
      8: -randomBetween(250, 1100),
      13: randomBetween(0.08, 0.55),
      15: randomBetween(0, 0.2),
      17: randomBetween(0.3, 0.8),
      18: randomBetween(0.02, 0.12),
    }),
  },
  {
    id: 'hit',
    label: 'Hit',
    build: () => randomParams({
      0: randomBetween(0.8, 1.5),
      1: randomBetween(0, 0.1),
      2: randomBetween(70, 220),
      3: randomBetween(0.001, 0.01),
      4: randomBetween(0.01, 0.04),
      5: randomBetween(0.07, 0.2),
      6: pickOne([0, 1, 4, 5]),
      8: -randomBetween(20, 160),
      13: randomBetween(0.2, 0.8),
      15: randomBetween(0.05, 0.35),
      17: randomBetween(0.3, 0.8),
      18: randomBetween(0.03, 0.15),
    }),
  },
  {
    id: 'pickup',
    label: 'Pickup',
    build: () => randomParams({
      0: randomBetween(0.6, 1.1),
      1: randomBetween(0, 0.05),
      2: randomBetween(450, 1100),
      3: randomBetween(0.001, 0.01),
      4: randomBetween(0.02, 0.06),
      5: randomBetween(0.08, 0.2),
      6: pickOne([0, 1, 5]),
      8: randomBetween(200, 800),
      17: randomBetween(0.5, 0.9),
      18: randomBetween(0.02, 0.1),
    }),
  },
  {
    id: 'door',
    label: 'Door',
    build: () => randomParams({
      0: randomBetween(0.5, 1),
      1: randomBetween(0, 0.1),
      2: randomBetween(90, 240),
      3: randomBetween(0.01, 0.04),
      4: randomBetween(0.08, 0.2),
      5: randomBetween(0.15, 0.4),
      6: pickOne([1, 2, 4]),
      8: -randomBetween(10, 120),
      13: randomBetween(0.05, 0.35),
      14: randomBetween(0, 4),
      15: randomBetween(0, 0.25),
      17: randomBetween(0.4, 0.9),
      18: randomBetween(0.05, 0.18),
      19: randomBetween(0, 0.2),
    }),
  },
  {
    id: 'explosion',
    label: 'Explosion',
    build: () => randomParams({
      0: randomBetween(1, 1.8),
      1: randomBetween(0, 0.15),
      2: randomBetween(35, 100),
      3: randomBetween(0.001, 0.02),
      4: randomBetween(0.05, 0.2),
      5: randomBetween(0.25, 0.7),
      6: pickOne([4, 5, 1]),
      7: randomBetween(0.5, 2),
      8: -randomBetween(20, 120),
      13: randomBetween(0.5, 1),
      15: randomBetween(0.1, 0.6),
      17: randomBetween(0.3, 0.8),
      18: randomBetween(0.1, 0.35),
      20: randomBetween(0, 300),
    }),
  },
]
