import { Player } from '@signal-app/player'
import type {
  IEventSource,
  PlayerEvent,
  SendableEvent,
  SynthOutput,
} from '@signal-app/player'
import type { MIDIController } from 'spessasynth_core'
import { WorkletSynthesizer } from 'spessasynth_lib'
import processorUrl from 'spessasynth_lib/dist/spessasynth_processor.min.js?url'
import type { GameAudioAsset } from './api'
import { parseMidiSequence, type MidiEvent, type MidiSequence } from '../../shared/midi.ts'

/** SoundFont used by signal's web player, loaded from the same pinned CDN copy. */
const SOUNDFONT_URL =
  'https://cdn.jsdelivr.net/gh/ryohey/signal@4569a31/public/A320U.sf2'

interface PendingStart {
  sequence: MidiSequence
  gain: number
  loop: boolean
  fadeIn: number
  startAt: number
}

const DEFAULT_US_PER_BEAT = 500000

function tempoEvents(sequence: MidiSequence): SetTempoEvent[] {
  const events: SetTempoEvent[] = []
  for (const event of sequence.events) {
    if (event.type === 'meta' && event.subtype === 'setTempo') {
      events.push(event)
    }
  }
  return events
}

type SetTempoEvent = Extract<MidiEvent, { type: 'meta'; subtype: 'setTempo' }>

/** Converts a playback position in seconds to a song tick. */
export function tickAtSeconds(sequence: MidiSequence, seconds: number): number {
  if (seconds <= 0) return 0
  let tick = 0
  let elapsed = 0
  let usPerBeat = DEFAULT_US_PER_BEAT
  for (const tempo of tempoEvents(sequence)) {
    if (elapsed >= seconds) break
    if (tempo.tick > tick) {
      const chunk = ((tempo.tick - tick) * usPerBeat) / 1e6 / sequence.timebase
      if (elapsed + chunk >= seconds) {
        return tick + ((seconds - elapsed) * 1e6 * sequence.timebase) / usPerBeat
      }
      elapsed += chunk
      tick = tempo.tick
    }
    usPerBeat = tempo.microsecondsPerBeat
  }
  const remaining = ((seconds - elapsed) * 1e6 * sequence.timebase) / usPerBeat
  return Math.min(sequence.endOfSong, tick + Math.max(0, remaining))
}

/** Converts a song tick to a position in seconds. */
export function secondsAtTick(sequence: MidiSequence, targetTick: number): number {
  let tick = 0
  let elapsed = 0
  let usPerBeat = DEFAULT_US_PER_BEAT
  for (const tempo of tempoEvents(sequence)) {
    if (tempo.tick >= targetTick) break
    elapsed += ((tempo.tick - tick) * usPerBeat) / 1e6 / sequence.timebase
    tick = tempo.tick
    usPerBeat = tempo.microsecondsPerBeat
  }
  return elapsed + ((targetTick - tick) * usPerBeat) / 1e6 / sequence.timebase
}

function tempoAtTick(sequence: MidiSequence, targetTick: number): number {
  let usPerBeat = DEFAULT_US_PER_BEAT
  for (const tempo of tempoEvents(sequence)) {
    if (tempo.tick > targetTick) break
    usPerBeat = tempo.microsecondsPerBeat
  }
  return 60000000 / usPerBeat
}

function withoutTick(event: PlayerEvent): Omit<PlayerEvent, 'tick'> {
  const { tick, ...rest } = event
  void tick
  return rest as Omit<PlayerEvent, 'tick'>
}

/** Event source consumed by signal's Player, backed by our parsed sequence. */
class MidiEventSource implements IEventSource {
  sequence: MidiSequence | null = null
  private cachedSequence: MidiSequence | null = null
  private cachedTempo: SetTempoEvent[] = []

  get timebase(): number {
    return this.sequence?.timebase ?? 480
  }

  get endOfSong(): number {
    return this.sequence?.endOfSong ?? 0
  }

  getEvents(startTick: number, endTick: number): PlayerEvent[] {
    const sequence = this.sequence
    if (!sequence) return []
    return sequence.events.filter((event) => event.tick >= startTick && event.tick < endTick)
  }

  getCurrentStateEvents(tick: number): Omit<PlayerEvent, 'tick'>[] {
    const sequence = this.sequence
    if (!sequence) return []
    const latest = new Map<string, PlayerEvent>()
    const tempo = this.tempoAt(tick)
    if (tempo) latest.set('tempo', tempo)
    for (const event of sequence.events) {
      if (event.tick > tick) break
      if (event.type === 'channel') {
        if (event.subtype === 'noteOn' || event.subtype === 'noteOff') continue
        const key =
          event.subtype === 'controller'
            ? `controller:${event.channel}:${event.controllerType}`
            : `${event.subtype}:${event.channel}`
        latest.set(key, event)
      }
    }
    return [...latest.values()].map(withoutTick)
  }

