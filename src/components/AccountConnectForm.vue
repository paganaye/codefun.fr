<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue'
import jsQR from 'jsqr'
import AppBackButton from '@/components/AppBackButton.vue'
import {
  addIdentityByToken,
  addIdentityFromShareCode,
  normalizeShareCode,
  switchIdentity,
} from '@/game/identity'

const emit = defineEmits<{ back: []; connected: [] }>()
const props = withDefaults(defineProps<{ showBack?: boolean }>(), { showBack: true })

const view = ref<'form' | 'scan'>('form')
const token = ref('')
const error = ref('')
const busy = ref(false)
const scanVideo = ref<HTMLVideoElement | null>(null)
const scanCanvas = ref<HTMLCanvasElement | null>(null)
let scanStream: MediaStream | null = null
let scanFrameHandle = 0
let scanLastTime = 0
let scanStopped = true

async function connect(): Promise<void> {
  if (busy.value) return
  const raw = token.value.trim()
  if (!raw) {
    error.value = 'Paste a token or code first.'
    return
  }
  busy.value = true
  error.value = ''
  const shareCode = normalizeShareCode(raw)
  const result = shareCode
    ? await addIdentityFromShareCode(shareCode)
    : await addIdentityByToken(raw)
  if ('error' in result) {
    busy.value = false
    if (result.error === 'unavailable') {
      error.value = 'Could not reach the server.'
    } else {
      error.value = shareCode
        ? 'That code is not valid or has expired.'
        : 'That token is not valid.'
    }
    return
  }
  if (!switchIdentity(result.identity.id)) {
    busy.value = false
    error.value = 'Could not switch account.'
    return
  }
  emit('connected')
}

function shareCodeFromQr(text: string): string | null {
  const direct = normalizeShareCode(text)
  if (direct) return direct
  try {
    const url = new URL(text.trim())
    const code = url.searchParams.get('account')
    if (code) return normalizeShareCode(code)
  } catch {
    // not a URL
  }
  return null
}

function stopScan(): void {
  scanStopped = true
  if (scanFrameHandle) cancelAnimationFrame(scanFrameHandle)
  scanFrameHandle = 0
  if (scanStream) {
    for (const track of scanStream.getTracks()) track.stop()
    scanStream = null
  }
  if (scanVideo.value) scanVideo.value.srcObject = null
}

async function startScan(): Promise<void> {
  if (busy.value) return
  stopScan()
  error.value = ''
  view.value = 'scan'
  scanStopped = false
  scanLastTime = 0
  await nextTick()
  const video = scanVideo.value
  if (!video) {
    scanStopped = true
    error.value = 'Camera preview is unavailable.'
    return
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    scanStopped = true
    error.value = 'Camera scanning needs HTTPS or localhost. Paste the token instead.'
    return
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' } },
    })
    if (scanStopped || view.value !== 'scan') {
      for (const track of stream.getTracks()) track.stop()
      return
    }
    scanStream = stream
    video.srcObject = stream
    await video.play()
    scanFrameHandle = requestAnimationFrame(scanTick)
  } catch {
    scanStopped = true
    error.value = 'Could not open the camera.'
  }
}

function scanTick(time: number): void {
  if (scanStopped || view.value !== 'scan') return
  scanFrameHandle = requestAnimationFrame(scanTick)
  if (time - scanLastTime < 120) return
  scanLastTime = time
  const video = scanVideo.value
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return
  let canvas = scanCanvas.value
  if (!canvas) {
    canvas = document.createElement('canvas')
    scanCanvas.value = canvas
  }
  const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight))
  canvas.width = Math.round(video.videoWidth * scale)
  canvas.height = Math.round(video.videoHeight * scale)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return
  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  const result = jsQR(image.data, image.width, image.height, {
    inversionAttempts: 'dontInvert',
  })
  if (!result?.data) return
  void handleScannedText(result.data)
}

async function handleScannedText(text: string): Promise<void> {
  stopScan()
  const code = shareCodeFromQr(text)
  if (!code) {
    error.value = 'That QR code is not an account link. Try again.'
    return
  }
  busy.value = true
  error.value = ''
  const result = await addIdentityFromShareCode(code)
  if ('error' in result) {
    busy.value = false
    error.value =
      result.error === 'invalid-code'
        ? 'This share link is invalid or expired.'
        : 'Could not reach the server.'
    return
  }
  if (!switchIdentity(result.identity.id)) {
    busy.value = false
    error.value = 'Could not switch account.'
    return
  }
  emit('connected')
}

function cancelScan(): void {
  if (busy.value) return
  stopScan()
  view.value = 'form'
  error.value = ''
}

onBeforeUnmount(() => {
  stopScan()
})
</script>

<template>
  <template v-if="view === 'form'">
    <form class="account-add" @submit.prevent="connect">
      <label>
        <span>Token or code</span>
        <input
          v-model="token"
          type="text"
          autocomplete="off"
          spellcheck="false"
          autofocus
        />
      </label>
      <p v-if="error" class="account-error" role="alert">{{ error }}</p>
      <div class="account-add-actions">
        <AppBackButton v-if="props.showBack" :disabled="busy" @click="emit('back')" />
        <button class="account-action" type="button" :disabled="busy" @click="startScan">
          Scan QR
        </button>
        <button class="account-action" type="submit" :disabled="busy">
          {{ busy ? 'Connecting...' : 'Connect' }}
        </button>
      </div>
    </form>
    <p class="account-note">
      Paste a token or share code from another device, or scan the QR code.
    </p>
  </template>

  <template v-else>
    <video ref="scanVideo" class="account-scan-video" muted playsinline></video>
    <p class="account-note">Point the camera at the account QR code.</p>
    <p v-if="busy" class="account-note">Connecting account...</p>
    <p v-if="error" class="account-error" role="alert">{{ error }}</p>
    <div class="account-add-actions">
      <AppBackButton :disabled="busy" @click="cancelScan" />
      <button class="account-action" type="button" :disabled="busy" @click="startScan">
        Scan again
      </button>
    </div>
  </template>
</template>

<style scoped>
.account-add {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.account-add label {
  display: flex;
  flex-direction: column;
  gap: 5px;
  color: var(--ed-text-muted);
  font-size: 0.85em;
}

.account-add input {
  min-height: 36px;
  padding: 0 10px;
  border: 1px solid var(--ed-border-control);
  border-radius: 5px;
  background: var(--ed-bg-deep);
  color: var(--ed-text);
  font: inherit;
}

.account-add-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.account-add-actions .account-action {
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--ed-border-accent);
  border-radius: 5px;
  background: var(--ed-button-bg);
  color: var(--ed-text);
  cursor: pointer;
}

.account-error {
  margin: 0;
  color: var(--ed-danger-strong);
}

.account-note {
  margin: 0;
  color: var(--ed-text-muted);
  font-size: 0.85em;
}

.account-scan-video {
  width: 100%;
  max-height: 280px;
  border: 1px solid var(--ed-border-control);
  border-radius: 6px;
  background: #000;
  object-fit: cover;
}

button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
