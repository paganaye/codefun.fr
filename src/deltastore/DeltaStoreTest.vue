<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { io, type Socket } from 'socket.io-client'
import { bootDone } from '@/boot'
import { setAppTitle } from '@/pageTitle'

type Resource = 'json' | 'file' | 'list'
type Method = 'GET' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD'

interface ApiChoice {
  key: string
  method: Method
  resource: Resource
  description: string
}

interface NotificationEntry {
  id: number
  at: string
  event: string
  payload: string
}

interface WatchAck {
  ok: boolean
  subscriptionId?: string
  path?: string
  error?: string
  removed?: number
}

interface Subscription {
  id: string
  path: string
}

const choices: ApiChoice[] = [
  { key: 'json-get', method: 'GET', resource: 'json', description: 'Read a JSON file and its revision.' },
  { key: 'json-put', method: 'PUT', resource: 'json', description: 'Create or replace a full JSON file.' },
  { key: 'json-patch', method: 'PATCH', resource: 'json', description: 'Apply JSON Pointer operations.' },
  { key: 'json-delete', method: 'DELETE', resource: 'json', description: 'Delete a JSON file.' },
  { key: 'file-get', method: 'GET', resource: 'file', description: 'Download a raw file.' },
  { key: 'file-head', method: 'HEAD', resource: 'file', description: 'Read only revision and size.' },
  { key: 'file-put', method: 'PUT', resource: 'file', description: 'Upload a raw file, optional If-Match.' },
  { key: 'file-delete', method: 'DELETE', resource: 'file', description: 'Delete a raw file and its companion.' },
  { key: 'list-get', method: 'GET', resource: 'list', description: 'List direct children of a directory.' },
]

const choiceKey = ref('json-get')
const path = ref('demo/doc.json')
const ifMatch = ref('')
const jsonBody = ref('')
const rawText = ref('hello\n')
const pickedFile = ref<HTMLInputElement | null>(null)
const busy = ref(false)
const responseStatus = ref('')
const responseHeaders = ref('')
const responseBody = ref('')
const error = ref('')

const notifications = ref<NotificationEntry[]>([])
const socketStatus = ref<'connecting' | 'connected' | 'disconnected'>('connecting')
const watchPath = ref('demo/doc.json')
const watchError = ref('')
const subscriptions = ref<Subscription[]>([])
let socket: Socket | null = null
let nextNotificationId = 1

const choice = computed(() => choices.find((item) => item.key === choiceKey.value) ?? choices[0]!)
const isJsonBody = computed(() => choice.value.resource === 'json' && (choice.value.method === 'PUT' || choice.value.method === 'PATCH'))
const isFilePut = computed(() => choice.value.resource === 'file' && choice.value.method === 'PUT')
const isFilePutWithIfMatch = computed(() => isFilePut.value)

function defaultsFor(key: string): void {
  const selected = choices.find((item) => item.key === key) ?? choices[0]!
  if (selected.resource === 'list') {
    path.value = 'demo'
  } else if (selected.resource === 'json') {
    path.value = 'demo/doc.json'
    jsonBody.value = selected.method === 'PUT'
      ? JSON.stringify({ baseRevision: null, content: { counter: 0, cells: {} } }, null, 2)
      : selected.method === 'PATCH'
        ? JSON.stringify({
            baseRevision: 1,
            operations: [{ op: 'set', path: '/counter', value: 1 }],
          }, null, 2)
        : ''
  } else {
    path.value = 'demo/upload.bin'
  }
  ifMatch.value = ''
  responseStatus.value = ''
  responseHeaders.value = ''
  responseBody.value = ''
  error.value = ''
}

function selectChoice(): void {
  defaultsFor(choiceKey.value)
}

function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

function apiOptionLabel(item: ApiChoice): string {
  const prefix = `${item.method} /api/deltastore/${item.resource}`
  return `${prefix.padEnd(30, '\u00a0')} - ${item.description}`
}

