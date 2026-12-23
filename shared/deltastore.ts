/**
 * DeltaStore core: generic JSON Pointer operations.
 * No game, file, HTTP or storage knowledge lives here.
 */

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue }

export interface DeltaStoreOperation {
  op: 'set' | 'delete'
  path: string
  value?: unknown
}

export interface DeltaStoreJsonEnvelope {
  revision: number
  binary?: true
  content: JsonValue
}

export interface DeltaStoreBinaryCompanion {
  revision: number
  binary: true
  content?: JsonValue
}

interface JsonObject {
  [key: string]: unknown
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function fail(message: string): never {
  const error = new Error(message) as Error & { status?: number }
  error.status = 400
  throw error
}

export function parseJsonPointer(pointer: string): string[] {
  if (typeof pointer !== 'string') fail('path must be a string')
  if (pointer === '') return []
  if (!pointer.startsWith('/')) fail(`invalid JSON Pointer: ${pointer}`)
  return pointer
    .slice(1)
    .split('/')
    .map((token) => {
      const decoded = token.replace(/~1/g, '/').replace(/~0/g, '~')
      if (/~(?:[^01]|$)/.test(token)) fail(`invalid JSON Pointer escape: ${pointer}`)
      if (UNSAFE_KEYS.has(decoded)) fail(`forbidden path segment: ${decoded}`)
      return decoded
    })
}

function isObject(value: unknown): value is JsonObject {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function readChild(parent: unknown, token: string, pointer: string): unknown {
  if (Array.isArray(parent)) {
    if (!/^(0|[1-9]\d*)$/.test(token)) fail(`array index expected at ${pointer}`)
    const index = Number(token)
    if (index >= parent.length) fail(`array index out of range at ${pointer}`)
    return parent[index]
  }
  if (!isObject(parent)) fail(`cannot traverse ${pointer}`)
  if (!(token in parent)) fail(`missing path: ${pointer}`)
  return parent[token]
}

function writeChild(parent: unknown, token: string, value: unknown, pointer: string): void {
  if (Array.isArray(parent)) {
    if (!/^(0|[1-9]\d*)$/.test(token)) fail(`array index expected at ${pointer}`)
    const index = Number(token)
    if (index > parent.length) fail(`array index out of range at ${pointer}`)
    if (index === parent.length) parent.push(structuredClone(value))
    else parent[index] = structuredClone(value)
    return
  }
  if (!isObject(parent)) fail(`cannot write ${pointer}`)
  parent[token] = structuredClone(value)
}

function removeChild(parent: unknown, token: string, pointer: string): void {
  if (Array.isArray(parent)) {
    if (!/^(0|[1-9]\d*)$/.test(token)) fail(`array index expected at ${pointer}`)
    const index = Number(token)
    if (index >= parent.length) fail(`array index out of range at ${pointer}`)
    parent.splice(index, 1)
    return
  }
  if (!isObject(parent)) fail(`cannot delete ${pointer}`)
  if (!(token in parent)) fail(`missing path: ${pointer}`)
  delete parent[token]
}

function applyOperation(root: unknown, operation: DeltaStoreOperation, index: number): void {
  if (!isObject(operation)) fail(`operation ${index}: object expected`)
  if (operation.op !== 'set' && operation.op !== 'delete') {
    fail(`operation ${index}: op must be set or delete`)
  }
  if (typeof operation.path !== 'string') fail(`operation ${index}: path must be a string`)
  const tokens = parseJsonPointer(operation.path)
  if (!tokens.length) fail(`operation ${index}: root path is not supported`)
  let parent: unknown = root
  for (let i = 0; i < tokens.length - 1; i++) {
    parent = readChild(parent, tokens[i]!, operation.path)
  }
  const last = tokens[tokens.length - 1]!
  if (operation.op === 'set') {
    if (!Object.prototype.hasOwnProperty.call(operation, 'value')) {
      fail(`operation ${index}: value is required for set`)
    }
    if (isObject(parent) && UNSAFE_KEYS.has(last)) fail(`forbidden path segment: ${last}`)
    writeChild(parent, last, operation.value, operation.path)
  } else {
    removeChild(parent, last, operation.path)
  }
}

/** Applies operations to a cloned document. Throws before returning anything on failure. */
export function applyJsonOperations<T>(document: T, operations: DeltaStoreOperation[]): T {
  if (!Array.isArray(operations)) fail('operations must be an array')
  const next = structuredClone(document) as T
  for (let i = 0; i < operations.length; i++) {
    applyOperation(next, operations[i]!, i)
  }
  return next
}

/** Structural JSON equality independent of object key order. */
export function deepEqualJson(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b) return false
  if (a === null || b === null || typeof a !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (!deepEqualJson(a[i], b[i])) return false
    }
    return true
  }
  const left = a as JsonObject
  const right = b as JsonObject
  const aKeys = Object.keys(left)
  const bKeys = Object.keys(right)
  if (aKeys.length !== bKeys.length) return false
  for (const key of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(right, key)) return false
    if (!deepEqualJson(left[key], right[key])) return false
  }
  return true
}

/** Canonical serializer used by the server when writing JSON files. */
export function serializeJsonFile(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}
