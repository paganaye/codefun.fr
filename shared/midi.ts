import { read } from 'midifile-ts'
import type { AnyEvent } from 'midifile-ts'

const SUPPORTED_FORMATS = new Set([0, 1])
const MAX_MIDI_EVENTS = 200000

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

export type MidiEvent = DistributiveOmit<AnyEvent, 'deltaTime'> & {
  tick: number
  trackId: number | null
}

export interface MidiSequence {
  timebase: number
  endOfSong: number
  events: MidiEvent[]
}

/**
 * Converts a Standard MIDI File into tick-addressed playback events. The `.mid`
 * file stays the source; this result is derived when a player or editor loads it.
 */
export function parseMidiSequence(bytes: Uint8Array | ArrayBuffer): MidiSequence {
  let midi
  try {
    midi = read(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))
  } catch {
    throw new Error('invalid midi file')
  }
  if (!SUPPORTED_FORMATS.has(midi.header.formatType)) {
    throw new Error(`unsupported midi format ${midi.header.formatType}`)
  }
  const timebase = midi.header.ticksPerBeat
  if (!Number.isInteger(timebase) || timebase <= 0) {
    throw new Error('invalid midi timebase')
  }

  const events: MidiEvent[] = []
  let lastTick = 0
  midi.tracks.forEach((track, trackId) => {
    let tick = 0
    for (const event of track) {
      tick += event.deltaTime ?? 0
      if (tick > lastTick) lastTick = tick
      if (event.type === 'meta' && event.subtype === 'endOfTrack') continue
      const { deltaTime: _deltaTime, ...rest } = event
      events.push({ ...rest, tick, trackId })
    }
  })
  if (!events.length) throw new Error('midi has no events')
  if (events.length > MAX_MIDI_EVENTS) {
    throw new Error('midi has too many events')
  }

  events.sort((a, b) => a.tick - b.tick)
  return {
    timebase,
    endOfSong: lastTick + Math.max(1, Math.round(timebase / 4)),
    events,
  }
}
