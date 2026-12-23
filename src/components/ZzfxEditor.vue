<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useDebouncedSave } from '@/composables/useDebouncedSave'
import { ZZFX } from 'zzfx'
import EditorToolbar from '@/components/EditorToolbar.vue'
import EditorSaveAsDialog from '@/components/EditorSaveAsDialog.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import CustomDataEditor from '@/components/CustomDataEditor.vue'
import type { CustomVarDefinition } from '@/game/customVars'
import {
  ZZFX_DEFAULT_PARAMS,
  ZZFX_PARAMS,
  ZZFX_RANDOM_PRESETS,
  normalizeZzfxParams,
  randomZzfxParams,
  type ZzfxParamDef,
  type ZzfxSavePayload,
} from '@/components/zzfxEditor'
import type { GameAudioKind } from '@/game/api'
import { useEditorDocumentGuard } from '@/editor/editorDocuments'
import { saveEditorDocument } from '@/components/editorSave'
import { SOUND_ENVELOPE_PX_PER_SECOND, SOUND_ENVELOPE_PX_PER_VOLUME, SOUND_VOLUME_MAX } from '@/AppConsts'

const props = withDefaults(defineProps<{
  assetId?: string
  initialName?: string
  initialKind?: GameAudioKind
  initialParams?: number[]
  initialParts?: number[][]
  initialVolume?: number
  initialLoop?: boolean
  initialLicense?: string
  initialCategory?: string
  initialTags?: string[]
  initialCustom?: Record<string, unknown>
  customVars?: CustomVarDefinition[]
  /** Workspace tab id, used by the shared close guard. */
  tabId?: string
  /** Saves the document; the editor resets its dirty state on success. */
  saveDocument?: (payload: ZzfxSavePayload, forceNew: boolean) => Promise<boolean>
}>(), {
  assetId: '',
  initialName: 'Sound',
  initialKind: 'sound',
  initialParams: () => [...ZZFX_DEFAULT_PARAMS],
  initialParts: undefined,
  initialVolume: 1,
  initialLoop: false,
  initialLicense: 'ZzFX',
  initialCategory: '',
  initialTags: () => [],
  initialCustom: undefined,
  customVars: () => [],
})

const emit = defineEmits<{
  deleteSound: []
}>()

const parts = ref<number[][]>(
  props.initialParts?.length
    ? props.initialParts.map((part) => normalizeZzfxParams(part))
    : [normalizeZzfxParams(props.initialParams)],
)
const activePartIndex = ref(0)
const params = computed<number[]>({
  get: () => parts.value[activePartIndex.value] ?? parts.value[0]!,
  set: (value) => {
    parts.value[activePartIndex.value] = value
  },
})
const name = ref(props.initialName?.trim() || 'Sound')
const kind = ref<GameAudioKind>(props.initialKind ?? 'sound')
const volume = ref(clamp01(props.initialVolume))
const loop = ref(Boolean(props.initialLoop))
const license = ref(props.initialLicense?.trim() || 'ZzFX')
const category = ref(props.initialCategory ?? '')
const tags = ref<string[]>([...(props.initialTags ?? [])])
const customData = ref<Record<string, unknown> | undefined>(
  props.initialCustom ? structuredClone(props.initialCustom) : undefined,
)
const {
  schedule: scheduleAutoSave,
  flush: flushAutoSave,
  cancel: cancelAutoSave,
} = useDebouncedSave({
  delay: 450,
  label: () => `sound "${props.assetId || name.value || 'new'}"`,
  save: async () => persistDocument(undefined, false),
})
const deleteDialogOpen = ref(false)
const saveAsDialogOpen = ref(false)
const saveAsNameDraft = ref('')
const playing = ref(false)

let source: AudioBufferSourceNode | null = null
let previewTimer: ReturnType<typeof setTimeout> | undefined

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 1
  return Math.min(1, Math.max(0, value))
}

function normalizeName(value: string, fallback = 'Sound'): string {
  return value.trim().slice(0, 80) || fallback
}

function markDirty(): void {
  scheduleAutoSave()
}

watch(
  [parts, name, kind, volume, loop, license, category, tags, customData],
  () => markDirty(),
  { deep: true },
)

function paramValue(index: number): number {
  return params.value[index] ?? ZZFX_PARAMS[index]?.defaultValue ?? 0
}

function isVolumeParam(id: string): boolean {
  return id === 'volume' || id === 'sustainVolume'
}

const ENVELOPE_COLORS = {
  attack: '#ff7b72',
  decay: '#b57cff',
  sustain: '#57d68d',
  release: '#6ea8ff',
} as const

/** Paramètres pilotés par la barre d'enveloppe, retirés de la grille ZzFX. */
const ENVELOPE_PARAM_IDS = new Set(['volume', 'attack', 'sustain', 'release', 'sustainVolume', 'decay'])
const ZZFX_GROUP_ORDER = [
  { label: 'Pitch', color: '#5bc8ff' },
  { label: 'Waveform', color: '#ff9f43' },
  { label: 'Effects', color: '#e879f9' },
] as const
const ZZFX_GROUP_PARAM_ORDER: Record<string, string[]> = {
  Pitch: ['frequency', 'randomness', 'slide', 'deltaSlide', 'pitchJump', 'pitchJumpTime', 'modulation'],
}
const zzfxParamGroups = computed(() => {
  const entries = ZZFX_PARAMS.map((param, index) => ({ param, index })).filter(
    ({ param }) => !ENVELOPE_PARAM_IDS.has(param.id),
  )
  return ZZFX_GROUP_ORDER.map((group) => {
    const order = ZZFX_GROUP_PARAM_ORDER[group.label]
    const params = entries.filter(({ param }) => (param.group ?? 'Effects') === group.label)
    if (order) {
      params.sort((left, right) => {
        const leftIndex = order.indexOf(left.param.id)
        const rightIndex = order.indexOf(right.param.id)
        return (leftIndex < 0 ? 999 : leftIndex) - (rightIndex < 0 ? 999 : rightIndex)
      })
    }
    return {
      id: group.label.toLowerCase().replace(/\s+/g, '-'),
      label: group.label,
      color: group.color,
      params,
    }
  }).filter((group) => group.params.length)
})

type SoundSection =
  | {
      type: 'params'
      id: string
      label: string
      description: string
      color: string
      params: Array<{ param: ZzfxParamDef; index: number }>
    }
  | { type: 'envelope'; id: 'envelope'; label: string }
  | { type: 'preview'; id: 'preview'; label: string }
  | { type: 'wave'; id: 'wave'; label: string }

/** Ordre des panneaux : Pitch → Waveform → Volume envelope → Effects → Preview. */
const soundSections = computed<SoundSection[]>(() => {
  const groups = new Map(zzfxParamGroups.value.map((group) => [group.id, group]))
  const paramsSection = (
    id: string,
    label: string,
    description: string,
  ): SoundSection => {
    const group = groups.get(id)
    return {
      type: 'params',
      id,
      label,
      description,
      color: group?.color ?? '#7e96de',
      params: group?.params ?? [],
    }
  }
  return [
    paramsSection('pitch', 'Pitch', 'Frequency, slide and modulation'),
    paramsSection('waveform', 'Waveform', 'Oscillator shape and texture'),
    { type: 'wave', id: 'wave', label: 'Wave preview' },
    { type: 'envelope', id: 'envelope', label: 'Volume envelope' },
    { type: 'preview', id: 'preview', label: 'Envelope' },
    paramsSection('effects', 'Effects', 'Repeat, delay, tremolo and filter'),
  ]
})

const ENVELOPE_TIME_MARKERS = [
  { id: 'pitchJumpTime', label: 'Pitch jump', index: 11, color: '#ffad42' },
  { id: 'repeatTime', label: 'Repeat', index: 12, color: '#ff8cc6' },
  { id: 'delay', label: 'Delay', index: 16, color: '#8fe3e0' },
] as const

