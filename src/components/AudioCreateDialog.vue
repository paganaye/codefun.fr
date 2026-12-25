<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { GameAudioAsset } from '@/game/api'

type AudioKind = 'music' | 'sound'
type AudioSourceMode = 'zzfx' | 'file'

const props = defineProps<{
  open: boolean
  initialKind: AudioKind
  initialSource: AudioSourceMode
  /** Le type vient du filtre de bibliothèque : on ne propose pas de le changer. */
  lockKind?: boolean
  /** La source vient du filtre de bibliothèque : on ne propose pas de la changer. */
  lockSource?: boolean
  uploadAudio?: (input: {
    kind: AudioKind
    name: string
    extension: string
    data: ArrayBuffer
    mime?: string
    loop?: boolean
    license?: string
  }) => Promise<GameAudioAsset | null>
}>()

const emit = defineEmits<{
  close: []
  createZzfx: [payload: { kind: AudioKind; name: string }]
  created: [asset: GameAudioAsset]
}>()

const kind = ref<AudioKind>('sound')
const source = ref<AudioSourceMode>('zzfx')
const name = ref('')
const file = ref<File | null>(null)
const loop = ref(false)
const license = ref('ZzFX')
const busy = ref(false)
const error = ref('')

const AUDIO_EXTENSIONS = ['mp3', 'ogg', 'wav', 'm4a']
const MUSIC_EXTENSIONS = [...AUDIO_EXTENSIONS, 'mid', 'midi']

const dialogTitle = computed(() => {
  if (kind.value === 'music') return 'New music'
  const sourceLabel = source.value === 'file' ? 'MP3' : 'VST'
  return `New ${sourceLabel} sound`
})

watch(
  () => props.open,
  (open) => {
    if (!open) return
    kind.value = props.initialKind
    source.value = props.initialKind === 'music' ? 'file' : props.initialSource
    name.value = props.initialKind === 'music' ? 'Music' : 'Sound'
    file.value = null
    loop.value = false
    license.value = props.initialSource === 'file' ? 'Uploaded' : 'ZzFX'
    busy.value = false
    error.value = ''
  },
  { immediate: true },
)

watch(kind, (next) => {
  if (next === 'music') source.value = 'file'
})

function onFileChange(event: Event): void {
  const selected = (event.target as HTMLInputElement).files?.[0] ?? null
  file.value = selected
  if (selected) {
    const base = selected.name.replace(/\.[^.]+$/, '')
    if (!name.value.trim() || name.value === 'Music' || name.value === 'Sound') {
      name.value = base
    }
  }
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.')
  return dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : ''
}

async function submit(): Promise<void> {
  if (busy.value) return
  error.value = ''
  const cleanName = name.value.trim().slice(0, 80)
  if (!cleanName) {
    error.value = 'Name is required.'
    return
  }
  if (source.value === 'zzfx') {
    emit('createZzfx', { kind: kind.value, name: cleanName })
    emit('close')
    return
  }
  const selected = file.value
  if (!selected) {
    error.value = 'Choose an audio file.'
    return
  }
  const extension = extensionOf(selected.name)
  const allowed = kind.value === 'music' ? MUSIC_EXTENSIONS : AUDIO_EXTENSIONS
  if (!allowed.includes(extension)) {
    error.value = kind.value === 'music'
      ? 'Audio file must be MP3, OGG, WAV, M4A or MIDI.'
      : 'Audio file must be MP3, OGG, WAV or M4A.'
    return
  }
  if (!props.uploadAudio) {
    error.value = 'Audio upload is unavailable.'
    return
  }
  busy.value = true
  try {
    const saved = await props.uploadAudio({
      kind: kind.value,
      name: cleanName,
      extension,
      data: await selected.arrayBuffer(),
      mime: selected.type || undefined,
      loop: loop.value,
      license: license.value.trim() || 'Uploaded',
    })
    if (!saved) {
      error.value = 'Unable to upload the audio file.'
      return
    }
    emit('created', saved)
    emit('close')
  } catch {
    error.value = 'Unable to upload the audio file.'
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div v-if="open" class="audio-create-backdrop" @click.self="emit('close')">
      <form
        class="audio-create-dialog"
        role="dialog"
        aria-modal="true"
        :aria-label="dialogTitle"
        @submit.prevent="submit"
      >
        <h3>{{ dialogTitle }}</h3>
        <label v-if="!lockKind">
          Kind
          <select v-model="kind">
            <option value="music">Music</option>
            <option value="sound">Sound effect</option>
          </select>
        </label>
        <label v-if="!lockSource && kind !== 'music'">
          Source
          <select v-model="source">
            <option value="file">MP3 (audio file)</option>
            <option value="zzfx">VST (ZzFX synth)</option>
          </select>
        </label>
        <label>
          Name
          <input v-model="name" type="text" maxlength="80" />
        </label>
        <template v-if="source === 'file'">
          <label>
            File
            <input
              type="file"
              accept=".mp3,.ogg,.wav,.m4a,.mid,.midi,audio/mpeg,audio/ogg,audio/wav,audio/mp4,audio/midi"
              @change="onFileChange"
            />
          </label>
          <label class="audio-create-check">
            <input v-model="loop" type="checkbox" />
            Loop
          </label>
          <label>
            License
            <input v-model="license" type="text" maxlength="80" />
          </label>
        </template>
        <p v-if="error" class="audio-create-error">{{ error }}</p>
        <div class="audio-create-actions">
          <button type="button" :disabled="busy" @click="emit('close')">Cancel</button>
          <button type="submit" :disabled="busy">
            {{ busy ? 'Uploading…' : source === 'file' ? 'Upload' : 'Create' }}
          </button>
        </div>
      </form>
    </div>
  </Teleport>
</template>

<style scoped>
.audio-create-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1500;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(3 6 18 / 78%);
}

.audio-create-dialog {
  display: flex;
  width: min(420px, 100%);
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 8px;
  background: var(--ed-surface-1);
  box-shadow: 0 18px 60px rgb(0 0 0 / 65%);
}

.audio-create-dialog h3 {
  margin: 0;
  color: var(--ed-accent);
  font-size: calc(17px * var(--editor-text-scale, 1));
}

.audio-create-dialog label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--ed-text-muted);
  font-size: calc(11px * var(--editor-text-scale, 1));
}

.audio-create-dialog input,
.audio-create-dialog select {
  min-height: 32px;
  padding: 4px 8px;
  border: 1px solid var(--ed-border-control);
  border-radius: 4px;
  background: var(--ed-surface-3);
  color: var(--ed-text);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
}

.audio-create-dialog input[type='file'] {
  padding: 4px;
}

.audio-create-check {
  flex-direction: row !important;
  align-items: center;
  gap: 6px !important;
}

.audio-create-check input {
  min-height: 0;
}

.audio-create-error {
  margin: 0;
  color: var(--ed-danger);
  font-size: calc(12px * var(--editor-text-scale, 1));
}

.audio-create-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.audio-create-actions button {
  min-height: 34px;
  padding: 0 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 4px;
  background: var(--ed-surface-4);
  color: var(--ed-text-soft);
  font-size: calc(12px * var(--editor-text-scale, 1)); font-family: system-ui, sans-serif;
  cursor: pointer;
}

.audio-create-actions button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
