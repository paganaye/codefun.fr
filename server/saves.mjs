import { ValidationError } from './store.mjs'
import { isValidId } from '../shared/ids.mjs'

const SAVE_ID = /^([A-Za-z_][A-Za-z0-9_]*)_p(\d+)_g(\d+)$/
const PLAYER_ID = /^p(\d+)$/

function assert(condition, message) {
  if (!condition) throw new ValidationError(message)
}

function nowIso() {
  return new Date().toISOString()
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

const UNSAFE_PATCH_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function readPatchKey(key, label) {
  assert(typeof key === 'string' && key.length > 0, `${label}: invalid key`)
  assert(!UNSAFE_PATCH_KEYS.has(key), `${label}: forbidden key`)
  return key
}

function readPatchKeys(value, label) {
  if (value === undefined) return undefined
  assert(Array.isArray(value), `${label}: invalid key list`)
  return [...new Set(value.map((key) => readPatchKey(key, label)))]
}

function readPatchObjects(value, label) {
  if (value === undefined) return undefined
  assert(isPlainObject(value), `${label}: invalid object`)
  const result = {}
  for (const [key, entry] of Object.entries(value)) {
    readPatchKey(key, label)
    assert(isPlainObject(entry), `${label}: invalid value`)
    result[key] = entry
  }
  return result
}

function readPatchValues(value, label) {
  if (value === undefined) return undefined
  assert(isPlainObject(value), `${label}: invalid object`)
  const result = {}
  for (const [key, entry] of Object.entries(value)) {
    readPatchKey(key, label)
    result[key] = entry
  }
  return result
}

function normalizeMapPatch(input) {
  assert(isPlainObject(input), 'save: invalid map patch')
  const allowed = new Set([
    'tiles', 'deleteTiles',
    'vars', 'deleteVars',
    'npcs', 'deleteNpcs',
  ])
  for (const key of Object.keys(input)) {
    assert(allowed.has(key), 'save: unknown map patch field')
  }
  const patch = {
    ...(input.tiles !== undefined ? { tiles: readPatchObjects(input.tiles, 'save: tiles') } : {}),
    ...(input.deleteTiles !== undefined ? { deleteTiles: readPatchKeys(input.deleteTiles, 'save: deleteTiles') } : {}),
    ...(input.vars !== undefined ? { vars: readPatchValues(input.vars, 'save: vars') } : {}),
    ...(input.deleteVars !== undefined ? { deleteVars: readPatchKeys(input.deleteVars, 'save: deleteVars') } : {}),
    ...(input.npcs !== undefined ? { npcs: readPatchObjects(input.npcs, 'save: npcs') } : {}),
    ...(input.deleteNpcs !== undefined ? { deleteNpcs: readPatchKeys(input.deleteNpcs, 'save: deleteNpcs') } : {}),
  }
  const empty = !(
    Object.keys(patch.tiles ?? {}).length ||
    patch.deleteTiles?.length ||
    Object.keys(patch.vars ?? {}).length ||
    patch.deleteVars?.length ||
    Object.keys(patch.npcs ?? {}).length ||
    patch.deleteNpcs?.length
  )
  return { patch, empty }
}

function applyMapPatchToEntry(entry, patch) {
  if (!isPlainObject(entry.vars)) entry.vars = {}
  if (!isPlainObject(entry.tiles)) entry.tiles = {}
  for (const key of patch.deleteTiles ?? []) delete entry.tiles[key]
  for (const [key, value] of Object.entries(patch.tiles ?? {})) entry.tiles[key] = value
  for (const key of patch.deleteVars ?? []) delete entry.vars[key]
  for (const [key, value] of Object.entries(patch.vars ?? {})) entry.vars[key] = value
  if (isPlainObject(entry.npcs) || patch.npcs !== undefined || patch.deleteNpcs !== undefined) {
    if (!isPlainObject(entry.npcs)) entry.npcs = {}
    for (const key of patch.deleteNpcs ?? []) delete entry.npcs[key]
    for (const [key, value] of Object.entries(patch.npcs ?? {})) entry.npcs[key] = value
  }
}

function normalizeReplace(input) {
  assert(isPlainObject(input), 'save: invalid instance replacement')
  const allowed = new Set(['gamevars', 'maps', 'npcs', 'libraries'])
  for (const key of Object.keys(input)) {
    assert(allowed.has(key), 'save: unknown instance replacement field')
  }
  const replace = {}
  if (input.gamevars !== undefined) {
    assert(isPlainObject(input.gamevars), 'save: invalid gamevars')
    replace.gamevars = { ...input.gamevars }
  }
  if (input.maps !== undefined) {
    assert(isPlainObject(input.maps), 'save: invalid maps')
    replace.maps = {}
    for (const [mapId, map] of Object.entries(input.maps)) {
      assert(isValidId(mapId), 'save: invalid map id')
      assert(isPlainObject(map), 'save: invalid map')
      const vars = map.vars ?? {}
      const tiles = map.tiles ?? {}
      assert(isPlainObject(vars), 'save: invalid map vars')
      assert(isPlainObject(tiles), 'save: invalid map tiles')
      const entry = { vars: { ...vars }, tiles: { ...tiles } }
      if (map.npcs !== undefined) {
        assert(isPlainObject(map.npcs), 'save: invalid map npcs')
        entry.npcs = readPatchObjects(map.npcs, 'save: map npcs')
      }
      replace.maps[mapId] = entry
    }
  }
  if (input.npcs !== undefined) replace.npcs = readPatchObjects(input.npcs, 'save: npcs')
  if (input.libraries !== undefined) {
    replace.libraries = readLibraryState(input.libraries, 'save: libraries')
  }
  return replace
}

function normalizeInstancePatch(input) {
  assert(isPlainObject(input), 'save: invalid instance patch')
  const allowed = new Set([
    'maps',
    'gamevars', 'deleteGamevars',
    'npcs', 'deleteNpcs',
    'libraries',
    'replace',
  ])
  for (const key of Object.keys(input)) {
    assert(allowed.has(key), 'save: unknown instance patch field')
  }
  const patch = {}
  if (input.replace !== undefined) {
    assert(Object.keys(input).length === 1, 'save: replacement must be exclusive')
    patch.replace = normalizeReplace(input.replace)
    return { patch, empty: Object.keys(patch.replace).length === 0 }
  }
  if (input.maps !== undefined) {
    assert(isPlainObject(input.maps), 'save: invalid maps')
    patch.maps = {}
    for (const [mapId, mapPatch] of Object.entries(input.maps)) {
      assert(isValidId(mapId), 'save: invalid map id')
      const normalized = normalizeMapPatch(mapPatch)
      if (!normalized.empty) patch.maps[mapId] = normalized.patch
    }
    if (!Object.keys(patch.maps).length) delete patch.maps
  }
  if (input.gamevars !== undefined) patch.gamevars = readPatchValues(input.gamevars, 'save: gamevars')
  if (input.deleteGamevars !== undefined) {
    patch.deleteGamevars = readPatchKeys(input.deleteGamevars, 'save: deleteGamevars')
  }
  if (input.npcs !== undefined) patch.npcs = readPatchObjects(input.npcs, 'save: npcs')
  if (input.deleteNpcs !== undefined) {
    patch.deleteNpcs = readPatchKeys(input.deleteNpcs, 'save: deleteNpcs')
  }
  if (input.libraries !== undefined) {
    assert(isPlainObject(input.libraries), 'save: invalid libraries')
    patch.libraries = {}
    for (const [libraryId, libraryPatch] of Object.entries(input.libraries)) {
      assert(isValidId(libraryId), 'save: invalid library name')
      assert(isPlainObject(libraryPatch), 'save: invalid library patch')
      for (const key of Object.keys(libraryPatch)) {
        assert(
          key === 'vars' || key === 'deleteVars',
          'save: unknown library patch field',
        )
      }
      const normalized = {
        ...(libraryPatch.vars !== undefined
          ? { vars: readPatchValues(libraryPatch.vars, `save: variables of ${libraryId}`) }
          : {}),
        ...(libraryPatch.deleteVars !== undefined
          ? { deleteVars: readPatchKeys(libraryPatch.deleteVars, `save: deleteVars of ${libraryId}`) }
          : {}),
      }
      if (
        Object.keys(normalized.vars ?? {}).length ||
        normalized.deleteVars?.length
      ) {
        patch.libraries[libraryId] = normalized
      }
    }
    if (!Object.keys(patch.libraries).length) delete patch.libraries
  }
  const empty = !(
    Object.keys(patch.maps ?? {}).length ||
    Object.keys(patch.gamevars ?? {}).length ||
    patch.deleteGamevars?.length ||
    Object.keys(patch.npcs ?? {}).length ||
    patch.deleteNpcs?.length ||
    Object.keys(patch.libraries ?? {}).length
  )
  return { patch, empty }
}

function readLibraryState(value, label = 'save') {
  if (value === undefined) return {}
  assert(isPlainObject(value), `${label}: invalid libraries`)
  const libraries = {}
  for (const [name, vars] of Object.entries(value)) {
    assert(isValidId(name), `${label}: invalid library name`)
    assert(isPlainObject(vars), `${label}: invalid library variables`)
    libraries[name] = vars
  }
  return libraries
}

function playerId(uid) {
  return `p${uid}`
}

/**
 * Une partie = un fichier JSON dans data/saves.
 * Le serveur attribue le numéro `g` par couple (jeu, owner).
 */
export class SaveStore {
  constructor(deltaStore) {
    this.deltaStore = deltaStore
    /** Sérialise les lectures-modifications-écritures d'une même partie. */
    this.locks = new Map()
  }

  async withLock(id, task) {
    const previous = this.locks.get(id) ?? Promise.resolve()
    const run = previous.then(task, task)
    const stored = run.catch(() => {})
    this.locks.set(id, stored)
    try {
      return await run
    } finally {
      if (this.locks.get(id) === stored) this.locks.delete(id)
    }
  }

  async init() {}

  path(id) {
    assert(typeof id === 'string' && SAVE_ID.test(id), 'save: invalid id')
    return `saves/${id}.json`
  }

  async get(id) {
    try {
      return (await this.deltaStore.getJson(this.path(id))).content
    } catch (error) {
      if (error.code === 'not_found') return null
      throw error
    }
  }

  async listForPlayer(uid) {
    const pid = playerId(uid)
    const listing = await this.deltaStore.listDirectory('saves').catch((error) => {
      if (error.code === 'not_found') return { entries: [] }
      throw error
    })
    const files = listing.entries.filter((entry) => entry.kind === 'file' && entry.name.endsWith('.json'))
    const saves = []
    for (const entry of files) {
      try {
        const data = (await this.deltaStore.getJson(entry.path)).content
        if (!data.players || typeof data.players !== 'object' || !data.players[pid]) continue
        saves.push({
          id: data.id,
          game: data.game,
          owner: data.owner,
          players: Object.keys(data.players),
          createdAt: data.createdAt,
          updatedAt: data.updatedAt,
        })
      } catch {
        // Un fichier cassé ne doit pas bloquer le menu.
      }
    }
    return saves.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
  }

  async create(gameId, ownerUid) {
    assert(isValidId(gameId), 'save: invalid game')
    const owner = playerId(ownerUid)
    const prefix = `${gameId}_${owner}_g`
    const listing = await this.deltaStore.listDirectory('saves').catch((error) => {
      if (error.code === 'not_found') return { entries: [] }
      throw error
    })
    let next = 1
    for (const entry of listing.entries) {
      const file = entry.name
      if (!file.startsWith(prefix)) continue
      const value = Number(file.slice(prefix.length, -'.json'.length))
      if (Number.isInteger(value) && value >= next) next = value + 1
    }
    const id = `${prefix}${next}`
    const now = nowIso()
    const data = {
      format: 'codefun-save@1',
      id,
      game: gameId,
      owner,
      players: {
        [owner]: {
          playervars: {},
        },
      },
      createdAt: now,
      updatedAt: now,
      revision: 0,
      instanceRevision: 0,
      shared: {
        gamevars: {},
        libraries: {},
        maps: {},
        npcs: {},
      },
    }
    await this.deltaStore.setJson(this.path(id), data)
    return data
  }

  async join(id, uid) {
    return this.withLock(id, async () => {
      const data = await this.get(id)
      if (!data) return null
      const pid = playerId(uid)
      if (!data.players[pid]) {
        data.players[pid] = {
          playervars: {},
        }
        data.updatedAt = nowIso()
        data.revision = (Number(data.revision) || 0) + 1
        await this.write(data)
      }
      return data
    })
  }

  /** Remplace l'état complet de la partie. */
  async save(id, uid, input) {
    return this.withLock(id, async () => {
      const data = await this.get(id)
      if (!data) return null
      const pid = playerId(uid)
      assert(data.players && typeof data.players === 'object' && data.players[pid], 'save: player is not a member')
      const shared = input?.shared
      assert(shared && typeof shared === 'object' && !Array.isArray(shared), 'save: invalid shared state')
      const player = input?.player
      assert(player && typeof player === 'object' && !Array.isArray(player), 'save: invalid player state')
      data.shared = {
        gamevars: shared.gamevars && typeof shared.gamevars === 'object' ? shared.gamevars : {},
        libraries: readLibraryState(shared.libraries, 'save'),
        maps: shared.maps && typeof shared.maps === 'object' ? shared.maps : {},
        npcs: shared.npcs && typeof shared.npcs === 'object' ? shared.npcs : {},
      }
      data.players[pid] = {
        playervars: player.playervars && typeof player.playervars === 'object' ? player.playervars : {},
      }
      const replace = normalizeReplace(data.shared)
      data.updatedAt = nowIso()
      data.revision = (Number(data.revision) || 0) + 1
      data.instanceRevision = (Number(data.instanceRevision) || 0) + 1
      await this.write(data)
      return {
        id: data.id,
        game: data.game,
        revision: data.revision,
        instanceRevision: data.instanceRevision,
        updatedAt: data.updatedAt,
        saved: ['full'],
        replace,
      }
    })
  }

  async patchPlayer(id, uid, playervars) {
    assert(playervars && typeof playervars === 'object' && !Array.isArray(playervars), 'save: invalid playervars')
    return this.patch(id, uid, { player: { playervars } })
  }

  async applyInstancePatch(id, uid, input) {
    const { patch, empty } = normalizeInstancePatch(input)
    return this.withLock(id, async () => {
      const data = await this.get(id)
      if (!data) return null
      if (!data.shared || typeof data.shared !== 'object') data.shared = {}
      if (!data.shared.maps || typeof data.shared.maps !== 'object') data.shared.maps = {}
      if (!data.shared.gamevars || typeof data.shared.gamevars !== 'object') data.shared.gamevars = {}
      if (!data.shared.npcs || typeof data.shared.npcs !== 'object') data.shared.npcs = {}
      if (!data.shared.libraries || typeof data.shared.libraries !== 'object') data.shared.libraries = {}
      const pid = playerId(uid)
      assert(data.players && typeof data.players === 'object' && data.players[pid], 'save: player is not a member')
      if (empty) {
        return {
          id: data.id,
          game: data.game,
          revision: Number(data.instanceRevision) || 0,
          updatedAt: data.updatedAt,
          saved: [],
          patch,
        }
      }
      if (patch.replace) {
        const replace = patch.replace
        if (replace.gamevars) data.shared.gamevars = replace.gamevars
        if (replace.maps) data.shared.maps = replace.maps
        if (replace.npcs) data.shared.npcs = replace.npcs
        if (replace.libraries) data.shared.libraries = replace.libraries
      } else {
        for (const [mapId, mapPatch] of Object.entries(patch.maps ?? {})) {
          const entry = isPlainObject(data.shared.maps[mapId])
            ? data.shared.maps[mapId]
            : { vars: {}, tiles: {} }
          applyMapPatchToEntry(entry, mapPatch)
          data.shared.maps[mapId] = entry
        }
        for (const key of patch.deleteGamevars ?? []) delete data.shared.gamevars[key]
        for (const [key, value] of Object.entries(patch.gamevars ?? {})) {
          data.shared.gamevars[key] = value
        }
        for (const key of patch.deleteNpcs ?? []) delete data.shared.npcs[key]
        for (const [key, value] of Object.entries(patch.npcs ?? {})) {
          data.shared.npcs[key] = value
        }
        for (const [libraryId, libraryPatch] of Object.entries(patch.libraries ?? {})) {
          if (!isPlainObject(data.shared.libraries[libraryId])) data.shared.libraries[libraryId] = {}
          for (const key of libraryPatch.deleteVars ?? []) delete data.shared.libraries[libraryId][key]
          for (const [key, value] of Object.entries(libraryPatch.vars ?? {})) {
            data.shared.libraries[libraryId][key] = value
          }
        }
      }
      data.instanceRevision = (Number(data.instanceRevision) || 0) + 1
      data.revision = (Number(data.revision) || 0) + 1
      data.updatedAt = nowIso()
      await this.write(data)
      return {
        id: data.id,
        game: data.game,
        revision: data.instanceRevision,
        updatedAt: data.updatedAt,
        saved: ['instance'],
        patch,
      }
    })
  }

  /** Fusionne uniquement les sections envoyées par le client. */
  async patch(id, uid, input) {
    return this.withLock(id, async () => {
      const data = await this.get(id)
      if (!data) return null
      const pid = playerId(uid)
      assert(data.players && typeof data.players === 'object' && data.players[pid], 'save: player is not a member')
      const player = input?.player
      assert(player && typeof player === 'object' && !Array.isArray(player), 'save: invalid player state')
      data.players[pid] = {
        playervars: player.playervars && typeof player.playervars === 'object' ? player.playervars : {},
      }
      data.updatedAt = nowIso()
      data.revision = (Number(data.revision) || 0) + 1
      await this.write(data)
      return { id: data.id, revision: data.revision, updatedAt: data.updatedAt, saved: ['player'] }
    })
  }

  /** Deletes a save owned by the given player. */
  async delete(id, uid, force = false) {
    return this.withLock(id, async () => {
      const data = await this.get(id)
      if (!data || (!force && data.owner !== playerId(uid))) return false
      await this.deltaStore.deleteJson(this.path(id))
      return true
    })
  }

  /** Deletes every save of a game, whichever player owns it. */
  async deleteForGame(gameId) {
    const listing = await this.deltaStore.listDirectory('saves').catch((error) => {
      if (error.code === 'not_found') return { entries: [] }
      throw error
    })
    let deleted = 0
    for (const entry of listing.entries) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
      let data
      try {
        data = (await this.deltaStore.getJson(entry.path)).content
      } catch {
        continue
      }
      if (data?.game !== gameId) continue
      await this.deltaStore.deleteJson(entry.path)
      deleted += 1
    }
    return deleted
  }

  /** Store-relative paths of every save belonging to a game. */
  async pathsForGame(gameId) {
    const listing = await this.deltaStore.listDirectory('saves').catch((error) => {
      if (error.code === 'not_found') return { entries: [] }
      throw error
    })
    const paths = []
    for (const entry of listing.entries) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
      let data
      try {
        data = (await this.deltaStore.getJson(entry.path)).content
      } catch {
        continue
      }
      if (data?.game === gameId) paths.push(entry.path)
    }
    return paths
  }

  /** Deletes every save owned by the given player. */
  async deleteForPlayer(uid) {
    const owner = playerId(uid)
    const listing = await this.deltaStore.listDirectory('saves').catch((error) => {
      if (error.code === 'not_found') return { entries: [] }
      throw error
    })
    let deleted = 0
    for (const entry of listing.entries) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
      let data
      try {
        data = (await this.deltaStore.getJson(entry.path)).content
      } catch {
        continue
      }
      if (data?.owner !== owner) continue
      await this.deltaStore.deleteJson(entry.path)
      deleted += 1
    }
    return deleted
  }

  async write(data) {
    await this.deltaStore.setJson(this.path(data.id), data)
  }

  /** Vue cliente : la partie entière, plus le joueur courant. */
  async view(id, uid) {
    const data = await this.get(id)
    if (!data) return null
    const pid = playerId(uid)
    assert(data.players[pid], 'save: player is not a member')
    return {
      id: data.id,
      game: data.game,
      owner: data.owner,
      players: data.players,
      revision: data.revision,
      instanceRevision: Number(data.instanceRevision) || 0,
      shared: {
        ...data.shared,
        libraries: data.shared.libraries && typeof data.shared.libraries === 'object' ? data.shared.libraries : {},
        npcs: data.shared.npcs && typeof data.shared.npcs === 'object' ? data.shared.npcs : {},
      },
      playerId: pid,
      player: data.players[pid],
    }
  }
}

export { SAVE_ID, PLAYER_ID }
