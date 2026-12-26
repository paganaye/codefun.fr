import { randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, join, resolve, sep } from 'node:path'
import {
  applyJsonOperations,
  deepEqualJson,
  serializeJsonFile,
  type DeltaStoreBinaryCompanion,
  type DeltaStoreJsonEnvelope,
  type DeltaStoreOperation,
  type JsonValue,
} from '../shared/deltastore.ts'

const MAX_JSON_BODY = 2 * 1024 * 1024
const MAX_FILE_BODY = 32 * 1024 * 1024

export interface DeltaStoreErrorOptions {
  status?: number
  code?: string
  revision?: number | null
}

export interface DeltaStoreJsonState {
  file: string
  revision: number
  content: JsonValue
  binary: boolean
}

export interface DeltaStoreBinaryState {
  file: string
  bytes: Buffer
  revision: number
  content: JsonValue | undefined
}

export interface DeltaStoreDirectoryEntry {
  name: string
  path: string
  kind: 'file' | 'directory' | 'other'
  revision: number | null
  size?: number
}

export interface DeltaStoreDirectoryListing {
  path: string
  entries: DeltaStoreDirectoryEntry[]
}

export interface DeltaStoreSnapshotFile {
  path: string
  kind: 'json' | 'binary'
  revision: number
  size?: number
}

export interface DeltaStoreSnapshotDirectory {
  format: 'deltastore-snapshot@1'
  version: number
  scope: string
  key?: string
  parent: number | null
  createdAt: string
  files: Record<string, DeltaStoreSnapshotFile>
  metadata?: JsonValue
}

export interface DeltaStoreSnapshotSummary {
  version: number
  scope: string
  key?: string
  parent: number | null
  createdAt: string
  fileCount: number
  metadata?: JsonValue
}

export interface SaveSnapshotOptions {
  /** Subtree to snapshot. Empty/absent means the whole store. */
  scope?: string
  /** Storage name under the snapshot root. Defaults to the scope path. */
  key?: string
  /** Reuse previous physical files for unchanged entries. Defaults to true. */
  canReferencePreviousSnapshots?: boolean
  /** Optional caller metadata stored with the snapshot. */
  metadata?: JsonValue
}

export interface SaveSnapshotResult extends DeltaStoreSnapshotSummary {
  files: Record<string, DeltaStoreSnapshotFile>
  changed: string[]
  unchanged: string[]
  deleted: string[]
}

export interface DeltaStoreSnapshotDiff {
  changed: string[]
  unchanged: string[]
  deleted: string[]
  hasChanges: boolean
}

export interface DeltaStoreNotification {
  resource?: 'json' | 'file'
  method?: string
  path: string
  revision?: number | null
  created?: boolean
  applied?: boolean
  size?: number
  actor?: unknown
  change?: Record<string, unknown>
}

export interface DeltaStoreAuthorizeContext {
  actor: unknown
  method: string | undefined
  resource: string
  path: string
}

export type DeltaStoreAuthorize = (context: DeltaStoreAuthorizeContext) => boolean
export type DeltaStoreNotify = (payload: DeltaStoreNotification) => void

export class DeltaStoreError extends Error {
  status: number
  code: string
  revision: number | null | undefined

  constructor(message: string, options: DeltaStoreErrorOptions = {}) {
    super(message)
    this.name = 'DeltaStoreError'
    this.status = options.status ?? 400
    this.code = options.code ?? ''
    this.revision = options.revision
  }
}

function fail(message: string, options: DeltaStoreErrorOptions = {}): never {
  throw new DeltaStoreError(message, options)
}

function normalizeIfMatch(value: string | string[] | undefined): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed === '*') return '*'
  return trimmed.replace(/^W\//, '').replace(/^"|"$/g, '')
}

function assertRelativePath(relative: string): string {
  if (typeof relative !== 'string' || relative.length === 0) {
    fail('path is required')
  }
  if (relative.includes('\0') || relative.includes('\\') || relative.startsWith('/')) {
    fail('invalid file path')
  }
  const segments = relative.split('/')
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    fail('invalid file path')
  }
  return segments.join('/')
}

async function readBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    size += bytes.length
    if (size > maxBytes) {
      fail('request body too large', { status: 413 })
    }
    chunks.push(bytes)
  }
  return Buffer.concat(chunks)
}

async function readJsonBody(req: IncomingMessage): Promise<any> {
  const bytes = await readBody(req, MAX_JSON_BODY)
  if (!bytes.length) fail('JSON body required')
  try {
    return JSON.parse(bytes.toString('utf8'))
  } catch {
    fail('invalid JSON body')
  }
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string | number> = {},
): void {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
    ...extraHeaders,
  })
  res.end(text)
}

function sendEmpty(
  res: ServerResponse,
  status: number,
  extraHeaders: Record<string, string | number> = {},
): void {
  res.writeHead(status, { 'cache-control': 'no-store', ...extraHeaders })
  res.end()
}

function sendBytes(
  res: ServerResponse,
  status: number,
  bytes: Buffer,
  extraHeaders: Record<string, string | number> = {},
): void {
  res.writeHead(status, {
    'content-type': 'application/octet-stream',
    'content-length': bytes.length,
    'cache-control': 'no-store',
    ...extraHeaders,
  })
  res.end(bytes)
}

function methodNotAllowed(res: ServerResponse, allow: string): void {
  sendJson(res, 405, { error: 'method not allowed', code: 'method_not_allowed' }, { allow })
}

function errorCode(error: unknown): string {
  return typeof (error as NodeJS.ErrnoException)?.code === 'string'
    ? (error as NodeJS.ErrnoException).code!
    : ''
}


function normalizeSnapshotScope(raw: unknown): string {
  if (raw === undefined || raw === null || raw === '') return ''
  if (typeof raw !== 'string') fail('snapshot scope must be a string')
  const clean = assertRelativePath(raw)
  if (clean === '_snapshots' || clean.startsWith('_snapshots/')) {
    fail('cannot snapshot reserved _snapshots namespace')
  }
  return clean
}

function normalizeSnapshotKey(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) fail('snapshot key must be a non-empty string')
  return assertRelativePath(raw.trim())
}

export class DeltaStore {
  readonly root: string
  readonly snapshotRoot: string
  readonly locks = new Map<string, Promise<unknown>>()
  private readonly snapshotStore: DeltaStore | null
  private writeTail: Promise<void> = Promise.resolve()