/** Aperçu graphique de l'enveloppe de volume (attack → decay → sustain → release). */
const envelopePreview = computed(() => {
  const peakVolume = Math.max(0, paramValue(0))
  const attackInput = Math.max(0, paramValue(3))
  const decay = Math.max(0, paramValue(18))
  const sustain = Math.max(0, paramValue(4))
  const releaseInput = Math.max(0, paramValue(5))
  const attack = Math.max(0.001, attackInput)
  const sustainVolume = Math.max(0, paramValue(17))
  const sustainLevel = peakVolume * sustainVolume
  const total = Math.max(0.001, attackInput + decay + sustain + releaseInput)
  const displayTotal = attackInput + decay + sustain + releaseInput
  const timeMarkers = ENVELOPE_TIME_MARKERS.map((marker) => ({
    ...marker,
    time: Math.max(0, paramValue(marker.index)),
  })).filter((marker) => marker.time > 0)
  // Échelles fixes : le temps et l'amplitude ne sont jamais normalisés par
  // rapport au contenu affiché. L'attaque monte au volume ZzFX, puis le
  // sustain applique `sustainVolume` par-dessus.
  const timelineSeconds = Math.max(
    1,
    total,
    ...timeMarkers.map((marker) => marker.time),
  )
  const width = timelineSeconds * SOUND_ENVELOPE_PX_PER_SECOND
  const envelopeWidth = total * SOUND_ENVELOPE_PX_PER_SECOND
  // La hauteur du preview est fixe : elle représente toujours 0..SOUND_VOLUME_MAX.
  const height = SOUND_VOLUME_MAX * SOUND_ENVELOPE_PX_PER_VOLUME + 20
  const x = (time: number): number => time * SOUND_ENVELOPE_PX_PER_SECOND
  const y = (value: number): number =>
    height - Math.min(SOUND_VOLUME_MAX, Math.max(0, value)) * SOUND_ENVELOPE_PX_PER_VOLUME
  const point = (time: number, value: number): [number, number] => [x(time), y(value)]
  const p0 = point(0, 0)
  const p1 = point(attack, peakVolume)
  const p2 = point(attack + decay, sustainLevel)
  const p3 = point(attack + decay + sustain, sustainLevel)
  const p4 = point(total, 0)
  const segmentPath = (from: [number, number], to: [number, number]): string =>
    `M ${from[0].toFixed(2)} ${from[1].toFixed(2)} L ${to[0].toFixed(2)} ${to[1].toFixed(2)}`
  const points: Array<[number, number]> = [p0, p1, p2, p3, p4]
  const line = points
    .map(([px, py], index) =>
      `${index === 0 ? 'M' : 'L'} ${px.toFixed(2)} ${py.toFixed(2)}`,
    )
    .join(' ')
  const markers = timeMarkers.map((marker) => ({
    ...marker,
    x: marker.time * SOUND_ENVELOPE_PX_PER_SECOND,
  }))
  const ticks = Array.from(
    { length: Math.floor(timelineSeconds) },
    (_, index) => (index + 1) * SOUND_ENVELOPE_PX_PER_SECOND,
  )
  const valueTicks = Array.from(
    { length: SOUND_VOLUME_MAX + 1 },
    (_, index) => ({
      value: index,
      y: height - index * SOUND_ENVELOPE_PX_PER_VOLUME,
    }),
  )
  const segments = [
    {
      id: 'attack',
      label: 'Attack',
      color: ENVELOPE_COLORS.attack,
      path: segmentPath(p0, p1),
      value: `${Math.round(attackInput * 1000)}ms`,
    },
    {
      id: 'decay',
      label: 'Decay',
      color: ENVELOPE_COLORS.decay,
      path: segmentPath(p1, p2),
      value: `${Math.round(decay * 1000)}ms`,
    },
    {
      id: 'sustain',
      label: 'Sustain',
      color: ENVELOPE_COLORS.sustain,
      path: segmentPath(p2, p3),
      value: `${Math.round(sustain * 1000)}ms`,
    },
    {
      id: 'release',
      label: 'Release',
      color: ENVELOPE_COLORS.release,
      path: segmentPath(p3, p4),
      value: `${Math.round(releaseInput * 1000)}ms`,
    },
  ]
  return {
    line,
    area: `${line} L ${envelopeWidth.toFixed(2)} ${height} L 0 ${height} Z`,
    width,
    height,
    ticks,
    markers,
    valueTicks,
    segments,
    peakVolume,
    sustainVolume,
    total: displayTotal,
  }
})

const WAVE_PREVIEW_BUCKETS = 320
const wavePreview = ref<{ path: string; duration: string } | null>(null)
let wavePreviewTimer: ReturnType<typeof setTimeout> | undefined

function buildSequenceSamples(): Float32Array {
  const partSamples = parts.value.map((part) =>
    ZZFX.buildSamples(...normalizeZzfxParams(part)),
  )
  const total = partSamples.reduce((sum, samples) => sum + samples.length, 0)
  const combined = new Float32Array(total)
  let offset = 0
  for (const samples of partSamples) {
    combined.set(samples, offset)
    offset += samples.length
  }
  return combined
}

function updateWavePreview(): void {
  try {
    const samples = buildSequenceSamples()
    if (!samples.length) {
      wavePreview.value = null
      return
    }
    let peak = 0
    for (let index = 0; index < samples.length; index += 1) {
      const value = Math.abs(samples[index] ?? 0)
      if (value > peak) peak = value
    }
    if (peak < 1e-6) peak = 1
    const bucketSize = Math.max(1, Math.ceil(samples.length / WAVE_PREVIEW_BUCKETS))
    const bucketCount = Math.ceil(samples.length / bucketSize)
    const upper: string[] = []
    const lower: string[] = []
    const width = 1000
    const height = 120
    const center = height / 2
    const amplitude = 48
    const denominator = Math.max(1, bucketCount - 1)
    for (let bucket = 0; bucket < bucketCount; bucket += 1) {
      const start = bucket * bucketSize
      const end = Math.min(samples.length, start + bucketSize)
      let min = Infinity
      let max = -Infinity
      for (let index = start; index < end; index += 1) {
        const value = samples[index] ?? 0
        if (value < min) min = value
        if (value > max) max = value
      }
      if (!Number.isFinite(min)) {
        min = 0
        max = 0
      }
      const x = ((bucket / denominator) * width).toFixed(1)
      upper.push(`${x} ${(center - (max / peak) * amplitude).toFixed(1)}`)
      lower.push(`${x} ${(center - (min / peak) * amplitude).toFixed(1)}`)
    }
    wavePreview.value = {
      path: `M ${upper.join(' L ')} L ${lower.reverse().join(' L ')} Z`,
      duration: `${Math.round((samples.length / ZZFX.sampleRate) * 1000)} ms`,
    }
  } catch {
    wavePreview.value = null
  }
}

function scheduleWavePreview(): void {
  if (wavePreviewTimer) clearTimeout(wavePreviewTimer)
  wavePreviewTimer = setTimeout(() => {
    wavePreviewTimer = undefined
    updateWavePreview()
  }, 40)
}

watch(
  parts,
  () => scheduleWavePreview(),
  { deep: true, immediate: true },
)

function paramRange(index: number): { min: number; max: number } {
  const def = ZZFX_PARAMS[index]
  return { min: def?.min ?? 0, max: def?.max ?? 1 }
}

const PARAM_UNITS: Record<string, string> = {
  volume: '%',
  randomness: '%',
  frequency: 'Hz',
  attack: 'ms',
  sustain: 'ms',
  release: 'ms',
  shapeCurve: '×',
  slide: 'Hz/s',
  deltaSlide: 'Hz/s²',
  pitchJump: 'Hz',
  pitchJumpTime: 'ms',
  repeatTime: 'ms',
  noise: '%',
  modulation: 'Hz',
  bitCrush: '%',
  delay: 'ms',
  sustainVolume: '%',
  decay: 'ms',
  tremolo: '%',
  filter: 'Hz',
}

function paramUnit(id: string): string {
  return PARAM_UNITS[id] ?? ''
}

