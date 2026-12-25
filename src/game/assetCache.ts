/**
 * Client-side asset cache backed by IndexedDB.
 *
 * The server only exposes file mtime versions. The client sends the list of
 * files it needs with the versions it already has, and receives only the
 * changed files. Unchanged files are served from the local cache.
 */
import { withGameVersion } from './gameVersion'

const DB_NAME = 'codefun-asset-cache'
const STORE_NAME = 'files'
const DB_VERSION = 1

interface CachedAsset {
  key: string
  gameId: string
  path: string
  mtimeMs: number
  blob: Blob
}

interface SyncResponseFile {
  path: string
  state: 'unchanged' | 'changed' | 'missing'
  mtimeMs?: number
  content?: string
  mime?: string
}

interface SyncResponse {
  files?: SyncResponseFile[]
}

const blobUrls = new Map<string, string>()

function cacheKey(gameId: string, path: string): string {
  return `${gameId}:${path}`
}

function assetUrl(gameId: string, path: string): string {
  const encoded = path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  return `/api/games/${encodeURIComponent(gameId)}/assets/${encoded}`
}

/** Resolves a game asset URL to its cached blob URL when available. */
export function resolveAssetUrl(url: string): string {
  const versioned = withGameVersion(url)
  return blobUrls.get(versioned) ?? versioned
}

/** Asset paths needed to load the given tile ids (metadata, PNG and shadow). */
export function tileAssetPaths(ids: Iterable<string>): string[] {
  const paths: string[] = []
  for (const id of new Set(ids)) {
    paths.push(`tiles/${id}.json`, `tiles/${id}.png`, `tiles/${id}.shadow.png`)
  }
  return paths
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch {
      resolve(null)
      return
    }
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' })
        store.createIndex('gameId', 'gameId')
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => resolve(null)
    request.onblocked = () => resolve(null)
  })
}

async function readGameEntries(gameId: string): Promise<Map<string, CachedAsset>> {
  const db = await openDb()
  if (!db) return new Map()
  return new Promise((resolve) => {
    try {
      const transaction = db.transaction(STORE_NAME, 'readonly')
      const request = transaction.objectStore(STORE_NAME).index('gameId').getAll(gameId)
      request.onsuccess = () => {
        const entries = new Map<string, CachedAsset>()
        for (const entry of request.result as CachedAsset[]) entries.set(entry.path, entry)
        resolve(entries)
      }
      request.onerror = () => resolve(new Map())
      transaction.oncomplete = () => db.close()
      transaction.onerror = () => {
        db.close()
        resolve(new Map())
      }
    } catch {
      db.close()
      resolve(new Map())
    }
  })
}

async function applyCacheChanges(
  gameId: string,
  updates: Array<{ path: string; mtimeMs: number; blob: Blob }>,
  removals: string[],
): Promise<void> {
  if (!updates.length && !removals.length) return
  const db = await openDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const transaction = db.transaction(STORE_NAME, 'readwrite')
      const store = transaction.objectStore(STORE_NAME)
      for (const update of updates) {
        store.put({
          key: cacheKey(gameId, update.path),
          gameId,
          path: update.path,
          mtimeMs: update.mtimeMs,
          blob: update.blob,
        } satisfies CachedAsset)
      }
      for (const path of removals) store.delete(cacheKey(gameId, path))
      transaction.oncomplete = () => {
        db.close()
        resolve()
      }
      transaction.onerror = () => {
        db.close()
        resolve()
      }
      transaction.onabort = () => {
        db.close()
        resolve()
      }
    } catch {
      db.close()
      resolve()
    }
  })
}

function registerBlob(gameId: string, path: string, blob: Blob): void {
  const url = withGameVersion(assetUrl(gameId, path))
  const previous = blobUrls.get(url)
  if (previous) URL.revokeObjectURL(previous)
  blobUrls.set(url, URL.createObjectURL(blob))
}

function unregisterBlob(gameId: string, path: string): void {
  const url = withGameVersion(assetUrl(gameId, path))
  const previous = blobUrls.get(url)
  if (previous) URL.revokeObjectURL(previous)
  blobUrls.delete(url)
}

function base64ToBlob(content: string, mime: string): Blob {
  const binary = atob(content)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return new Blob([bytes], { type: mime })
}

function useCachedEntry(
  gameId: string,
  path: string,
  cached: Map<string, CachedAsset>,
  available: Set<string>,
): void {
  const entry = cached.get(path)
  if (!entry) return
  registerBlob(gameId, path, entry.blob)
  available.add(path)
}

/** Registers cached blob URLs without contacting the server. */
export async function preloadGameAssets(
  gameId: string,
  paths?: Iterable<string>,
): Promise<Set<string>> {
  const cached = await readGameEntries(gameId)
  const wanted = paths ? new Set(paths) : null
  const available = new Set<string>()
  for (const [path, entry] of cached) {
    if (wanted && !wanted.has(path)) continue
    registerBlob(gameId, path, entry.blob)
    available.add(path)
  }
  return available
}

/**
 * Synchronises the given asset paths with the server and registers cached
 * blob URLs for the files the runtime is about to load.
 */
export async function syncGameAssets(gameId: string, paths: string[]): Promise<Set<string>> {
  const requested = [...new Set(paths)]
  const available = new Set<string>()
  if (!requested.length) return available
  const cached = await readGameEntries(gameId)
  let response: Response | null = null
  try {
    response = await fetch(withGameVersion(`/api/games/${encodeURIComponent(gameId)}/assets/sync`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        files: requested.map((path) => ({
          path,
          mtimeMs: cached.get(path)?.mtimeMs ?? null,
        })),
      }),
    })
  } catch {
    response = null
  }
  if (!response?.ok) {
    for (const path of requested) useCachedEntry(gameId, path, cached, available)
    return available
  }
  let data: SyncResponse | null = null
  try {
    data = (await response.json()) as SyncResponse
  } catch {
    data = null
  }
  if (!data || !Array.isArray(data.files)) {
    for (const path of requested) useCachedEntry(gameId, path, cached, available)
    return available
  }
  const requestedSet = new Set(requested)
  const updates: Array<{ path: string; mtimeMs: number; blob: Blob }> = []
  const removals: string[] = []
  for (const file of data.files) {
    if (!file || typeof file.path !== 'string' || !requestedSet.has(file.path)) continue
    if (file.state === 'missing') {
      removals.push(file.path)
      unregisterBlob(gameId, file.path)
      continue
    }
    if (file.state === 'unchanged') {
      useCachedEntry(gameId, file.path, cached, available)
      continue
    }
    if (file.state !== 'changed' || typeof file.content !== 'string' || typeof file.mtimeMs !== 'number') {
      continue
    }
    const blob = base64ToBlob(file.content, file.mime ?? 'application/octet-stream')
    updates.push({ path: file.path, mtimeMs: file.mtimeMs, blob })
    registerBlob(gameId, file.path, blob)
    available.add(file.path)
  }
  await applyCacheChanges(gameId, updates, removals)
  return available
}
