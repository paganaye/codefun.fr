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
  assert(typeof key === 'string' && key.length > 0, `${label} : clé invalide`)
  assert(!UNSAFE_PATCH_KEYS.has(key), `${label} : clé interdite`)
  return key
}

function readPatchKeys(value, label) {
  if (value === undefined) return undefined
  assert(Array.isArray(value), `${label} : liste de clés invalide`)
  return [...new Set(value.map((key) => readPatchKey(key, label)))]
}

function readPatchObjects(value, label) {
  if (value === undefined) return undefined
  assert(isPlainObject(value), `${label} : objet invalide`)
  const result = {}
  for (const [key, entry] of Object.entries(value)) {
    readPatchKey(key, label)
    assert(isPlainObject(entry), `${label} : valeur invalide`)
    result[key] = entry
  }
  return result
}

function readPatchValues(value, label) {
  if (value === undefined) return undefined
  assert(isPlainObject(value), `${label} : objet invalide`)
  const result = {}
  for (const [key, entry] of Object.entries(value)) {
    readPatchKey(key, label)
    result[key] = entry
  }
  return result
}

function normalizeMapPatch(input) {
  assert(isPlainObject(input), 'partie : patch de map invalide')
  const allowed = new Set([
    'tiles', 'deleteTiles',
    'vars', 'deleteVars',
    'npcs', 'deleteNpcs',
  ])
  for (const key of Object.keys(input)) {
    assert(allowed.has(key), 'partie : champ de patch de map inconnu')
  }
  const patch = {
    ...(input.tiles !== undefined ? { tiles: readPatchObjects(input.tiles, 'partie : tiles') } : {}),
    ...(input.deleteTiles !== undefined ? { deleteTiles: readPatchKeys(input.deleteTiles, 'partie : deleteTiles') } : {}),
    ...(input.vars !== undefined ? { vars: readPatchValues(input.vars, 'partie : vars') } : {}),
    ...(input.deleteVars !== undefined ? { deleteVars: readPatchKeys(input.deleteVars, 'partie : deleteVars') } : {}),
    ...(input.npcs !== undefined ? { npcs: readPatchObjects(input.npcs, 'partie : npcs') } : {}),
    ...(input.deleteNpcs !== undefined ? { deleteNpcs: readPatchKeys(input.deleteNpcs, 'partie : deleteNpcs') } : {}),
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
  assert(isPlainObject(input), 'partie : remplacement d’instance invalide')
  const allowed = new Set(['gamevars', 'maps', 'npcs', 'libraries'])
  for (const key of Object.keys(input)) {
    assert(allowed.has(key), 'partie : champ de remplacement d’instance inconnu')
  }
  const replace = {}
  if (input.gamevars !== undefined) {
    assert(isPlainObject(input.gamevars), 'partie : gamevars invalides')
    replace.gamevars = { ...input.gamevars }
  }
  if (input.maps !== undefined) {
    assert(isPlainObject(input.maps), 'partie : maps invalides')
    replace.maps = {}
    for (const [mapId, map] of Object.entries(input.maps)) {
      assert(isValidId(mapId), 'partie : identifiant de map invalide')
      assert(isPlainObject(map), 'partie : map invalide')
      const vars = map.vars ?? {}
      const tiles = map.tiles ?? {}
      assert(isPlainObject(vars), 'partie : vars de map invalides')
      assert(isPlainObject(tiles), 'partie : tiles de map invalides')
      const entry = { vars: { ...vars }, tiles: { ...tiles } }
      if (map.npcs !== undefined) {
        assert(isPlainObject(map.npcs), 'partie : npcs de map invalides')
        entry.npcs = readPatchObjects(map.npcs, 'partie : npcs de map')
      }
      replace.maps[mapId] = entry
    }
  }
  if (input.npcs !== undefined) replace.npcs = readPatchObjects(input.npcs, 'partie : npcs')
  if (input.libraries !== undefined) {
    replace.libraries = readLibraryState(input.libraries, 'partie : libraries')
  }
  return replace
}

function normalizeInstancePatch(input) {
  assert(isPlainObject(input), 'partie : patch d’instance invalide')
  const allowed = new Set([
    'maps',
    'gamevars', 'deleteGamevars',
    'npcs', 'deleteNpcs',
    'libraries',
    'replace',
  ])
  for (const key of Object.keys(input)) {
    assert(allowed.has(key), 'partie : champ de patch d’instance inconnu')
  }
  const patch = {}
  if (input.replace !== undefined) {
    assert(Object.keys(input).length === 1, 'partie : remplacement exclusif')
    patch.replace = normalizeReplace(input.replace)
    return { patch, empty: Object.keys(patch.replace).length === 0 }
  }
  if (input.maps !== undefined) {
    assert(isPlainObject(input.maps), 'partie : maps invalides')
    patch.maps = {}
    for (const [mapId, mapPatch] of Object.entries(input.maps)) {
      assert(isValidId(mapId), 'partie : identifiant de map invalide')
      const normalized = normalizeMapPatch(mapPatch)
      if (!normalized.empty) patch.maps[mapId] = normalized.patch
    }
    if (!Object.keys(patch.maps).length) delete patch.maps
  }
  if (input.gamevars !== undefined) patch.gamevars = readPatchValues(input.gamevars, 'partie : gamevars')
  if (input.deleteGamevars !== undefined) {
    patch.deleteGamevars = readPatchKeys(input.deleteGamevars, 'partie : deleteGamevars')
  }
  if (input.npcs !== undefined) patch.npcs = readPatchObjects(input.npcs, 'partie : npcs')
  if (input.deleteNpcs !== undefined) {
    patch.deleteNpcs = readPatchKeys(input.deleteNpcs, 'partie : deleteNpcs')
  }
  if (input.libraries !== undefined) {
    assert(isPlainObject(input.libraries), 'partie : libraries invalides')
    patch.libraries = {}
    for (const [libraryId, libraryPatch] of Object.entries(input.libraries)) {
      assert(isValidId(libraryId), 'partie : nom de librairie invalide')
      assert(isPlainObject(libraryPatch), 'partie : patch de librairie invalide')
      for (const key of Object.keys(libraryPatch)) {
        assert(
          key === 'vars' || key === 'deleteVars',
          'partie : champ de patch de librairie inconnu',
        )
      }
      const normalized = {
        ...(libraryPatch.vars !== undefined
          ? { vars: readPatchValues(libraryPatch.vars, `partie : variables de ${libraryId}`) }
          : {}),
        ...(libraryPatch.deleteVars !== undefined
          ? { deleteVars: readPatchKeys(libraryPatch.deleteVars, `partie : deleteVars de ${libraryId}`) }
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

function readLibraryState(value, label = 'partie') {
  if (value === undefined) return {}
  assert(isPlainObject(value), `${label} : libraries invalides`)
  const libraries = {}
  for (const [name, vars] of Object.entries(value)) {
    assert(isValidId(name), `${label} : nom de librairie invalide`)
    assert(isPlainObject(vars), `${label} : variables de librairie invalides`)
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
    assert(typeof id === 'string' && SAVE_ID.test(id), 'partie : identifiant invalide')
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
    const listing = await this.deltaStore.listDirectory('saves')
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
    assert(isValidId(gameId), 'partie : jeu invalide')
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
      assert(data.players && typeof data.players === 'object' && data.players[pid], 'partie : joueur non membre')
      const shared = input?.shared
      assert(shared && typeof shared === 'object' && !Array.isArray(shared), 'partie : état partagé invalide')
      const player = input?.player
      assert(player && typeof player === 'object' && !Array.isArray(player), 'partie : état joueur invalide')
      data.shared = {
        gamevars: shared.gamevars && typeof shared.gamevars === 'object' ? shared.gamevars : {},
        libraries: readLibraryState(shared.libraries, 'partie'),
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
    assert(playervars && typeof playervars === 'object' && !Array.isArray(playervars), 'partie : playervars invalides')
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
      assert(data.players && typeof data.players === 'object' && data.players[pid], 'partie : joueur non membre')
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
      assert(data.players && typeof data.players === 'object' && data.players[pid], 'partie : joueur non membre')
      const player = input?.player
      assert(player && typeof player === 'object' && !Array.isArray(player), 'partie : état joueur invalide')
      data.players[pid] = {
        playervars: player.playervars && typeof player.playervars === 'object' ? player.playervars : {},
      }
      data.updatedAt = nowIso()
      data.revision = (Number(data.revision) || 0) + 1
      await this.write(data)
      return { id: data.id, revision: data.revision, updatedAt: data.updatedAt, saved: ['player'] }
    })
  }

  async write(data) {
    await this.deltaStore.setJson(this.path(data.id), data)
  }

  /** Vue cliente : la partie entière, plus le joueur courant. */
  async view(id, uid) {
    const data = await this.get(id)
    if (!data) return null
    const pid = playerId(uid)
    assert(data.players[pid], 'partie : joueur non membre')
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
