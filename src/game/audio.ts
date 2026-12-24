import { ZZFX } from 'zzfx'
import { gameAudioUrl, type MusicState, type GameAudioAsset } from './api'
import { MidiMusicPlayback } from './midiMusic'

ZZFX.volume = 1

export interface AudioVolumes {
  musicVolume: number
  soundVolume: number
}

interface MusicMemory {
  id: string
  position: number
  startedAt?: number
}

type AudioGlobal = typeof globalThis & {
  /** Partagé entre les instances HMR du module pour ne jamais laisser
   *  plusieurs managers jouer la même musique en parallèle. */
  __codefunAudioManagers?: Set<AudioManager>
}

const audioGlobal = globalThis as AudioGlobal
const activeAudioManagers = audioGlobal.__codefunAudioManagers ??= new Set<AudioManager>()
/** Managers créés par cette instance du module (pour un dispose HMR ciblé). */
const moduleAudioManagers = new Set<AudioManager>()

const DEFAULT_VOLUMES: AudioVolumes = {
  musicVolume: 0.7,
  soundVolume: 1,
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

export interface AudioPlayOptions {
  /** Maintient le sustain jusqu'à stop(id), puis joue le release. */
  sustain?: boolean
  /** Force le bouclage complet du son. */
  loop?: boolean
  /** Durée du fondu d'entrée en secondes. */
  fadeIn?: number
}

export interface AudioStopOptions {
  /** Durée du fondu de sortie en secondes. */
  fadeOut?: number
}

interface VolumeTween {
  from: number
  to: number
  elapsed: number
  duration: number
  apply: (value: number) => void
  done?: () => void
}

const HOLD_SUSTAIN_SECONDS = 20

function concatSamples(parts: Float32Array[]): Float32Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const samples = new Float32Array(total)
  let offset = 0
  for (const part of parts) {
    samples.set(part, offset)
    offset += part.length
  }
  return samples
}

function paramsWithHeldSustain(params: number[]): number[] {
  const next = [...params]
  next[4] = HOLD_SUSTAIN_SECONDS
  return next
}

function paramsForReleaseOnly(params: number[]): number[] | null {
  if ((params[5] ?? 0) <= 0) return null
  const next = [...params]
  next[3] = 0
  next[4] = 0
  next[16] = 0
  next[18] = 0
  return next
}

function buildZzfxSustainedSamples(asset: GameAudioAsset): {
  hold: Float32Array
  release: Float32Array | null
} | null {
  if (asset.source.type === 'zzfx') {
    const params = asset.source.params
    return {
      hold: ZZFX.buildSamples(...paramsWithHeldSustain(params)),
      release: (() => {
        const release = paramsForReleaseOnly(params)
        return release ? ZZFX.buildSamples(...release) : null
      })(),
    }
  }
  if (asset.source.type === 'zzfx-sequence') {
    const parts = asset.source.parts
    if (!parts.length) return null
    const last = parts[parts.length - 1]!
    const hold = concatSamples(
      parts.map((params, index) =>
        ZZFX.buildSamples(
          ...(index === parts.length - 1 ? paramsWithHeldSustain(params) : params),
        ),
      ),
    )
    const releaseParams = paramsForReleaseOnly(last)
    return {
      hold,
      release: releaseParams ? ZZFX.buildSamples(...releaseParams) : null,
    }
  }
  return null
}

function buildZzfxSamples(asset: GameAudioAsset): Float32Array | null {
  if (asset.source.type === 'zzfx') {
    return ZZFX.buildSamples(...asset.source.params)
  }
  if (asset.source.type === 'zzfx-sequence') {
    const parts = asset.source.parts.map((params) => ZZFX.buildSamples(...params))
    const total = parts.reduce((sum, part) => sum + part.length, 0)
    const samples = new Float32Array(total)
    let offset = 0
    for (const part of parts) {
      samples.set(part, offset)
      offset += part.length
    }
    return samples
  }
  return null
}

/**
 * Joueur audio d'un jeu : une piste de musique et des sons superposables.
 * Le gain réel est toujours `asset.volume * volume utilisateur * override`.
 *
 * La musique est mémorisée par carte : quitter une carte sauvegarde sa position,
 * y revenir reprend la piste là où elle s'était arrêtée.
 */