  private tempoAt(tick: number): SetTempoEvent | null {
    const sequence = this.sequence
    if (!sequence) return null
    if (sequence !== this.cachedSequence) {
      this.cachedSequence = sequence
      this.cachedTempo = tempoEvents(sequence)
    }
    let found: SetTempoEvent | null = null
    for (const tempo of this.cachedTempo) {
      if (tempo.tick > tick) break
      found = tempo
    }
    return found
  }
}

/** Realtime SoundFont output with its own master gain for game and user volumes. */
class MidiSynth implements SynthOutput {
  private readonly context = new AudioContext()
  private synth: WorkletSynthesizer | null = null
  private gainNode: GainNode | null = null
  private setup: Promise<void> | null = null
  private syxBuffer: number[] = []

  get state(): AudioContextState {
    return this.context.state
  }

  ensure(): Promise<void> {
    if (this.synth) return Promise.resolve()
    this.setup ??= this.setupSynth().catch((error: unknown) => {
      this.setup = null
      throw error
    })
    return this.setup
  }

  private async setupSynth(): Promise<void> {
    const response = await fetch(SOUNDFONT_URL)
    if (!response.ok) throw new Error(`soundfont request failed: ${response.status}`)
    const data = await response.arrayBuffer()
    await this.context.audioWorklet.addModule(processorUrl)
    const synth = new WorkletSynthesizer(this.context)
    const gain = this.context.createGain()
    gain.gain.value = 0
    synth.connect(gain)
    gain.connect(this.context.destination)
    await synth.soundBankManager.addSoundBank(data.slice(0), 'main')
    await synth.isReady
    this.synth = synth
    this.gainNode = gain
  }

  resume(): Promise<void> {
    return this.context.resume()
  }

  activate(): void {
    void this.context.resume()
  }

  setGain(value: number, duration = 0): void {
    const gain = this.gainNode
    if (!gain) return
    const now = this.context.currentTime
    gain.gain.cancelScheduledValues(now)
    gain.gain.setValueAtTime(gain.gain.value, now)
    if (duration > 0) {
      gain.gain.linearRampToValueAtTime(value, now + duration)
    } else {
      gain.gain.value = value
    }
  }

  sendEvent(
    event: SendableEvent,
    delayTime: number = 0,
    _timestampNow: number = performance.now(),
    _trackId?: number,
  ): void {
    const synth = this.synth
    if (!synth) return
    const eventTime = synth.currentTime + delayTime

    if (event.type === 'sysEx' || event.type === 'dividedSysEx') {
      if (event.type === 'sysEx') this.syxBuffer = []
      this.syxBuffer.push(...event.data)
      if (this.syxBuffer.length > 0 && this.syxBuffer[this.syxBuffer.length - 1] === 0xf7) {
        synth.systemExclusive(this.syxBuffer, 0, { time: eventTime })
        this.syxBuffer = []
      }
      return
    }
    if (event.type !== 'channel') return

    const ch = event.channel
    const opts = { time: eventTime }
    switch (event.subtype) {
      case 'noteOn':
        synth.noteOn(ch, event.noteNumber, event.velocity, opts)
        break
      case 'noteOff':
        synth.noteOff(ch, event.noteNumber, opts)
        break
      case 'channelAftertouch':
        synth.channelPressure(ch, event.amount, opts)
        break
      case 'controller':
        synth.controllerChange(ch, event.controllerType as MIDIController, event.value, opts)
        break
      case 'noteAftertouch':
        synth.polyPressure(ch, event.noteNumber, event.amount, opts)
        break
      case 'pitchBend':
        synth.pitchWheel(ch, event.value, opts)
        break
      case 'programChange':
        synth.programChange(ch, event.value, opts)
        break
    }
  }

  destroy(): void {
    this.setup = null
    const synth = this.synth
    this.synth = null
    this.gainNode = null
    try {
      synth?.destroy()
    } catch {
      // The worklet may already be gone after a failed setup.
    }
    void this.context.close().catch(() => undefined)
  }
}

export interface MidiStartOptions {
  gain: number
  loop: boolean
  fadeIn?: number
  startAt?: number
  /** URL of the `.mid` file to parse when playback starts. */
  url: string
}

/**
 * Plays one MIDI music asset at a time through signal's Player and a
 * SoundFont synthesizer. All MIDI assets share one AudioContext and synth.
 */
export class MidiMusicPlayback {
  private readonly source = new MidiEventSource()
  private synth: MidiSynth | null = null
  private player: Player | null = null
  private pending: PendingStart | null = null
  private currentId = ''
  private sequence: MidiSequence | null = null
  private generation = 0
  private stopTimer: ReturnType<typeof setTimeout> | undefined
  private destroyed = false

