/**
 * Active published version for the current browser page. The game runtime
 * sets it before loading data; all game API and asset URLs append it as a
 * query parameter. The editor leaves it null and therefore talks to dev.
 */
let activeVersion: number | null = null

export function setActiveGameVersion(version: number | null | undefined): void {
  activeVersion = Number.isInteger(version) && (version ?? 0) > 0 ? Number(version) : null
}

export function activeGameVersion(): number | null {
  return activeVersion
}

/** Adds the active published version to a game-scoped URL. */
export function withGameVersion(url: string): string {
  if (activeVersion === null) return url
  if (/(?:[?&])version=/.test(url)) return url
  const separator = url.includes('?') ? '&' : '?'
  return `${url}${separator}version=${activeVersion}`
}
