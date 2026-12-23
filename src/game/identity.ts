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
/** Identité god réservée à localhost : jamais utilisée sur un domaine distant. */
const DEV_OWNER_TOKEN = '00000000-0000-0000-0000-000000000000'
const LOCAL_OWNER: Identity = {
  id: 'localhost-owner',
  label: 'Dev local',
  token: DEV_OWNER_TOKEN,
  uid: '1',
}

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
    /^[A-Za-z0-9_-]{8,120}$/.test(candidate.token) &&
    (candidate.uid === undefined || /^[1-9][0-9]*$/.test(candidate.uid))
  )
}

function writeIdentities(identities: Identity[]): void {
  localStorage.setItem(IDENTITIES_KEY, JSON.stringify(identities))
}

/** Liste les profils locaux, en crée un au premier démarrage. */
export function listIdentities(): Identity[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(IDENTITIES_KEY) ?? '[]')
    const identities = Array.isArray(parsed) ? parsed.filter(isIdentity) : []
    if (identities.length) return identities
  } catch {
    // localStorage illisible : on recrée une identité.
  }
  const identity: Identity = {
    id: randomId(),
    label: 'Moi',
    token: randomId(),
  }
  try {
    writeIdentities([identity])
    localStorage.setItem(ACTIVE_KEY, identity.id)
  } catch {
    // localStorage indisponible : identité de session seulement.
  }
  return [identity]
}

export function activeIdentity(): Identity {
  const localHost =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  if (localHost && window.location.port === '5173') {
    return LOCAL_OWNER
  }
  const identities = listIdentities()
  let active = ''
  try {
    active = localStorage.getItem(ACTIVE_KEY) ?? ''
  } catch {
    // ignore
  }
  return identities.find((identity) => identity.id === active) ?? identities[0]!
}

/** Mémorise l'uid serveur sur le profil local actif. */
function rememberUid(me: Me): void {
  try {
    const identities = listIdentities().map((identity) =>
      identity.id === activeIdentity().id ? { ...identity, uid: me.uid, label: me.name } : identity,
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
    const identities = listIdentities().map((identity) => {
      if (identity.id !== active.id) return identity
      const { uid: _uid, ...withoutUid } = identity
      return withoutUid
    })
    writeIdentities(identities)
  } catch {
    // localStorage indisponible : le prochain appel repartira sans uid.
  }
}

async function fetchMe(): Promise<Response | null> {
  try {
    let response = await fetch('/api/me', {
      headers: authHeaders(),
      cache: 'no-store',
    })
    if (response.status === 401 && activeIdentity().uid) {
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
