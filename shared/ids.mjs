/** Règle SDK unique : un identifiant est aussi un nom de variable. */
export const ID_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/
export const ID_MAX_LENGTH = 64

export function normalizeId(value) {
  return String(value ?? '').trim().replace(/\s+/g, '_')
}

export function isValidId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= ID_MAX_LENGTH && ID_PATTERN.test(value)
}

export function isValidIconRef(value) {
  if (typeof value !== 'string') return false
  const at = value.lastIndexOf('@')
  if (at < 0) return isValidId(value)
  const id = value.slice(0, at)
  const variant = value.slice(at + 1)
  return isValidId(id) && /^\d+$/.test(variant)
}

export function idError(value, label = 'identifiant') {
  if (isValidId(value)) return null
  return `${label} invalide : utiliser lettres, chiffres et _, sans tiret ni espace.`
}
