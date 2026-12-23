import { createHash } from 'node:crypto'

import { isValidId } from '../shared/ids.mjs'

const TOKEN = /^[A-Za-z0-9_-]{8,120}$/
const UID = /^(0|[1-9][0-9]*)$/
const PLAYER_DIR = /^p(0|[1-9][0-9]*)$/
const PLAYER_FORMAT = 'codefun-player@1'
const SECRET_FORMAT = 'codefun-player-secret@1'
const DEV_OWNER_TOKEN = '00000000-0000-0000-0000-000000000000'
const DEV_OWNER_UID = '1'
const CHAR_SET = /^[a-z0-9][a-z0-9_-]{0,63}$/
const CHAR_LAYER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const CHAR_FILE = /^[A-Za-z0-9._-]{1,120}\.(png|json)$/

function sanitizeAppearance(raw) {
  if (!raw || typeof raw !== 'object') return null
  if (typeof raw.set !== 'string' || !CHAR_SET.test(raw.set)) return null
  if (!raw.layers || typeof raw.layers !== 'object' || Array.isArray(raw.layers)) return null
  const layers = {}
  for (const [folder, file] of Object.entries(raw.layers).slice(0, 24)) {
    if (!CHAR_LAYER.test(folder)) continue
    if (typeof file !== 'string' || !CHAR_FILE.test(file)) continue
    layers[folder] = file
  }
  return Object.keys(layers).length ? { set: raw.set, layers } : null
}

function sanitizeVars(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const vars = {}
  for (const [name, value] of Object.entries(raw).slice(0, 256)) {
    if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(name)) continue
    if (typeof value === 'boolean' || typeof value === 'string') {
      vars[name] = value
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      vars[name] = value
    }
  }
  return vars
}

function sanitizeSettings(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const settings = {}
  for (const key of ['musicVolume', 'soundVolume']) {
    const value = Number(raw[key])
    if (Number.isFinite(value)) {
      settings[key] = Math.max(0, Math.min(1, Math.round(value * 1000) / 1000))
    }
  }
  if (typeof raw.darkenTileEdges === 'boolean') {
    settings.darkenTileEdges = raw.darkenTileEdges
  }
  return Object.keys(settings).length ? settings : undefined
}

function nowIso() {
  return new Date().toISOString()
}

/**
 * Utilisateurs implicites : uid public court (1, 2, 3…) + token secret.
 * player.json est public ; secret.json contient les hashes d'auth.
 */
export class PlayerStore {
  constructor(deltaStore) {
    this.deltaStore = deltaStore
    this.nextUid = 1
    this.createLock = Promise.resolve()
  }

  playerPath(uid) {
    if (!UID.test(String(uid))) return null
    return `players/p${uid}/player.json`
  }

  secretPath(uid) {
    if (!UID.test(String(uid))) return null
    return `players/p${uid}/secret.json`
  }

  async readPlayer(uid) {
    const path = this.playerPath(uid)
    if (!path) return null
    try {
      return (await this.deltaStore.getJson(path)).content
    } catch (error) {
      if (error.code === 'not_found') return null
      throw error
    }
  }

  async readSecret(uid) {
    const path = this.secretPath(uid)
    if (!path) return null
    try {
      return (await this.deltaStore.getJson(path)).content
    } catch (error) {
      if (error.code === 'not_found') return null
      throw error
    }
  }

  /** Met à jour la séparation player.json public / secret.json privé. */
  async writePlayerPair(player, secret) {
    const playerPath = this.playerPath(player.uid)
    const secretPath = this.secretPath(player.uid)
    if (!playerPath || !secretPath) throw new Error('joueur invalide')
    await this.deltaStore.setJson(playerPath, player)
    await this.deltaStore.setJson(secretPath, secret)
  }

  async init() {
    const listing = await this.deltaStore.listDirectory('players').catch((error) => {
      if (error.code === 'not_found') return { entries: [] }
      throw error
    })
    let max = 0
    for (const entry of listing.entries) {
      if (entry.kind !== 'directory') continue
      const match = PLAYER_DIR.exec(entry.name)
      if (match) max = Math.max(max, Number(match[1]))
    }
    this.nextUid = max + 1
  }

  tokenHash(token) {
    if (typeof token !== 'string' || !TOKEN.test(token)) return null
    return createHash('sha256').update(token).digest('hex')
  }

  verifyToken(secret, hash) {
    if (!secret) return false
    const hashes = Array.isArray(secret.tokenHashes) ? secret.tokenHashes : []
    if (hashes.includes(hash)) return true
    const prefixes = Array.isArray(secret.tokenHashPrefixes) ? secret.tokenHashPrefixes : []
    return prefixes.some((prefix) => typeof prefix === 'string' && hash.startsWith(prefix))
  }

  async touch(player, secret, tokenHashValue) {
    let secretChanged = false
    if (Array.isArray(secret.tokenHashPrefixes) && secret.tokenHashPrefixes.length) {
      secret.tokenHashes = [...new Set([...(secret.tokenHashes ?? []), tokenHashValue])]
      delete secret.tokenHashPrefixes
      secretChanged = true
    }
    if (secretChanged) await this.deltaStore.setJson(this.secretPath(player.uid), secret)

    const seen = Date.parse(player.lastSeenAt ?? '')
    if (!Number.isFinite(seen) || Date.now() - seen > 60_000) {
      player.lastSeenAt = nowIso()
      await this.deltaStore.setJson(this.playerPath(player.uid), player)
    }
    return player
  }