  constructor(
    root: string,
    options: { snapshotRoot?: string; internalStore?: boolean } = {},
  ) {
    this.root = resolve(root)
    this.snapshotRoot = resolve(options.snapshotRoot ?? join(this.root, '_snapshots'))
    this.snapshotStore = options.internalStore
      ? null
      : new DeltaStore(this.snapshotRoot, { internalStore: true })
  }

  async init(): Promise<void> {
    await mkdir(this.root, { recursive: true })
  }

  private snapshots(): DeltaStore {
    if (!this.snapshotStore) fail('snapshot store is unavailable')
    return this.snapshotStore
  }

  /** Serialises every mutation and snapshot so snapshots cannot interleave with writes. */
  private async withWriteLock<T>(task: () => Promise<T>): Promise<T> {
    const previous = this.writeTail
    let release!: () => void
    const current = new Promise<void>((resolve) => {
      release = resolve
    })
    this.writeTail = previous.then(() => current)
    await previous
    try {
      return await task()
    } finally {
      release()
    }
  }

  filePath(relative: string): { file: string; clean: string } {
    const clean = assertRelativePath(relative)
    const file = resolve(this.root, clean)
    if (!file.startsWith(this.root + sep)) fail('invalid file path')
    return { file, clean }
  }

  directoryPath(relative: string): { file: string; clean: string } {
    if (relative === '' || relative === '.') return { file: this.root, clean: '' }
    return this.filePath(relative)
  }

  async withLock<T>(clean: string, task: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(clean) ?? Promise.resolve()
    const run = previous.then(task, task)
    const stored = run.catch(() => {})
    this.locks.set(clean, stored)
    try {
      return await run
    } finally {
      if (this.locks.get(clean) === stored) this.locks.delete(clean)
    }
  }

  async readBytes(file: string): Promise<Buffer | null> {
    try {
      return await readFile(file)
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return null
      throw error
    }
  }

  async removeEmptyParents(file: string): Promise<void> {
    let directory = dirname(file)
    while (directory !== this.root && directory.startsWith(this.root + sep)) {
      try {
        await rmdir(directory)
      } catch (error) {
        const code = errorCode(error)
        if (code === 'ENOENT' || code === 'ENOTEMPTY' || code === 'EEXIST') return
        throw error
      }
      directory = dirname(directory)
    }
  }

  async writeAtomic(file: string, bytes: Buffer): Promise<void> {
    await mkdir(dirname(file), { recursive: true })
    const temp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
    try {
      await writeFile(temp, bytes)
      await rename(temp, file)
    } catch (error) {
      await rm(temp, { force: true })
      throw error
    }
  }

  parseJson(bytes: Buffer, label = 'stored file'): any {
    try {
      return JSON.parse(bytes.toString('utf8'))
    } catch {
      fail(`${label} is not valid JSON`, { status: 422, code: 'invalid_json' })
    }
  }

  parseJsonEnvelope(bytes: Buffer): DeltaStoreJsonEnvelope {
    const value = this.parseJson(bytes)
    if (
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      !Number.isInteger(value.revision) ||
      value.revision < 1 ||
      !('content' in value) ||
      (value.binary !== undefined && value.binary !== true)
    ) {
      fail('stored JSON must be a { revision, content } envelope', {
        status: 422,
        code: 'invalid_json_envelope',
      })
    }
    return value as DeltaStoreJsonEnvelope
  }

  async exists(relative: string): Promise<boolean> {
    const { file } = this.filePath(relative)
    try {
      await stat(file)
      return true
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return false
      throw error
    }
  }

  async setJson(relative: string, content: JsonValue): Promise<{
    path: string
    revision: number
    applied: boolean
  }> {
    return this.withWriteLock(() => this.setJsonUnlocked(relative, content))
  }

  private async setJsonUnlocked(relative: string, content: JsonValue): Promise<{
    path: string
    revision: number
    applied: boolean
  }> {
    const { clean } = this.filePath(relative)
    return this.withLock(clean, async () => {
      const current = await this.readJsonState(clean)
      if (current && deepEqualJson(current.content, content)) {
        return { path: clean, revision: current.revision, applied: false }
      }
      const revision = current ? current.revision + 1 : 1
      const { file } = this.filePath(clean)
      await this.writeAtomic(
        file,
        this.jsonBytes(revision, content, current?.binary === true),
      )
      return { path: clean, revision, applied: true }
    })
  }

  async readJsonState(clean: string): Promise<DeltaStoreJsonState | null> {
    const { file } = this.filePath(clean)
    const bytes = await this.readBytes(file)
    if (!bytes) return null
    const envelope = this.parseJsonEnvelope(bytes)
    return {
      file,
      revision: envelope.revision,
      content: envelope.content,
      binary: envelope.binary === true,
    }
  }

  jsonBytes(revision: number, content: JsonValue, binary = false): Buffer {
    try {
      return Buffer.from(serializeJsonFile({
        revision,
        ...(binary ? { binary: true } : {}),
        content,
      }), 'utf8')
    } catch {
      fail('content must be valid JSON')
    }
  }

  companionPath(clean: string): { file: string; clean: string } {
    return this.filePath(`${clean}.json`)
  }

  binaryCompanionBytes(revision: number, content?: JsonValue): Buffer {
    const companion: DeltaStoreBinaryCompanion = {
      revision,
      binary: true,
      ...(content === undefined ? {} : { content }),
    }
    try {
      return Buffer.from(serializeJsonFile(companion), 'utf8')
    } catch {
      fail('binary content must be valid JSON')
    }
  }

  async readBinaryMeta(clean: string): Promise<DeltaStoreBinaryCompanion> {
    const { file: companionFile } = this.companionPath(clean)
    const bytes = await this.readBytes(companionFile)
    if (!bytes) {
      fail('binary companion is missing', {
        status: 422,
        code: 'invalid_meta',
      })
    }
    const meta = this.parseJson(bytes, 'binary companion')
    if (
      !meta ||
      typeof meta !== 'object' ||
      Array.isArray(meta) ||
      !Number.isInteger(meta.revision) ||
      meta.revision < 1 ||
      meta.binary !== true
    ) {
      fail('binary companion must contain { revision, binary: true }', {
        status: 422,
        code: 'invalid_meta',
      })
    }
    return meta as DeltaStoreBinaryCompanion
  }