function formatNotificationPayload(args: unknown[]): string {
  const value = args.length <= 1 ? args[0] : args
  try {
    const text = JSON.stringify(value, null, 2)
    return text.length > 8000 ? `${text.slice(0, 8000)}\n...` : text
  } catch {
    return String(value)
  }
}

function pushNotification(event: string, payload: string): void {
  notifications.value.unshift({
    id: nextNotificationId++,
    at: new Date().toLocaleTimeString(),
    event,
    payload,
  })
  if (notifications.value.length > 100) notifications.value.length = 100
}

function clearNotifications(): void {
  notifications.value = []
}

function simulateNetworkCut(): void {
  if (!socket) return
  pushNotification('simulate.network-cut', '{}')
  const manager = socket.io as unknown as { engine?: { close?: () => void } }
  if (manager.engine?.close) {
    manager.engine.close()
  } else {
    socket.connect()
  }
}

function connectNotifications(): void {
  socketStatus.value = 'connecting'
  socket = io({
    path: '/api/socket.io',
    transports: ['websocket', 'polling'],
    tryAllTransports: true,
  })
  socket.on('connect', () => {
    socketStatus.value = 'connected'
    pushNotification('socket.connect', JSON.stringify({ id: socket?.id ?? '' }, null, 2))
  })
  socket.on('disconnect', (reason: string) => {
    socketStatus.value = 'disconnected'
    subscriptions.value = []
    pushNotification('socket.disconnect', JSON.stringify({ reason }, null, 2))
  })
  socket.on('connect_error', (caught: Error) => {
    socketStatus.value = 'disconnected'
    pushNotification('socket.connect_error', JSON.stringify({ message: caught.message }, null, 2))
  })
  socket.onAny((event: string, ...args: unknown[]) => {
    pushNotification(event, formatNotificationPayload(args))
  })
}

function watchPathNow(): void {
  if (!socket?.connected) {
    watchError.value = 'socket is not connected'
    return
  }
  const target = watchPath.value.trim()
  if (!target) {
    watchError.value = 'path is required'
    return
  }
  watchError.value = ''
  socket.emit('deltastore-watch', { path: target }, (result: WatchAck) => {
    pushNotification('deltastore-watch-ack', formatJson(result))
    if (!result?.ok || !result.subscriptionId || !result.path) {
      watchError.value = result?.error ?? 'watch failed'
      return
    }
    subscriptions.value.push({ id: result.subscriptionId, path: result.path })
  })
}

function unwatchSubscription(subscriptionId: string): void {
  if (!socket?.connected) {
    watchError.value = 'socket is not connected'
    return
  }
  socket.emit('deltastore-unwatch', { subscriptionId }, (result: WatchAck) => {
    pushNotification('deltastore-unwatch-ack', formatJson(result))
    if (result?.ok) {
      subscriptions.value = subscriptions.value.filter((item) => item.id !== subscriptionId)
    } else {
      watchError.value = result?.error ?? 'unwatch failed'
    }
  })
}

function unwatchAll(): void {
  if (!socket?.connected) {
    watchError.value = 'socket is not connected'
    return
  }
  socket.emit('deltastore-unwatch', { all: true }, (result: WatchAck) => {
    pushNotification('deltastore-unwatch-ack', formatJson(result))
    if (result?.ok) {
      subscriptions.value = []
    } else {
      watchError.value = result?.error ?? 'unwatch failed'
    }
  })
}

