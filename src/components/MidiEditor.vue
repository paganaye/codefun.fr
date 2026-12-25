<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import EditorToolbar from '@/components/EditorToolbar.vue'
import { parseMidiSequence, type MidiSequence } from '../../shared/midi.ts'
import { secondsAtTick } from '@/game/midiMusic'

const props = defineProps<{
  assetId: string
  name: string
  url: string
  playing: boolean
}>()

const emit = defineEmits<{
  togglePreview: []
  deleteSound: []
}>()

const ROW_HEIGHT = 9
const RULER_HEIGHT = 18
const GUTTER_WIDTH = 44
const COLORS = [
  '#6aa9e9', '#e58f65', '#7bc47f', '#c78be0', '#e1b65b', '#d9739a',
  '#63c6c2', '#b0a0e8', '#e08a8a', '#8fbf6a', '#5fa8d3', '#d2a24c',
  '#a6c88f', '#cf94c4', '#e0c068', '#82b8c9',
]
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

interface MidiNote {
  tick: number
  duration: number
  pitch: number
  velocity: number
  channel: number
  color: string
}

const loading = ref(true)
const loadError = ref('')
const sequence = ref<MidiSequence | null>(null)
const beatWidth = ref(24)
const deleteDialogOpen = ref(false)
let loadId = 0

function noteName(pitch: number): string {
  return `${NOTE_NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`
}

function buildNotes(seq: MidiSequence): MidiNote[] {
  const open = new Map<string, Array<{ tick: number; velocity: number }>>()
  const out: MidiNote[] = []
  for (const event of seq.events) {
    if (event.type !== 'channel') continue
    if (event.subtype !== 'noteOn' && event.subtype !== 'noteOff') continue
    const key = `${event.trackId ?? 0}:${event.channel}:${event.noteNumber}`
    if (event.subtype === 'noteOn' && event.velocity > 0) {
      const queue = open.get(key) ?? []
      queue.push({ tick: event.tick, velocity: event.velocity })
      open.set(key, queue)
      continue
    }
    const queue = open.get(key)
    if (!queue?.length) continue
    const start = queue.shift()!
    out.push({
      tick: start.tick,
      duration: Math.max(1, event.tick - start.tick),
      pitch: event.noteNumber,
      velocity: start.velocity,
      channel: event.channel,
      color: COLORS[event.channel % COLORS.length]!,
    })
  }
  return out
}

const notes = computed<MidiNote[]>(() =>
  sequence.value ? buildNotes(sequence.value) : [],
)

const timebase = computed(() => sequence.value?.timebase ?? 480)

const pitchRange = computed(() => {
  if (!notes.value.length) return { min: 60, max: 72 }
  let min = 127
  let max = 0
  for (const note of notes.value) {
    if (note.pitch < min) min = note.pitch
    if (note.pitch > max) max = note.pitch
  }
  return { min: Math.max(0, min - 1), max: Math.min(127, max + 1) }
})

const pitchRows = computed(() => {
  const rows: number[] = []
  for (let pitch = pitchRange.value.max; pitch >= pitchRange.value.min; pitch--) {
    rows.push(pitch)
  }
  return rows
})

const beatCount = computed(() =>
  Math.max(1, Math.ceil((sequence.value?.endOfSong ?? 0) / timebase.value)),
)

const beatStep = computed(() => {
  if (beatCount.value > 800) return 4
  if (beatCount.value > 200) return 2
  return 1
})

const beatLines = computed(() => {
  const lines: number[] = []
  for (let beat = 0; beat <= beatCount.value; beat += beatStep.value) {
    lines.push(beat)
  }
  return lines
})

const contentWidth = computed(() =>
  Math.max(600, Math.ceil(beatCount.value * beatWidth.value)),
)

const contentHeight = computed(() => pitchRows.value.length * ROW_HEIGHT)

const durationLabel = computed(() => {
  const seq = sequence.value
  if (!seq) return ''
  const total = Math.max(0, Math.round(secondsAtTick(seq, seq.endOfSong)))
  const minutes = Math.floor(total / 60)
  return `${minutes}:${String(total % 60).padStart(2, '0')}`
})

function noteStyle(note: MidiNote): Record<string, string> {
  const scale = beatWidth.value / timebase.value
  return {
    left: `${note.tick * scale}px`,
    top: `${(pitchRange.value.max - note.pitch) * ROW_HEIGHT}px`,
    width: `${Math.max(2, note.duration * scale)}px`,
    height: `${ROW_HEIGHT - 1}px`,
    background: note.color,
  }
}

function noteTitle(note: MidiNote): string {
  const beats = (note.duration / timebase.value).toFixed(2)
  return `${noteName(note.pitch)} · channel ${note.channel + 1} · velocity ${note.velocity} · ${beats} beats`
}

function zoomIn(): void {
  beatWidth.value = Math.min(96, beatWidth.value + 8)
}

function zoomOut(): void {
  beatWidth.value = Math.max(8, beatWidth.value - 8)
}

function confirmDelete(): void {
  deleteDialogOpen.value = false
  emit('deleteSound')
}

async function load(): Promise<void> {
  const request = ++loadId
  loading.value = true
  loadError.value = ''
  sequence.value = null
  try {
    const response = await fetch(props.url)
    if (!response.ok) throw new Error(`MIDI request failed (${response.status})`)
    const parsed = parseMidiSequence(await response.arrayBuffer())
    if (request !== loadId) return
    sequence.value = parsed
  } catch (error) {
    if (request !== loadId) return
    loadError.value = error instanceof Error ? error.message : 'Unable to load the MIDI file.'
  } finally {
    if (request === loadId) loading.value = false
  }
}