  async readBinaryState(clean: string): Promise<DeltaStoreBinaryState | null> {
    const { file } = this.filePath(clean)
    const bytes = await this.readBytes(file)
    if (!bytes) return null
    const meta = await this.readBinaryMeta(clean)
    return {
      file,
      bytes,
      revision: meta.revision,
      content: Object.prototype.hasOwnProperty.call(meta, 'content')
        ? meta.content
        : undefined,
    }
  }

  async importFile(
    relative: string,
    input: { bytes?: Buffer | Uint8Array; revision?: number; content?: JsonValue } = {},
  ): Promise<{
    path: string
    revision: number
    size: number
    created: boolean
    applied: boolean
  }> {
    return this.withWriteLock(() => this.importFileUnlocked(relative, input))
  }

  private async importFileUnlocked(
    relative: string,
    input: { bytes?: Buffer | Uint8Array; revision?: number; content?: JsonValue } = {},
  ): Promise<{
    path: string
    revision: number
    size: number
    created: boolean
    applied: boolean
  }> {
    const { clean } = this.filePath(relative)
    const data = Buffer.isBuffer(input.bytes) ? input.bytes : Buffer.from(input.bytes ?? [])
    if (!Number.isInteger(input.revision) || input.revision! < 1) {
      fail('revision must be a positive integer')
    }
    return this.withLock(clean, async () => {
      const { file } = this.filePath(clean)
      const { file: companionFile } = this.companionPath(clean)
      await this.writeAtomic(file, data)
      await this.writeAtomic(
        companionFile,
        this.binaryCompanionBytes(input.revision!, input.content),
      )
      return {
        path: clean,
        revision: input.revision!,
        size: data.length,
        created: true,
        applied: true,
      }
    })
  }

  async setFileContent(relative: string, content: JsonValue): Promise<{
    path: string
    revision: number
    content: JsonValue
  }> {
    return this.withWriteLock(() => this.setFileContentUnlocked(relative, content))
  }

  private async setFileContentUnlocked(relative: string, content: JsonValue): Promise<{
    path: string
    revision: number
    content: JsonValue
  }> {
    const { clean } = this.filePath(relative)
    if (content === undefined) fail('content is required')
    return this.withLock(clean, async () => {
      const current = await this.readBinaryState(clean)
      if (!current) fail('file not found', { status: 404, code: 'not_found' })
      const revision = current.revision + 1
      const { file: companionFile } = this.companionPath(clean)
      await this.writeAtomic(
        companionFile,
        this.binaryCompanionBytes(revision, content),
      )
      return { path: clean, revision, content }
    })
  }

  /**
   * Reads the revision of a stored entry without loading binary contents.
   * A binary file keeps its revision in the small `<file>.json` companion.
   */
  async inspectRevision(relative: string): Promise<number | null> {
    if (relative.endsWith('.json')) {
      try {
        const state = await this.readJsonState(relative)
        if (state) return state.revision
      } catch {
        // Not a JSON envelope.
      }
      return null
    }
    try {
      const clean = this.filePath(relative).clean
      return (await this.readBinaryMeta(clean)).revision
    } catch {
      // No binary companion: the entry may itself be a JSON envelope.
    }
    try {
      return (await this.readJsonState(relative))?.revision ?? null
    } catch {
      return null
    }
  }

  async removeTree(relative: string): Promise<boolean> {
    return this.withWriteLock(() => this.removeTreeUnlocked(relative))
  }

  private async removeTreeUnlocked(relative: string): Promise<boolean> {
    const { file, clean } = this.directoryPath(relative)
    if (!clean) fail('cannot remove DeltaStore root')
    let info
    try {
      info = await stat(file)
    } catch (error) {
      if (errorCode(error) === 'ENOENT') fail('path not found', { status: 404, code: 'not_found' })
      throw error
    }
    if (!info.isDirectory()) {
      await rm(file, { force: true })
      return true
    }
    const entries = await readdir(file, { withFileTypes: true })
    for (const entry of entries) {
      const child = `${clean}/${entry.name}`
      if (entry.isDirectory()) await this.removeTreeUnlocked(child)
      else await rm(resolve(file, entry.name), { force: true })
    }
    await rmdir(file)
    return true
  }