async function send(): Promise<void> {
  error.value = ''
  busy.value = true
  responseStatus.value = ''
  responseHeaders.value = ''
  responseBody.value = ''

  try {
    const selected = choice.value
    const targetPath = path.value.trim()
    if (!targetPath) throw new Error('path is required')

    const url = `/api/deltastore/${selected.resource}?path=${encodeURIComponent(targetPath)}`
    const init: RequestInit = { method: selected.method, cache: 'no-store' }
    const headers: Record<string, string> = {}

    if (selected.resource === 'json' && (selected.method === 'PUT' || selected.method === 'PATCH')) {
      let body: unknown
      try {
        body = JSON.parse(jsonBody.value) as unknown
      } catch {
        throw new Error('invalid JSON body')
      }
      headers['content-type'] = 'application/json'
      init.body = JSON.stringify(body)
    }

    if (selected.resource === 'file' && selected.method === 'PUT') {
      headers['content-type'] = 'application/octet-stream'
      if (ifMatch.value.trim()) headers['if-match'] = ifMatch.value.trim()
      const file = pickedFile.value?.files?.[0]
      init.body = file
        ? await file.arrayBuffer()
        : new TextEncoder().encode(rawText.value)
    }

    init.headers = headers
    const response = await fetch(url, init)

    responseStatus.value = `${response.status} ${response.statusText}`
    responseHeaders.value = [...response.headers.entries()]
      .map(([name, value]) => `${name}: ${value}`)
      .join('\n')

    if (selected.method === 'HEAD') {
      responseBody.value = '(no body)'
      return
    }

    const contentType = response.headers.get('content-type') ?? ''
    if (contentType.includes('application/json')) {
      const text = await response.text()
      try {
        responseBody.value = formatJson(JSON.parse(text) as unknown)
      } catch {
        responseBody.value = text
      }
    } else {
      const bytes = new Uint8Array(await response.arrayBuffer())
      const text = new TextDecoder().decode(bytes)
      const printable = bytes.length > 0 && /^[\x09\x0a\x0d\x20-\x7e]*$/.test(text)
      responseBody.value = printable
        ? text
        : `(${bytes.length} binary bytes)\n${[...bytes.slice(0, 128)].map((byte) => byte.toString(16).padStart(2, '0')).join(' ')}`
    }
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : String(caught)
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  setAppTitle('DeltaStore')
  bootDone()
  defaultsFor(choiceKey.value)
  connectNotifications()
})

onBeforeUnmount(() => {
  socket?.close()
  socket = null
})
</script>

<template>
  <main class="deltastore-test">
    <header>
      <h1>DeltaStore API</h1>
      <p class="muted">Direct call to all 9 API methods with your own parameters.</p>
    </header>

    <section class="card">
      <h2>Request</h2>

      <div class="field">
        <label for="ds-choice">API</label>
        <select id="ds-choice" v-model="choiceKey" @change="selectChoice">
          <option v-for="item in choices" :key="item.key" :value="item.key">
            {{ apiOptionLabel(item) }}
          </option>
        </select>
      </div>

      <div class="field">
        <label for="ds-path">path</label>
        <input id="ds-path" v-model="path" placeholder="demo/doc.json">
      </div>

      <div v-if="isFilePutWithIfMatch" class="field">
        <label for="ds-if-match">If-Match, optional</label>
        <input id="ds-if-match" v-model="ifMatch" placeholder="integer revision">
      </div>

      <div v-if="isJsonBody" class="field">
        <label for="ds-json-body">JSON body</label>
        <textarea id="ds-json-body" v-model="jsonBody" spellcheck="false"></textarea>
      </div>

      <template v-if="isFilePut">
        <div class="field">
          <label for="ds-file">File, optional</label>
          <input id="ds-file" ref="pickedFile" type="file">
        </div>
        <div class="field">
          <label for="ds-raw">Text content when no file is selected</label>
          <textarea id="ds-raw" v-model="rawText" spellcheck="false"></textarea>
        </div>
      </template>

      <div class="row">
        <button :disabled="busy" @click="send">{{ busy ? 'Sending...' : 'Send' }}</button>
        <span v-if="error" class="error">{{ error }}</span>
      </div>
    </section>

    <section class="card">
      <h2>Response</h2>
      <div class="field">
        <label>Status</label>
        <pre>{{ responseStatus || '-' }}</pre>
      </div>
      <div class="field">
        <label>Headers</label>
        <pre>{{ responseHeaders || '-' }}</pre>
      </div>
      <div class="field">
        <label>Body</label>
        <pre>{{ responseBody || '-' }}</pre>
      </div>
    </section>

    <section class="card">
      <h2>Notifications socket.io</h2>
      <div class="row notifications-toolbar">
        <span class="status" :class="socketStatus">{{ socketStatus }}</span>
        <button @click="simulateNetworkCut">Simulate cut + reconnect</button>
        <button @click="clearNotifications">Clear notifications</button>
      </div>

      <div class="field">
        <label for="ds-watch-path">Watch path, non-recursive</label>
        <div class="row">
          <input id="ds-watch-path" v-model="watchPath" placeholder="demo/doc.json">
          <button @click="watchPathNow">Watch</button>
          <button @click="unwatchAll">Unwatch all</button>
        </div>
        <span v-if="watchError" class="error">{{ watchError }}</span>
      </div>

      <div v-if="subscriptions.length" class="subscriptions">
        <div v-for="item in subscriptions" :key="item.id" class="subscription">
          <code>{{ item.path }}</code>
          <span class="muted">{{ item.id }}</span>
          <button @click="unwatchSubscription(item.id)">Unwatch</button>
        </div>
      </div>

      <p class="muted">All events received from the server on the existing socket.</p>
      <div v-if="notifications.length" class="notifications">
        <article v-for="item in notifications" :key="item.id" class="notification">
          <div class="notification-head">
            <strong>{{ item.event }}</strong>
            <span class="muted">{{ item.at }}</span>
          </div>
          <pre>{{ item.payload }}</pre>
        </article>
      </div>
      <p v-else class="muted">No notification received.</p>
    </section>
  </main>
