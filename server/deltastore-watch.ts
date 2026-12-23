import { watch, type FSWatcher } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename, dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Server, Socket } from 'socket.io'
import type { DeltaStore, DeltaStoreNotification } from './deltastore.ts'

const MAX_SUBSCRIPTIONS = 64
const DEBOUNCE_MS = 80
const RECENT_API_MS = 250
const LOCAL_VITE = /^http:\/\/(?:localhost|127\.0\.0\.1):5173(?:\/|$)/

interface WatchSubscription {
  id: string
  socket: Socket
  path: string
  isFile: boolean
  timers: Map<string, NodeJS.Timeout>
  watcher: FSWatcher | null
}

interface WatchAck {
  ok: boolean
  subscriptionId?: string
  path?: string
  removed?: number
  error?: string
}

interface WatchOptions {
  devWatch?: boolean
  onExternalChange?: (change: { path: string; event: string; exists: boolean }) => void
}

function errorCode(error: unknown): string {
  return typeof (error as NodeJS.ErrnoException)?.code === 'string'
    ? (error as NodeJS.ErrnoException).code!
    : ''
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function normalizeEventName(filename: string | Buffer | null | undefined): string {
  if (filename === null || filename === undefined) return ''
  const text = Buffer.isBuffer(filename) ? filename.toString('utf8') : String(filename)
  return text.replace(/\\/g, '/')
}

function isLocalViteSocket(socket: Socket): boolean {
  const origin = String(socket.handshake.headers?.origin ?? '')
  const referer = String(socket.handshake.headers?.referer ?? '')
  return LOCAL_VITE.test(origin) || LOCAL_VITE.test(referer)
}

function matchesSubscription(subscription: WatchSubscription, changedPath: string): boolean {
  if (subscription.isFile) return subscription.path === changedPath
  return dirname(changedPath) === subscription.path
}

/**
 * Socket-scoped, non-recursive watching for DeltaStore paths.
 *
 * DeltaStore API mutations emit semantic events directly. The fs.watch fallback
 * only exists in local development served from http://localhost:5173 and is
 * used for manual/external edits.
 */
export function attachDeltaStoreWatch(
  io: Server,
  store: DeltaStore,
  options: WatchOptions = {},
): { notify: (payload: DeltaStoreNotification) => void } {
  const devWatchEnabled = options.devWatch === true
  const subscriptions = new Map<string, WatchSubscription>()
  const recentApiChanges = new Map<string, number>()

  function dropExpiredApiChanges(now: number): void {
    for (const [path, at] of recentApiChanges) {
      if (now - at > RECENT_API_MS) recentApiChanges.delete(path)
    }
    if (recentApiChanges.size > 500) {
      const oldest = recentApiChanges.keys().next().value
      if (oldest !== undefined) recentApiChanges.delete(oldest)
    }
  }

  function closeSubscription(id: string): boolean {
    const subscription = subscriptions.get(id)
    if (!subscription) return false
    subscriptions.delete(id)
    for (const timer of subscription.timers.values()) clearTimeout(timer)
    subscription.timers.clear()
    subscription.watcher?.close()
    return true
  }

  function closeSocketSubscriptions(socket: Socket): void {
    for (const [id, subscription] of [...subscriptions]) {
      if (subscription.socket === socket) closeSubscription(id)
    }
  }

  function notify(payload: DeltaStoreNotification): void {
    if (!payload || typeof payload.path !== 'string' || !payload.path) return
    const now = Date.now()
    dropExpiredApiChanges(now)
    recentApiChanges.set(payload.path, now)
    if (payload.resource === 'file') {
      recentApiChanges.set(`${payload.path}.json`, now)
    }

    const revision = Number.isInteger(payload.revision) ? payload.revision : null
    const change = payload.change && typeof payload.change === 'object'
      ? payload.change
      : null
    if (!change) return

    for (const [id, subscription] of subscriptions) {
      if (!matchesSubscription(subscription, payload.path)) continue
      subscription.socket.emit('deltastore-changed', {
        subscriptionId: id,
        path: payload.path,
        revision,
        change,
        actor: payload.actor ?? null,
        at: new Date().toISOString(),
      })
    }
  }

  function startDevWatcher(subscription: WatchSubscription): void {
    if (!devWatchEnabled || !isLocalViteSocket(subscription.socket)) return
    const { file, clean } = store.filePath(subscription.path)
    const isFile = subscription.isFile
    const watchTarget = isFile ? dirname(file) : file
    const watchedName = isFile ? basename(clean) : ''

    const watcher = watch(watchTarget, { recursive: false }, (eventType, filename) => {
      const name = normalizeEventName(filename)
      if (name.endsWith('.tmp')) return
      if (isFile && name && name !== watchedName) return
      if (!isFile && !name) return
      const changedPath = isFile ? clean : `${clean}/${name}`

      const previous = subscription.timers.get(changedPath)
      if (previous) clearTimeout(previous)
      subscription.timers.set(
        changedPath,
        setTimeout(async () => {
          subscription.timers.delete(changedPath)
          if (!subscription.socket.connected || !subscriptions.has(subscription.id)) return
          const now = Date.now()
          const recent = recentApiChanges.get(changedPath)
          if (recent !== undefined && now - recent <= RECENT_API_MS) return

          let exists = true
          try {
            await stat(store.filePath(changedPath).file)
          } catch (error) {
            if (errorCode(error) === 'ENOENT') exists = false
            else return
          }
          subscription.socket.emit('deltastore-changed', {
            subscriptionId: subscription.id,
            path: changedPath,
            revision: null,
            change: { type: 'external', event: eventType, exists },
            actor: null,
            at: new Date().toISOString(),
          })
          options.onExternalChange?.({ path: changedPath, event: eventType, exists })
        }, DEBOUNCE_MS),
      )
    })

    watcher.on('error', (error: Error) => {
      if (!subscription.socket.connected) return
      subscription.socket.emit('deltastore-watch-error', {
        subscriptionId: subscription.id,
        error: error.message,
      })
    })
    subscription.watcher = watcher
  }

  io.on('connection', (socket: Socket) => {
    socket.on(
      'deltastore-watch',
      async (payload: { path?: unknown } | undefined, ack?: (result: WatchAck) => void) => {
        const reply = typeof ack === 'function' ? ack : () => {}
        try {
          if (subscriptions.size >= MAX_SUBSCRIPTIONS) {
            reply({ ok: false, error: 'too many subscriptions' })
            return
          }
          const relative = typeof payload?.path === 'string' ? payload.path.trim() : ''
          if (!relative) {
            reply({ ok: false, error: 'path is required' })
            return
          }

          const { file, clean } = store.filePath(relative)
          let info
          try {
            info = await stat(file)
          } catch (error) {
            if (errorCode(error) === 'ENOENT') {
              reply({ ok: false, error: 'path not found' })
              return
            }
            throw error
          }

          const isFile = info.isFile()
          if (!isFile && !info.isDirectory()) {
            reply({ ok: false, error: 'path must be a file or directory' })
            return
          }

          const subscriptionId = randomUUID()
          const subscription: WatchSubscription = {
            id: subscriptionId,
            socket,
            path: clean,
            isFile,
            timers: new Map(),
            watcher: null,
          }
          subscriptions.set(subscriptionId, subscription)
          startDevWatcher(subscription)
          reply({ ok: true, subscriptionId, path: clean })
        } catch (error) {
          reply({ ok: false, error: errorMessage(error) || 'watch failed' })
        }
      },
    )

    socket.on(
      'deltastore-unwatch',
      (payload: { all?: unknown; subscriptionId?: unknown } | undefined, ack?: (result: WatchAck) => void) => {
        const reply = typeof ack === 'function' ? ack : () => {}
        if (payload?.all === true) {
          let removed = 0
          for (const [id, subscription] of [...subscriptions]) {
            if (subscription.socket !== socket) continue
            if (closeSubscription(id)) removed += 1
          }
          reply({ ok: true, removed })
          return
        }
        const subscriptionId = typeof payload?.subscriptionId === 'string' ? payload.subscriptionId : ''
        if (!subscriptionId) {
          reply({ ok: false, error: 'subscriptionId is required' })
          return
        }
        const subscription = subscriptions.get(subscriptionId)
        if (!subscription || subscription.socket !== socket) {
          reply({ ok: false, error: 'subscription not found' })
          return
        }
        closeSubscription(subscriptionId)
        reply({ ok: true })
      },
    )

    socket.on('disconnect', () => closeSocketSubscriptions(socket))
  })

  return { notify }
}