  async listDirectory(relative: string): Promise<DeltaStoreDirectoryListing> {
    const { file, clean } = this.directoryPath(relative)
    let info
    try {
      info = await stat(file)
    } catch (error) {
      if (errorCode(error) === 'ENOENT') fail('directory not found', { status: 404, code: 'not_found' })
      throw error
    }
    if (!info.isDirectory()) {
      fail('not a directory', { status: 400, code: 'not_directory' })
    }

    const dirents = await readdir(file, { withFileTypes: true })
    const fileNames = new Set(
      dirents.filter((entry) => entry.isFile()).map((entry) => entry.name),
    )
    const entries: DeltaStoreDirectoryEntry[] = []
    for (const entry of dirents) {
      if (entry.name.endsWith('.json') && fileNames.has(entry.name.slice(0, -5))) {
        continue
      }
      const childPath = clean ? `${clean}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        entries.push({ name: entry.name, path: childPath, kind: 'directory', revision: null })
        continue
      }
      if (!entry.isFile()) {
        entries.push({ name: entry.name, path: childPath, kind: 'other', revision: null })
        continue
      }
      let size: number | null = null
      try {
        size = (await stat(resolve(file, entry.name))).size
      } catch {
        // The entry may have disappeared during listing.
      }
      entries.push({
        name: entry.name,
        path: childPath,
        kind: 'file',
        revision: await this.inspectRevision(childPath),
        ...(size === null ? {} : { size }),
      })
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    return { path: clean, entries }
  }

  async getJson(relative: string): Promise<{
    path: string
    revision: number
    content: JsonValue
  }> {
    const { clean } = this.filePath(relative)
    const state = await this.readJsonState(clean)
    if (!state) fail('file not found', { status: 404, code: 'not_found' })
    return { path: clean, revision: state.revision, content: state.content }
  }

  async putJson(
    relative: string,
    input: { baseRevision?: number | null; content?: JsonValue },
  ): Promise<{
    path: string
    revision: number
    created: boolean
    applied: boolean
  }> {
    return this.withWriteLock(() => this.putJsonUnlocked(relative, input))
  }

  private async putJsonUnlocked(
    relative: string,
    input: { baseRevision?: number | null; content?: JsonValue },
  ): Promise<{
    path: string
    revision: number
    created: boolean
    applied: boolean
  }> {
    const { clean } = this.filePath(relative)
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      fail('body must be { baseRevision, content }')
    }
    if (!('content' in input)) fail('content is required')
    if (
      input.baseRevision !== null &&
      (!Number.isInteger(input.baseRevision) || input.baseRevision! < 1)
    ) {
      fail('baseRevision must be a positive integer or null')
    }

    return this.withLock(clean, async () => {
      const current = await this.readJsonState(clean)
      if (current && input.baseRevision !== current.revision) {
        fail('revision conflict', {
          status: 409,
          code: 'revision_conflict',
          revision: current.revision,
        })
      }
      if (!current && input.baseRevision !== null) {
        fail('file does not exist', { status: 409, code: 'revision_conflict' })
      }

      if (current && deepEqualJson(current.content, input.content)) {
        return {
          path: clean,
          revision: current.revision,
          created: false,
          applied: false,
        }
      }

      const revision = current ? current.revision + 1 : 1
      const { file } = this.filePath(clean)
      await this.writeAtomic(
        file,
        this.jsonBytes(revision, input.content as JsonValue, current?.binary === true),
      )
      return { path: clean, revision, created: !current, applied: true }
    })
  }

  async patchJson(
    relative: string,
    input: { baseRevision?: number; operations?: DeltaStoreOperation[] },
  ): Promise<{ path: string; revision: number; applied: boolean }> {
    return this.withWriteLock(() => this.patchJsonUnlocked(relative, input))
  }

  private async patchJsonUnlocked(
    relative: string,
    input: { baseRevision?: number; operations?: DeltaStoreOperation[] },
  ): Promise<{ path: string; revision: number; applied: boolean }> {
    const { clean } = this.filePath(relative)
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      fail('body must be { baseRevision, operations }')
    }
    if (!Number.isInteger(input.baseRevision) || input.baseRevision! < 1) {
      fail('baseRevision must be a positive integer')
    }
    if (!Array.isArray(input.operations)) fail('operations must be an array')

    return this.withLock(clean, async () => {
      const current = await this.readJsonState(clean)
      if (!current) fail('file not found', { status: 404, code: 'not_found' })
      if (input.baseRevision !== current.revision) {
        fail('revision conflict', {
          status: 409,
          code: 'revision_conflict',
          revision: current.revision,
        })
      }
      const next = applyJsonOperations(current.content, input.operations!)
      if (deepEqualJson(current.content, next)) {
        return { path: clean, revision: current.revision, applied: false }
      }
      const revision = current.revision + 1
      await this.writeAtomic(
        current.file,
        this.jsonBytes(revision, next, current.binary === true),
      )
      return { path: clean, revision, applied: true }
    })
  }

  async deleteJson(relative: string): Promise<{
    path: string
    deleted: boolean
    revision: number | null
  }> {
    return this.withWriteLock(() => this.deleteJsonUnlocked(relative))
  }

  private async deleteJsonUnlocked(relative: string): Promise<{
    path: string
    deleted: boolean
    revision: number | null
  }> {
    const { clean } = this.filePath(relative)
    return this.withLock(clean, async () => {
      const { file } = this.filePath(clean)
      const bytes = await this.readBytes(file)
      if (!bytes) fail('file not found', { status: 404, code: 'not_found' })
      let revision: number | null = null
      try {
        revision = this.parseJsonEnvelope(bytes).revision
      } catch {
        // Deletion must remain possible even if the stored envelope is invalid.
      }
      await rm(file, { force: true })
      await this.removeEmptyParents(file)
      return { path: clean, deleted: true, revision }
    })
  }

  async getFile(relative: string): Promise<{
    path: string
    bytes: Buffer
    revision: number
    size: number
  }> {
    const { clean } = this.filePath(relative)
    const state = await this.readBinaryState(clean)
    if (!state) fail('file not found', { status: 404, code: 'not_found' })
    return {
      path: clean,
      bytes: state!.bytes,
      revision: state!.revision,
      size: state!.bytes.length,
    }
  }

  async deleteFile(relative: string): Promise<{
    path: string
    deleted: boolean
    revision: number | null
  }> {
    return this.withWriteLock(() => this.deleteFileUnlocked(relative))
  }

  private async deleteFileUnlocked(relative: string): Promise<{
    path: string
    deleted: boolean
    revision: number | null
  }> {
    const { clean } = this.filePath(relative)
    return this.withLock(clean, async () => {
      const { file } = this.filePath(clean)
      const bytes = await this.readBytes(file)
      if (!bytes) fail('file not found', { status: 404, code: 'not_found' })
      let revision: number | null = null
      try {
        revision = (await this.readBinaryMeta(clean)).revision
      } catch {
        // Deletion must remain possible even if the companion is missing or invalid.
      }
      const { file: companionFile } = this.companionPath(clean)
      await rm(file, { force: true })
      await rm(companionFile, { force: true })
      await this.removeEmptyParents(file)
      return { path: clean, deleted: true, revision }
    })
  }

  async putFile(
    relative: string,
    bytes: Buffer | Uint8Array,
    options: { ifMatch?: string; content?: JsonValue } = {},
  ): Promise<{
    path: string
    revision: number
    size: number
    created: boolean
    applied: boolean
  }> {
    return this.withWriteLock(() => this.putFileUnlocked(relative, bytes, options))
  }

  private async putFileUnlocked(
    relative: string,
    bytes: Buffer | Uint8Array,
    options: { ifMatch?: string; content?: JsonValue } = {},
  ): Promise<{
    path: string
    revision: number
    size: number
    created: boolean
    applied: boolean
  }> {
    const { clean } = this.filePath(relative)
    const data = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)

    return this.withLock(clean, async () => {
      const current = await this.readBinaryState(clean)
      if (options.ifMatch !== undefined) {
        if (options.ifMatch === '*') {
          if (!current) {
            fail('file does not exist', { status: 409, code: 'revision_conflict' })
          }
        } else {
          const expected = Number(options.ifMatch)
          if (!Number.isInteger(expected) || expected < 1) {
            fail('If-Match must be a positive integer revision')
          }
          if (!current || current.revision !== expected) {
            fail('revision conflict', {
              status: 409,
              code: 'revision_conflict',
              revision: current?.revision,
            })
          }
        }
      }

      const hasContent = Object.prototype.hasOwnProperty.call(options, 'content')
      const content = hasContent ? options.content : current?.content
      if (
        current &&
        current.bytes.equals(data) &&
        deepEqualJson(current.content, content)
      ) {
        return {
          path: clean,
          revision: current.revision,
          size: data.length,
          created: false,
          applied: false,
        }
      }

      const revision = current ? current.revision + 1 : 1
      const { file } = this.filePath(clean)
      const { file: companionFile } = this.companionPath(clean)
      if (!current || !current.bytes.equals(data)) {
        await this.writeAtomic(file, data)
      }
      await this.writeAtomic(
        companionFile,
        this.binaryCompanionBytes(revision, content),
      )
      return {
        path: clean,
        revision,
        size: data.length,
        created: !current,
        applied: true,
      }
    })
  }
  private async allSnapshotManifestsUnlocked(): Promise<Array<{
    key: string
    manifest: DeltaStoreSnapshotDirectory
  }>> {
    const snapshots = this.snapshots()
    const found: Array<{ key: string; manifest: DeltaStoreSnapshotDirectory }> = []
    const walk = async (directory: string): Promise<void> => {
      let listing: DeltaStoreDirectoryListing
      try {
        listing = await snapshots.listDirectory(directory)
      } catch (error) {
        if ((error as DeltaStoreError).code === 'not_found') return
        throw error
      }
      for (const entry of listing.entries) {
        if (entry.kind !== 'directory' || entry.name.startsWith('.')) continue
        if (/^v\d+$/.test(entry.name)) {
          const manifestPath = `${entry.path}/directory.json`
          try {
            const result = await snapshots.getJson(manifestPath)
            const manifest = result.content as unknown as DeltaStoreSnapshotDirectory
            if (manifest?.format === 'deltastore-snapshot@1') {
              const suffix = `/${entry.name}`
              const key = entry.path.endsWith(suffix)
                ? entry.path.slice(0, -suffix.length)
                : entry.path
              found.push({ key, manifest })
            }
          } catch {
            // Ignore incomplete or foreign snapshot directories.
          }
          continue
        }
        if (entry.name === 'files') continue
        await walk(entry.path)
      }
    }
    await walk('')
    return found
  }

  private async snapshotVersionsUnlocked(scope: string): Promise<number[]> {
    return (await this.allSnapshotManifestsUnlocked())
      .filter((entry) => entry.manifest.scope === scope)
      .map((entry) => entry.manifest.version)
      .filter((version) => Number.isInteger(version) && version > 0)
      .sort((left, right) => left - right)
  }

  private async findSnapshotUnlocked(
    scope: string,
    version: number,
    key?: string,
  ): Promise<{ key: string; manifest: DeltaStoreSnapshotDirectory } | null> {
    if (key) {
      const snapshots = this.snapshots()
      try {
        const found = await snapshots.getJson(`${key}/v${version}/directory.json`)
        const manifest = found.content as unknown as DeltaStoreSnapshotDirectory
        if (manifest?.format === 'deltastore-snapshot@1') return { key, manifest }
      } catch (error) {
        if ((error as DeltaStoreError).code === 'not_found') return null
        throw error
      }
      return null
    }
    const found = await this.allSnapshotManifestsUnlocked()
    return found.find(
      (entry) => entry.manifest.scope === scope && entry.manifest.version === version,
    ) ?? null
  }

  private async readSnapshotManifestUnlocked(
    scope: string,
    version: number,
    key?: string,
  ): Promise<DeltaStoreSnapshotDirectory | null> {
    return (await this.findSnapshotUnlocked(scope, version, key))?.manifest ?? null
  }

  private snapshotSummary(
    manifest: DeltaStoreSnapshotDirectory,
    key?: string,
  ): DeltaStoreSnapshotSummary {
    return {
      version: manifest.version,
      scope: manifest.scope,
      ...(key || manifest.key ? { key: key ?? manifest.key } : {}),
      parent: manifest.parent,
      createdAt: manifest.createdAt,
      fileCount: Object.keys(manifest.files).length,
      ...(manifest.metadata === undefined ? {} : { metadata: manifest.metadata }),
    }
  }

  private async listSnapshotsUnlocked(scope?: string): Promise<DeltaStoreSnapshotSummary[]> {
    const entries = await this.allSnapshotManifestsUnlocked()
    return entries
      .filter((entry) => scope === undefined || entry.manifest.scope === scope)
      .map((entry) => this.snapshotSummary(entry.manifest, entry.key))
      .sort((left, right) =>
        left.scope.localeCompare(right.scope) || left.version - right.version,
      )
  }

  private async listLogicalFilesUnlocked(scope: string): Promise<Array<{ relative: string; path: string }>> {
    const files: Array<{ relative: string; path: string }> = []
    const walk = async (fullDir: string, relativeDir: string): Promise<void> => {
      const listing = await this.listDirectory(fullDir)
      for (const entry of listing.entries) {
        if (entry.kind === 'directory') {
          if (fullDir === '' && entry.name === '_snapshots') continue
          await walk(entry.path, relativeDir ? `${relativeDir}/${entry.name}` : entry.name)
        } else if (entry.kind === 'file') {
          files.push({
            relative: relativeDir ? `${relativeDir}/${entry.name}` : entry.name,
            path: entry.path,
          })
        }
      }
    }
    await walk(scope, '')
    return files.sort((left, right) => left.relative.localeCompare(right.relative))
  }

  private async readLogicalEntryUnlocked(clean: string): Promise<
    | { kind: 'json'; revision: number; content: JsonValue; binary: boolean }
    | { kind: 'binary'; revision: number; bytes: Buffer; content: JsonValue | undefined }
  > {
    try {
      const json = await this.readJsonState(clean)
      if (json) {
        return {
          kind: 'json',
          revision: json.revision,
          content: json.content,
          binary: json.binary === true,
        }
      }
    } catch {
      // Raw binary files are not JSON envelopes.
    }
    const binary = await this.readBinaryState(clean)
    if (binary) {
      return {
        kind: 'binary',
        revision: binary.revision,
        bytes: binary.bytes,
        content: binary.content,
      }
    }
    fail(`file not found: ${clean}`, { status: 404, code: 'not_found' })
  }

  private async writeLogicalEntryToUnlocked(
    target: DeltaStore,
    destination: string,
    state:
      | { kind: 'json'; revision: number; content: JsonValue; binary: boolean }
      | { kind: 'binary'; revision: number; bytes: Buffer; content: JsonValue | undefined },
  ): Promise<number> {
    const { file } = target.filePath(destination)
    if (state.kind === 'json') {
      const bytes = target.jsonBytes(state.revision, state.content, state.binary)
      await target.writeAtomic(file, bytes)
      return bytes.length
    }
    await target.writeAtomic(file, state.bytes)
    const { file: companionFile } = target.companionPath(destination)
    const companion = target.binaryCompanionBytes(state.revision, state.content)
    await target.writeAtomic(companionFile, companion)
    return state.bytes.length
  }

  /** Compares the current store state with a snapshot without writing anything. */
  async snapshotDiff(scope: string, version?: number): Promise<DeltaStoreSnapshotDiff> {
    const cleanScope = normalizeSnapshotScope(scope)
    const snapshots = this.snapshots()
    const all = await this.allSnapshotManifestsUnlocked()
    const candidates = all
      .filter((entry) => entry.manifest.scope === cleanScope)
      .sort((left, right) => left.manifest.version - right.manifest.version)
    const target = version === undefined
      ? candidates.at(-1)
      : candidates.find((entry) => entry.manifest.version === version)
    if (!target) {
      fail(`snapshot not found: ${cleanScope}${version === undefined ? '' : ` v${version}`}`, {
        status: 404,
        code: 'not_found',
      })
    }
    const currentFiles = await this.listLogicalFilesUnlocked(cleanScope)
    const changed: string[] = []
    const unchanged: string[] = []
    for (const current of currentFiles) {
      const state = await this.readLogicalEntryUnlocked(current.path)
      const previousEntry = target.manifest.files[current.relative]
      let same = false
      if (previousEntry && previousEntry.kind === state.kind) {
        if (state.kind === 'json') {
          const previous = await snapshots.readJsonState(previousEntry.path)
          same = Boolean(previous && deepEqualJson(previous.content, state.content))
        } else {
          const previous = await snapshots.readBinaryState(previousEntry.path)
          same = Boolean(
            previous &&
            previous.bytes.equals(state.bytes) &&
            deepEqualJson(previous.content, state.content),
          )
        }
      }
      if (same) unchanged.push(current.relative)
      else changed.push(current.relative)
    }
    const currentSet = new Set(currentFiles.map((file) => file.relative))
    const deleted = Object.keys(target.manifest.files).filter((path) => !currentSet.has(path))
    return {
      changed,
      unchanged,
      deleted,
      hasChanges: changed.length > 0 || deleted.length > 0,
    }
  }

  /**
   * Creates an immutable snapshot of a subtree. All DeltaStore mutations are
   * blocked while the snapshot is taken. Unchanged files can reference the
   * physical file of the previous snapshot instead of being copied.
   */
  async saveSnapshot(options: SaveSnapshotOptions = {}): Promise<SaveSnapshotResult> {
    const scope = normalizeSnapshotScope(options.scope)
    const key = normalizeSnapshotKey(options.key ?? (scope || '_root'))
    const canReference = options.canReferencePreviousSnapshots !== false
    return this.withWriteLock(async () => {
      const snapshots = this.snapshots()
      const previousSummaries = await this.listSnapshotsUnlocked(scope)
      const parent = previousSummaries.at(-1)?.version ?? null
      const previous = parent === null
        ? null
        : await this.readSnapshotManifestUnlocked(scope, parent)
      const version = (parent ?? 0) + 1
      const finalBase = `${key}/v${version}`
      if (await snapshots.exists(finalBase)) {
        fail(`snapshot already exists: ${key} v${version}`, {
          status: 409,
          code: 'snapshot_exists',
        })
      }

      const tempToken = randomBytes(6).toString('hex')
      const tempBase = `${key}/.v${version}-${tempToken}`
      const currentFiles = await this.listLogicalFilesUnlocked(scope)
      const files: Record<string, DeltaStoreSnapshotFile> = {}
      const changed: string[] = []
      const unchanged: string[] = []

      for (const current of currentFiles) {
        const state = await this.readLogicalEntryUnlocked(current.path)
        const previousEntry = previous?.files[current.relative]
        let same = false
        if (canReference && previousEntry && previousEntry.kind === state.kind) {
          if (state.kind === 'json') {
            const previousJson = await snapshots.readJsonState(previousEntry.path)
            same = Boolean(previousJson && deepEqualJson(previousJson.content, state.content))
          } else {
            const previousBinary = await snapshots.readBinaryState(previousEntry.path)
            same = Boolean(
              previousBinary &&
              previousBinary.bytes.equals(state.bytes) &&
              deepEqualJson(previousBinary.content, state.content),
            )
          }
        }

        if (same && previousEntry) {
          files[current.relative] = { ...previousEntry }
          unchanged.push(current.relative)
          continue
        }

        const destination = `${tempBase}/files/${current.relative}`
        const size = await this.writeLogicalEntryToUnlocked(snapshots, destination, state)
        files[current.relative] = {
          path: `${finalBase}/files/${current.relative}`,
          kind: state.kind,
          revision: state.revision,
          size,
        }
        changed.push(current.relative)
      }

      const currentSet = new Set(currentFiles.map((file) => file.relative))
      const deleted = Object.keys(previous?.files ?? {}).filter((path) => !currentSet.has(path))
      const directory: DeltaStoreSnapshotDirectory = {
        format: 'deltastore-snapshot@1',
        version,
        scope,
        key,
        parent,
        createdAt: new Date().toISOString(),
        files,
        ...(options.metadata === undefined ? {} : { metadata: options.metadata }),
      }
      await snapshots.setJson(
        `${tempBase}/directory.json`,
        directory as unknown as JsonValue,
      )

      const tempAbs = snapshots.directoryPath(tempBase).file
      const finalAbs = snapshots.directoryPath(finalBase).file
      await mkdir(dirname(finalAbs), { recursive: true })
      await rename(tempAbs, finalAbs)

      return {
        ...this.snapshotSummary(directory, key),
        files,
        changed,
        unchanged,
        deleted,
      }
    })
  }

  /** Lists published snapshots, optionally restricted to one scope. */
  async listSnapshots(
    scopeOrOptions?: string | { scope?: string },
  ): Promise<DeltaStoreSnapshotSummary[]> {
    const scope = typeof scopeOrOptions === 'string'
      ? normalizeSnapshotScope(scopeOrOptions)
      : scopeOrOptions?.scope === undefined
        ? undefined
        : normalizeSnapshotScope(scopeOrOptions.scope)
    return this.listSnapshotsUnlocked(scope)
  }

  /** Deletes every snapshot published for one scope. */
  async deleteSnapshots(scope: string): Promise<number> {
    const clean = normalizeSnapshotScope(scope)
    return this.withWriteLock(async () => {
      const snapshots = this.snapshots()
      const entries = (await this.allSnapshotManifestsUnlocked())
        .filter((entry) => entry.manifest.scope === clean)
      for (const entry of entries) {
        try {
          await snapshots.removeTree(`${entry.key}/v${entry.manifest.version}`)
        } catch (error) {
          if ((error as DeltaStoreError).code !== 'not_found') throw error
        }
      }
      return entries.length
    })
  }

  async getSnapshot(scope: string, version: number): Promise<DeltaStoreSnapshotDirectory | null> {
    const clean = normalizeSnapshotScope(scope)
    if (!Number.isInteger(version) || version < 1) {
      fail('snapshot version must be a positive integer')
    }
    return this.readSnapshotManifestUnlocked(clean, version)
  }

  /** Builds a read-only view resolving several scopes to immutable snapshots. */
  async createSnapshotView(
    versions: Record<string, number>,
  ): Promise<DeltaStoreSnapshotView> {
    const manifests = new Map<string, DeltaStoreSnapshotDirectory>()
    for (const [rawScope, version] of Object.entries(versions)) {
      const scope = normalizeSnapshotScope(rawScope)
      const manifest = await this.readSnapshotManifestUnlocked(scope, version)
      if (!manifest) {
        fail(`snapshot not found: ${scope} v${version}`, { status: 404, code: 'not_found' })
      }
      manifests.set(scope, manifest)
    }
    return new DeltaStoreSnapshotView(this, this.snapshots(), manifests)
  }
}

/** Read-only DeltaStore facade resolving paths through immutable snapshots. */
export class DeltaStoreSnapshotView {
  private readonly store: DeltaStore
  private readonly snapshots: DeltaStore
  private readonly manifests: Map<string, DeltaStoreSnapshotDirectory>
  private readonly scopes: string[]

  constructor(
    store: DeltaStore,
    snapshots: DeltaStore,
    manifests: Map<string, DeltaStoreSnapshotDirectory>,
  ) {
    this.store = store
    this.snapshots = snapshots
    this.manifests = manifests
    this.scopes = [...manifests.keys()].sort((left, right) => right.length - left.length)
  }

  private match(path: string): {
    scope: string
    manifest: DeltaStoreSnapshotDirectory
    relative: string
  } | null {
    for (const scope of this.scopes) {
      if (path === scope) return { scope, manifest: this.manifests.get(scope)!, relative: '' }
      if (path.startsWith(`${scope}/`)) {
        return {
          scope,
          manifest: this.manifests.get(scope)!,
          relative: path.slice(scope.length + 1),
        }
      }
    }
    return null
  }

  private notFound(path: string): never {
    fail(`file not found: ${path}`, { status: 404, code: 'not_found' })
  }

  private companionPath(
    manifest: DeltaStoreSnapshotDirectory,
    relative: string,
  ): string | null {
    if (!relative.endsWith('.json')) return null
    const base = relative.slice(0, -5)
    const entry = manifest.files[base]
    return entry?.kind === 'binary' ? `${entry.path}.json` : null
  }

  async getJson(relative: string): Promise<{ path: string; revision: number; content: JsonValue }> {
    const matched = this.match(relative)
    if (!matched) return this.store.getJson(relative)
    const entry = matched.manifest.files[matched.relative]
    if (entry?.kind === 'json') return this.snapshots.getJson(entry.path)
    const companion = this.companionPath(matched.manifest, matched.relative)
    if (companion) return this.snapshots.getJson(companion)
    return this.notFound(relative)
  }

  async getFile(relative: string): Promise<{ path: string; bytes: Buffer; revision: number; size: number }> {
    const matched = this.match(relative)
    if (!matched) return this.store.getFile(relative)
    const entry = matched.manifest.files[matched.relative]
    if (entry?.kind === 'binary') return this.snapshots.getFile(entry.path)
    return this.notFound(relative)
  }

  async exists(relative: string): Promise<boolean> {
    const matched = this.match(relative)
    if (!matched) return this.store.exists(relative)
    if (matched.manifest.files[matched.relative]) return true
    if (this.companionPath(matched.manifest, matched.relative)) {
      return this.snapshots.exists(this.companionPath(matched.manifest, matched.relative)!)
    }
    const prefix = matched.relative ? `${matched.relative}/` : ''
    if (Object.keys(matched.manifest.files).some((path) => path.startsWith(prefix))) return true
    return false
  }

  async listDirectory(relative: string): Promise<DeltaStoreDirectoryListing> {
    const matched = this.match(relative)
    if (!matched) return this.store.listDirectory(relative)
    const prefix = matched.relative ? `${matched.relative}/` : ''
    const entries = new Map<string, DeltaStoreDirectoryEntry>()
    for (const [logicalPath, entry] of Object.entries(matched.manifest.files)) {
      if (!logicalPath.startsWith(prefix)) continue
      const rest = logicalPath.slice(prefix.length)
      if (!rest) continue
      const slash = rest.indexOf('/')
      if (slash >= 0) {
        const name = rest.slice(0, slash)
        if (!entries.has(name)) {
          entries.set(name, {
            name,
            path: relative ? `${relative}/${name}` : name,
            kind: 'directory',
            revision: null,
          })
        }
        continue
      }
      const revision = await this.snapshots.inspectRevision(entry.path)
      entries.set(rest, {
        name: rest,
        path: relative ? `${relative}/${rest}` : rest,
        kind: 'file',
        revision,
        ...(entry.size === undefined ? {} : { size: entry.size }),
      })
    }
    return {
      path: relative,
      entries: [...entries.values()].sort((left, right) => left.name.localeCompare(right.name)),
    }
  }
}

function notifyChange(notify: DeltaStoreNotify | null, payload: DeltaStoreNotification): void {
  if (!notify) return
  try {
    notify(payload)
  } catch (error) {
    console.error('[deltastore] notification failed', error)
  }
}

export async function handleDeltaStoreApi(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  store: DeltaStore,
  notify: DeltaStoreNotify | null = null,
  actor: unknown = null,
  authorize: DeltaStoreAuthorize | null = null,
): Promise<void> {
  const pathname = url.pathname
  const relative = url.searchParams.get('path') ?? ''
  const resource = pathname === '/api/deltastore/json'
    ? 'json'
    : pathname === '/api/deltastore/file'
      ? 'file'
      : pathname === '/api/deltastore/list'
        ? 'list'
        : pathname === '/api/deltastore/snapshot'
          ? 'snapshot'
          : pathname === '/api/deltastore/snapshots'
            ? 'snapshots'
            : ''

  try {
    if (authorize && !authorize({ actor, method: req.method, resource, path: relative })) {
      sendJson(res, 403, { error: 'forbidden', code: 'forbidden' })
      return
    }

    if (pathname === '/api/deltastore/snapshot') {
      if (req.method !== 'POST') {
        methodNotAllowed(res, 'POST')
        return
      }
      const body = await readJsonBody(req)
      const snapshot = await store.saveSnapshot(body ?? {})
      notifyChange(notify, {
        resource: 'json',
        method: 'POST',
        path: `snapshots/${snapshot.key ?? (snapshot.scope || '_root')}/v${snapshot.version}/directory.json`,
        revision: snapshot.version,
        created: true,
        actor,
        change: { type: 'snapshot.create', scope: snapshot.scope },
      })
      sendJson(res, 201, { snapshot })
      return
    }

    if (pathname === '/api/deltastore/snapshots') {
      if (req.method !== 'GET') {
        methodNotAllowed(res, 'GET')
        return
      }
      const scope = url.searchParams.get('scope')
      sendJson(res, 200, {
        snapshots: await store.listSnapshots(scope ? { scope } : undefined),
      })
      return
    }

    if (pathname === '/api/deltastore/json') {
      if (req.method === 'GET') {
        sendJson(res, 200, await store.getJson(relative))
        return
      }
      if (req.method === 'PUT') {
        const body = await readJsonBody(req)
        const saved = await store.putJson(relative, body)
        if (saved.applied) {
          notifyChange(notify, {
            resource: 'json',
            method: 'PUT',
            path: saved.path,
            revision: saved.revision,
            created: saved.created,
            actor,
            change: { type: saved.created ? 'json.create' : 'json.replace' },
          })
        }
        sendJson(res, saved.created ? 201 : 200, saved, {
          etag: `"${saved.revision}"`,
        })
        return
      }
      if (req.method === 'PATCH') {
        const body = await readJsonBody(req)
        const saved = await store.patchJson(relative, body)
        if (saved.applied) {
          notifyChange(notify, {
            resource: 'json',
            method: 'PATCH',
            path: saved.path,
            revision: saved.revision,
            applied: saved.applied,
            actor,
            change: { type: 'json.patch', operations: body.operations },
          })
        }
        sendJson(res, 200, saved, { etag: `"${saved.revision}"` })
        return
      }
      if (req.method === 'DELETE') {
        const saved = await store.deleteJson(relative)
        notifyChange(notify, {
          resource: 'json',
          method: 'DELETE',
          path: saved.path,
          revision: null,
          actor,
          change: { type: 'json.delete' },
        })
        sendJson(res, 200, { path: saved.path, deleted: true })
        return
      }
      methodNotAllowed(res, 'GET, PUT, PATCH, DELETE')
      return
    }

    if (pathname === '/api/deltastore/list') {
      if (req.method !== 'GET') {
        methodNotAllowed(res, 'GET')
        return
      }
      sendJson(res, 200, await store.listDirectory(relative))
      return
    }

    if (pathname === '/api/deltastore/file') {
      if (req.method === 'GET') {
        const found = await store.getFile(relative)
        sendBytes(res, 200, found.bytes, {
          etag: `"${found.revision}"`,
          'x-deltastore-revision': String(found.revision),
        })
        return
      }
      if (req.method === 'HEAD') {
        const found = await store.getFile(relative)
        sendEmpty(res, 200, {
          'content-length': found.size,
          etag: `"${found.revision}"`,
          'x-deltastore-revision': String(found.revision),
        })
        return
      }
      if (req.method === 'PUT') {
        const bytes = await readBody(req, MAX_FILE_BODY)
        const ifMatch = normalizeIfMatch(req.headers['if-match'])
        const saved = await store.putFile(relative, bytes, { ifMatch })
        if (saved.applied) {
          notifyChange(notify, {
            resource: 'file',
            method: 'PUT',
            path: saved.path,
            revision: saved.revision,
            size: saved.size,
            created: saved.created,
            actor,
            change: {
              type: saved.created ? 'file.create' : 'file.replace',
              size: saved.size,
            },
          })
        }
        sendJson(res, saved.created ? 201 : 200, saved, {
          etag: `"${saved.revision}"`,
        })
        return
      }
      if (req.method === 'DELETE') {
        const saved = await store.deleteFile(relative)
        notifyChange(notify, {
          resource: 'file',
          method: 'DELETE',
          path: saved.path,
          revision: null,
          actor,
          change: { type: 'file.delete' },
        })
        sendJson(res, 200, { path: saved.path, deleted: true })
        return
      }
      methodNotAllowed(res, 'GET, HEAD, PUT, DELETE')
      return
    }

    sendJson(res, 404, { error: 'not found', code: 'not_found' })
  } catch (error) {
    const failure = error as Partial<DeltaStoreError>
    const status = Number.isInteger(failure.status) ? failure.status! : 500
    if (status >= 500) console.error('[deltastore]', error)
    const body: Record<string, unknown> = { error: (error as Error).message || 'internal error' }
    if (failure.code) body.code = failure.code
    if (failure.revision !== undefined) body.revision = failure.revision
    sendJson(res, status, body)
  }
}