const PIANO_WHITE_KEYS = [
  { name: 'C', semitone: 0 },
  { name: 'D', semitone: 2 },
  { name: 'E', semitone: 4 },
  { name: 'F', semitone: 5 },
  { name: 'G', semitone: 7 },
  { name: 'A', semitone: 9 },
  { name: 'B', semitone: 11 },
] as const
const PIANO_BLACK_KEYS = [
  { name: 'C#', semitone: 1, afterWhite: 1 },
  { name: 'D#', semitone: 3, afterWhite: 2 },
  { name: 'F#', semitone: 6, afterWhite: 3 },
  { name: 'G#', semitone: 8, afterWhite: 4 },
  { name: 'A#', semitone: 10, afterWhite: 5 },
] as const
const PIANO_OCTAVES = [0, 1, 2, 3, 4, 5, 6] as const
const pianoOctave = ref(3)

function pianoNoteFrequency(octave: number, semitone: number): number {
  const midi = 12 * (octave + 1) + semitone
  return 440 * 2 ** ((midi - 69) / 12)
}

function selectPianoNote(semitone: number): void {
  const frequency = Math.round(pianoNoteFrequency(pianoOctave.value, semitone) * 100) / 100
  setParam(2, frequency)
}

let pianoPointerId: number | null = null

function onPianoKeyDown(semitone: number, event: PointerEvent): void {
  selectPianoNote(semitone)
  const element = event.currentTarget as HTMLElement | null
  event.preventDefault()
  element?.setPointerCapture?.(event.pointerId)
  pianoPointerId = event.pointerId
  if (previewTimer) {
    clearTimeout(previewTimer)
    previewTimer = undefined
  }
  startEnvelopeHoldPreview()
}

function onPianoKeyUp(event: PointerEvent): void {
  if (pianoPointerId !== event.pointerId) return
  ;(event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId)
  pianoPointerId = null
  finishEnvelopeHoldPreview()
}

function blackKeyStyle(afterWhite: number): Record<string, string> {
  return { left: `calc(${(afterWhite / 7) * 100}% - 4.5%)` }
}

const activePianoSemitone = computed(() => {
  const frequency = paramValue(2)
  const note = [...PIANO_WHITE_KEYS, ...PIANO_BLACK_KEYS].find(
    (item) => Math.abs(pianoNoteFrequency(pianoOctave.value, item.semitone) - frequency) < 0.5,
  )
  return note?.semitone ?? null
})

watch(
  () => paramValue(2),
  (frequency) => {
    if (!Number.isFinite(frequency) || frequency <= 0) return
    const midi = 69 + 12 * Math.log2(frequency / 440)
    const nearestOctave = Math.min(6, Math.max(0, Math.floor(Math.round(midi) / 12) - 1))
    if (pianoOctave.value !== nearestOctave) pianoOctave.value = nearestOctave
  },
)

function setParamFromRatio(index: number, ratio: number): void {
  const range = paramRange(index)
  setParam(index, range.min + clamp01(ratio) * (range.max - range.min))
}

/** Positions des contrôles 2D : attaque et sustain. */
const envelopePads = computed(() => {
  const volumeRange = paramRange(0)
  const attackRange = paramRange(3)
  const sustainRange = paramRange(4)
  const sustainVolume = Math.max(0, paramValue(17))
  const peakVolume = Math.max(0, paramValue(0))
  const sustainLevel = peakVolume * sustainVolume
  return {
    attack: {
      x: `${clamp01((paramValue(3) - attackRange.min) / (attackRange.max - attackRange.min)) * 100}%`,
      y: `${clamp01((peakVolume - volumeRange.min) / (volumeRange.max - volumeRange.min)) * 100}%`,
    },
    sustain: {
      x: `${clamp01((paramValue(4) - sustainRange.min) / (sustainRange.max - sustainRange.min)) * 100}%`,
      y: `${clamp01((sustainLevel - volumeRange.min) / (volumeRange.max - volumeRange.min)) * 100}%`,
    },
  }
})

const activeEnvelopePad = ref<{ kind: 'attack' | 'sustain'; pointerId: number } | null>(null)

function updateEnvelopePad(kind: 'attack' | 'sustain', event: PointerEvent, element: HTMLElement): void {
  const rect = element.getBoundingClientRect()
  if (!rect.width || !rect.height) return
  const x = clamp01((event.clientX - rect.left) / rect.width)
  const y = clamp01(1 - (event.clientY - rect.top) / rect.height)
  if (kind === 'attack') {
    setParamFromRatio(3, x)
    setParamFromRatio(0, y)
    return
  }
  setParamFromRatio(4, x)
  const volumeRange = paramRange(0)
  const sustainRange = paramRange(17)
  const targetLevel = volumeRange.min + y * (volumeRange.max - volumeRange.min)
  const peak = Math.max(0, paramValue(0))
  setParam(
    17,
    peak > 0.0001
      ? Math.min(sustainRange.max, Math.max(sustainRange.min, targetLevel / peak))
      : sustainRange.min,
  )
}

function startEnvelopePadDrag(kind: 'attack' | 'sustain', event: PointerEvent): void {
  const element = event.currentTarget as HTMLElement | null
  if (!element) return
  event.preventDefault()
  element.setPointerCapture?.(event.pointerId)
  activeEnvelopePad.value = { kind, pointerId: event.pointerId }
  updateEnvelopePad(kind, event, element)
}

function moveEnvelopePadDrag(kind: 'attack' | 'sustain', event: PointerEvent): void {
  if (activeEnvelopePad.value?.kind !== kind || activeEnvelopePad.value.pointerId !== event.pointerId) return
  const element = event.currentTarget as HTMLElement | null
  if (element) updateEnvelopePad(kind, event, element)
}

function endEnvelopePadDrag(event: PointerEvent): void {
  if (activeEnvelopePad.value?.pointerId !== event.pointerId) return
  ;(event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId)
  activeEnvelopePad.value = null
}

function stopPreview(): void {
  if (previewTimer) {
    clearTimeout(previewTimer)
    previewTimer = undefined
  }
  if (source) {
    const current = source
    source = null
    try {
      current.stop()
    } catch {
      // Le son est déjà terminé.
    }
  }
  playing.value = false
  envelopeHoldActive = false
}

function startPreview(shouldLoop = false): void {
  stopPreview()
  void ZZFX.audioContext.resume()
  try {
    const samples = buildSequenceSamples()
    const next = ZZFX.playSamples([samples], clamp01(volume.value), 1, 0, shouldLoop)
    source = next
    playing.value = true
    if (!shouldLoop) {
      next.addEventListener('ended', () => {
        if (source === next) {
          source = null
          playing.value = false
        }
      }, { once: true })
    }
  } catch {
    playing.value = false
  }
}

const HOLD_SUSTAIN_SECONDS = 20
let envelopeHoldActive = false

/** Preview interactif : attack + decay + sustain tenu jusqu'au relâchement. */
function startEnvelopeHoldPreview(): void {
  stopPreview()
  void ZZFX.audioContext.resume()
  try {
    const holdParams = normalizeZzfxParams(params.value)
    holdParams[4] = HOLD_SUSTAIN_SECONDS
    const samples = ZZFX.buildSamples(...holdParams)
    const next = ZZFX.playSamples([samples], clamp01(volume.value), 1, 0, false)
    source = next
    playing.value = true
    envelopeHoldActive = true
    next.addEventListener('ended', () => {
      if (source === next) {
        source = null
        playing.value = false
        envelopeHoldActive = false
      }
    }, { once: true })
  } catch {
    playing.value = false
    envelopeHoldActive = false
  }
}