export class AudioManager {
  private readonly assets = new Map<string, GameAudioAsset>()
  private readonly sounds = new Set<HTMLAudioElement>()
  private readonly generated = new Map<string, Set<AudioBufferSourceNode>>()
  private readonly generatedSamples = new Map<string, Float32Array>()
  private readonly sustained = new Map<string, {
    source: AudioBufferSourceNode
    asset: GameAudioAsset
    gain: number
    rate: number
    release: Float32Array | null
  }>()
  private readonly musicMemories = new Map<string, MusicMemory>()
  /** Reused for every music track to avoid creating a new media player each time. */
  private music: HTMLAudioElement | null = null
  private midiMusic: MidiMusicPlayback | null = null
  private musicId = ''
  private musicSeekCleanup: (() => void) | undefined
  private activeMapId = ''
  private desiredMusic: { id: string; startAt: number; startedAt: number } | null = null
  private restoredMusic: MusicState | null = null
  private musicStartedAt = 0
  private destroyed = false
  private volumes: AudioVolumes
  private musicOverride: number | undefined
  private readonly tweens = new Map<object, VolumeTween>()
  private readonly soundOverrides = new Map<HTMLAudioElement, number | undefined>()

  constructor(
    private readonly gameId: string,
    assets: GameAudioAsset[],
    volumes: Partial<AudioVolumes> = {},
  ) {
    // Un seul jeu tourne à la fois : un HMR peut recréer le manager sans avoir
    // détruit l'ancien. On coupe donc tout manager encore vivant.
    for (const manager of [...activeAudioManagers]) manager.destroy()
    for (const asset of assets) this.assets.set(asset.id, asset)
    activeAudioManagers.add(this)
    moduleAudioManagers.add(this)
    this.volumes = {
      musicVolume: clampVolume(volumes.musicVolume ?? DEFAULT_VOLUMES.musicVolume),
      soundVolume: clampVolume(volumes.soundVolume ?? DEFAULT_VOLUMES.soundVolume),
    }
  }

  /** Remplace le catalogue audio lors d'un changement de carte. */
  setAssets(assets: GameAudioAsset[]): void {
    this.assets.clear()
    for (const asset of assets) this.assets.set(asset.id, asset)
    // Les sons générés ont pu être modifiés dans l'éditeur : on invalide le cache.
    this.generatedSamples.clear()
  }

  /** Met à jour les volumes utilisateur et applique immédiatement celui de la musique. */
  setVolumes(volumes: Partial<AudioVolumes>): void {
    this.volumes = {
      musicVolume: clampVolume(volumes.musicVolume ?? this.volumes.musicVolume),
      soundVolume: clampVolume(volumes.soundVolume ?? this.volumes.soundVolume),
    }
    if (this.music && this.musicId) {
      this.clearTween(this.music)
      this.music.volume = this.gain('music', this.musicId, this.musicOverride)
    }
    if (this.midiMusic?.id) {
      this.midiMusic.setGain(this.gain('music', this.midiMusic.id, this.musicOverride), 0)
    }
  }

  getVolumes(): AudioVolumes {
    return { ...this.volumes }
  }

  /** Advances scripted volume fades. Called by the game loop. */
  update(dt: number): void {
    if (this.destroyed) return
    for (const [key, tween] of [...this.tweens]) {
      tween.elapsed += dt
      const t = Math.min(1, tween.elapsed / tween.duration)
      const eased = t * t * (3 - 2 * t)
      tween.apply(tween.from + (tween.to - tween.from) * eased)
      if (t >= 1) {
        this.tweens.delete(key)
        tween.done?.()
      }
    }
  }