onMounted(load)
watch(() => props.url, load)
</script>

<template>
  <div class="midi-editor">
    <EditorToolbar>
      <template #tools>
        <button
          type="button"
          class="ui-bar-button ui-bar-button--labeled midi-bar-action"
          @click="emit('togglePreview')"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path v-if="!playing" d="M8 5l11 7-11 7z" />
            <path v-else d="M7 5h4v14H7zM13 5h4v14h-4z" />
          </svg>
          <span class="ui-bar-label">{{ playing ? 'Stop' : 'Play' }}</span>
        </button>
        <button type="button" class="ui-bar-button" title="Zoom out" @click="zoomOut">-</button>
        <button type="button" class="ui-bar-button" title="Zoom in" @click="zoomIn">+</button>
      </template>
      <template #end>
        <span class="midi-stat">{{ notes.length }} notes · {{ durationLabel }}</span>
        <button type="button" class="ui-bar-button midi-delete" @click="deleteDialogOpen = true">
          Delete
        </button>
      </template>
    </EditorToolbar>

    <div class="midi-body">
      <p v-if="loading" class="midi-status">Loading MIDI...</p>
      <p v-else-if="loadError" class="midi-status midi-error">{{ loadError }}</p>
      <p v-else-if="!notes.length" class="midi-status">No notes in this MIDI file.</p>
      <div v-else class="midi-viewport">
        <div class="midi-flex">
          <div class="midi-gutter" :style="{ width: `${GUTTER_WIDTH}px` }">
            <div :style="{ height: `${RULER_HEIGHT}px` }" />
            <div
              v-for="pitch in pitchRows"
              :key="pitch"
              class="midi-gutter-row"
              :style="{ height: `${ROW_HEIGHT}px` }"
            >
              {{ pitch % 12 === 0 ? noteName(pitch) : '' }}
            </div>
          </div>
          <div class="midi-roll" :style="{ width: `${contentWidth}px` }">
            <div class="midi-ruler" :style="{ height: `${RULER_HEIGHT}px` }">
              <span
                v-for="beat in beatLines"
                :key="beat"
                class="midi-beat-label"
                :style="{ left: `${beat * beatWidth}px` }"
              >
                {{ beat + 1 }}
              </span>
            </div>
            <div class="midi-notes" :style="{ height: `${contentHeight}px` }">
              <div
                v-for="beat in beatLines"
                :key="`line-${beat}`"
                class="midi-beat-line"
                :style="{ left: `${beat * beatWidth}px` }"
              />
              <div
                v-for="(note, index) in notes"
                :key="index"
                class="midi-note"
                :style="noteStyle(note)"
                :title="noteTitle(note)"
              />
            </div>
          </div>
        </div>
      </div>
    </div>

    <ConfirmDialog
      :open="deleteDialogOpen"
      title="Delete music"
      :message="`Delete « ${name || assetId} » from the Music & Sounds library?`"
      confirm-label="Delete"
      cancel-label="Cancel"
      danger
      @confirm="confirmDelete"
      @cancel="deleteDialogOpen = false"
    />
  </div>
</template>

<style scoped>
.midi-editor {
  display: flex;
  height: 100%;
  min-height: 0;
  flex-direction: column;
  background: var(--ed-embedded-page-bg, var(--ed-surface-1));
}

.midi-bar-action {
  gap: 4px;
}

.midi-bar-action svg {
  width: 14px;
  height: 14px;
  fill: currentColor;
}

.midi-stat {
  color: var(--ed-text-soft);
  font-size: calc(11px * var(--editor-text-scale, 1));
  white-space: nowrap;
}

.midi-delete {
  color: var(--ed-danger);
}

.midi-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

.midi-status {
  margin: 0;
  padding: 16px;
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.midi-error {
  color: var(--ed-danger);
}

.midi-viewport {
  height: 100%;
  overflow: auto;
  background: var(--ed-surface-0);
}

.midi-flex {
  display: flex;
  width: max-content;
  min-width: 100%;
}

.midi-gutter {
  position: sticky;
  left: 0;
  z-index: 2;
  flex: 0 0 auto;
  border-right: 1px solid var(--ed-border);
  background: var(--ed-surface-1);
}

.midi-gutter-row {
  box-sizing: border-box;
  padding-right: 4px;
  border-bottom: 1px solid var(--ed-surface-2);
  color: var(--ed-text-soft);
  font-size: 9px;
  line-height: 9px;
  text-align: right;
  user-select: none;
}

.midi-roll {
  position: relative;
  flex: 0 0 auto;
}

.midi-ruler {
  position: sticky;
  top: 0;
  z-index: 1;
  box-sizing: border-box;
  border-bottom: 1px solid var(--ed-border);
  background: var(--ed-surface-2);
}

.midi-beat-label {
  position: absolute;
  top: 3px;
  padding-left: 3px;
  color: var(--ed-text-soft);
  font-size: 9px;
  white-space: nowrap;
  user-select: none;
}

.midi-notes {
  position: relative;
  background: var(--ed-surface-0);
}

.midi-beat-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--ed-surface-2);
  pointer-events: none;
}

.midi-note {
  position: absolute;
  box-sizing: border-box;
  border-radius: 1px;
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 25%);
  cursor: default;
}
</style>