/** Au relâchement, coupe le sustain et joue la phase de release. */
function finishEnvelopeHoldPreview(): void {
  if (!envelopeHoldActive) {
    stopPreview()
    return
  }
  stopPreview()
  void ZZFX.audioContext.resume()
  try {
    const releaseParams = normalizeZzfxParams(params.value)
    // On ne rejoue que la fin : le buffer démarre au niveau de sustain puis
    // applique la courbe de release.
    releaseParams[3] = 0
    releaseParams[4] = 0
    releaseParams[16] = 0
    releaseParams[18] = 0
    if ((releaseParams[5] ?? 0) <= 0) return
    const samples = ZZFX.buildSamples(...releaseParams)
    const next = ZZFX.playSamples([samples], clamp01(volume.value), 1, 0, false)
    source = next
    playing.value = true
    next.addEventListener('ended', () => {
      if (source === next) {
        source = null
        playing.value = false
      }
    }, { once: true })
  } catch {
    playing.value = false
  }
}

function schedulePreview(): void {
  if (previewTimer) clearTimeout(previewTimer)
  previewTimer = setTimeout(() => {
    previewTimer = undefined
    // Les réglages restent audibles en one-shot.
    startPreview(false)
  }, 60)
}

let playPointerId: number | null = null

/** Play fonctionne en maintien : mouse-down démarre, mouse-up arrête. */
function onPlayPointerDown(event: PointerEvent): void {
  const element = event.currentTarget as HTMLElement | null
  event.preventDefault()
  element?.setPointerCapture?.(event.pointerId)
  playPointerId = event.pointerId
  startEnvelopeHoldPreview()
}

function onPlayPointerUp(event: PointerEvent): void {
  if (playPointerId !== event.pointerId) return
  ;(event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId)
  playPointerId = null
  finishEnvelopeHoldPreview()
}

function setParam(index: number, value: number): void {
  if (!Number.isFinite(value)) return
  params.value[index] = value
  markDirty()
  schedulePreview()
}

function onRangeInput(index: number, event: Event): void {
  setParam(index, Number((event.target as HTMLInputElement).value))
}

function onNumberInput(index: number, event: Event): void {
  const raw = (event.target as HTMLInputElement).value
  if (raw.trim() === '') return
  let value = Number(raw)
  if (!Number.isFinite(value)) return
  // Les fractions 0..1 sont affichées en %, les durées en millisecondes.
  if (isPercentParam(index)) value /= 100
  else if (isTimeParam(index)) value /= 1000
  setParam(index, value)
}

const PERCENT_PARAM_IDS = new Set(['volume', 'sustainVolume', 'randomness', 'noise', 'bitCrush', 'tremolo'])
const TIME_PARAM_IDS = new Set([
  'attack',
  'sustain',
  'release',
  'decay',
  'pitchJumpTime',
  'repeatTime',
  'delay',
])

function isPercentParam(index: number): boolean {
  const param = ZZFX_PARAMS[index]
  if (!param) return false
  return PERCENT_PARAM_IDS.has(param.id) || (param.min === 0 && param.max === 1)
}

function isTimeParam(index: number): boolean {
  return TIME_PARAM_IDS.has(ZZFX_PARAMS[index]?.id ?? '')
}

function paramNumberValue(index: number): number {
  if (isPercentParam(index)) return Math.round(paramValue(index) * 100)
  if (isTimeParam(index)) return Math.round(paramValue(index) * 1000)
  return paramValue(index)
}

function paramNumberMin(index: number): number {
  const range = paramRange(index)
  if (isPercentParam(index)) return Math.round(range.min * 100)
  if (isTimeParam(index)) return Math.round(range.min * 1000)
  return range.min
}

function paramNumberMax(index: number): number {
  const range = paramRange(index)
  if (isPercentParam(index)) return Math.round(range.max * 100)
  if (isTimeParam(index)) return Math.round(range.max * 1000)
  return range.max
}

function paramNumberStep(index: number): number {
  const step = ZZFX_PARAMS[index]?.step ?? 0.01
  if (isPercentParam(index)) return Math.max(1, Math.round(step * 100))
  if (isTimeParam(index)) return Math.max(1, Math.round(step * 1000))
  return step
}

/** Le sustain est édité en volume absolu dans la barre, puis converti en multiplicateur ZzFX. */
function onSustainLevelInput(event: Event): void {
  const raw = (event.target as HTMLInputElement).value
  if (raw.trim() === '') return
  const percent = Number(raw)
  if (!Number.isFinite(percent)) return
  const level = percent / 100
  const peak = Math.max(0, paramValue(0))
  const range = paramRange(17)
  setParam(
    17,
    peak > 0.0001
      ? Math.min(range.max, Math.max(range.min, level / peak))
      : range.min,
  )
}

function onShapeChange(index: number, event: Event): void {
  setParam(index, Number((event.target as HTMLSelectElement).value))
}

function resetParam(index: number): void {
  setParam(index, ZZFX_PARAMS[index]?.defaultValue ?? 0)
}

function applyRandomPreset(preset: (typeof ZZFX_RANDOM_PRESETS)[number]): void {
  params.value = normalizeZzfxParams(preset.build())
  markDirty()
  schedulePreview()
}

function randomize(): void {
  params.value = randomZzfxParams()
  markDirty()
  schedulePreview()
}

function selectPart(index: number): void {
  if (index >= 0 && index < parts.value.length) activePartIndex.value = index
}

function addPart(): void {
  parts.value.push([...params.value])
  activePartIndex.value = parts.value.length - 1
  markDirty()
  scheduleWavePreview()
  schedulePreview()
}

function removeActivePart(): void {
  if (parts.value.length <= 1) return
  parts.value.splice(activePartIndex.value, 1)
  activePartIndex.value = Math.min(activePartIndex.value, parts.value.length - 1)
  markDirty()
  scheduleWavePreview()
  schedulePreview()
}

function onVolumeInput(event: Event): void {
  volume.value = clamp01(Number((event.target as HTMLInputElement).value))
  markDirty()
  schedulePreview()
}

function onVolumePercentInput(event: Event): void {
  const raw = (event.target as HTMLInputElement).value
  if (raw.trim() === '') return
  const value = Number(raw)
  if (!Number.isFinite(value)) return
  volume.value = clamp01(value / 100)
  markDirty()
  schedulePreview()
}

function onLoopChange(): void {
  markDirty()
}

function rangeMin(param: ZzfxParamDef, value: number): number {
  return Math.min(param.min, Number.isFinite(value) ? value : param.defaultValue)
}

function rangeMax(param: ZzfxParamDef, value: number): number {
  return Math.max(param.max, Number.isFinite(value) ? value : param.defaultValue)
}

function onSoundCategory(value: string | undefined): void {
  category.value = value ?? ''
  markDirty()
}

function onSoundTags(values: string[]): void {
  tags.value = values
  markDirty()
}

function onSoundCustom(value: Record<string, unknown> | undefined): void {
  customData.value = value
  markDirty()
}

function buildPayload(nameOverride?: string): ZzfxSavePayload {
  const normalizedParts = parts.value.map((part) => normalizeZzfxParams(part))
  const active = normalizedParts[activePartIndex.value] ?? normalizedParts[0]!
  return {
    name: normalizeName(nameOverride ?? name.value),
    kind: kind.value,
    params: active,
    ...(normalizedParts.length > 1 ? { parts: normalizedParts } : {}),
    volume: clamp01(volume.value),
    loop: loop.value,
    license: license.value.trim() || 'ZzFX',
    ...(category.value.trim() ? { category: category.value.trim() } : {}),
    ...(tags.value.length ? { tags: [...tags.value] } : {}),
    ...(customData.value && Object.keys(customData.value).length
      ? { custom: { ...customData.value } }
      : {}),
  }
}

async function persistDocument(nameOverride: string | undefined, forceNew: boolean): Promise<boolean> {
  const payload = buildPayload(nameOverride)
  return saveEditorDocument({
    saveDocument: props.saveDocument,
    payload,
    forceNew,
    label: `sound "${props.assetId || payload.name || 'new'}"`,
  })
}

function openSaveAsDialog(): void {
  saveAsNameDraft.value = name.value
  saveAsDialogOpen.value = true
}