  /** Changes the live volume override of the matching audio instance(s), 0..1. */
  setAssetVolume(id: string, volume: number, duration = 0): boolean {
    if (this.destroyed) return false
    const asset = this.assets.get(id)
    if (!asset) return false
    const override = clampVolume(volume)
    if (asset.kind === 'music') {
      if (this.midiMusic?.id === id) {
        this.musicOverride = override
        this.midiMusic.setGain(this.gain('music', id, override), duration)
        return true
      }
      if (this.musicId !== id || !this.music) return false
      this.musicOverride = override
      this.tweenAudio(this.music, this.gain('music', id, override), duration)
      return true
    }
    let found = false
    for (const sound of this.sounds) {
      if (sound.dataset.assetId !== id) continue
      found = true
      this.soundOverrides.set(sound, override)
      this.tweenAudio(sound, this.gain(asset.kind, id, override), duration)
    }
    for (const [assetId, sources] of this.generated) {
      if (assetId !== id) continue
      for (const source of sources) {
        found = true
        this.tweenGeneratedGain(source, undefined, this.gain(asset.kind, id, override), duration)
      }
    }
    if (this.sustained.has(id)) {
      const held = this.sustained.get(id)!
      const target = this.gain(asset.kind, id, override)
      this.tweenSourceGain(held.source, target, duration)
      held.gain = target
      found = true
    }
    return found
  }

  private startTween(
    key: object,
    from: number,
    to: number,
    duration: number,
    apply: (value: number) => void,
    done?: () => void,
  ): void {
    if (duration <= 0) {
      this.tweens.delete(key)
      apply(to)
      done?.()
      return
    }
    this.tweens.set(key, {
      from,
      to,
      elapsed: 0,
      duration,
      apply,
      ...(done ? { done } : {}),
    })
  }

  private clearTween(key: object): void {
    this.tweens.delete(key)
  }

  private tweenAudio(audio: HTMLAudioElement, target: number, duration: number, done?: () => void): void {
    this.startTween(audio, audio.volume, target, duration, (value) => {
      audio.volume = value
    }, done)
  }

  private tweenSourceGain(
    source: AudioBufferSourceNode,
    target: number,
    duration: number,
    done?: () => void,
  ): void {
    const gainNode = (source as AudioBufferSourceNode & { gainNode?: GainNode }).gainNode
    if (!gainNode) {
      done?.()
      return
    }
    const from = gainNode.gain.value
    this.startTween(source, from, target, duration, (value) => {
      gainNode.gain.value = value
    }, done)
  }

  private tweenGeneratedGain(
    source: AudioBufferSourceNode,
    from: number | undefined,
    target: number,
    duration: number,
    done?: () => void,
  ): void {
    const gainNode = (source as AudioBufferSourceNode & { gainNode?: GainNode }).gainNode
    if (!gainNode) {
      done?.()
      return
    }
    const start = from ?? gainNode.gain.value
    if (duration <= 0) {
      this.clearTween(source)
      gainNode.gain.value = target
      done?.()
      return
    }
    this.startTween(source, start, target, duration, (value) => {
      gainNode.gain.value = value
    }, done)
  }

  /**
   * Entre dans une carte et applique sa musique. Une carte déjà visitée reprend
   * la piste à la position mémorisée ; une même piste qui joue déjà continue
   * sans coupure. Résout à false quand le navigateur a refusé la lecture.
   */
  enterMap(mapId: string, musicId?: string): Promise<boolean> {
    if (this.destroyed) return Promise.resolve(true)
    this.musicOverride = undefined
    if (this.activeMapId && this.activeMapId !== mapId) this.rememberCurrentMusic()
    this.activeMapId = mapId

    const id = typeof musicId === 'string' ? musicId.trim() : ''
    if (!id) {
      this.desiredMusic = null
      this.stopMusic(false)
      return Promise.resolve(true)
    }
    if ((this.music && this.musicId === id) || (this.midiMusic?.id === id && this.midiMusic.isPlaying)) {
      return Promise.resolve(true)
    }

    const memory = this.musicMemories.get(mapId)
    const restored =
      this.restoredMusic?.mapId === mapId && this.restoredMusic.assetId === id
        ? this.restoredMusic
        : null
    if (restored) this.restoredMusic = null
    const startAt = restored?.startedAt && restored.startedAt > 0
      ? (Date.now() - restored.startedAt) / 1000
      : memory?.id === id
        ? memory.position
        : 0
    this.desiredMusic = {
      id,
      startAt,
      startedAt: Date.now() - startAt * 1000,
    }
    return this.startMusic(id, startAt)
  }

