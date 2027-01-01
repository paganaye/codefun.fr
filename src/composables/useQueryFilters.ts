import { ref, watch, type Ref } from 'vue'
import { QUERY_FILTER_PREFIX, router } from '@/routing'

type QueryFilterValue = string | string[]
type QueryFilterDefaults = Record<string, QueryFilterValue>
type QueryFilterRefs<T extends QueryFilterDefaults> = {
  [K in keyof T]: T[K] extends string[] ? Ref<string[]> : Ref<string>
}

type QueryWrite = (params: URLSearchParams) => void
const pendingWrites: QueryWrite[] = []
let flushScheduled = false

function sameArray(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function setQueryFilter(
  params: URLSearchParams,
  key: string,
  value: QueryFilterValue,
  fallback: QueryFilterValue,
): void {
  params.delete(key)
  if (Array.isArray(value)) {
    const defaults = Array.isArray(fallback) ? fallback : []
    if (sameArray(value, defaults)) return
    for (const item of value) params.append(key, item)
    return
  }
  if (value !== fallback) params.set(key, value)
}

function flushQueryWrites(): void {
  flushScheduled = false
  if (!pendingWrites.length || typeof window === 'undefined') {
    pendingWrites.length = 0
    return
  }
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(router.currentRoute.value.query)) {
    if (Array.isArray(value)) {
      for (const item of value) if (item !== null && item !== undefined) params.append(key, String(item))
    } else if (value !== null && value !== undefined) {
      params.set(key, String(value))
    }
  }
  for (const write of pendingWrites.splice(0)) write(params)
  const query: Record<string, string | string[]> = {}
  for (const [key, value] of params) {
    const existing = query[key]
    if (existing === undefined) query[key] = value
    else if (Array.isArray(existing)) existing.push(value)
    else query[key] = [existing, value]
  }
  const current = router.currentRoute.value
  void router.replace({ path: current.path, query, hash: current.hash })
}

function scheduleQueryWrite(write: QueryWrite): void {
  pendingWrites.push(write)
  if (flushScheduled) return
  flushScheduled = true
  queueMicrotask(flushQueryWrites)
}

function readQueryFilter<T extends QueryFilterValue>(
  params: URLSearchParams,
  key: string,
  fallback: T,
): T {
  if (Array.isArray(fallback)) {
    return (params.has(key) ? params.getAll(key) : [...fallback]) as T
  }
  return (params.get(key) ?? fallback) as T
}

/**
 * Binds a group of string/string[] filters to namespaced query parameters.
 * Values equal to their default are removed from the URL.
 */
export function useQueryFilters<T extends QueryFilterDefaults>(
  namespace: string,
  defaults: T,
): QueryFilterRefs<T> {
  const params =
    typeof window === 'undefined'
      ? new URLSearchParams()
      : new URLSearchParams(window.location.search)
  const refs: Record<string, Ref<QueryFilterValue>> = {}
  for (const [name, fallback] of Object.entries(defaults)) {
    const key = `${QUERY_FILTER_PREFIX}${namespace}.${name}`
    const value = ref(readQueryFilter(params, key, fallback)) as Ref<QueryFilterValue>
    refs[name] = value
    watch(
      value,
      (next) => scheduleQueryWrite((target) => setQueryFilter(target, key, next, fallback)),
      { deep: true },
    )
  }
  return refs as QueryFilterRefs<T>
}