async function confirmSaveAs(): Promise<boolean> {
  const next = normalizeName(saveAsNameDraft.value, name.value)
  saveAsDialogOpen.value = false
  await flushAutoSave()
  const saved = await persistDocument(next, true)
  if (saved) cancelAutoSave()
  return saved
}

function requestDeleteSound(): void {
  if (!props.assetId) return
  deleteDialogOpen.value = true
}

function confirmDeleteSound(): void {
  deleteDialogOpen.value = false
  emit('deleteSound')
}

useEditorDocumentGuard(
  () => props.tabId,
  {
    flush: () => flushAutoSave(),
    discard: () => cancelAutoSave(),
    getName: () => name.value,
    setName: (value) => {
      name.value = value.slice(0, 80)
      markDirty()
    },
    duplicate: () => openSaveAsDialog(),
    remove: () => requestDeleteSound(),
    canDuplicate: () => Boolean(props.assetId),
    canRemove: () => Boolean(props.assetId),
    getKind: () => kind.value === 'music' ? 'Music' : 'Sound',
  },
)

onBeforeUnmount(() => {
  if (wavePreviewTimer) clearTimeout(wavePreviewTimer)
  stopPreview()
})
</script>

<template>
  <div class="sound-editor">
    <EditorToolbar>
      <template #tools>
        <button
          type="button"
          class="ui-bar-button ui-bar-button--labeled sound-bar-action"
          @pointerdown="onPlayPointerDown"
          @pointerup="onPlayPointerUp"
          @pointercancel="onPlayPointerUp"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5l11 7-11 7z" />
          </svg>
          <span class="ui-bar-label">Play</span>
        </button>
        <button type="button" class="ui-bar-button ui-bar-button--labeled sound-bar-action" @click="randomize">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
          </svg>
          <span class="ui-bar-label">Random</span>
        </button>
      </template>
    </EditorToolbar>

    <div class="sound-body">
      <section class="sound-panel sound-meta">
        <div class="sound-meta-row">
          <div class="sound-title">
            <strong>{{ name }}</strong>
            <span>{{ kind === 'music' ? 'Music' : 'Sound' }}{{ assetId ? ` · ${assetId}` : '' }}</span>
          </div>
          <label class="sound-check">
            <input v-model="loop" type="checkbox" @change="onLoopChange" />
            Loop
          </label>
       

          <div class="sound-preset-group">
            <span class="sound-preset-label">Examples</span>
            <div class="sound-preset-row">
              <button
                v-for="preset in ZZFX_RANDOM_PRESETS"
                :key="preset.id"
                type="button"
                class="sound-preset-button sound-preset-button--random"
                @click="applyRandomPreset(preset)"
              >
                {{ preset.label }}
              </button>
            </div>
          </div>
        </div>

        <div class="sound-parts-row">
          <span class="sound-preset-label">Sequence</span>
          <div class="sound-part-tabs">
            <button
              v-for="(_, index) in parts"
              :key="`part-${index}`"
              type="button"
              class="sound-part-tab"
              :class="{ 'sound-part-tab--active': activePartIndex === index }"
              @click="selectPart(index)"
            >
              Part {{ index + 1 }}
            </button>
            <button type="button" class="sound-part-tab sound-part-tab--add" @click="addPart">
              + Add part
            </button>
            <button
              v-if="parts.length > 1"
              type="button"
              class="sound-part-tab sound-part-tab--remove"
              @click="removeActivePart"
            >
              Remove part
            </button>
          </div>
        </div>

        <div class="sound-custom-data">
          <CustomDataEditor
            :model-value="customData ?? null"
            :definitions="customVars"
            :context="{ name, kind, license, volume, loop }"
            :category="category"
            :tags="tags"
            @update:model-value="onSoundCustom"
            @update:category="onSoundCategory"
            @update:tags="onSoundTags"
          />
        </div>
      </section>

      <template v-for="section in soundSections" :key="section.id">
        <section
          v-if="section.type === 'params'"
          class="sound-panel sound-param-section"
          :style="{ '--group-color': section.color }"
        >
          <div class="sound-panel-head">
            <h3>{{ section.label }}</h3>
            <span>{{ section.description }}</span>
          </div>
          <div class="sound-param-grid">
            <div
              v-for="{ param, index } in section.params"
              :key="param.id"
              class="sound-param"
            >
            <label class="sound-param-label" :for="`zzfx-${param.id}`">{{ param.label }}</label>
            <select
              v-if="param.type === 'select'"
              :id="`zzfx-${param.id}`"
              class="sound-param-select"
              :value="paramValue(index)"
              @change="onShapeChange(index, $event)"
            >
              <option v-for="option in param.options" :key="option.value" :value="option.value">
                {{ option.label }}
              </option>
            </select>
            <template v-else>
              <input
                :id="`zzfx-${param.id}`"
                class="sound-param-range"
                :class="[
                  `sound-param-range--${param.id}`,
                  { 'sound-param-range--vertical': isVolumeParam(param.id) },
                ]"
                type="range"
                :min="rangeMin(param, paramValue(index))"
                :max="rangeMax(param, paramValue(index))"
                :step="param.step"
                :value="paramValue(index)"
                @input="onRangeInput(index, $event)"
              />
              <div class="sound-param-number-wrap">
                <input
                  class="sound-param-number"
                  type="number"
                  :min="paramNumberMin(index)"
                  :max="paramNumberMax(index)"
                  :step="paramNumberStep(index)"
                  :value="paramNumberValue(index)"
                  @input="onNumberInput(index, $event)"
                />
                <span v-if="paramUnit(param.id)" class="sound-param-unit">
                  {{ paramUnit(param.id) }}
                </span>
              </div>
            </template>
            <button
              type="button"
              class="sound-param-reset"
              title="Reset parameter"
              aria-label="Reset parameter"
              @click="resetParam(index)"
            >
              ↺
            </button>
                <div v-if="param.id === 'frequency'" class="sound-keyboard">
                  <label class="sound-octave-select">
                    <span>Octave</span>
                    <select v-model.number="pianoOctave">
                      <option v-for="octave in PIANO_OCTAVES" :key="octave" :value="octave">
                        {{ octave }}
                      </option>
                    </select>
                  </label>
                  <div class="sound-piano" role="group" aria-label="Frequency keyboard">
                    <div class="sound-piano-white">
                      <button
                        v-for="note in PIANO_WHITE_KEYS"
                        :key="note.name"
                        type="button"
                        class="sound-key sound-key--white"
                        :class="{ 'sound-key--active': activePianoSemitone === note.semitone }"
                        :title="`${note.name}${pianoOctave} · ${pianoNoteFrequency(pianoOctave, note.semitone).toFixed(2)} Hz`"
                        @pointerdown="onPianoKeyDown(note.semitone, $event)"
                        @pointerup="onPianoKeyUp"
                        @pointercancel="onPianoKeyUp"
                      >
                        <span>{{ note.name }}</span>
                      </button>
                    </div>
                    <button
                      v-for="note in PIANO_BLACK_KEYS"
                      :key="note.name"
                      type="button"
                      class="sound-key sound-key--black"
                      :class="{ 'sound-key--active': activePianoSemitone === note.semitone }"
                      :style="blackKeyStyle(note.afterWhite)"
                      :title="`${note.name}${pianoOctave} · ${pianoNoteFrequency(pianoOctave, note.semitone).toFixed(2)} Hz`"
                      @pointerdown="onPianoKeyDown(note.semitone, $event)"
                      @pointerup="onPianoKeyUp"
                      @pointercancel="onPianoKeyUp"
                    >
                      <span>{{ note.name }}</span>
                    </button>
                  </div>
                </div>
            </div>
          </div>
        </section>

        <section
          v-else-if="section.type === 'envelope'"
          class="sound-panel sound-envelope-panel"
        >
          <div class="sound-panel-head">
            <h3>Volume envelope</h3>
            <span>
              Attack, decay, sustain and release
              <template v-if="parts.length > 1"> · Part {{ activePartIndex + 1 }}</template>
            </span>
          </div>
        <div class="sound-envelope-controls">
          <div class="sound-envelope-control sound-envelope-control--master">
            <div class="sound-envelope-control-head">
              <span>Master</span>
            </div>
            <div class="sound-envelope-master-wrap">
              <input
                class="sound-volume-range sound-volume-range--vertical"
                type="range"
                min="0"
                max="1"
                step="0.01"
                :value="volume"
                @input="onVolumeInput"
              />
            </div>
            <div class="sound-envelope-inputs">
              <label class="sound-envelope-input sound-envelope-input--master">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  :value="Math.round(volume * 100)"
                  @input="onVolumePercentInput"
                />
                <em>%</em>
              </label>
            </div>
          </div>
          <div class="sound-envelope-control sound-envelope-control--attack">
            <div class="sound-envelope-control-head">
              <span>Attack</span>
            </div>
            <div
              class="sound-envelope-pad"
              @pointerdown="startEnvelopePadDrag('attack', $event)"
              @pointermove="moveEnvelopePadDrag('attack', $event)"
              @pointerup="endEnvelopePadDrag"
              @pointercancel="endEnvelopePadDrag"
            >
              <span class="sound-envelope-pad-handle" :style="{ left: envelopePads.attack.x, bottom: envelopePads.attack.y }" />
            </div>
            <div class="sound-envelope-inputs">
              <label class="sound-envelope-input">
                <input
                  type="number"
                  :min="paramNumberMin(3)"
                  :max="paramNumberMax(3)"
                  :step="paramNumberStep(3)"
                  :value="paramNumberValue(3)"
                  @input="onNumberInput(3, $event)"
                />
                <em>ms</em>
              </label>
              <label class="sound-envelope-input">
                <input
                  type="number"
                  :min="paramNumberMin(0)"
                  :max="paramNumberMax(0)"
                  :step="paramNumberStep(0)"
                  :value="paramNumberValue(0)"
                  @input="onNumberInput(0, $event)"
                />
                <em>%</em>
              </label>
            </div>
          </div>

          <div class="sound-envelope-control sound-envelope-control--decay">
            <div class="sound-envelope-control-head">
              <span>Decay</span>
            </div>
            <div class="sound-envelope-slider-wrap">
              <input
                class="sound-envelope-slider"
                type="range"
                :min="paramRange(18).min"
                :max="paramRange(18).max"
                :step="ZZFX_PARAMS[18]?.step ?? 0.01"
                :value="paramValue(18)"
                @input="onRangeInput(18, $event)"
              />
            </div>
            <div class="sound-envelope-inputs">
              <label class="sound-envelope-input">
                <input
                  type="number"
                  :min="paramNumberMin(18)"
                  :max="paramNumberMax(18)"
                  :step="paramNumberStep(18)"
                  :value="paramNumberValue(18)"
                  @input="onNumberInput(18, $event)"
                />
                <em>ms</em>
              </label>
            </div>
          </div>

          <div class="sound-envelope-control sound-envelope-control--sustain">
            <div class="sound-envelope-control-head">
              <span>Sustain</span>
            </div>
            <div
              class="sound-envelope-pad"
              @pointerdown="startEnvelopePadDrag('sustain', $event)"
              @pointermove="moveEnvelopePadDrag('sustain', $event)"
              @pointerup="endEnvelopePadDrag"
              @pointercancel="endEnvelopePadDrag"
            >
              <span class="sound-envelope-pad-handle" :style="{ left: envelopePads.sustain.x, bottom: envelopePads.sustain.y }" />
            </div>
            <div class="sound-envelope-inputs">
              <label class="sound-envelope-input">
                <input
                  type="number"
                  :min="paramNumberMin(4)"
                  :max="paramNumberMax(4)"
                  :step="paramNumberStep(4)"
                  :value="paramNumberValue(4)"
                  @input="onNumberInput(4, $event)"
                />
                <em>ms</em>
              </label>
              <label class="sound-envelope-input">
                <input
                  type="number"
                  min="0"
                  :max="Math.round(paramRange(0).max * paramRange(17).max * 100)"
                  step="1"
                  :value="Math.round(paramValue(0) * paramValue(17) * 100)"
                  @input="onSustainLevelInput"
                />
                <em>%</em>
              </label>
            </div>
          </div>

          <div class="sound-envelope-control sound-envelope-control--release">
            <div class="sound-envelope-control-head">
              <span>Release</span>
            </div>
            <div class="sound-envelope-slider-wrap">
              <input
                class="sound-envelope-slider"
                type="range"
                :min="paramRange(5).min"
                :max="paramRange(5).max"
                :step="ZZFX_PARAMS[5]?.step ?? 0.01"
                :value="paramValue(5)"
                @input="onRangeInput(5, $event)"
              />
            </div>
            <div class="sound-envelope-inputs">
              <label class="sound-envelope-input">
                <input
                  type="number"
                  :min="paramNumberMin(5)"
                  :max="paramNumberMax(5)"
                  :step="paramNumberStep(5)"
                  :value="paramNumberValue(5)"
                  @input="onNumberInput(5, $event)"
                />
                <em>ms</em>
              </label>
            </div>
          </div>


        </div>
        </section>

        <section v-else-if="section.type === 'preview'" class="sound-panel sound-preview-panel">
          <div class="sound-panel-head">
            <h3>Envelope</h3>
            <span>Attack, decay, sustain and release · 1000 ms = {{ SOUND_ENVELOPE_PX_PER_SECOND }} px · 1 vol = {{ SOUND_ENVELOPE_PX_PER_VOLUME }} px</span>
            <button
              type="button"
              class="sound-envelope-preview"
              @pointerdown="onPlayPointerDown"
              @pointerup="onPlayPointerUp"
              @pointercancel="onPlayPointerUp"
            >
              Play
            </button>
          </div>
        <div class="sound-envelope-chart">
          <div
            class="sound-envelope-timeline"
            :style="{
              width: `${envelopePreview.width}px`,
              height: `${envelopePreview.height}px`,
            }"
          >
            <svg
              :viewBox="`0 0 ${envelopePreview.width} ${envelopePreview.height}`"
              preserveAspectRatio="none"
              role="img"
              aria-label="Volume envelope preview"
            >
              <line
                v-for="tick in envelopePreview.ticks"
                :key="tick"
                :x1="tick"
                y1="0"
                :x2="tick"
                :y2="envelopePreview.height"
                class="sound-envelope-grid"
                vector-effect="non-scaling-stroke"
              />
              <line
                v-for="tick in envelopePreview.valueTicks"
                :key="`value-${tick.value}`"
                x1="0"
                :y1="tick.y"
                :x2="envelopePreview.width"
                :y2="tick.y"
                class="sound-envelope-grid"
                vector-effect="non-scaling-stroke"
              />
              <line
                x1="0"
                :y1="envelopePreview.height"
                :x2="envelopePreview.width"
                :y2="envelopePreview.height"
                class="sound-envelope-baseline"
                vector-effect="non-scaling-stroke"
              />
              <path :d="envelopePreview.area" class="sound-envelope-area" />
              <g v-for="marker in envelopePreview.markers" :key="marker.id">
                <line
                  :x1="marker.x"
                  y1="0"
                  :x2="marker.x"
                  :y2="envelopePreview.height"
                  class="sound-envelope-marker"
                  :style="{ stroke: marker.color }"
                  vector-effect="non-scaling-stroke"
                />
                <text
                  :x="marker.x + 4"
                  y="13"
                  class="sound-envelope-marker-label"
                  :style="{ fill: marker.color }"
                >
                  {{ marker.label }} {{ Math.round(marker.time * 1000) }}ms
                </text>
              </g>
              <path
                v-for="segment in envelopePreview.segments"
                :key="segment.id"
                :d="segment.path"
                class="sound-envelope-segment"
                :style="{ stroke: segment.color }"
                vector-effect="non-scaling-stroke"
              />
            </svg>
          </div>
        </div>
        <div class="sound-envelope-legend">
          <span v-for="segment in envelopePreview.segments" :key="`legend-${segment.id}`">
            <i class="sound-envelope-swatch" :style="{ background: segment.color }" />
            {{ segment.label }} <b>{{ segment.value }}</b>
          </span>
          <span>
            <i class="sound-envelope-swatch sound-envelope-swatch--attack" />
            Peak volume <b>{{ envelopePreview.peakVolume.toFixed(2) }}</b>
          </span>
          <span>
            <i class="sound-envelope-swatch sound-envelope-swatch--volume" />
            Sustain × <b>{{ envelopePreview.sustainVolume.toFixed(2) }}</b>
          </span>
          <span>
            <i class="sound-envelope-swatch sound-envelope-swatch--total" />
            Total <b>{{ Math.round(envelopePreview.total * 1000) }}ms</b>
          </span>
        </div>
        </section>

        <section v-else class="sound-panel sound-wave-panel">
          <div class="sound-panel-head">
            <h3>Wave preview</h3>
            <span>
              Generated waveform (normalized)
              <template v-if="wavePreview"> · {{ wavePreview.duration }}</template>
            </span>
          </div>
          <div v-if="wavePreview" class="sound-wave-chart">
            <svg
              viewBox="0 0 1000 120"
              preserveAspectRatio="none"
              role="img"
              aria-label="Generated waveform preview"
            >
              <line x1="0" y1="60" x2="1000" y2="60" class="sound-wave-center" />
              <path :d="wavePreview.path" class="sound-wave-path" />
            </svg>
          </div>
          <p v-else class="sound-wave-empty">No waveform available.</p>
        </section>
      </template>
    </div>


    <EditorSaveAsDialog
      :open="saveAsDialogOpen"
      v-model="saveAsNameDraft"
      title="Duplicate sound"
      @cancel="saveAsDialogOpen = false"
      @confirm="confirmSaveAs"
    />

    <ConfirmDialog
      :open="deleteDialogOpen"
      title="Delete sound"
      :message="`Delete « ${name || assetId} » from the Music & Sounds library?`"
      confirm-label="Delete"
      cancel-label="Cancel"
      danger
      @confirm="confirmDeleteSound"
      @cancel="deleteDialogOpen = false"
    />

  </div>