  /**
   * Débloque la musique après un geste utilisateur. Les navigateurs refusent
   * souvent l'autoplay au chargement ; le bouton de bienvenue appelle ceci.
   */
  unlock(): Promise<boolean> {
    if (this.destroyed) return Promise.resolve(true)
    const desired = this.desiredMusic
    if (!desired) return Promise.resolve(true)
    const expected = (Date.now() - desired.startedAt) / 1000
    const desiredAsset = this.assets.get(desired.id)
    if (desiredAsset?.source.type === 'midi') {
      if (this.midiMusic?.id === desired.id) return this.midiMusic.resume()
      const started = this.startMidiMusic(desired.id, desired.startAt)
      void this.midiMusic?.resume()
      return started
    }
    if (this.music && this.musicId === desired.id) {
      if (!this.music.paused) {
        // Une piste peut avoir démarré à 0 avant que le seek ne soit appliqué.
        this.syncMusicPosition(this.music, expected)
        return Promise.resolve(true)
      }
      // Le navigateur avait bloqué l'autoplay : on réutilise le même élément.
      this.seekMusic(this.music, desired.startAt)
      return this.playMusic(this.music, desired.id)
    }
    // Aucune musique n'a réellement pu démarrer avant le geste utilisateur :
    // on repart de la position mémorisée au chargement, pas du temps écoulé
    // derrière l'écran de démarrage.
    return this.startMusic(desired.id, desired.startAt)
  }

  /** État sérialisable de la musique courante, pour un refresh. */
  getMusicState(): MusicState | null {
    if (!this.activeMapId) return null
    if (this.midiMusic?.id && this.musicId === this.midiMusic.id) {
      return {
        mapId: this.activeMapId,
        assetId: this.musicId,
        startedAt: this.musicStartedAt,
      }
    }
    if (this.music && this.musicId) {
      return {
        mapId: this.activeMapId,
        assetId: this.musicId,
        startedAt: this.musicStartedAt,
      }
    }
    if (this.desiredMusic) {
      return {
        mapId: this.activeMapId,
        assetId: this.desiredMusic.id,
        startedAt: this.desiredMusic.startedAt,
      }
    }
    return null
  }

  /** Réinjecte la position mémorisée avant d'entrer dans la carte. */
  restoreMusicState(state: MusicState | undefined): void {
    if (!state || !state.mapId || !state.assetId) return
    if (!Number.isFinite(state.startedAt) || state.startedAt <= 0) return
    this.restoredMusic = state
    this.musicMemories.set(state.mapId, {
      id: state.assetId,
      position: Math.max(0, (Date.now() - state.startedAt) / 1000),
      startedAt: state.startedAt,
    })
  }

  /** Joue une variante aléatoire de la famille de pas (`dirt`, `stone`, etc.). */
  playStep(family: string, weight = 1): void {
    const prefix = `step${family}_`
    const candidates = [...this.assets.values()].filter(
      (asset) => asset.kind === 'sound' && asset.id.startsWith(prefix),
    )
    if (!candidates.length) return
    const asset = candidates[Math.floor(Math.random() * candidates.length)]!
    this.play(asset.id, weight)
  }

  has(id: string): boolean {
    return this.assets.has(id)
  }

