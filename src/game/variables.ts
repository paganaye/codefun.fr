/** Valeur JSON acceptée par les variables persistantes Codefun. */
export type VarValue =
  | string
  | number
  | boolean
  | null
  | VarValue[]
  | { [key: string]: VarValue }

export type VarRecord = Record<string, VarValue>

export function isVarValue(value: unknown): value is VarValue {
  if (value === null) return true
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return true
  }
  if (Array.isArray(value)) return value.every(isVarValue)
  if (typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).every(isVarValue)
  }
  return false
}

export function normalizeVarRecord(value: unknown): VarRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: VarRecord = {}
  for (const [key, item] of Object.entries(value)) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)) continue
    if (isVarValue(item)) result[key] = item
  }
  return result
}

export function cloneVarValue<T extends VarValue>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