</template>

<style scoped>
.sound-editor {
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  background: var(--ed-embedded-page-bg, var(--ed-surface-1));
  color: var(--ed-text);
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
}

.sound-bar-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.sound-bar-action {
  min-width: 64px;
  gap: 5px;
}

.sound-bar-separator {
  width: 1px;
  height: 28px;
  background: var(--ed-border-accent);
  opacity: 0.6;
}

.sound-more {
  position: relative;
}

.sound-more-glyph {
  display: inline-flex;
  height: 22px;
  align-items: center;
  justify-content: center;
  gap: 1px;
}

.sound-more-glyph .sound-more-gear {
  width: 18px;
  height: 18px;
}

.sound-more-glyph .sound-more-chevron {
  width: 8px;
  height: 8px;
}

.sound-more-backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
}

.sound-more-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 41;
  display: flex;
  min-width: 160px;
  flex-direction: column;
  gap: 2px;
  padding: 4px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-surface-3);
  box-shadow: 0 8px 24px rgb(0 0 0 / 45%);
}

.sound-more-item {
  padding: 6px 10px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  text-align: left;
  cursor: pointer;
}

.sound-more-item:hover:not(:disabled) {
  background: var(--ed-button-bg);
}

.sound-more-item:disabled {
  opacity: 0.45;
  cursor: default;
}