  play(
    id: string,
    volumeOverride?: number,
    playbackRate = 1,
    options: AudioPlayOptions = {},
  ): void {
    if (this.destroyed) return
    const asset = this.assets.get(id)
    if (!asset) {
      console.warn(`[audio] asset inconnu : ${id}`)
      return
    }
    if (asset.kind === 'music') {
      if (asset.source.type !== 'file') {
        console.warn(`[audio] musique générée non prise en charge : ${id}`)
        return
      }
      if (this.music && this.musicId === id) {
        // Relancer la piste ne doit pas recréer un lecteur média.
        this.clearMusicSeek()
        this.music.pause()
        try {
          this.music.currentTime = 0
        } catch {
          // Les métadonnées ne sont pas encore prêtes.
        }
        this.musicOverride = volumeOverride
        const target = this.gain('music', id, volumeOverride)
        const fadeIn = Math.max(0, options.fadeIn ?? 0)
        if (fadeIn > 0) {
          this.music.volume = 0
          this.startTween(this.music, 0, target, fadeIn, (value) => {
            if (this.music) this.music.volume = value
          })
        } else {
          this.clearTween(this.music)
          this.music.volume = target
        }
        this.musicStartedAt = Date.now()
        this.desiredMusic = { id, startAt: 0, startedAt: this.musicStartedAt }
        void this.playMusic(this.music, id)
        return
      }
      this.musicOverride = volumeOverride
      this.desiredMusic = { id, startAt: 0, startedAt: Date.now() }
      this.startMusic(id, 0, volumeOverride, options.fadeIn ?? 0)
      return
    }

    const gain = this.gain(asset.kind, id, volumeOverride)
    const fadeIn = Math.max(0, options.fadeIn ?? 0)
    if (asset.source.type === 'file') {
      const audio = new Audio(gameAudioUrl(this.gameId, asset))
      audio.dataset.assetId = id
      audio.loop = options.loop ?? asset.loop
      audio.volume = fadeIn > 0 ? 0 : gain
      audio.playbackRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1
      this.soundOverrides.set(audio, volumeOverride)
      if (fadeIn > 0) {
        this.startTween(audio, 0, gain, fadeIn, (value) => {
          audio.volume = value
        })
      }
      this.sounds.add(audio)
      const release = (): void => this.releaseSound(audio)
      audio.onended = release
      audio.onerror = release
      void audio.play().catch((error: unknown) => {
        console.warn(`[audio] lecture impossible : ${id}`, error)
        release()
      })
      return
    }

    const rate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1
    if (options.sustain) {
      this.startSustained(asset, gain, rate, fadeIn)
      return
    }
    let samples = this.generatedSamples.get(id)
    if (!samples) {
      samples = buildZzfxSamples(asset) ?? new Float32Array()
      this.generatedSamples.set(id, samples)
    }
    void ZZFX.audioContext.resume()
    const source = ZZFX.playSamples(
      [samples],
      fadeIn > 0 ? 0 : gain,
      rate,
      0,
      options.loop ?? asset.loop,
    )
    if (fadeIn > 0) this.tweenGeneratedGain(source, 0, gain, fadeIn)
    this.trackGenerated(id, source)
  }

  private trackGenerated(id: string, source: AudioBufferSourceNode): void {
    let set = this.generated.get(id)
    if (!set) {
      set = new Set()
      this.generated.set(id, set)
    }
    set.add(source)
    source.addEventListener('ended', () => {
      this.clearTween(source)
      set!.delete(source)
      if (!set!.size) this.generated.delete(id)
    }, { once: true })
  }

  private startSustained(
    asset: GameAudioAsset,
    gain: number,
    rate: number,
    fadeIn = 0,
  ): void {
    const built = buildZzfxSustainedSamples(asset)
    if (!built) return
    this.hardStopSustained(asset.id)
    void ZZFX.audioContext.resume()
    const source = ZZFX.playSamples([built.hold], fadeIn > 0 ? 0 : gain, rate, 0, false)
    if (fadeIn > 0) this.tweenGeneratedGain(source, 0, gain, fadeIn)
    this.sustained.set(asset.id, {
      source,
      asset,
      gain,
      rate,
      release: built.release,
    })
    source.addEventListener('ended', () => {
      const current = this.sustained.get(asset.id)
      if (current?.source === source) this.sustained.delete(asset.id)
    }, { once: true })
  }

  private hardStopSustained(id: string): void {
    const held = this.sustained.get(id)
    if (!held) return
    this.sustained.delete(id)
    this.clearTween(held.source)
    try {
      held.source.stop()
    } catch {
      // Source déjà terminée.
    }
  }

  /** Relâche un sustain : coupe la tenue puis joue uniquement le release. */
  private releaseSustained(id: string): boolean {
    const held = this.sustained.get(id)
    if (!held) return false
    this.sustained.delete(id)
    this.clearTween(held.source)
    try {
      held.source.stop()
    } catch {
      // Source déjà terminée.
    }
    if (held.release?.length) {
      const source = ZZFX.playSamples([held.release], held.gain, held.rate, 0, false)
      this.trackGenerated(id, source)
    }
    return true
  }