  async numericUids() {
    const listing = await this.deltaStore.listDirectory('players').catch((error) => {
      if (error.code === 'not_found') return { entries: [] }
      throw error
    })
    return listing.entries
      .filter((entry) => entry.kind === 'directory')
      .map((entry) => PLAYER_DIR.exec(entry.name)?.[1] ?? '')
      .filter((uid) => UID.test(uid))
  }

  async ensureDevOwner(tokenHashValue) {
    const uid = DEV_OWNER_UID
    let player = await this.readPlayer(uid)
    let secret = await this.readSecret(uid)
    const timestamp = nowIso()
    if (!player) {
      player = {
        format: PLAYER_FORMAT,
        uid,
        name: 'Dev local',
        role: 'god',
        createdAt: timestamp,
        lastSeenAt: timestamp,
      }
    } else {
      player.role = 'god'
    }
    if (!secret) {
      secret = {
        format: SECRET_FORMAT,
        uid,
        tokenHashes: [tokenHashValue],
        passwordHash: null,
        email: null,
        phone: null,
      }
    } else if (!Array.isArray(secret.tokenHashes) || !secret.tokenHashes.includes(tokenHashValue)) {
      secret.tokenHashes = [...new Set([...(secret.tokenHashes ?? []), tokenHashValue])]
    }
    await this.writePlayerPair(player, secret)
    return player
  }

  async createPlayer(tokenHashValue) {
    const run = async () => {
      const uid = String(this.nextUid++)
      const timestamp = nowIso()
      const player = {
        format: PLAYER_FORMAT,
        uid,
        name: `Joueur ${uid}`,
        role: 'player',
        createdAt: timestamp,
        lastSeenAt: timestamp,
      }
      const secret = {
        format: SECRET_FORMAT,
        uid,
        tokenHashes: [tokenHashValue],
        passwordHash: null,
        email: null,
        phone: null,
      }
      await this.writePlayerPair(player, secret)
      return player
    }
    const task = this.createLock.then(run, run)
    this.createLock = task.catch(() => {})
    return task
  }

  /** Connexion : uid + token, ou token seul au premier appel. */
  async login(requestedUid, token, options = {}) {
    const hash = this.tokenHash(token)
    if (!hash) return null
    if (token === DEV_OWNER_TOKEN) {
      return options.allowDevOwner ? this.ensureDevOwner(hash) : null
    }

    // L'uid n'est qu'une indication : le token reste la preuve d'identité.
    // Un uid périmé (reset des données, changement de navigateur) ne doit pas
    // bloquer l'authentification ni empêcher la création du profil.
    if (requestedUid && UID.test(String(requestedUid))) {
      const player = await this.readPlayer(String(requestedUid))
      const secret = await this.readSecret(String(requestedUid))
      if (player && this.verifyToken(secret, hash)) return this.touch(player, secret, hash)
    }

    for (const uid of await this.numericUids()) {
      const player = await this.readPlayer(uid)
      const secret = await this.readSecret(uid)
      if (player && this.verifyToken(secret, hash)) return this.touch(player, secret, hash)
    }
    return this.createPlayer(hash)
  }

  async update(uid, input) {
    const player = await this.readPlayer(String(uid))
    if (!player) return null
    if (typeof input?.name === 'string') {
      const name = input.name.trim().slice(0, 40)
      if (name) player.name = name
    }
    if (input?.appearance !== undefined) {
      const appearance = sanitizeAppearance(input.appearance)
      if (!appearance) {
        const error = new Error('apparence invalide')
        error.status = 400
        throw error
      }
      player.appearance = appearance
    }
    if (input?.lastGame !== undefined) {
      if (!isValidId(input.lastGame)) {
        const error = new Error('dernier jeu invalide')
        error.status = 400
        throw error
      }
      player.lastGame = input.lastGame
    }
    if (input?.vars !== undefined) {
      const vars = sanitizeVars(input.vars)
      if (vars === undefined) {
        const error = new Error('variables invalides')
        error.status = 400
        throw error
      }
      player.vars = vars
    }
    if (input?.settings !== undefined) {
      const settings = sanitizeSettings(input.settings)
      if (settings === undefined) {
        const error = new Error('réglages invalides')
        error.status = 400
        throw error
      }
      player.settings = { ...(player.settings ?? {}), ...settings }
    }
    player.lastSeenAt = nowIso()
    await this.deltaStore.setJson(this.playerPath(player.uid), player)
    return player
  }
}

/** Extrait le jeton Bearer sans jamais journaliser sa valeur. */
export function bearerToken(req) {
  const header = req.headers.authorization
  if (typeof header !== 'string') return null
  const match = /^Bearer\s+(.+)$/i.exec(header)
  return match?.[1]?.trim() || null
}

/** Vue publique : ne jamais exposer les champs d'auth même par accident. */
export function publicPlayer(player) {
  if (!player || typeof player !== 'object') return player
  const {
    tokenHashes: _hashes,
    tokenHashPrefixes: _prefixes,
    passwordHash: _password,
    email: _email,
    phone: _phone,
    ...rest
  } = player
  return rest
}
