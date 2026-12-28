import { createHash, randomBytes } from 'node:crypto'

import { isValidId } from '../shared/ids.mjs'

const TOKEN = /^[A-Za-z0-9_-]{8,120}$/
const SHARE_CODE = /^[0-9a-f]{16}$/
const SHARE_TTL_MS = 5 * 60 * 1000
const RECOVERY_CODE = /^[A-Za-z0-9_-]{31,120}$/
const RECOVERY_TTL_MS = 30 * 60 * 1000
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const UID = /^(0|[1-9][0-9]*)$/
const PLAYER_DIR = /^p(0|[1-9][0-9]*)$/
const PLAYER_FORMAT = 'codefun-player@1'
const SECRET_FORMAT = 'codefun-player-secret@1'
const DEV_OWNER_UID = '1'
/** SHA-256 of the retired public dev token; revoke it from existing data. */
const RETIRED_DEV_OWNER_TOKEN_HASH =
  '12b9377cbe7e5c94e8a70d9d23929523d14afa954793130f8a3959c7b849aca8'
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

export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null
  const email = raw.trim().toLowerCase()
  if (!email || email.length > 254 || !EMAIL.test(email)) return null
  return email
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
    this.shareLock = Promise.resolve()
    this.recoveryLock = Promise.resolve()
    this.loginLocks = new Map()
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
    if (!playerPath || !secretPath) throw new Error('invalid player')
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
    await this.revokeRetiredDevOwnerToken()
  }

  tokenHash(token) {
    if (typeof token !== 'string' || !TOKEN.test(token)) return null
    return createHash('sha256').update(token).digest('hex')
  }

  async revokeRetiredDevOwnerToken() {
    const secret = await this.readSecret(DEV_OWNER_UID)
    if (!secret || !Array.isArray(secret.tokenHashes)) return
    if (!secret.tokenHashes.includes(RETIRED_DEV_OWNER_TOKEN_HASH)) return
    secret.tokenHashes = secret.tokenHashes.filter(
      (hash) => hash !== RETIRED_DEV_OWNER_TOKEN_HASH,
    )
    await this.deltaStore.setJson(this.secretPath(DEV_OWNER_UID), secret)
  }

  /** Serializes share-code creation and redemption. */
  async withShareLock(task) {
    const run = this.shareLock.then(task, task)
    this.shareLock = run.catch(() => {})
    return run
  }

  /** Serializes recovery-link creation and redemption. */
  async withRecoveryLock(task) {
    const run = this.recoveryLock.then(task, task)
    this.recoveryLock = run.catch(() => {})
    return run
  }

  /** Serializes the find-or-create step for the same token. */
  async withLoginLock(key, task) {
    const previous = this.loginLocks.get(key) ?? Promise.resolve()
    const run = previous.then(task, task)
    const stored = run.catch(() => {})
    this.loginLocks.set(key, stored)
    try {
      return await run
    } finally {
      if (this.loginLocks.get(key) === stored) this.loginLocks.delete(key)
    }
  }

  /** Creates a short-lived, single-use code that can grant a new token. */
  async createShareCode(uid) {
    return this.withShareLock(async () => {
      const player = await this.readPlayer(String(uid))
      const secret = await this.readSecret(String(uid))
      if (!player || !secret) return null
      const now = Date.now()
      const code = randomBytes(8).toString('hex')
      const expiresAt = new Date(now + SHARE_TTL_MS).toISOString()
      const shareCodes = (Array.isArray(secret.shareCodes) ? secret.shareCodes : [])
        .filter(
          (entry) =>
            entry &&
            typeof entry.hash === 'string' &&
            typeof entry.expiresAt === 'string' &&
            Date.parse(entry.expiresAt) > now,
        )
        .slice(-9)
      secret.shareCodes = [
        ...shareCodes,
        { hash: createHash('sha256').update(code).digest('hex'), expiresAt },
      ]
      await this.deltaStore.setJson(this.secretPath(player.uid), secret)
      return { code, expiresAt }
    })
  }

  /** Redeems a share code once and issues a fresh token for its player. */
  async redeemShareCode(code) {
    if (typeof code !== 'string') return null
    const normalized = code.replace(/\s+/g, '').toLowerCase()
    if (!SHARE_CODE.test(normalized)) return null
    const hash = createHash('sha256').update(normalized).digest('hex')
    return this.withShareLock(async () => {
      const now = Date.now()
      for (const uid of await this.numericUids()) {
        const player = await this.readPlayer(uid)
        const secret = await this.readSecret(uid)
        if (!player || !secret || !Array.isArray(secret.shareCodes)) continue
        const entry = secret.shareCodes.find((item) => item?.hash === hash)
        if (!entry) continue
        const remaining = secret.shareCodes.filter(
          (item) =>
            item !== entry &&
            typeof item?.expiresAt === 'string' &&
            Date.parse(item.expiresAt) > now,
        )
        const expires = Date.parse(entry.expiresAt)
        if (!Number.isFinite(expires) || expires <= now) {
          secret.shareCodes = remaining
          await this.deltaStore.setJson(this.secretPath(uid), secret)
          return null
        }
        const token = randomBytes(32).toString('base64url')
        const tokenHash = createHash('sha256').update(token).digest('hex')
        secret.shareCodes = remaining
        secret.tokenHashes = [
          ...new Set([
            ...(Array.isArray(secret.tokenHashes) ? secret.tokenHashes : []),
            tokenHash,
          ]),
        ]
        await this.deltaStore.setJson(this.secretPath(uid), secret)
        return { player: await this.touch(player, secret, tokenHash), token }
      }
      return null
    })
  }

  async findUidByEmail(email) {
    for (const uid of await this.numericUids()) {
      const secret = await this.readSecret(uid)
      if (secret && normalizeEmail(secret.email) === email) return uid
    }
    return null
  }

  /** Creates a single-use recovery link for the account using this email. */
  async createRecoveryCode(rawEmail) {
    const email = normalizeEmail(rawEmail)
    if (!email) return null
    const uid = await this.findUidByEmail(email)
    if (!uid) return null
    return this.withRecoveryLock(async () => {
      const player = await this.readPlayer(uid)
      const secret = await this.readSecret(uid)
      if (!player || !secret) return null
      const now = Date.now()
      const code = randomBytes(32).toString('base64url')
      const expiresAt = new Date(now + RECOVERY_TTL_MS).toISOString()
      const codes = (Array.isArray(secret.recoveryCodes) ? secret.recoveryCodes : [])
        .filter(
          (entry) =>
            entry &&
            typeof entry.hash === 'string' &&
            typeof entry.expiresAt === 'string' &&
            Date.parse(entry.expiresAt) > now,
        )
        .slice(-4)
      secret.recoveryCodes = [
        ...codes,
        { hash: createHash('sha256').update(code).digest('hex'), expiresAt },
      ]
      await this.deltaStore.setJson(this.secretPath(player.uid), secret)
      return { code, expiresAt }
    })
  }

  /** Redeems a recovery link once and issues a fresh token; old tokens stay valid. */
  async redeemRecoveryCode(code) {
    if (typeof code !== 'string' || !RECOVERY_CODE.test(code)) return null
    const hash = createHash('sha256').update(code).digest('hex')
    return this.withRecoveryLock(async () => {
      const now = Date.now()
      for (const uid of await this.numericUids()) {
        const player = await this.readPlayer(uid)
        const secret = await this.readSecret(uid)
        if (!player || !secret || !Array.isArray(secret.recoveryCodes)) continue
        const entry = secret.recoveryCodes.find((item) => item?.hash === hash)
        if (!entry) continue
        const remaining = secret.recoveryCodes.filter(
          (item) =>
            item !== entry &&
            typeof item?.expiresAt === 'string' &&
            Date.parse(item.expiresAt) > now,
        )
        const expires = Date.parse(entry.expiresAt)
        if (!Number.isFinite(expires) || expires <= now) {
          secret.recoveryCodes = remaining
          await this.deltaStore.setJson(this.secretPath(uid), secret)
          return null
        }
        const token = randomBytes(32).toString('base64url')
        const tokenHash = createHash('sha256').update(token).digest('hex')
        secret.recoveryCodes = remaining
        secret.tokenHashes = [
          ...new Set([
            ...(Array.isArray(secret.tokenHashes) ? secret.tokenHashes : []),
            tokenHash,
          ]),
        ]
        await this.deltaStore.setJson(this.secretPath(uid), secret)
        return { player: await this.touch(player, secret, tokenHash), token }
      }
      return null
    })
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

    return this.markSeen(player)
  }

  async markSeen(player) {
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

  async createPlayer(tokenHashValue) {
    const run = async () => {
      const uid = String(this.nextUid++)
      const timestamp = nowIso()
      const player = {
        format: PLAYER_FORMAT,
        uid,
        name: `Player #${uid}`,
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

  /** Resolves an existing account from a token without creating one. */
  async authenticate(requestedUid, token) {
    const hash = this.tokenHash(token)
    if (!hash) return null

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
    return null
  }

  /** Connexion : uid + token, ou token seul au premier appel. */
  async login(requestedUid, token) {
    const hash = this.tokenHash(token)
    if (!hash) return null

    return this.withLoginLock(hash, async () => {
      const found = await this.authenticate(requestedUid, token)
      if (found) return found
      return this.createPlayer(hash)
    })
  }

  /** Public profiles only; auth fields stay in secret.json. */
  async list() {
    const uids = (await this.numericUids()).sort((a, b) => Number(a) - Number(b))
    const players = []
    for (const uid of uids) {
      const player = await this.readPlayer(uid)
      if (player) players.push(publicPlayer(player))
    }
    return players
  }

  async setRole(uid, role) {
    if (role !== 'player' && role !== 'admin') return null
    const player = await this.readPlayer(String(uid))
    if (!player) return null
    player.role = role
    await this.deltaStore.setJson(this.playerPath(player.uid), player)
    return player
  }

  async remove(uid) {
    const player = await this.readPlayer(String(uid))
    if (!player) return false
    return this.deltaStore.removeTree(`players/p${player.uid}`)
  }

  async update(uid, input) {
    const player = await this.readPlayer(String(uid))
    if (!player) return null
    if (input?.email !== undefined) {
      const email = normalizeEmail(input.email)
      if (!email) {
        const error = new Error('invalid email')
        error.status = 400
        throw error
      }
      const secret = await this.readSecret(player.uid)
      if (!secret) {
        const error = new Error('user not found')
        error.status = 404
        throw error
      }
      const owner = await this.findUidByEmail(email)
      if (owner && owner !== player.uid) {
        const error = new Error('email already used')
        error.status = 409
        throw error
      }
      secret.email = email
      await this.deltaStore.setJson(this.secretPath(player.uid), secret)
    }
    if (typeof input?.name === 'string') {
      const name = input.name.trim().slice(0, 40)
      if (name) player.name = name
    }
    if (input?.appearance !== undefined) {
      const appearance = sanitizeAppearance(input.appearance)
      if (!appearance) {
        const error = new Error('invalid appearance')
        error.status = 400
        throw error
      }
      player.appearance = appearance
    }
    if (input?.lastGame !== undefined) {
      if (!isValidId(input.lastGame)) {
        const error = new Error('invalid last game')
        error.status = 400
        throw error
      }
      player.lastGame = input.lastGame
    }
    if (input?.vars !== undefined) {
      const vars = sanitizeVars(input.vars)
      if (vars === undefined) {
        const error = new Error('invalid variables')
        error.status = 400
        throw error
      }
      player.vars = vars
    }
    if (input?.settings !== undefined) {
      const settings = sanitizeSettings(input.settings)
      if (settings === undefined) {
        const error = new Error('invalid settings')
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