  stop(id?: string, options: AudioStopOptions = {}): void {
    const fadeOut = Math.max(0, options.fadeOut ?? 0)
    if (!id || id === this.musicId) {
      if (id && fadeOut > 0 && this.midiMusic?.id === id) {
        this.midiMusic.stop(fadeOut)
        this.musicId = ''
      } else if (id && fadeOut > 0 && this.music && this.musicId === id) {
        const audio = this.music
        const targetId = id
        this.tweenAudio(audio, 0, fadeOut, () => {
          if (this.music === audio && this.musicId === targetId) this.stopMusic()
        })
      } else {
        this.stopMusic()
      }
    }
    for (const sound of [...this.sounds]) {
      if (id && sound.dataset.assetId !== id) continue
      if (fadeOut > 0) {
        this.tweenAudio(sound, 0, fadeOut, () => this.releaseSound(sound))
      } else {
        this.releaseSound(sound)
      }
    }
    for (const [assetId, sources] of [...this.generated]) {
      if (id && assetId !== id) continue
      for (const source of [...sources]) {
        if (fadeOut > 0) {
          this.tweenGeneratedGain(source, undefined, 0, fadeOut, () => {
            this.stopGeneratedSource(assetId, source)
          })
        } else {
          this.stopGeneratedSource(assetId, source)
        }
      }
    }
    const sustainedIds = id
      ? this.sustained.has(id) ? [id] : []
      : [...this.sustained.keys()]
    for (const assetId of sustainedIds) this.releaseSustained(assetId)
  }

  private stopGeneratedSource(assetId: string, source: AudioBufferSourceNode): void {
    this.clearTween(source)
    try {
      source.stop()
    } catch {
      // Source déjà terminée.
    }
    const set = this.generated.get(assetId)
    set?.delete(source)
    if (set && !set.size) this.generated.delete(assetId)
  }

  /** Coupe tous les sons et la musique. */
  stopAll(): void {
    this.stop()
  }

  destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    activeAudioManagers.delete(this)
    moduleAudioManagers.delete(this)
    this.desiredMusic = null
    this.restoredMusic = null
    this.activeMapId = ''
    this.stopAll()
    this.clearMusicSeek()
    this.midiMusic?.destroy()
    this.midiMusic = null
    if (this.music) {
      this.music.pause()
      this.music.removeAttribute('src')
      this.music.load()
      this.music = null
    }
    this.musicId = ''
    this.musicMemories.clear()
    this.tweens.clear()
    this.soundOverrides.clear()
  }

  private startMusic(
    id: string,
    startAt = 0,
    volumeOverride = this.musicOverride,
    fadeIn = 0,
  ): Promise<boolean> {
    if (this.destroyed) return Promise.resolve(true)
    const asset = this.assets.get(id)
    if (
      !asset ||
      asset.kind !== 'music' ||
      (asset.source.type !== 'file' && asset.source.type !== 'midi')
    ) {
      console.warn(`[audio] musique inconnue : ${id}`)
      return Promise.resolve(true)
    }
    if (asset.source.type === 'midi') {
      return this.startMidiMusic(id, startAt, volumeOverride, fadeIn)
    }
    this.midiMusic?.stop()
    const audio = this.music ?? new Audio()
    this.music = audio
    this.clearMusicSeek()
    audio.pause()
    const sourceChanged = audio.dataset.assetId !== id
    if (sourceChanged) {
      audio.dataset.assetId = id
      audio.src = gameAudioUrl(this.gameId, asset)
      audio.load?.()
    }
    audio.loop = asset.loop
    audio.preload = 'auto'
    const target = this.gain('music', id, volumeOverride)
    if (fadeIn > 0) {
      audio.volume = 0
      this.startTween(audio, 0, target, fadeIn, (value) => {
        audio.volume = value
      })
    } else {
      this.clearTween(audio)
      audio.volume = target
    }
    this.musicId = id
    this.musicStartedAt = Date.now() - startAt * 1000
    if (startAt > 0) {
      this.seekMusic(audio, startAt)
    } else if (!sourceChanged) {
      try {
        audio.currentTime = 0
      } catch {
        // Les métadonnées ne sont pas encore prêtes.
      }
    }
    return this.playMusic(audio, id)
  }

  private startMidiMusic(
    id: string,
    startAt = 0,
    volumeOverride = this.musicOverride,
    fadeIn = 0,
  ): Promise<boolean> {
    const asset = this.assets.get(id)
    if (!asset || asset.kind !== 'music' || asset.source.type !== 'midi') {
      console.warn(`[audio] musique inconnue : ${id}`)
      return Promise.resolve(false)
    }
    this.clearMusicSeek()
    if (this.music) {
      this.clearTween(this.music)
      this.music.pause()
      this.music.removeAttribute('src')
      this.music.load?.()
      this.music = null
    }
    const midi = (this.midiMusic ??= new MidiMusicPlayback())
    this.musicId = id
    this.musicStartedAt = Date.now() - startAt * 1000
    return midi.start(asset, {
      gain: this.gain('music', id, volumeOverride),
      loop: asset.loop,
      fadeIn,
      startAt,
      url: gameAudioUrl(this.gameId, asset),
    })
  }

  /** Starts the track and reports whether the browser accepted playback. */
  private playMusic(audio: HTMLAudioElement, id: string): Promise<boolean> {
    return audio.play().then(
      () => true,
      (error: unknown) => {
        console.warn(`[audio] lecture impossible : ${id}`, error)
        if (this.music === audio && this.musicId === id) this.stopMusic(false)
        return false
      },
    )
  }

  /** Updates the elapsed time without seeking while the track is playing. */
  private syncMusicPosition(audio: HTMLAudioElement, expected: number): void {
    try {
      const duration = Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : 0
      const position = duration > 0 ? expected % duration : expected
      if (Math.abs(audio.currentTime - position) > 1) {
        audio.currentTime = position
        this.musicStartedAt = Date.now() - position * 1000
      }
    } catch {
      // Le prochain événement de chargement fera le seek.
    }
  }

  /** Seeks a reused music element, including before metadata is ready. */
  private seekMusic(audio: HTMLAudioElement, startAt: number): void {
    const apply = (): void => {
      try {
        const duration = Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration
          : 0
        const position = duration > 0 ? startAt % duration : startAt
        audio.currentTime = position
        this.musicStartedAt = Date.now() - position * 1000
      } catch {
        // Le navigateur n'a pas encore assez de données.
      }
    }
    apply()
    const events = ['loadedmetadata', 'canplay', 'playing'] as const
    const cleanup = (): void => {
      for (const event of events) audio.removeEventListener(event, onReady)
      if (this.musicSeekCleanup === cleanup) this.musicSeekCleanup = undefined
    }
    const onReady = (): void => {
      apply()
      cleanup()
    }
    for (const event of events) audio.addEventListener(event, onReady, { once: true })
    this.musicSeekCleanup = cleanup
  }

  private clearMusicSeek(): void {
    this.musicSeekCleanup?.()
    this.musicSeekCleanup = undefined
  }

  private rememberCurrentMusic(): void {
    if (!this.activeMapId || !this.musicId) return
    if (this.midiMusic?.id === this.musicId) {
      this.musicMemories.set(this.activeMapId, {
        id: this.musicId,
        position: this.midiMusic.positionSeconds,
        startedAt: this.musicStartedAt,
      })
      return
    }
    if (!this.music) return
    this.musicMemories.set(this.activeMapId, {
      id: this.musicId,
      position: this.music.currentTime,
      startedAt: this.musicStartedAt,
    })
  }

  /** Stops playback but keeps the element for the next track. */
  private stopMusic(reset = true): void {
    this.clearMusicSeek()
    this.musicOverride = undefined
    this.midiMusic?.stop()
    if (this.music) {
      this.clearTween(this.music)
      this.music.pause()
      if (reset) {
        try {
          this.music.currentTime = 0
        } catch {
          // Les métadonnées ne sont pas encore prêtes.
        }
      }
    }
    this.musicId = ''
  }

  /** Releases a one-shot sound element instead of leaving its media player alive. */
  private releaseSound(audio: HTMLAudioElement): void {
    if (!this.sounds.delete(audio)) return
    this.clearTween(audio)
    this.soundOverrides.delete(audio)
    audio.onended = null
    audio.onerror = null
    audio.pause()
    audio.removeAttribute?.('src')
    audio.load?.()
  }

  private gain(kind: GameAudioAsset['kind'], id: string, override?: number): number {
    const asset = this.assets.get(id)
    const base = asset?.volume ?? 0
    const user = kind === 'music' ? this.volumes.musicVolume : this.volumes.soundVolume
    const extra = override === undefined ? 1 : clampVolume(override)
    return clampVolume(base * user * extra)
  }
}


/** Coupe tous les managers audio encore vivants, notamment après un HMR. */
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    for (const manager of [...moduleAudioManagers]) manager.destroy()
    moduleAudioManagers.clear()
  })
}
