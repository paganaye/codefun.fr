import { read } from 'midifile-ts'

const SUPPORTED_FORMATS = new Set([0, 1])
const MAX_MIDI_EVENTS = 200000

/**
 * Converts a Standard MIDI File into the project's `codefun-midi@1` sequence:
 * tick-addressed events (note on/off, controllers, tempo changes) plus the
 * end tick used by the player. The original `.mid` file stays the source.
 */
export function parseMidiSequence(bytes) {
  let midi
  try {
    midi = read(new Uint8Array(bytes))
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

  const events = []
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
    format: 'codefun-midi@1',
    timebase,
    endOfSong: lastTick + Math.max(1, Math.round(timebase / 4)),
    events,
  }
}
