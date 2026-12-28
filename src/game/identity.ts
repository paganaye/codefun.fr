/**
 * Identité implicite locale : le token est la seule preuve d'identité.
 * Plusieurs profils peuvent coexister dans le même navigateur ; l'actif est
 * envoyé en `Authorization: Bearer`.
 */

export interface Identity {
  /** Identifiant local du profil dans ce navigateur. */
  id: string
  label: string
  token: string
  /** Identifiant public serveur (1, 2, 3…), connu après le premier /api/me. */
  uid?: string
}

export type PlayerVarValue = string | number | boolean

export interface Me {
  uid: string
  name: string
  role: string
  appearance?: { set: string; layers: Record<string, string> }
  lastGame?: string
  vars?: Record<string, PlayerVarValue>
  settings?: {
    musicVolume?: number
    soundVolume?: number
    darkenTileEdges?: boolean
  }
}

const IDENTITIES_KEY = 'codefun.identities.v1'
const ACTIVE_KEY = 'codefun.identity.active.v1'
/** Local profile id used by the retired shared dev-owner shortcut. */
const RETIRED_LOCAL_OWNER_ID = 'localhost-owner'
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,120}$/
const SHARE_CODE_PATTERN = /^[0-9a-f]{16}$/

function randomId(): string {
  return typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function isIdentity(value: unknown): value is Identity {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Partial<Identity>
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.label === 'string' &&
    typeof candidate.token === 'string' &&
    TOKEN_PATTERN.test(candidate.token) &&
    (candidate.uid === undefined || /^[1-9][0-9]*$/.test(candidate.uid))
  )
}

function writeIdentities(identities: Identity[]): void {
  localStorage.setItem(IDENTITIES_KEY, JSON.stringify(identities))
}

function readStoredIdentities(): Identity[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(IDENTITIES_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isIdentity) : []
  } catch {
    return []
  }
}

/** Removes the retired shared dev-owner profile that used a public token. */
function removeRetiredLocalOwner(): void {
  try {
    const identities = readStoredIdentities()
    const kept = identities.filter((identity) => identity.id !== RETIRED_LOCAL_OWNER_ID)
    if (kept.length === identities.length) return
    writeIdentities(kept)
    if (localStorage.getItem(ACTIVE_KEY) === RETIRED_LOCAL_OWNER_ID) {
      localStorage.removeItem(ACTIVE_KEY)
    }
  } catch {
    // localStorage unavailable.
  }
}

/** Lists the profiles available in this browser. */
export function listIdentities(): Identity[] {
  return readStoredIdentities()
}

export function activeIdentity(): Identity | null {
  const identities = listIdentities()
  let active = ''
  try {
    active = localStorage.getItem(ACTIVE_KEY) ?? ''
  } catch {
    // ignore
  }
  return identities.find((identity) => identity.id === active) ?? identities[0] ?? null
}

/** Mémorise l'uid serveur sur le profil local actif. */
function rememberUid(me: Me): void {
  try {
    const active = activeIdentity()
    if (!active) return
    const identities = readStoredIdentities().map((identity) =>
      identity.id === active.id ? { ...identity, uid: me.uid, label: me.name } : identity,
    )
    writeIdentities(identities)
  } catch {
    // localStorage indisponible : l'uid sera redemandé au prochain /api/me.
  }
}

/** Oublie un uid devenu invalide, par exemple après une remise à zéro du serveur. */
function forgetUid(): void {
  try {
    const active = activeIdentity()
    if (!active) return
    const identities = readStoredIdentities().map((identity) => {
      if (identity.id !== active.id) return identity
      const { uid: _uid, ...withoutUid } = identity
      return withoutUid
    })
    writeIdentities(identities)
  } catch {
    // localStorage indisponible : le prochain appel repartira sans uid.
  }
}

/** Makes an existing profile active in this browser. */
export function switchIdentity(id: string): boolean {
  if (!readStoredIdentities().some((identity) => identity.id === id)) return false
  try {
    localStorage.setItem(ACTIVE_KEY, id)
    return true
  } catch {
    return false
  }
}

/** Removes a profile from this browser without deleting the server account. */
export function removeIdentity(id: string): boolean {
  try {
    const identities = readStoredIdentities()
    if (!identities.some((identity) => identity.id === id)) return false
    const wasActive = activeIdentity()?.id === id
    writeIdentities(identities.filter((identity) => identity.id !== id))
    if (wasActive) localStorage.removeItem(ACTIVE_KEY)
    return true
  } catch {
    return false
  }
}

/** Creates and activates a brand new local player. */
export function createNewIdentity(): Identity | null {
  try {
    const identity: Identity = {
      id: randomId(),
      label: 'Player',
      token: randomId(),
    }
    writeIdentities([...readStoredIdentities(), identity])
    localStorage.setItem(ACTIVE_KEY, identity.id)
    return identity
  } catch {
    return null
  }
}

export type AddIdentityError = 'invalid-token' | 'unavailable'

export type AddIdentityResult =
  | { identity: Identity; created: boolean }
  | { error: AddIdentityError }

function persistIdentity(
  token: string,
  me: Me,
): { identity: Identity; created: boolean } | null {
  try {
    const identities = readStoredIdentities()
    const sameAccount = identities.find((identity) => identity.uid === me.uid)
    if (sameAccount) {
      const updated: Identity = { ...sameAccount, token, label: me.name, uid: me.uid }
      writeIdentities(
        identities.map((identity) => (identity.id === sameAccount.id ? updated : identity)),
      )
      return { identity: updated, created: false }
    }
    const identity: Identity = { id: randomId(), label: me.name, token, uid: me.uid }
    writeIdentities([...identities, identity])
    return { identity, created: true }
  } catch {
    return null
  }
}

