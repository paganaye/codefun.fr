import type { AnyChannelEvent, AnySysExEvent } from 'midifile-ts'
import type { MidiEvent } from '../../shared/midi.ts'

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/** MIDI event shape accepted by a synthesizer output (no delta time). */
export type MidiSendableEvent = DistributiveOmit<AnySysExEvent | AnyChannelEvent, 'deltaTime'>

export interface MidiOutput {
  activate(): void
  sendEvent(
    event: MidiSendableEvent,
    delayTime?: number,
    timestampNow?: number,
    trackId?: number,
  ): void
}

export interface MidiPlayerSource {
  timebase: number
  endOfSong: number
  getEvents(startTick: number, endTick: number): readonly MidiEvent[]
  getCurrentStateEvents(tick: number): readonly Omit<MidiEvent, 'tick'>[]
}

export interface MidiLoopSetting {
  begin: number
  end: number
  enabled: boolean
}

interface TimedEvent {
  event: MidiEvent
  timestamp: number
}

const TIMER_INTERVAL = 50
const LOOK_AHEAD_TIME = 100
const DEFAULT_TEMPO = 120
const CHANNEL_COUNT = 16
const ALL_NOTES_OFF = 123
const ALL_SOUNDS_OFF = 120

function tickToMilliseconds(tick: number, bpm: number, timebase: number): number {
  return (tick / (timebase / 60) / bpm) * 1000
}

function controllerEvent(
  channel: number,
  controllerType: number,
  value: number,
): MidiSendableEvent {
  return {
    type: 'channel',
    subtype: 'controller',
    channel,
    controllerType,
    value,
  } as MidiSendableEvent
}

/**
 * Schedules tick-addressed MIDI events on a synthesizer output with a short
 * look-ahead, like a web audio clock. Supports tempo changes, seeking and
 * looping. This replaces the signal player for game music playback.
 */
export class MidiPlayer {
  private timer: ReturnType<typeof setInterval> | null = null
  private readonly listeners = new Set<() => void>()
  private playing = false
  private tick = 0
  private scheduledTick = 0
  private previousTime: number | null = null
  private seekTick: number | null = null
  private loopSetting: MidiLoopSetting | null = null
  private tempo = DEFAULT_TEMPO
  readonly onIsPlayingChanged: { subscribe(listener: () => void): () => void }

  constructor(
    private readonly output: MidiOutput,
    private readonly source: MidiPlayerSource,
  ) {
    this.onIsPlayingChanged = {
      subscribe: (listener) => {
        this.listeners.add(listener)
        return () => {
          this.listeners.delete(listener)
        }
      },
    }
  }

  private get timebase(): number {
    return this.source.timebase
  }

  private get endOfSong(): number {
    return this.source.endOfSong
  }

  get isPlaying(): boolean {
    return this.playing
  }

  get loop(): MidiLoopSetting | null {
    return this.loopSetting
  }

  set loop(value: MidiLoopSetting | null) {
    this.loopSetting = value
  }

  get currentTempo(): number {
    return this.tempo
  }

  set currentTempo(value: number) {
    this.tempo = value
  }

  get position(): number {
    return this.tick
  }

  set position(value: number) {
    const next = Number.isFinite(value) ? Math.floor(value) : 0
    this.tick = Math.min(Math.max(next, 0), this.endOfSong)
    if (this.playing) this.seekTick = this.tick
  }

  play = (): void => {
    if (this.playing) return
    this.playing = true
    this.previousTime = null
    this.scheduledTick = this.tick
    this.seekTick = null
    this.output.activate()
    this.timer = setInterval(this.onTimer, TIMER_INTERVAL)
    this.notifyChanged()
  }

  stop = (): void => {
    if (!this.playing) return
    const timestamp = performance.now()
    for (let channel = 0; channel < CHANNEL_COUNT; channel++) {
      this.output.sendEvent(controllerEvent(channel, ALL_SOUNDS_OFF, 0), 0, timestamp)
    }
    this.finalizeStop()
  }