.sound-more-item--danger {
  color: var(--ed-danger);
}

.sound-more-item--danger:hover:not(:disabled) {
  background: var(--ed-danger-bg);
}

.sound-body {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  overflow: auto;
}

.sound-panel {
  padding: 10px 12px;
  border: 1px solid var(--ed-border);
  border-radius: 6px;
  background: var(--ed-surface-2);
}

.sound-meta {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sound-meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 18px;
}

.sound-preset-area {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 20px;
  padding-top: 10px;
  border-top: 1px solid var(--ed-border-soft);
}

.sound-preset-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.sound-preset-label {
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.sound-parts-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding-top: 10px;
  border-top: 1px solid var(--ed-border-soft);
}

.sound-part-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.sound-part-tab {
  padding: 4px 9px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.sound-part-tab:hover {
  border-color: var(--ed-border-accent);
  color: var(--ed-accent);
}

.sound-part-tab--active {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  font-weight: 700;
}

.sound-part-tab--add {
  border-style: dashed;
}

.sound-part-tab--remove {
  color: var(--ed-danger);
}

.sound-title {
  display: flex;
  flex: 1 1 220px;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.sound-title strong {
  overflow: hidden;
  font-size: calc(15px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sound-title span {
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
  text-transform: uppercase;
}

.sound-meta-field {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.sound-meta-field input[type='range'] {
  width: 120px;
  accent-color: var(--ed-accent);
}

.sound-volume-range--vertical {
  width: 24px !important;
  height: 64px;
  writing-mode: vertical-lr;
  direction: rtl;
}

.sound-meta-field span {
  width: 32px;
  color: var(--ed-text);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.sound-check {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  cursor: pointer;
}

.sound-panel-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 8px;
}

.sound-panel-head h3 {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.sound-panel-head span {
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.sound-preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.sound-preset-button {
  padding: 5px 9px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.sound-preset-button:hover {
  border-color: var(--ed-border-accent);
  background: var(--ed-button-bg);
}

.sound-preset-button--random {
  border-style: dashed;
  border-color: var(--ed-border-accent);
}

.sound-param-groups {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sound-param-section {
  --group-color: var(--ed-text-faint);
  border-left: 2px solid var(--group-color);
}

.sound-param-section .sound-panel-head h3 {
  color: var(--group-color);
}

.sound-param-section .sound-param-range {
  accent-color: var(--group-color);
}

.sound-param-section .sound-param-number:focus,
.sound-param-section .sound-param-select:focus {
  border-color: var(--group-color);
  outline: none;
}

.sound-param-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(380px, 1fr));
  gap: 6px 16px;
}

.sound-param {
  display: grid;
  min-height: 30px;
  grid-template-columns: 110px minmax(0, 1fr) 88px 26px;
  align-items: center;
  gap: 8px;
}

.sound-param-label {
  overflow: hidden;
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sound-param-range {
  width: 100%;
  accent-color: var(--ed-accent);
}

.sound-param-range--vertical {
  width: 24px;
  height: 76px;
  justify-self: center;
  writing-mode: vertical-lr;
  direction: rtl;
}

.sound-param-number-wrap {
  position: relative;
  min-width: 0;
}

.sound-param-number,
.sound-param-select {
  width: 100%;
  height: 28px;
  padding: 0 6px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: ui-monospace, monospace;
}

.sound-param-number-wrap .sound-param-number {
  padding-right: 22px;
}

.sound-param-unit {
  position: absolute;
  top: 50%;
  right: 5px;
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  pointer-events: none;
  transform: translateY(-50%);
}

.sound-param-select {
  grid-column: 2 / span 2;
}

.sound-keyboard {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  gap: 8px;
  padding-top: 2px;
}

.sound-octave-select {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 4px;
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.sound-octave-select select {
  height: 24px;
  padding: 0 4px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, SFMono-Regular, monospace;
}

.sound-piano {
  position: relative;
  display: flex;
  width: min(260px, 100%);
  height: 54px;
  overflow: hidden;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-0);
}

.sound-piano-white {
  display: flex;
  width: 100%;
  height: 100%;
}

.sound-key {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: 0 0 4px;
  cursor: pointer;
  font-size: calc(8px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.sound-key--white {
  flex: 1 1 0;
  min-width: 0;
  border: 0;
  border-right: 1px solid var(--ed-border);
  background: var(--ed-text-soft);
  color: var(--ed-button-bg);
}

.sound-key--white:last-child {
  border-right: 0;
}

.sound-key--white:hover {
  background: #fff;
}

.sound-key--black {
  position: absolute;
  top: 0;
  z-index: 2;
  width: 9%;
  height: 62%;
  padding-bottom: 3px;
  border: 0;
  border-radius: 0 0 3px 3px;
  background: var(--ed-surface-3);
  color: var(--ed-text-muted);
  box-shadow: 0 2px 4px rgb(0 0 0 / 35%);
}

.sound-key--black:hover {
  background: var(--ed-surface-4);
}

.sound-key--active,
.sound-key--active:hover {
  background: var(--group-color);
  color: var(--ed-surface-0);
  font-weight: 700;
}

.sound-param-reset {
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-muted);
  cursor: pointer;
}

.sound-param-reset:hover {
  border-color: var(--ed-border-accent);
  color: var(--ed-text);
}

.sound-dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1400;
  display: grid;
  place-items: center;
  background: rgb(3 6 18 / 72%);
}

.sound-dialog {
  display: flex;
  width: min(360px, calc(100vw - 32px));
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 6px;
  background: var(--ed-surface-3);
  box-shadow: 0 18px 48px rgb(0 0 0 / 55%);
}

.sound-dialog > strong {
  color: var(--ed-accent);
  font-size: calc(14px * var(--editor-text-scale, 1));
}

.sound-dialog label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.sound-dialog input {
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.sound-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.sound-dialog-actions button {
  padding: 6px 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.sound-wave-chart {
  height: 130px;
  padding: 2px 0;
  overflow: hidden;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  background:
    linear-gradient(to right, rgb(58 90 192 / 16%) 1px, transparent 1px) 0 0 / 12.5% 100%,
    var(--ed-surface-0);
}

.sound-wave-chart svg {
  display: block;
  width: 100%;
  height: 100%;
}

.sound-wave-center {
  stroke: var(--ed-border-control);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}

.sound-wave-path {
  fill: rgb(143 227 224 / 22%);
  stroke: #8fe3e0;
  stroke-width: 1;
  stroke-linejoin: round;
  vector-effect: non-scaling-stroke;
}

.sound-wave-empty {
  margin: 0;
  color: var(--ed-text-faint);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.sound-envelope-preview {
  margin-left: auto;
  padding: 4px 9px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.sound-envelope-preview:hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
}

.sound-envelope-chart {
  overflow-x: auto;
  overflow-y: hidden;
  padding: 4px 0;
  border: 1px solid var(--ed-border-soft);
  border-radius: 4px;
  background: var(--ed-surface-0);
}

.sound-envelope-timeline {
  min-height: 120px;
}

.sound-envelope-timeline svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.sound-envelope-grid {
  stroke: rgb(58 90 192 / 28%);
  stroke-width: 1;
}

.sound-envelope-baseline {
  stroke: var(--ed-border-control);
  stroke-width: 1;
}

.sound-envelope-area {
  fill: rgb(245 215 110 / 14%);
}

.sound-envelope-segment {
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.sound-envelope-marker {
  stroke-width: 1;
  stroke-dasharray: 4 4;
  opacity: 0.9;
}

.sound-envelope-marker-label {
  font-size: calc(9px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  letter-spacing: 0.02em;
}

.sound-envelope-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  margin-top: 8px;
  color: var(--ed-text-faint);
  font-size: calc(10px * var(--editor-text-scale, 1));
}

.sound-envelope-legend > span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.sound-envelope-legend b {
  color: var(--ed-text-soft);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, SFMono-Regular, monospace;
}

.sound-envelope-swatch {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 2px;
  background: var(--ed-text-faint);
}

.sound-envelope-swatch--attack {
  background: var(--ed-danger-strong);
}

.sound-envelope-swatch--volume {
  background: var(--ed-success);
}

.sound-envelope-swatch--total {
  background: var(--ed-text-faint);
}

.sound-param-range--volume,
.sound-param-range--attack {
  accent-color: var(--ed-danger-strong);
}

.sound-param-range--decay {
  accent-color: var(--ed-link);
}

.sound-param-range--sustain {
  accent-color: var(--ed-success);
}

.sound-param-range--release {
  accent-color: var(--ed-link);
}

.sound-param-range--sustainVolume {
  accent-color: var(--ed-success);
}

.sound-envelope-controls {
  display: grid;
  grid-template-columns: 1fr 2fr 2fr 2fr 2fr;
  gap: 8px;
  margin-top: 10px;
}

.sound-envelope-control {
  --control-color: var(--ed-accent);
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 6px;
  padding: 7px;
  border: 1px solid var(--ed-border-soft);
  border-radius: 5px;
  background: var(--ed-surface-0);
}

.sound-envelope-control--attack {
  --control-color: var(--ed-danger-strong);
  border-color: rgb(255 123 114 / 38%);
}

.sound-envelope-control--decay {
  --control-color: var(--ed-link);
  border-color: rgb(181 124 255 / 38%);
}

.sound-envelope-control--sustain {
  --control-color: var(--ed-success);
  border-color: rgb(87 214 141 / 38%);
}

.sound-envelope-control--release {
  --control-color: var(--ed-link);
  border-color: rgb(110 168 255 / 38%);
}

.sound-envelope-control--master {
  --control-color: var(--ed-text-soft);
  border-color: var(--ed-border-control);
}

.sound-envelope-control-head {
  display: flex;
  min-width: 0;
  justify-content: space-between;
  gap: 6px;
  color: var(--ed-text-muted);
  font-size: calc(10px * var(--editor-text-scale, 1));
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.sound-envelope-control-head b {
  overflow: hidden;
  color: var(--control-color);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, SFMono-Regular, monospace;
  text-overflow: ellipsis;
  text-transform: none;
  white-space: nowrap;
}

.sound-envelope-pad {
  position: relative;
  height: 72px;
  border: 1px solid var(--ed-border);
  border-radius: 4px;
  background:
    linear-gradient(to right, transparent calc(50% - 0.5px), var(--ed-border-soft) 50%, transparent calc(50% + 0.5px)),
    linear-gradient(to bottom, transparent calc(50% - 0.5px), var(--ed-border-soft) 50%, transparent calc(50% + 0.5px)),
    linear-gradient(to top, rgb(255 255 255 / 3%), rgb(255 255 255 / 8%));
  cursor: crosshair;
  overflow: hidden;
  touch-action: none;
}

.sound-envelope-pad-handle {
  position: absolute;
  width: 14px;
  height: 14px;
  border: 2px solid var(--ed-surface-0);
  border-radius: 50%;
  background: var(--control-color);
  box-shadow: 0 0 0 3px rgb(255 255 255 / 12%);
  transform: translate(-50%, 50%);
  pointer-events: none;
}

.sound-envelope-slider-wrap {
  display: flex;
  height: 72px;
  align-items: center;
}

.sound-envelope-master-wrap {
  display: flex;
  height: 72px;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.sound-envelope-slider {
  width: 100%;
  accent-color: var(--control-color);
}

.sound-envelope-inputs {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.sound-envelope-input {
  display: inline-flex;
  min-width: 0;
  flex: 1 1 72px;
  align-items: center;
  gap: 3px;
  color: var(--ed-text-faint);
  font-size: calc(9px * var(--editor-text-scale, 1));
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.sound-envelope-input input {
  width: 48px;
  min-width: 0;
  height: 24px;
  padding: 0 4px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-1);
  color: var(--ed-text);
  font-size: calc(10px * var(--editor-text-scale, 1)); font-family: ui-monospace, SFMono-Regular, monospace;
  text-align: right;
}

.sound-envelope-input input:focus {
  border-color: var(--control-color);
  outline: none;
}

.sound-envelope-input em {
  color: var(--ed-text-faint);
  font-style: normal;
}

.sound-envelope-input--master {
  flex: 0 0 auto;
  justify-content: center;
}

@media (max-width: 820px) {
  .sound-param-grid {
    grid-template-columns: 1fr;
  }

  .sound-body {
    padding: 10px;
  }
}
</style>