/** Adds (or finds) a profile from a token and returns it; activation is separate. */
export async function addIdentityByToken(rawToken: string): Promise<AddIdentityResult> {
  const token = rawToken.replace(/\s+/g, '')
  if (!TOKEN_PATTERN.test(token)) return { error: 'invalid-token' }
  const known = listIdentities().find((identity) => identity.token === token)
  if (known) return { identity: known, created: false }
  let response: Response
  try {
    response = await fetch('/api/me', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
  } catch {
    return { error: 'unavailable' }
  }
  if (response.status === 401) return { error: 'invalid-token' }
  if (!response.ok) return { error: 'unavailable' }
  let me: Me | null = null
  try {
    const data = (await response.json()) as { player?: Me }
    me = data.player ?? null
  } catch {
    // treat an unreadable response as unavailable
  }
  if (!me) return { error: 'unavailable' }
  const stored = persistIdentity(token, me)
  if (!stored) return { error: 'unavailable' }
  return stored
}

export interface AccountShare {
  code: string
  expiresAt: string
}

/** Creates a short-lived single-use share code for the active account. */
export async function createAccountShare(): Promise<AccountShare | null> {
  try {
    const response = await fetch('/api/me/share', {
      method: 'POST',
      headers: authHeaders(),
      cache: 'no-store',
    })
    if (!response.ok) return null
    const data = (await response.json()) as { code?: unknown; expiresAt?: unknown }
    if (typeof data.code !== 'string' || typeof data.expiresAt !== 'string') return null
    return { code: data.code, expiresAt: data.expiresAt }
  } catch {
    return null
  }
}

export type AddIdentityFromShareError = 'invalid-code' | 'unavailable'

export type AddIdentityFromShareResult =
  | { identity: Identity }
  | { error: AddIdentityFromShareError }

export function normalizeShareCode(raw: string): string | null {
  const code = raw.replace(/\s+/g, '').toLowerCase()
  return SHARE_CODE_PATTERN.test(code) ? code : null
}

/** Reads and removes the account code from a share link. */
export function takeIncomingShareCode(): string | null {
  const url = new URL(window.location.href)
  const code = url.searchParams.get('account')
  if (!code) return null
  url.searchParams.delete('account')
  window.history.replaceState(
    window.history.state,
    '',
    `${url.pathname}${url.search}${url.hash}`,
  )
  return code
}

/** Redeems a share code and stores the newly issued token as a local profile. */
export async function addIdentityFromShareCode(
  rawCode: string,
): Promise<AddIdentityFromShareResult> {
  const code = normalizeShareCode(rawCode)
  if (!code) return { error: 'invalid-code' }
  let response: Response
  try {
    response = await fetch(`/api/share/${encodeURIComponent(code)}`, {
      method: 'POST',
      cache: 'no-store',
    })
  } catch {
    return { error: 'unavailable' }
  }
  if (response.status === 404 || response.status === 410) return { error: 'invalid-code' }
  if (!response.ok) return { error: 'unavailable' }
  let data: { token?: unknown; player?: unknown }
  try {
    data = (await response.json()) as { token?: unknown; player?: unknown }
  } catch {
    return { error: 'unavailable' }
  }
  const token = typeof data.token === 'string' ? data.token : ''
  const me = data.player && typeof data.player === 'object' ? (data.player as Me) : null
  if (!TOKEN_PATTERN.test(token) || !me || typeof me.uid !== 'string') {
    return { error: 'unavailable' }
  }
  const stored = persistIdentity(token, me)
  if (!stored) return { error: 'unavailable' }
  return { identity: stored.identity }
}

async function fetchMe(): Promise<Response | null> {
  const active = activeIdentity()
  if (!active) return null
  try {
    let response = await fetch('/api/me', {
      headers: authHeaders(),
      cache: 'no-store',
    })
    if (response.status === 401 && active.uid) {
      forgetUid()
      response = await fetch('/api/me', {
        headers: authHeaders(),
        cache: 'no-store',
      })
    }
    return response
  } catch {
    return null
  }
}

/** En-têtes à ajouter à tous les appels API authentifiés. */
export function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const identity = activeIdentity()
  if (!identity) return { ...extra }
  return {
    Authorization: `Bearer ${identity.token}`,
    ...(identity.uid ? { 'X-Codefun-User': identity.uid } : {}),
    ...extra,
  }
}

/** Crée/charge le profil serveur automatiquement. */
export async function loadMe(): Promise<Me | null> {
  try {
    const response = await fetchMe()
    if (!response?.ok) return null
    const data = (await response.json()) as { player?: Me }
    if (data.player) rememberUid(data.player)
    return data.player ?? null
  } catch {
    return null
  }
}

/** Met à jour le profil serveur (nom, apparence, réglages). */
export async function saveMe(input: {
  name?: string
  appearance?: { set: string; layers: Record<string, string> }
  lastGame?: string
  vars?: Record<string, PlayerVarValue>
  settings?: {
    musicVolume?: number
    soundVolume?: number
    darkenTileEdges?: boolean
  }
}): Promise<Me | null> {
  if (!activeIdentity()) return null
  try {
    const response = await fetch('/api/me', {
      method: 'PUT',
      headers: authHeaders({ 'content-type': 'application/json' }),
      body: JSON.stringify(input),
    })
    if (!response.ok) return null
    const data = (await response.json()) as { player?: Me }
    if (data.player) rememberUid(data.player)
    return data.player ?? null
  } catch {
    return null
  }
}

removeRetiredLocalOwner()