  private millisecondsToTick(milliseconds: number, bpm: number): number {
    return ((milliseconds / 1000) * bpm / 60) * this.timebase
  }

  private timestamped(
    events: readonly MidiEvent[],
    baseTick: number,
    timestamp: number,
  ): TimedEvent[] {
    return events.map((event) => ({
      event,
      timestamp: timestamp + Math.max(
        0,
        tickToMilliseconds(event.tick - baseTick, this.tempo, this.timebase),
      ),
    }))
  }

  private withTick(event: MidiSendableEvent, tick: number): MidiEvent {
    return { ...event, tick, trackId: null } as MidiEvent
  }

  private dispatch(events: readonly TimedEvent[], timestamp: number): void {
    for (const { event, timestamp: eventTime } of events) {
      if (event.type === 'meta' && event.subtype === 'setTempo') {
        this.tempo = 60000000 / event.microsecondsPerBeat
        continue
      }
      if (
        event.type !== 'channel' &&
        event.type !== 'sysEx' &&
        event.type !== 'dividedSysEx'
      ) {
        continue
      }
      this.output.sendEvent(
        event as MidiSendableEvent,
        (eventTime - timestamp) / 1000,
        timestamp,
      )
    }
  }

  private onTimer = (): void => {
    if (!this.playing) return
    const timestamp = performance.now()
    if (this.previousTime === null) this.previousTime = timestamp
    const delta = timestamp - this.previousTime
    const deltaTick = Math.max(0, this.millisecondsToTick(delta, this.tempo))
    const nowTick = this.tick + deltaTick
    const lookAheadTick = this.millisecondsToTick(LOOK_AHEAD_TIME, this.tempo)
    const startTick = this.scheduledTick
    const endTick = nowTick + lookAheadTick
    this.previousTime = timestamp

    const loop = this.loopSetting?.enabled ? this.loopSetting : null
    let jump: { from: number; to: number } | null = null
    if (this.seekTick !== null) {
      jump = { from: endTick, to: this.seekTick }
      this.seekTick = null
    }
    if (loop !== null && startTick < loop.end && endTick >= loop.end) {
      jump = { from: loop.end, to: loop.begin }
    }

    const events: TimedEvent[] = []
    let shouldStop = false

    if (jump !== null) {
      const offset = endTick - jump.from
      const endAfterJump = jump.to + offset
      const currentTick = jump.to - (jump.from - nowTick)
      this.tick = currentTick
      this.scheduledTick = endAfterJump
      events.push(...this.timestamped(this.source.getEvents(startTick, jump.from), nowTick, timestamp))
      for (let channel = 0; channel < CHANNEL_COUNT; channel++) {
        events.push({
          event: this.withTick(controllerEvent(channel, ALL_NOTES_OFF, 0), jump.to),
          timestamp: timestamp + Math.max(
            0,
            tickToMilliseconds(jump.to - currentTick, this.tempo, this.timebase),
          ),
        })
      }
      for (const event of this.source.getCurrentStateEvents(jump.to)) {
        events.push({
          event: { ...event, tick: jump.to, trackId: null } as MidiEvent,
          timestamp: timestamp + Math.max(
            0,
            tickToMilliseconds(jump.to - currentTick, this.tempo, this.timebase),
          ),
        })
      }
      events.push(
        ...this.timestamped(this.source.getEvents(jump.to, endAfterJump), currentTick, timestamp),
      )
    } else {
      this.tick = nowTick
      this.scheduledTick = endTick
      events.push(...this.timestamped(this.source.getEvents(startTick, endTick), nowTick, timestamp))
      shouldStop = endTick >= this.endOfSong
    }

    this.dispatch(events, timestamp)
    if (shouldStop) this.finalizeStop()
  }

  private finalizeStop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
    if (!this.playing) return
    this.playing = false
    this.previousTime = null
    this.seekTick = null
    this.notifyChanged()
  }

  private notifyChanged(): void {
    for (const listener of [...this.listeners]) listener()
  }
}