</template>

<style scoped>
.deltastore-test {
  width: 100%;
  height: 100%;
  overflow: auto;
  box-sizing: border-box;
  padding: 24px;
  background: #10131a;
  color: #e6e9f2;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
header, .card { max-width: 1080px; margin: 0 auto 18px; }
h1 { margin: 0; font-size: 22px; }
h2 { margin: 0 0 12px; font-size: 15px; color: #9fb0d0; }
.card { border: 1px solid #2c3445; border-radius: 8px; padding: 16px; background: #171b24; }
.field { display: grid; gap: 5px; margin-bottom: 12px; }
label { color: #9fb0d0; font-size: 12px; }
.row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
input, select, textarea, button {
  font: inherit;
  color: #e6e9f2;
  background: #222938;
  border: 1px solid #3b465e;
  border-radius: 5px;
  padding: 7px 10px;
}
textarea { min-height: 150px; resize: vertical; }
button { cursor: pointer; }
button:hover { background: #2c3650; }
button:disabled { opacity: 0.5; cursor: wait; }
pre { margin: 0; padding: 10px; overflow: auto; white-space: pre-wrap; word-break: break-word; background: #0f1218; border: 1px solid #2c3445; border-radius: 5px; }
.muted { color: #8794ad; font-size: 12px; }
.error { color: #ff8f8f; font-size: 12px; }
.status { border-radius: 999px; padding: 3px 9px; font-size: 12px; border: 1px solid #3b465e; }
.status.connected { color: #8df0a7; border-color: #2f7d43; }
.status.connecting { color: #ffd479; border-color: #80652c; }
.status.disconnected { color: #ff8f8f; border-color: #863939; }
.notifications-toolbar { margin-bottom: 10px; }
.notifications { display: grid; gap: 10px; max-height: 520px; overflow: auto; }
.notification { border: 1px solid #2c3445; border-radius: 5px; padding: 10px; background: #0f1218; }
.notification-head { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
.notification pre { padding: 0; border: 0; background: transparent; }
.subscriptions { display: grid; gap: 6px; margin-bottom: 12px; }
.subscription { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 6px 8px; border: 1px solid #2c3445; border-radius: 5px; background: #0f1218; }
.subscription button { padding: 3px 8px; font-size: 12px; }
</style>