  get id(): string {
    return this.currentId
  }

  get isPlaying(): boolean {
    return this.player?.isPlaying ?? false
  }

  get positionSeconds(): number {
    if (!this.player || !this.sequence) return 0
    return secondsAtTick(this.sequence, this.player.position)
  }

  async start(
    asset: Pick<GameAudioAsset, 'id' | 'source'>,
    options: MidiStartOptions,
  ): Promise<boolean> {
    if (this.destroyed) return false
    if (asset.source.type !== 'midi') return false
    const generation = ++this.generation
    this.currentId = asset.id
    this.clearStopTimer()
    const synth = (this.synth ??= new MidiSynth())
    synth.setGain(0, 0)
    let sequence: MidiSequence
    try {
      const response = await fetch(options.url)
      if (!response.ok) throw new Error(`midi request failed: ${response.status}`)
      sequence = parseMidiSequence(await response.arrayBuffer())
    } catch (error) {
      if (generation === this.generation) this.currentId = ''
      console.warn(`[audio] midi unavailable: ${String(error)}`)
      return false
    }
    if (generation !== this.generation || this.destroyed) return false
    try {
      await synth.ensure()
    } catch (error) {
      if (generation === this.generation) this.currentId = ''
      console.warn(`[audio] midi soundfont unavailable: ${String(error)}`)
      return false
    }
    if (generation !== this.generation || this.destroyed) return false
    this.sequence = sequence
    this.source.sequence = sequence
    await this.stopPlayer()
    if (generation !== this.generation || this.destroyed) return false
    this.player ??= this.createPlayer(synth)
    this.pending = {
      sequence,
      gain: options.gain,
      loop: options.loop,
      fadeIn: options.fadeIn ?? 0,
      startAt: options.startAt ?? 0,
    }
    return this.attemptPlay()
  }

  async resume(): Promise<boolean> {
    const synth = this.synth
    if (!synth || this.destroyed) return false
    try {
      await synth.resume()
    } catch {
      return false
    }
    return this.attemptPlay()
  }

  setGain(value: number, duration = 0): void {
    this.synth?.setGain(value, duration)
  }

  stop(fadeOut = 0): void {
    this.generation++
    this.clearStopTimer()
    this.pending = null
    this.currentId = ''
    const player = this.player
    if (!player || !player.isPlaying) return
    if (fadeOut > 0 && this.synth) {
      this.synth.setGain(0, fadeOut)
      this.stopTimer = setTimeout(() => {
        this.stopTimer = undefined
        void this.stopPlayer()
      }, Math.max(0, Math.round(fadeOut * 1000)))
      return
    }
    void this.stopPlayer()
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.generation++
    this.clearStopTimer()
    this.pending = null
    this.currentId = ''
    const player = this.player
    this.player = null
    if (player) player.stop()
    this.synth?.destroy()
    this.synth = null
  }

  private createPlayer(synth: MidiSynth): Player {
    const player = new Player(synth, this.source)
    player.onIsPlayingChanged.subscribe(() => {
      if (this.player === player && !player.isPlaying) {
        this.pending = null
      }
    })
    return player
  }

  private attemptPlay(): boolean {
    const pending = this.pending
    const player = this.player
    const synth = this.synth
    if (!pending || !player || !synth) return false
    if (player.isPlaying) return true
    if (synth.state !== 'running') return false
    const sequence = pending.sequence
    const tick = Math.min(sequence.endOfSong, tickAtSeconds(sequence, pending.startAt))
    player.loop = pending.loop
      ? { begin: 0, end: sequence.endOfSong, enabled: true }
      : null
    player.currentTempo = tempoAtTick(sequence, tick)
    player.position = tick
    synth.setGain(pending.gain, pending.fadeIn)
    player.play()
    return true
  }

  private stopPlayer(): Promise<void> {
    const player = this.player
    if (!player || !player.isPlaying) return Promise.resolve()
    return new Promise((resolve) => {
      let done = false
      let unsubscribe: (() => void) | null = null
      let timer: ReturnType<typeof setTimeout> | null = null
      const finish = (): void => {
        if (done) return
        done = true
        unsubscribe?.()
        if (timer !== null) clearTimeout(timer)
        resolve()
      }
      unsubscribe = player.onIsPlayingChanged.subscribe(() => {
        if (!player.isPlaying) finish()
      })
      timer = setTimeout(finish, 500)
      player.stop()
    })
  }

  private clearStopTimer(): void {
    if (this.stopTimer !== undefined) {
      clearTimeout(this.stopTimer)
      this.stopTimer = undefined
    }
  }
}
