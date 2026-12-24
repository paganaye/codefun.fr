import { isDeepStrictEqual } from 'node:util'

import { isValidIconRef, isValidId } from '../shared/ids.mjs'
import { extractCharLayerColors } from './charLayerColors.mjs'
import { extractImageColors } from './imageColors.mjs'

/** Un identifiant de jeu ne doit jamais ressembler à un chemin. */

/** Identifiant d'asset du jeu (voir src/game/GameMap.ts). */

const MAX_NAME = 80
const MAX_DESCRIPTION = 2000
const MAX_SIDE = 256

export class ValidationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ValidationError'
  }
}

export function isGameId(value) {
  return isValidId(value)
}

function assert(condition, message) {
  if (!condition) throw new ValidationError(message)
}

function isInteger(value) {
  return Number.isInteger(value)
}

function isJsonValue(value) {
  if (value === null) return true
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return true
  if (Array.isArray(value)) return value.every(isJsonValue)
  if (value && typeof value === 'object') return Object.values(value).every(isJsonValue)
  return false
}

/**
 * Manifest library reference: { name, as }.
 * - name is the canonical library id
 * - as is the local alias used in scripts
 * The order of the array is the fallback order.
 */
function readLibraryRefs(value, owner = 'game') {
  if (value === undefined) return []
  assert(Array.isArray(value), `${owner}: libraries must be an array`)
  const names = new Set()
  const aliases = new Set()
  return value.map((entry, index) => {
    const where = `${owner} : libraries[${index}]`
    assert(entry && typeof entry === 'object' && !Array.isArray(entry), `${where}: object { name, as } expected`)
    const name = entry.name
    const rawAlias = typeof entry.as === 'string' ? entry.as.trim() : ''
    // Empty alias: the library is simply referenced by its own name.
    const alias = rawAlias || name
    assert(isGameId(name), `${where}.name: invalid library id`)
    assert(isValidId(alias), `${where}.as: invalid alias`)
    assert(!names.has(name), `${where}.name: library imported twice`)
    assert(!aliases.has(alias), `${where}.as: alias already in use`)
    names.add(name)
    aliases.add(alias)
    return { name, as: alias }
  })
}

const CUSTOM_VAR_TARGETS = new Set(['item', 'character', 'mob', 'map', 'tile', 'image', 'sound'])
const CUSTOM_VAR_TYPES = new Set(['boolean', 'number', 'string', 'item', 'character', 'choice'])
const CUSTOM_VAR_NAME = /^[a-zA-Z_][a-zA-Z0-9_]*$/

const DEFAULT_CUSTOM_TAGS = {
  item: ['fishable', 'cookable', 'edible', 'quest'],
  character: [],
  mob: [],
  map: [],
  tile: ['fishable', 'harvestable', 'hazard'],
  image: [],
  sound: [],
}

const DEFAULT_CATEGORY_CHOICES = {
  item: ['consumable', 'equipment', 'other'],
  character: [],
  mob: ['enemy', 'boss', 'person'],
  map: [],
  tile: [],
  image: [],
  sound: [],
}

function defaultCustomVars() {
  return Object.fromEntries(
    Object.keys(DEFAULT_CUSTOM_TAGS).map((target) => [
      target,
      [
        { name: 'category', type: 'choice', choices: [...DEFAULT_CATEGORY_CHOICES[target]] },
        { name: 'tags', type: 'choice', multiple: true, choices: [...DEFAULT_CUSTOM_TAGS[target]] },
      ],
    ]),
  )
}

/** Editor-only declaration list for custom data fields, grouped by target type. */
function readCustomVars(value) {
  if (value === undefined) return undefined
  assert(value && typeof value === 'object' && !Array.isArray(value), 'game: customVars must be an object')
  const clean = {}
  for (const [target, entries] of Object.entries(value)) {
    assert(CUSTOM_VAR_TARGETS.has(target), `game: unknown customVars target "${target}"`)
    assert(Array.isArray(entries), `game: customVars.${target} must be an array`)
    const names = new Set()
    const declarations = []
    entries.forEach((entry, index) => {
      const where = `game: customVars.${target}[${index}]`
      assert(entry && typeof entry === 'object' && !Array.isArray(entry), `${where}: object expected`)
      const name = typeof entry.name === 'string' ? entry.name.trim() : ''
      assert(CUSTOM_VAR_NAME.test(name), `${where}.name: invalid name`)
      assert(!names.has(name), `${where}.name: variable declared twice "${name}"`)
      names.add(name)
      assert(typeof entry.type === 'string' && CUSTOM_VAR_TYPES.has(entry.type), `${where}.type: invalid type`)
      if (entry.multiple !== undefined) {
        assert(typeof entry.multiple === 'boolean', `${where}.multiple: boolean expected`)
      }
      if (entry.mandatory !== undefined) {
        assert(typeof entry.mandatory === 'boolean', `${where}.mandatory: boolean expected`)
      }
      let choices
      if (entry.type === 'choice') {
        assert(Array.isArray(entry.choices), `${where}.choices: array expected`)
        const seenChoices = new Set()
        choices = entry.choices.map((choice, choiceIndex) => {
          assert(typeof choice === 'string', `${where}.choices[${choiceIndex}]: string expected`)
          const value = choice.trim()
          assert(value.length >= 1 && value.length <= 80, `${where}.choices[${choiceIndex}]: invalid choice`)
          assert(!seenChoices.has(value), `${where}.choices[${choiceIndex}]: choice declared twice`)
          seenChoices.add(value)
          return value
        })
      }
      let condition
      if (entry.condition !== undefined) {
        assert(typeof entry.condition === 'string', `${where}.condition: string expected`)
        condition = entry.condition.trim()
        if (condition) assert(CUSTOM_VAR_NAME.test(condition), `${where}.condition: invalid field name`)
      }
      declarations.push({
        name,
        type: entry.type,
        ...(entry.multiple ? { multiple: true } : {}),
        ...(choices ? { choices } : {}),
        ...(entry.mandatory ? { mandatory: true } : {}),
        ...(condition ? { condition } : {}),
      })
    })
    if (declarations.length) clean[target] = declarations
  }
  return clean
}

/**
 * Valide l'enveloppe d'une carte `codefun-map@5` et l'enregistre telle quelle.
 * Le contenu des cases n'est pas normalisé : ajouter un champ côté client ne
 * demande pas de toucher au serveur. Les clés de cases restent bornées à la
 * carte, et la taille du corps est plafonnée par l'API.
 */
function validateMapFile(input) {
  assert(input && typeof input === 'object' && !Array.isArray(input), 'map: object expected')
  assert(input.format === 'codefun-map@5', 'map: format codefun-map@5 expected')

  const game = input.game
  assert(isGameId(game), 'map: invalid game id')

  const id = input.id
  assert(isValidId(id), 'map: invalid id')

  const name = typeof input.name === 'string' ? input.name.trim() : ''
  assert(name.length >= 1 && name.length <= MAX_NAME, `map: name must be 1 to ${MAX_NAME} characters`)
  if (input.music !== undefined) {
    assert(
      typeof input.music === 'string' && isValidId(input.music),
      'map: invalid music id',
    )
  }
  if (input.category !== undefined) {
    assert(typeof input.category === 'string' && input.category.trim().length <= 32, 'map: invalid category')
  }
  if (input.tags !== undefined) {
    assert(Array.isArray(input.tags) && input.tags.every((tag) => typeof tag === 'string'), 'map: invalid tags')
  }
  if (input.custom !== undefined) {
    assert(input.custom && typeof input.custom === 'object' && !Array.isArray(input.custom) && isJsonValue(input.custom), 'map: invalid custom')
  }

  const size = input.size
  assert(size && typeof size === 'object', 'map: size missing')
  assert(
    isInteger(size.x) && isInteger(size.y) && size.x >= 1 && size.y >= 1,
    'map: integer dimensions expected',
  )
  assert(
    size.x <= MAX_SIDE && size.y <= MAX_SIDE,
    `map: maximum dimensions ${MAX_SIDE}×${MAX_SIDE}`,
  )

  const spawn = input.spawn
  assert(spawn && typeof spawn === 'object', 'map: spawn missing')
  assert(
    isInteger(spawn.x) && isInteger(spawn.y) && spawn.x >= 0 && spawn.y >= 0,
    'map: invalid spawn',
  )
  assert(spawn.x < size.x && spawn.y < size.y, 'map: spawn outside the map')
  assert(isInteger(spawn.floor), 'map: spawn.floor must be an integer')

  assert(
    input.cells && typeof input.cells === 'object' && !Array.isArray(input.cells),
    'map: cells must be an object',
  )
  const cells = {}
  for (const [key, cell] of Object.entries(input.cells)) {
    const match = /^(\d+),(\d+),(-?\d+)$/.exec(key)
    assert(match, `map: cell with invalid key "${key}"`)
    const x = Number(match[1])
    const y = Number(match[2])
    const floor = Number(match[3])
    assert(x >= 0 && x < size.x && y >= 0 && y < size.y, `map: cell outside the map "${key}"`)
    assert(cell && typeof cell === 'object' && !Array.isArray(cell), `map: invalid cell "${key}"`)
    if (cell.scripts !== undefined) {
      assert(
        cell.scripts && typeof cell.scripts === 'object' && !Array.isArray(cell.scripts),
        `map: invalid scripts "${key}"`,
      )
      for (const trigger of ['walk', 'interact']) {
        const lines = cell.scripts[trigger]
        if (lines === undefined) continue
        assert(
          Array.isArray(lines) && lines.every((line) => typeof line === 'string'),
          `map: scripts.${trigger} must be an array of lines "${key}"`,
        )
      }
    }
    if (cell.category !== undefined) {
      assert(typeof cell.category === 'string' && cell.category.trim().length <= 32, `map: invalid cell category "${key}"`)
    }
    if (cell.tags !== undefined) {
      assert(Array.isArray(cell.tags) && cell.tags.every((tag) => typeof tag === 'string'), `map: invalid cell tags "${key}"`)
    }
    if (cell.custom !== undefined) {
      assert(cell.custom && typeof cell.custom === 'object' && !Array.isArray(cell.custom) && isJsonValue(cell.custom), `map: invalid cell custom "${key}"`)
    }
    cells[`${x},${y},${floor}`] = cell
  }

  if (input.mapvars !== undefined) {
    assert(
      input.mapvars && typeof input.mapvars === 'object' && !Array.isArray(input.mapvars),
      'map: mapvars must be an object',
    )
    for (const [name, value] of Object.entries(input.mapvars)) {
      assert(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name), `map: invalid mapvar name "${name}"`)
      assert(isJsonValue(value), `map: mapvar "${name}" must be a JSON value`)
    }
  }

  if (input.script !== undefined) {
    assert(
      Array.isArray(input.script) && input.script.every((line) => typeof line === 'string'),
      'map: script must be an array of lines',
    )
  }

  if (input.tile_aliases !== undefined) {
    assert(
      input.tile_aliases && typeof input.tile_aliases === 'object' && !Array.isArray(input.tile_aliases),
      'map: invalid tile_aliases',
    )
  }

  return {
    ...input,
    format: 'codefun-map@5',
    game,
    id,
    name,
    size: { x: size.x, y: size.y },
    spawn: { x: spawn.x, y: spawn.y, floor: spawn.floor },
    cells,
    mapvars: input.mapvars ?? {},
    script: input.script ?? [],
  }
}

export function validateMap(input) {
  assert(input && typeof input === 'object' && !Array.isArray(input), 'map: object expected')
  return validateMapFile(input)
}

const CHAR_SET = /^[a-z0-9][a-z0-9_-]{0,63}$/
const CHAR_LAYER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const CHAR_FILE = /^[A-Za-z0-9._-]{1,120}\.(png|json)$/
const MAX_NPC_NAME = 80
const MAX_NPC_DIALOGUE = 20000

/** Position initiale d'un PNJ, facultative. */
function validateNpcPosition(position) {
  if (position === undefined || position === null) return undefined
  assert(position && typeof position === 'object', 'NPC: invalid position')
  const { x, y, z, map } = position
  assert(
    isInteger(x) && isInteger(y) && isInteger(z) && x >= 0 && y >= 0,
    'NPC: integer position expected',
  )
  if (map !== undefined) {
    assert(
      typeof map === 'string' && isValidId(map),
      'NPC: invalid map',
    )
  }
  return { x, y, z, ...(map ? { map } : {}) }
}

/** Apparence : set de personnages + un fichier par catégorie. */
function validateNpcAppearance(appearance) {
  assert(appearance && typeof appearance === 'object', 'NPC: missing appearance')
  assert(typeof appearance.set === 'string', 'NPC: invalid set')
  assert(
    appearance.set === '' || CHAR_SET.test(appearance.set),
    'NPC: invalid set',
  )
  const layers = appearance.layers
  assert(layers && typeof layers === 'object' && !Array.isArray(layers), 'NPC: invalid layers')
  const clean = {}
  for (const [folder, file] of Object.entries(layers)) {
    assert(CHAR_LAYER.test(folder), `NPC: invalid category "${folder}"`)
    assert(typeof file === 'string' && CHAR_FILE.test(file), `NPC: invalid file "${file}"`)
    clean[folder] = file
  }
  return { set: appearance.set, layers: clean }
}

/**
 * Fiche PNJ (`npcs/<id>.json`) : l'apparence référence les assets de la
 * bibliothèque `chars` du jeu (set + un fichier par catégorie). Le placement et les scripts
 * appartiennent aux cases de la map.
 */
export function validateNpcEntry(entry) {
  assert(entry && typeof entry === 'object' && !Array.isArray(entry), 'NPC: invalid entry')
  assert(isValidId(entry.id), 'NPC: invalid id')

  const name = typeof entry.name === 'string' ? entry.name.trim() : ''
  assert(name.length <= MAX_NPC_NAME, `NPC: name must be at most ${MAX_NPC_NAME} characters`)
  const kind = entry.kind
  assert(kind === 'char' || kind === 'npc', 'NPC: kind must be "char" or "npc"')
  assert(entry.colors === undefined || isImageColors(entry.colors), 'NPC: invalid colors')

  const clean = {
    id: entry.id,
    kind,
    name,
    appearance: validateNpcAppearance(entry.appearance),
    ...(entry.colors !== undefined ? { colors: entry.colors } : {}),
    ...(typeof entry.language === 'string' && entry.language.trim()
      ? { language: entry.language.trim() }
      : {}),
    ...(entry.private === true ? { private: true } : {}),
    ...(typeof entry.category === 'string' && entry.category.trim()
      ? { category: entry.category.trim().slice(0, 32) }
      : {}),
    ...(Array.isArray(entry.tags)
      ? {
          tags: [...new Set(
            entry.tags
              .filter((tag) => typeof tag === 'string')
              .map((tag) => tag.trim().toLowerCase())
              .filter(Boolean),
          )],
        }
      : {}),
    ...(entry.custom !== undefined ? { custom: entry.custom } : {}),
  }
  if (clean.custom !== undefined) {
    assert(
      clean.custom && typeof clean.custom === 'object' && !Array.isArray(clean.custom) && isJsonValue(clean.custom),
      'NPC: invalid custom',
    )
  }
  return clean
}

/** Un fichier `npcs/<id>.json` : `{ format: 'codefun-npc@1', ...npc }`. */
export function validateNpcFile(input, expectedId) {
  assert(input && typeof input === 'object' && !Array.isArray(input), 'NPC: object expected')
  assert(input.format === 'codefun-npc@1', 'NPC: format codefun-npc@1 expected')
  const npc = validateNpcEntry(input)
  if (expectedId !== undefined) {
    assert(npc.id === expectedId, `NPC: expected id "${expectedId}"`)
  }
  return { format: 'codefun-npc@1', ...npc }
}

const ITEM_CATEGORIES = new Set(['consumable', 'equipment', 'material', 'quest', 'tool', 'other'])
const EQUIP_SLOTS = new Set(['hand', 'hat', 'costume', 'cape'])
const MAX_ITEM_NAME = 80
const MAX_ITEM_DESC = 4000

/** Objet (`items/<id>.json`). */
export function validateItemEntry(entry) {
  assert(entry && typeof entry === 'object' && !Array.isArray(entry), 'item: invalid entry')
  assert(isValidId(entry.id), 'item: invalid id')

  const name = typeof entry.name === 'string' ? entry.name.trim() : ''
  assert(name.length >= 1 && name.length <= MAX_ITEM_NAME, `item: name must be 1 to ${MAX_ITEM_NAME} characters`)
  const desc = typeof entry.desc === 'string' ? entry.desc : ''
  assert(desc.length <= MAX_ITEM_DESC, `item: description must be at most ${MAX_ITEM_DESC} characters`)

  const clean = {
    id: entry.id,
    name,
    desc,
    ...(typeof entry.icon === 'string' && entry.icon ? { icon: entry.icon } : {}),
    ...(entry.category !== undefined ? { category: entry.category } : {}),
    ...(entry.tags !== undefined ? { tags: entry.tags } : {}),
    ...(entry.price !== undefined ? { price: entry.price } : {}),
    ...(entry.sellPrice !== undefined ? { sellPrice: entry.sellPrice } : {}),
    ...(entry.edible !== undefined ? { edible: Boolean(entry.edible) } : {}),
    ...(entry.cookable !== undefined ? { cookable: Boolean(entry.cookable) } : {}),
    ...(entry.equipSlots !== undefined ? { equipSlots: entry.equipSlots } : {}),
    ...(entry.use !== undefined ? { use: entry.use } : {}),
    ...(entry.tool !== undefined ? { tool: Boolean(entry.tool) } : {}),
    ...(entry.custom !== undefined ? { custom: entry.custom } : {}),
  }

  if (clean.icon !== undefined) {
    assert(typeof clean.icon === 'string' && isValidIconRef(clean.icon), 'item: invalid icon')
  }
  if (clean.category !== undefined) {
    assert(typeof clean.category === 'string' && clean.category.trim().length >= 1 && clean.category.trim().length <= 32, 'item: invalid category')
    clean.category = clean.category.trim()
  }
  if (clean.custom !== undefined) {
    assert(
      clean.custom &&
        typeof clean.custom === 'object' &&
        !Array.isArray(clean.custom) &&
        isJsonValue(clean.custom),
      'item: invalid custom',
    )
  }
  if (clean.tags !== undefined) {
    assert(Array.isArray(clean.tags), 'item: invalid tags')
    clean.tags = clean.tags.map((tag) => {
      assert(typeof tag === 'string' && tag.trim().length > 0 && tag.trim().length <= 32, 'item: invalid tag')
      return tag.trim()
    })
  }
  if (clean.price !== undefined) {
    assert(typeof clean.price === 'number' && Number.isFinite(clean.price) && clean.price >= 0, 'item: invalid price')
  }
  if (clean.sellPrice !== undefined) {
    assert(typeof clean.sellPrice === 'number' && Number.isFinite(clean.sellPrice) && clean.sellPrice >= 0, 'item: invalid sell price')
  }
  if (clean.equipSlots !== undefined) {
    assert(Array.isArray(clean.equipSlots), 'item: invalid slots')
    clean.equipSlots = clean.equipSlots.map((slot) => {
      assert(typeof slot === 'string' && EQUIP_SLOTS.has(slot), 'item: invalid slot')
      return slot
    })
  }
  if (clean.use !== undefined) {
    assert(clean.use && typeof clean.use === 'object' && !Array.isArray(clean.use), 'item: invalid use')
    assert(clean.use.type === 'heal', 'item: invalid use type')
    for (const field of ['hp', 'mana']) {
      if (clean.use[field] === undefined) continue
      assert(typeof clean.use[field] === 'number' && Number.isFinite(clean.use[field]) && clean.use[field] >= 0, `item: invalid ${field}`)
    }
  }
  return clean
}

/** Un fichier `items/<id>.json` : `{ format: 'codefun-item@1', ...item }`. */
export function validateItemFile(input, expectedId) {
  assert(input && typeof input === 'object' && !Array.isArray(input), 'items: object expected')
  assert(input.format === 'codefun-item@1', 'items: format codefun-item@1 expected')
  const item = validateItemEntry(input)
  if (expectedId !== undefined) {
    assert(item.id === expectedId, `item: expected id "${expectedId}"`)
  }
  return { format: 'codefun-item@1', ...item }
}

function npcFromFile(file) {
  const { format: _format, ...npc } = file
  return npc
}

function itemFromFile(file) {
  const { format: _format, ...item } = file
  return item
}

const CHARS_SKIPPED = new Set(['14Watermark', '15Background', 'copyright'])

/**
 * Stockage fichier des jeux.
 *
 *   data/games/<id>/game.json  manifeste (propriétaire, visibilité, version)
 *   data/games/<id>/maps/...   cartes + scripts
 *   data/games/<id>/tiles|chars|ui/...  assets du jeu
 *
 * Un jeu peut déclarer `libraries: [{ name, as }, ...]` : la résolution des
 * assets cherche d'abord dans le jeu, puis dans ses librairies.
 *
 * Le disque est le contenu, l'index est reconstruit à la volée. Les écritures
 * d'un même jeu sont sérialisées pour ne pas entrelacer deux PUT.
 */
export class GameStore {
  constructor(deltaStore) {
    this.deltaStore = deltaStore
    /** @type {Map<string, Promise<unknown>>} */
    this.locks = new Map()
  }

  async init() {
    if (!this.deltaStore) throw new Error('DeltaStore requis pour GameStore')
  }

  gameRelative(id, ...parts) {
    if (!isGameId(id)) throw new ValidationError('invalid game id')
    return `games/${id}/${parts.join('/')}`
  }

  mapRelative(id, file) {
    if (
      typeof file !== 'string' ||
      !file ||
      file.includes('\\') ||
      file.startsWith('/')
    ) {
      throw new ValidationError('invalid map path')
    }
    const parts = file.split('/')
    if (parts.some((part) => !part || part === '.' || part === '..')) {
      throw new ValidationError('invalid map path')
    }
    return this.gameRelative(id, ...parts)
  }

  async readContent(relative) {
    try {
      return (await this.deltaStore.getJson(relative)).content
    } catch (error) {
      if (error.code === 'not_found') {
        const missing = new Error(`file not found: ${relative}`)
        missing.code = 'ENOENT'
        throw missing
      }
      throw error
    }
  }

  async writeContent(relative, value) {
    await this.deltaStore.setJson(relative, value)
  }

  /**
   * Chaîne de résolution d'un jeu : lui-même, puis ses librairies déclarées
   * dans `game.json` (récursivement), sans doublon. L'ordre est l'ordre de
   * priorité : le premier fichier trouvé gagne.
   *
   * Un cycle est une erreur. Un diamant est dédupliqué : la librairie
   * partagée n'apparaît qu'une fois dans la chaîne.
   */
  async gameChain(id) {
    if (!isGameId(id)) throw new ValidationError('invalid game id')
    const chain = []
    const seen = new Set()
    const visiting = new Set()
    const visit = async (gameId) => {
      if (visiting.has(gameId)) {
        throw new ValidationError(`library: circular dependency (${[...visiting, gameId].join(' -> ')})`)
      }
      if (seen.has(gameId)) return
      seen.add(gameId)
      visiting.add(gameId)
      chain.push(gameId)
      try {
        let game
        try {
          game = await this.readGame(gameId)
        } catch (error) {
          if (error.code === 'ENOENT') return
          throw error
        }
        const libraries = readLibraryRefs(game.libraries, gameId)
        for (const library of libraries) await visit(library.name)
      } finally {
        visiting.delete(gameId)
      }
    }
    await visit(id)
    return chain
  }

  /**
   * Vérifie un graphe de librairies avant écriture : cycles et librairies
   * introuvables sont refusés. Un diamant reste autorisé.
   */
  async validateLibraryGraph(rootId, rootRefs) {
    const visiting = new Set()
    const visit = async (gameId, refsOverride = null) => {
      if (visiting.has(gameId)) {
        throw new ValidationError(`library: circular dependency (${[...visiting, gameId].join(' -> ')})`)
      }
      visiting.add(gameId)
      try {
        let refs = refsOverride
        if (!refs) {
          const game = await this.readGame(gameId)
          refs = readLibraryRefs(game.libraries, gameId)
        }
        for (const ref of refs) {
          try {
            await this.readGame(ref.name)
          } catch (error) {
            if (error.code === 'ENOENT') throw new ValidationError(`library not found: ${ref.name}`)
            throw error
          }
          await visit(ref.name)
        }
      } finally {
        visiting.delete(gameId)
      }
    }
    await visit(rootId, rootRefs)
  }

  /** Crée un nouveau jeu avec une carte vide et une librairie de base. */
  async createGame(input, ownerUid = null) {
    const name = typeof input?.name === 'string' ? input.name.trim().slice(0, MAX_NAME) : ''
    assert(name.length >= 1, 'game: name required')
    const baseLibrary =
      typeof input?.baseLibrary === 'string' && input.baseLibrary.trim()
        ? input.baseLibrary.trim()
        : 'g1'
    assert(isGameId(baseLibrary), 'game: invalid base library')
    try {
      await this.readGame(baseLibrary)
    } catch (error) {
      if (error.code === 'ENOENT') throw new ValidationError(`base library not found: ${baseLibrary}`)
      throw error
    }

    const listing = await this.deltaStore.listDirectory('games')
    // Game ids g1..g9 are reserved for repository games; runtime games start at g10.
    let nextId = 10
    for (const entry of listing.entries) {
      if (entry.kind !== 'directory') continue
      const match = /^g(\d+)$/.exec(entry.name)
      if (match) nextId = Math.max(nextId, Number(match[1]) + 1)
    }
    const id = `g${nextId}`
    const now = new Date().toISOString()
    const size = { x: 24, y: 18 }
    const map = validateMap({
      format: 'codefun-map@5',
      game: id,
      id: 'm1',
      version: 1,
      name,
      size,
      spawn: { x: Math.floor(size.x / 2), y: Math.floor(size.y / 2), floor: 0 },
      cells: {},
    })
    const game = {
      format: 'codefun-game@1',
      language: 'en',
      id,
      name,
      ownerUid: ownerUid ?? 'local',
      visibility: 'public',
      createdAt: now,
      updatedAt: now,
      version: 1,
      mapChanges: 'personal',
      defaultMap: map.id,
      libraries: [{ name: baseLibrary, as: baseLibrary }],
      gamevars: {},
      playervars: {},
      customVars: defaultCustomVars(),
      gameConsts: {
        useLife: true,
        lifeMax: 100,
        useMana: true,
        manaMax: 100,
        useGold: true,
        useDiamonds: true,
      },
      script: [],
      nextMap: 2,
      maps: [{ id: map.id, name: map.name, file: `maps/${map.id}.json` }],
    }
    await this.writeContent(this.gameRelative(id, 'maps', `${map.id}.json`), map)
    await this.writeContent(this.gameRelative(id, 'game.json'), game)
    return game
  }

  /** Remplace la liste ordonnée des librairies importées par un jeu. */
  async saveLibraries(id, input) {
    assert(Array.isArray(input), 'game: libraries must be an array')
    const refs = readLibraryRefs(input, id)
    await this.validateLibraryGraph(id, refs)
    const game = await this.readGame(id)
    const updated = {
      ...game,
      libraries: refs,
      updatedAt: new Date().toISOString(),
      version: (Number.isInteger(game.version) ? game.version : 0) + 1,
    }
    await this.writeContent(this.gameRelative(id, 'game.json'), updated)
    return updated
  }

  /**
   * Manifests de script pour le jeu et toutes les librairies atteignables.
   * Chaque monde garde ses propres alias et sa propre liste de dépendances :
   * une librairie ne voit pas les librairies sœurs du jeu hôte.
   */
  async getScriptWorlds(id) {
    const chain = await this.gameChain(id)
    const worlds = {}
    for (const gameId of chain) {
      const game = await this.readGame(gameId)
      worlds[gameId] = {
        id: gameId,
        gamevars: game.gamevars && typeof game.gamevars === 'object' ? game.gamevars : {},
        playervars: game.playervars && typeof game.playervars === 'object' ? game.playervars : {},
        script: Array.isArray(game.script) ? game.script : [],
        libraries: readLibraryRefs(game.libraries, gameId),
      }
    }
    return { root: id, worlds }
  }

  normalizeAssetRelative(relative) {
    if (typeof relative !== 'string' || !relative || relative.includes('\0')) {
      throw new ValidationError('invalid asset path')
    }
    const normalized = relative.replace(/\\/g, '/')
    if (normalized.startsWith('/')) throw new ValidationError('invalid asset path')
    const segments = normalized.split('/')
    if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
      throw new ValidationError('invalid asset path')
    }
    return segments.join('/')
  }

  async readAsset(id, relative) {
    const clean = this.normalizeAssetRelative(relative)
    for (const gameId of await this.gameChain(id)) {
      const path = `games/${gameId}/${clean}`
      try {
        if (clean.endsWith('.json')) {
          try {
            const found = await this.deltaStore.getJson(path)
            return {
              bytes: Buffer.from(`${JSON.stringify(found.content)}\n`, 'utf8'),
              revision: found.revision,
              json: true,
            }
          } catch (error) {
            if (
              error.code !== 'not_found' &&
              error.code !== 'invalid_json' &&
              error.code !== 'invalid_json_envelope'
            ) {
              throw error
            }
            const companion = `games/${gameId}/${clean.slice(0, -5)}.png.json`
            try {
              const found = await this.deltaStore.getJson(companion)
              return {
                bytes: Buffer.from(`${JSON.stringify(found.content)}\n`, 'utf8'),
                revision: found.revision,
                json: true,
              }
            } catch (companionError) {
              if (
                companionError.code !== 'not_found' &&
                companionError.code !== 'invalid_json' &&
                companionError.code !== 'invalid_json_envelope'
              ) {
                throw companionError
              }
              continue
            }
          }
        }
        const found = await this.deltaStore.getFile(path)
        return { bytes: found.bytes, revision: found.revision, json: false }
      } catch (error) {
        if (
          error.code === 'not_found' ||
          error.code === 'invalid_json' ||
          error.code === 'invalid_json_envelope' ||
          error.code === 'invalid_meta'
        ) {
          continue
        }
        throw error
      }
    }
    return null
  }

  async readCharAsset(id, relative) {
    const clean = this.normalizeAssetRelative(relative)
    const segments = clean.split('/')
    if (segments.length !== 3 || !segments[1] || segments[1].endsWith('$') || CHARS_SKIPPED.has(segments[1])) {
      return null
    }
    for (const gameId of await this.gameChain(id)) {
      const base = `games/${gameId}/chars/${clean}`
      if (clean.endsWith('.png')) {
        try {
          const found = await this.deltaStore.getFile(base)
          return { bytes: found.bytes, revision: found.revision, json: false }
        } catch (error) {
          if (error.code === 'not_found' || error.code === 'invalid_meta') continue
          throw error
        }
        continue
      }
      if (clean.endsWith('.json')) {
        try {
          const found = await this.deltaStore.getJson(base)
          return {
            bytes: Buffer.from(`${JSON.stringify(found.content)}\n`, 'utf8'),
            revision: found.revision,
            json: true,
          }
        } catch (error) {
          if (error.code !== 'not_found' && error.code !== 'invalid_json' && error.code !== 'invalid_json_envelope') {
            throw error
          }
        }
        if (!clean.endsWith('.meta.json')) {
          const companion = `games/${gameId}/chars/${clean.slice(0, -5)}.png.json`
          try {
            const found = await this.deltaStore.getJson(companion)
            return {
              bytes: Buffer.from(`${JSON.stringify(found.content)}\n`, 'utf8'),
              revision: found.revision,
              json: true,
            }
          } catch (error) {
            if (error.code === 'not_found' || error.code === 'invalid_json' || error.code === 'invalid_json_envelope') {
              continue
            }
            throw error
          }
        }
      }
    }
    return null
  }

  async listCharSets(id) {
    const worlds = await this.gameChain(id)
    const profiles = {}
    for (const worldId of [...worlds].reverse()) {
      try {
        const manifest = (await this.deltaStore.getJson(`games/${worldId}/chars/profiles.json`)).content
        Object.assign(profiles, manifest.profiles ?? {})
      } catch (error) {
        if (error.code !== 'not_found' && error.code !== 'invalid_json' && error.code !== 'invalid_json_envelope') {
          throw error
        }
      }
    }

    const setIds = new Set()
    for (const worldId of worlds) {
      try {
        const listing = await this.deltaStore.listDirectory(`games/${worldId}/chars`)
        for (const entry of listing.entries) {
          if (entry.kind === 'directory') setIds.add(entry.name)
        }
      } catch (error) {
        if (error.code !== 'not_found') throw error
      }
    }

    const sets = []
    for (const setId of [...setIds].sort((a, b) => a.localeCompare(b))) {
      let clips = null
      let colors
      for (const worldId of worlds) {
        try {
          const content = (await this.deltaStore.getJson(`games/${worldId}/chars/${setId}/charset.json`)).content
          clips = content
          colors = content?.colors
          break
        } catch (error) {
          if (error.code !== 'not_found' && error.code !== 'invalid_json' && error.code !== 'invalid_json_envelope') {
            break
          }
        }
      }

      const folders = new Set()
      for (const worldId of worlds) {
        try {
          const listing = await this.deltaStore.listDirectory(`games/${worldId}/chars/${setId}`)
          for (const entry of listing.entries) {
            if (entry.kind === 'directory') folders.add(entry.name)
          }
        } catch (error) {
          if (error.code !== 'not_found') throw error
        }
      }

      const layers = []
      for (const folder of [...folders].sort((a, b) => a.localeCompare(b))) {
        if (folder.endsWith('$') || CHARS_SKIPPED.has(folder)) continue
        let backed = false
        const filesByBase = new Map()
        for (const worldId of [...worlds].reverse()) {
          let listing
          try {
            listing = await this.deltaStore.listDirectory(`games/${worldId}/chars/${setId}/${folder}`)
          } catch (error) {
            if (error.code === 'not_found') continue
            throw error
          }
          const names = listing.entries
            .filter((entry) => entry.kind === 'file' && !entry.name.endsWith('.meta.json'))
            .map((entry) => entry.name)
          if (names.some((name) => name.endsWith('.back.png'))) backed = true
          const bases = new Set()
          for (const name of names) {
            if (name.endsWith('.back.png')) bases.add(name.slice(0, -'.back.png'.length))
            else if (name.endsWith('.png') || name.endsWith('.json')) {
              bases.add(name.slice(0, name.lastIndexOf('.')))
            }
          }
          for (const base of bases) {
            if (names.includes(`${base}.json`)) filesByBase.set(base, `${base}.json`)
            else if (names.includes(`${base}.png`)) filesByBase.set(base, `${base}.png`)
          }
        }
        const files = [...filesByBase.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([, file]) => file)
        if (!files.length) continue
        layers.push({ folder, width: 96, height: 128, variants: 4, backed, files })
      }
      if (!layers.length) continue
      layers.sort((a, b) => a.folder.localeCompare(b.folder))
      sets.push({
        id: setId,
        name: typeof clips?.name === 'string' && clips.name.trim() ? clips.name.trim() : setId,
        geometry: clips?.geometry ?? profiles[setId] ?? null,
        clips,
        layers,
        ...(colors ? { colors } : {}),
      })
    }
    return sets.sort((a, b) => a.id.localeCompare(b.id))
  }

  /** Recalcule les couleurs d'un calque et les enregistre dans le charset. */
  async updateCharLayerColors(gameId, setId, folder, file) {
    let charsetPath = null
    for (const worldId of await this.gameChain(gameId)) {
      const path = `games/${worldId}/chars/${setId}/charset.json`
      if (await this.deltaStore.exists(path)) {
        charsetPath = path
        break
      }
    }
    if (!charsetPath) return false
    const colors = await extractCharLayerColors({
      setId,
      folder,
      file,
      readAsset: (relative) => this.readCharAsset(gameId, relative),
    })
    if (!colors) return false
    const found = await this.deltaStore.getJson(charsetPath)
    const content = found?.content
    if (!content || typeof content !== 'object' || Array.isArray(content)) return false
    const allColors =
      content.colors && typeof content.colors === 'object' && !Array.isArray(content.colors)
        ? { ...content.colors }
        : {}
    const folderColors =
      allColors[folder] && typeof allColors[folder] === 'object' && !Array.isArray(allColors[folder])
        ? { ...allColors[folder] }
        : {}
    const current = folderColors[file]
    if (current && current.background === colors.background && current.border === colors.border) {
      return false
    }
    folderColors[file] = colors
    allColors[folder] = folderColors
    content.colors = allColors
    await this.deltaStore.setJson(charsetPath, content)
    return true
  }

  async readJsonDirectory(worldId, directoryName, validateFile, label) {
    let listing
    try {
      listing = await this.deltaStore.listDirectory(`games/${worldId}/${directoryName}`)
    } catch (error) {
      if (error.code === 'not_found') return null
      throw error
    }
    const elements = []
    for (const entry of listing.entries) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue
      const elementId = entry.name.slice(0, -5)
      if (!isValidId(elementId)) continue
      try {
        const content = (await this.deltaStore.getJson(entry.path)).content
        elements.push(validateFile(content, elementId))
      } catch (error) {
        console.warn(`[${label}] ${entry.name} ignoré : ${error.message}`)
      }
    }
    return elements.sort((left, right) => left.id.localeCompare(right.id))
  }

  async list() {
    const listing = await this.deltaStore.listDirectory('games')
    const games = []
    for (const entry of listing.entries) {
      if (entry.kind !== 'directory' || !isGameId(entry.name)) continue
      try {
        games.push(await this.readGame(entry.name))
      } catch (error) {
        console.warn(`[données] jeu ignoré (${entry.name}) : ${error.message}`)
      }
    }
    return games.sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  }

  /** Lit le manifeste du jeu et retrouve l'entrée d'une carte. */
  async mapEntry(id, mapId) {
    if (!isValidId(mapId)) {
      throw new ValidationError('map: invalid id')
    }
    const game = await this.readGame(id)
    if (game.format !== 'codefun-game@1' || !Array.isArray(game.maps)) {
      throw new ValidationError('game: expected codefun-game@1 manifest')
    }
    const entry = game.maps.find((item) => item?.id === mapId)
    if (!entry) throw new ValidationError('map not found')
    return { game, entry }
  }

  async readMap(id, mapId) {
    const { game, entry } = await this.mapEntry(id, mapId)
    const map = await this.readContent(this.mapRelative(id, entry.file))
    if (map.id !== mapId || map.game !== id) {
      throw new ValidationError('map: content does not match manifest')
    }
    return { game, map }
  }

  async readGame(id) {
    const game = await this.readContent(this.gameRelative(id, 'game.json'))
    if (game.format !== 'codefun-game@1') {
      throw new ValidationError('game: expected codefun-game@1 manifest')
    }
    if (game.libraries !== undefined) readLibraryRefs(game.libraries, id)
    if (game.customVars !== undefined) readCustomVars(game.customVars)
    return game
  }

  async get(id) {
    try {
      const game = await this.readGame(id)
      const mapId = game.defaultMap ?? game.maps?.[0]?.id
      const { map } = await this.readMap(id, mapId)
      return { game, map }
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
  }

  /** Versions publiées d'un jeu, de la plus ancienne à la plus récente. */
  async listPublishedVersions(id) {
    if (!isGameId(id)) throw new ValidationError('invalid game id')
    return this.deltaStore.listSnapshots({ scope: `games/${id}` })
  }

  publicationRelative(id) {
    if (!isGameId(id)) throw new ValidationError('invalid game id')
    return `publication/${id}.json`
  }

  async getPublication(id) {
    try {
      const content = await this.readContent(this.publicationRelative(id))
      return content && typeof content === 'object' && !Array.isArray(content) ? content : null
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'not_found') return null
      throw error
    }
  }

  /**
   * Fige la version dev dans un snapshot immuable et épingle les versions
   * publiées des bibliothèques utilisées.
   */
  async publish(id, options = {}) {
    if (!isGameId(id)) throw new ValidationError('invalid game id')
    const pegi = Number(options?.pegi)
    if (!Number.isInteger(pegi) || ![3, 7, 12, 16, 18].includes(pegi)) {
      throw new ValidationError('invalid PEGI: expected 3, 7, 12, 16 or 18')
    }
    const loaded = await this.get(id)
    if (!loaded) throw new ValidationError('game not found')

    const scope = `games/${id}`
    const publication = await this.getPublication(id)
    const snapshots = await this.deltaStore.listSnapshots({ scope })
    const latest = snapshots[snapshots.length - 1] ?? null
    const targetVersion = publication?.published && Number.isInteger(publication.version)
      ? publication.version
      : latest?.version ?? null
    const now = new Date().toISOString()

    // Un changement de PEGI ou une republication ne nécessite pas un nouveau snapshot.
    if (targetVersion !== null && snapshots.some((entry) => entry.version === targetVersion)) {
      const diff = await this.deltaStore.snapshotDiff(scope, targetVersion)
      if (!diff.hasChanges) {
        const unchanged = Boolean(
          publication?.published &&
          publication.version === targetVersion &&
          publication.pegi === pegi,
        )
        const pegiChanged = publication?.pegi !== pegi
        const republished = publication?.published !== true
        const nextPublication = unchanged
          ? publication
          : {
              format: 'codefun-publication@1',
              published: true,
              version: targetVersion,
              publishedAt: publication?.publishedAt ?? latest?.createdAt ?? now,
              pegi,
              updatedAt: now,
            }
        if (!unchanged) await this.writeContent(this.publicationRelative(id), nextPublication)
        return {
          version: targetVersion,
          scope,
          key: id,
          createdAt: nextPublication?.publishedAt ?? now,
          changed: [],
          unchanged: diff.unchanged,
          deleted: [],
          noChanges: true,
          pegiChanged,
          republished,
          publication: nextPublication,
        }
      }
    }

    const chain = await this.gameChain(id)
    const worlds = {}
    for (const worldId of chain.slice(1)) {
      const librarySnapshots = await this.deltaStore.listSnapshots({ scope: `games/${worldId}` })
      if (!librarySnapshots.length) {
        throw new ValidationError(`library ${worldId} has no published version`)
      }
      worlds[worldId] = librarySnapshots[librarySnapshots.length - 1].version
    }
    const assets = await buildAssetCatalog(this, id)
    await this.writeContent(assetCatalogRelative(id), {
      format: ASSET_CATALOG_FORMAT,
      assets,
    })
    const snapshot = await this.deltaStore.saveSnapshot({
      scope,
      key: id,
      canReferencePreviousSnapshots: true,
      metadata: { worlds },
    })
    await this.writeContent(this.publicationRelative(id), {
      format: 'codefun-publication@1',
      published: true,
      version: snapshot.version,
      publishedAt: snapshot.createdAt,
      pegi,
      updatedAt: now,
    })
    return snapshot
  }

  /** Retire le jeu des versions jouables par les autres joueurs. */
  async unpublish(id) {
    if (!isGameId(id)) throw new ValidationError('invalid game id')
    try {
      await this.readGame(id)
    } catch (error) {
      if (error.code === 'ENOENT') throw new ValidationError('game not found')
      throw error
    }
    const previous = await this.getPublication(id)
    const now = new Date().toISOString()
    const publication = {
      format: 'codefun-publication@1',
      published: false,
      version: previous?.version ?? null,
      publishedAt: previous?.publishedAt ?? null,
      pegi: previous?.pegi ?? null,
      unpublishedAt: now,
      updatedAt: now,
    }
    await this.writeContent(this.publicationRelative(id), publication)
    return publication
  }

  /** Vue de lecture d'une version publiée, avec ses bibliothèques épinglées. */
  async createPublishedView(id, version) {
    if (!isGameId(id)) throw new ValidationError('invalid game id')
    if (!Number.isInteger(version) || version < 1) return null
    const versions = new Map([[id, version]])
    const queue = [[id, version]]
    while (queue.length) {
      const [worldId, worldVersion] = queue.shift()
      const manifest = await this.deltaStore.getSnapshot(`games/${worldId}`, worldVersion)
      if (!manifest) {
        if (worldId === id) return null
        throw new ValidationError(`library ${worldId} v${worldVersion} not found`)
      }
      const metadata = manifest.metadata
      const worlds = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
        ? metadata.worlds
        : null
      if (worlds && typeof worlds === 'object' && !Array.isArray(worlds)) {
        for (const [libraryId, rawVersion] of Object.entries(worlds)) {
          const libraryVersion = Number(rawVersion)
          if (!isGameId(libraryId) || !Number.isInteger(libraryVersion) || libraryVersion < 1) continue
          if (versions.has(libraryId)) continue
          versions.set(libraryId, libraryVersion)
          queue.push([libraryId, libraryVersion])
        }
      }
    }
    const scopes = {}
    for (const [worldId, worldVersion] of versions) {
      scopes[`games/${worldId}`] = worldVersion
    }
    return this.deltaStore.createSnapshotView(scopes)
  }

  /** Met à jour les réglages du jeu sans toucher aux cartes ni aux scripts. */
  async saveGame(id, input) {
    assert(input && typeof input === 'object' && !Array.isArray(input), 'game: object expected')
    const game = await this.readGame(id)
    const name = input.name === undefined ? game.name : String(input.name).trim()
    assert(name.length >= 1 && name.length <= MAX_NAME, `game: name must be 1 to ${MAX_NAME} characters`)
    const description = input.description === undefined ? game.description : String(input.description).trim()
    assert(
      description === undefined || description.length <= MAX_DESCRIPTION,
      `game: description must be at most ${MAX_DESCRIPTION} characters`,
    )
    const author = input.author === undefined ? game.author : String(input.author).trim()
    assert(author === undefined || author.length <= MAX_NAME, `game: author must be at most ${MAX_NAME} characters`)
    const visibility = input.visibility === undefined ? game.visibility : input.visibility
    assert(visibility === 'public' || visibility === 'private', 'game: invalid visibility')
    const mapChanges = input.mapChanges === undefined ? game.mapChanges : input.mapChanges
    assert(mapChanges === 'personal' || mapChanges === 'shared', 'game: invalid map sharing')
    const language = input.language === undefined ? game.language : String(input.language).trim()
    assert(language === undefined || language.length <= 16, 'game: invalid language')
    const defaultMap = input.defaultMap === undefined ? game.defaultMap : input.defaultMap
    assert(
      Array.isArray(game.maps) && game.maps.some((entry) => entry?.id === defaultMap),
      'game: invalid default map',
    )
    const customVars = input.customVars === undefined ? undefined : readCustomVars(input.customVars)
    const updated = {
      ...game,
      name,
      ...(description ? { description } : {}),
      ...(author ? { author } : {}),
      visibility,
      mapChanges,
      defaultMap,
      ...(language ? { language } : {}),
      ...(customVars && Object.keys(customVars).length ? { customVars } : {}),
      updatedAt: new Date().toISOString(),
      version: (Number.isInteger(game.version) ? game.version : 0) + 1,
    }
    if (!language) delete updated.language
    if (!description) delete updated.description
    if (!author) delete updated.author
    if (customVars !== undefined && !Object.keys(customVars).length) delete updated.customVars
    await this.writeContent(this.gameRelative(id, 'game.json'), updated)
    return updated
  }

  async saveGameScript(id, input) {
    assert(input && typeof input === 'object' && !Array.isArray(input), 'game script: object expected')
    assert(Array.isArray(input.script) && input.script.every((line) => typeof line === 'string'), 'game script: array of lines expected')
    for (const field of ['gamevars', 'playervars']) {
      const values = input[field]
      assert(values && typeof values === 'object' && !Array.isArray(values), `game script: invalid ${field}`)
      for (const [name, value] of Object.entries(values)) {
        assert(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name), `game script: invalid ${field} name "${name}"`)
        assert(isJsonValue(value), `game script: ${field} "${name}" must be a JSON value`)
      }
    }
    const game = await this.readGame(id)
    if (
      isDeepStrictEqual(game.script ?? [], input.script) &&
      isDeepStrictEqual(game.gamevars ?? {}, input.gamevars) &&
      isDeepStrictEqual(game.playervars ?? {}, input.playervars)
    ) {
      return { game }
    }
    const updated = {
      ...game,
      script: input.script,
      gamevars: input.gamevars,
      playervars: input.playervars,
      updatedAt: new Date().toISOString(),
      version: (Number.isInteger(game.version) ? game.version : 0) + 1,
    }
    await this.writeContent(this.gameRelative(id, 'game.json'), updated)
    return { game: updated }
  }

  async getEngineI18n(language) {
    if (!/^[a-z]{2}(?:-[a-z]{2})?$/i.test(language)) return null
    try {
      return (await this.deltaStore.getJson(`i18n/engine/${language}.json`)).content
    } catch (error) {
      if (error.code === 'not_found' || error.code === 'invalid_json' || error.code === 'invalid_json_envelope') {
        return null
      }
      throw error
    }
  }

  async getI18n(id, language) {
    if (!/^[a-z]{2}(?:-[a-z]{2})?$/i.test(language)) return null
    try {
      return (await this.deltaStore.getJson(`i18n/${id}/${language}.json`)).content
    } catch (error) {
      if (error.code === 'not_found' || error.code === 'invalid_json' || error.code === 'invalid_json_envelope') {
        return null
      }
      throw error
    }
  }

  async getMap(id, mapId) {
    try {
      return await this.readMap(id, mapId)
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
  }

  async mapThumbnailPath(id, mapId) {
    const { entry } = await this.mapEntry(id, mapId)
    return this.mapRelative(id, entry.file.replace(/\.json$/i, '.thumb.png'))
  }

  async getMapThumbnail(id, mapId) {
    const relative = await this.mapThumbnailPath(id, mapId)
    try {
      const found = await this.deltaStore.getFile(relative)
      return { relative, bytes: found.bytes, revision: found.revision }
    } catch (error) {
      if (error.code === 'not_found' || error.code === 'invalid_meta') return null
      throw error
    }
  }

  async saveMapThumbnail(id, mapId, png) {
    assert(Buffer.isBuffer(png) && png.length >= 24, 'thumbnail: PNG expected')
    assert(png.toString('latin1', 1, 4) === 'PNG', 'thumbnail: invalid PNG')
    const relative = await this.mapThumbnailPath(id, mapId)
    await this.deltaStore.putFile(relative, png)
    return relative
  }

  async saveMap(id, mapId, input) {
    const map = validateMap(input)
    if (map.id !== mapId || map.game !== id) {
      throw new ValidationError('map: inconsistent id')
    }

    const lockKey = `${id}:${mapId}`
    const previous = this.locks.get(lockKey) ?? Promise.resolve()
    const task = previous.then(
      () => this.writeMap(id, mapId, map),
      () => this.writeMap(id, mapId, map),
    )
    const stored = task.catch(() => {})
    this.locks.set(lockKey, stored)
    try {
      return await task
    } finally {
      if (this.locks.get(lockKey) === stored) this.locks.delete(lockKey)
    }
  }

  /**
   * Crée une carte vierge et l'ajoute au manifeste.
   * `input.size` vient de l'éditeur ; elle est bornée comme une carte normale.
   */
  async createMap(id, input) {
    const game = await this.readGame(id)
    const existing = game.maps.map((item) => Number(String(item.id).replace(/^m/, '')) || 0)
    const next = Math.max(Number(game.nextMap) || 1, ...existing.map((value) => value + 1))
    const mapId = `m${next}`
    const name = typeof input?.name === 'string' ? input.name.trim() : ''
    assert(name.length >= 1 && name.length <= MAX_NAME, `map: name must be 1 to ${MAX_NAME} characters`)

    const size = {
      x: Math.max(1, Math.min(MAX_SIDE, Math.trunc(Number(input?.size?.x)) || 24)),
      y: Math.max(1, Math.min(MAX_SIDE, Math.trunc(Number(input?.size?.y)) || 18)),
    }
    const spawn = {
      x: Math.floor(size.x / 2),
      y: Math.floor(size.y / 2),
      floor: 0,
    }
    const map = validateMap({
      format: 'codefun-map@5',
      game: id,
      id: mapId,
      version: 1,
      name,
      size,
      spawn,
      cells: {},
    })

    const lockKey = `${id}:maps`
    const previous = this.locks.get(lockKey) ?? Promise.resolve()
    const task = previous.then(
      () => this.writeNewMap(id, mapId, map),
      () => this.writeNewMap(id, mapId, map),
    )
    const stored = task.catch(() => {})
    this.locks.set(lockKey, stored)
    try {
      return await task
    } finally {
      if (this.locks.get(lockKey) === stored) this.locks.delete(lockKey)
    }
  }

  async writeNewMap(id, mapId, map) {
    const game = await this.readGame(id)
    if (game.format !== 'codefun-game@1' || !Array.isArray(game.maps)) {
      throw new ValidationError('game: expected codefun-game@1 manifest')
    }
    if (game.maps.some((item) => item?.id === mapId)) {
      throw new ValidationError('map: id already in use')
    }
    const entry = { id: mapId, name: map.name, file: `maps/${mapId}.json` }
    const updated = {
      ...game,
      maps: [...game.maps, entry],
      nextMap: Math.max(Number(game.nextMap) || 1, Number(mapId.slice(1)) + 1),
      updatedAt: new Date().toISOString(),
      version: (Number.isInteger(game.version) ? game.version : 0) + 1,
    }
    await this.writeContent(this.mapRelative(id, entry.file), map)
    await this.writeContent(this.gameRelative(id, 'game.json'), updated)
    return { game: updated, map }
  }

  /** Supprime une carte du manifeste et son fichier. La dernière est protégée. */
  async deleteMap(id, mapId) {
    const { game, entry } = await this.mapEntry(id, mapId)
    if (game.maps.length <= 1) {
      throw new ValidationError('game: cannot delete the last map')
    }
    const maps = game.maps.filter((item) => item?.id !== mapId)
    const updated = {
      ...game,
      maps,
      defaultMap:
        game.defaultMap === mapId ? maps[0].id : (game.defaultMap ?? maps[0].id),
      updatedAt: new Date().toISOString(),
      version: (Number.isInteger(game.version) ? game.version : 0) + 1,
    }
    const mapFile = this.mapRelative(id, entry.file)
    const thumbnailFile = mapFile.replace(/\.json$/i, '.thumb.png')
    await this.deltaStore.deleteJson(mapFile)
    await this.deltaStore.deleteFile(thumbnailFile).catch((error) => {
      if (error.code !== 'not_found') throw error
    })
    await this.writeContent(this.gameRelative(id, 'game.json'), updated)
    return { game: updated }
  }

  /** Attribue un jeu non possédé au premier utilisateur authentifié. */
  async setOwner(id, uid) {
    const game = await this.readGame(id)
    const currentOwner = game.ownerUid ?? game.ownerPuid
    if (currentOwner && currentOwner !== 'local') return game
    const updated = { ...game, ownerUid: uid, updatedAt: new Date().toISOString() }
    delete updated.ownerPuid
    await this.writeContent(this.gameRelative(id, 'game.json'), updated)
    return updated
  }

  async writeMap(id, mapId, map) {
    let game
    try {
      game = await this.readGame(id)
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }

    const index = game.maps?.findIndex((item) => item?.id === mapId) ?? -1
    if (index < 0) throw new ValidationError('map not found')
    const mapPath = this.mapRelative(id, game.maps[index].file)
    const previousMap = await this.readContent(mapPath)
    const previousVersion = Number.isInteger(previousMap.version) ? previousMap.version : 0
    if (!Number.isInteger(map.version) || map.version !== previousVersion + 1) {
      const error = new Error(
        `map: expected version ${previousVersion + 1}, got ${String(map.version)}`,
      )
      error.status = 409
      throw error
    }
    const previousContent = { ...previousMap }
    delete previousContent.version
    const nextContent = { ...map }
    delete nextContent.version
    if (isDeepStrictEqual(previousContent, nextContent)) {
      return { game, map: previousMap }
    }
    const maps = game.maps.map((item, itemIndex) =>
      itemIndex === index ? { ...item, name: map.name } : item,
    )
    const updated = {
      ...game,
      name: mapId === game.defaultMap ? map.name : game.name,
      maps,
      updatedAt: new Date().toISOString(),
      version: (Number.isInteger(game.version) ? game.version : 0) + 1,
    }
    await this.writeContent(mapPath, map)
    await this.writeContent(this.gameRelative(id, 'game.json'), updated)
    return { game: updated, map }
  }

  /**
   * Fiches PNJ du jeu, fusionnées avec celles de ses librairies : le jeu gagne
   * en cas de même identifiant. Les fiches marquées `private` d'une librairie
   * ne sont retirées que si l'appelant demande la liste publique.
   */
  async getNpcs(id, options = {}) {
    if (!(await this.deltaStore.exists(this.gameRelative(id, 'game.json')))) return null
    const merged = new Map()
    for (const worldId of await this.gameChain(id)) {
      const npcs = await this.readGameNpcs(worldId)
      if (!npcs) continue
      for (const npc of npcs) {
        if (merged.has(npc.id)) continue
        if (
          worldId !== id &&
          npc.private === true &&
          options.includeLibraryPrivate === false
        ) {
          continue
        }
        merged.set(npc.id, npc)
      }
    }
    return { format: 'codefun-npcs@3', npcs: [...merged.values()] }
  }

  /** Dossier `npcs/` d'un monde ; null s'il n'existe pas. */
  async readGameNpcs(worldId) {
    const files = await this.readJsonDirectory(worldId, 'npcs', validateNpcFile, 'npcs')
    return files === null ? null : files.map(npcFromFile)
  }

  async saveNpc(id, input) {
    const npcId = typeof input?.id === 'string' ? input.id : ''
    assert(isValidId(npcId), 'NPC: invalid id')
    const file = { format: 'codefun-npc@1', ...validateNpcEntry(input) }
    return this.withLock(id, async () => {
      if (!(await this.deltaStore.exists(this.gameRelative(id, 'game.json')))) return null
      await this.deltaStore.setJson(`games/${id}/npcs/${file.id}.json`, file)
      const updated = await this.bumpGame(id)
      if (!updated) return null
      return { game: updated, npc: npcFromFile(file) }
    })
  }

  async deleteNpc(id, npcId) {
    assert(isValidId(npcId), 'NPC: invalid id')
    return this.withLock(id, async () => {
      if (!(await this.deltaStore.exists(this.gameRelative(id, 'game.json')))) return null
      try {
        await this.deltaStore.deleteJson(`games/${id}/npcs/${npcId}.json`)
      } catch (error) {
        if (error.code === 'not_found') return null
        throw error
      }
      const updated = await this.bumpGame(id)
      if (!updated) return null
      return { game: updated, npcId }
    })
  }

  /** Catalogue d'objets du jeu ; liste vide si aucun fichier n'existe encore. */
  async getItems(id) {
    if (!(await this.deltaStore.exists(this.gameRelative(id, 'game.json')))) return null
    const items = await this.readGameItems(id)
    return { format: 'codefun-items@1', items: items ?? [] }
  }

  async readGameItems(worldId) {
    const files = await this.readJsonDirectory(worldId, 'items', validateItemFile, 'items')
    return files === null ? null : files.map(itemFromFile)
  }

  async saveItem(id, input) {
    const itemId = typeof input?.id === 'string' ? input.id : ''
    assert(isValidId(itemId), 'item: invalid id')
    const file = { format: 'codefun-item@1', ...validateItemEntry(input) }
    return this.withLock(id, async () => {
      if (!(await this.deltaStore.exists(this.gameRelative(id, 'game.json')))) return null
      await this.deltaStore.setJson(`games/${id}/items/${file.id}.json`, file)
      const updated = await this.bumpGame(id)
      if (!updated) return null
      return { game: updated, item: itemFromFile(file) }
    })
  }

  async deleteItem(id, itemId) {
    assert(isValidId(itemId), 'item: invalid id')
    return this.withLock(id, async () => {
      if (!(await this.deltaStore.exists(this.gameRelative(id, 'game.json')))) return null
      try {
        await this.deltaStore.deleteJson(`games/${id}/items/${itemId}.json`)
      } catch (error) {
        if (error.code === 'not_found') return null
        throw error
      }
      const updated = await this.bumpGame(id)
      if (!updated) return null
      return { game: updated, itemId }
    })
  }

  /** Sérialise les écritures d'un même jeu. */
  withLock(id, task) {
    const previous = this.locks.get(id) ?? Promise.resolve()
    const run = previous.then(task, task)
    const stored = run.catch(() => {})
    this.locks.set(id, stored)
    return run.finally(() => {
      if (this.locks.get(id) === stored) this.locks.delete(id)
    })
  }

  async bumpGame(id) {
    let game
    try {
      game = await this.readGame(id)
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
    const updated = {
      ...game,
      updatedAt: new Date().toISOString(),
      version: (Number.isInteger(game.version) ? game.version : 0) + 1,
    }
    await this.writeContent(this.gameRelative(id, 'game.json'), updated)
    return updated
  }
}

/**
 * `collision` d'un PNG : `false`, une boîte au sol, ou plusieurs boîtes.
 */
function isBlocking(collision) {
  if (!collision || typeof collision !== 'object') return false
  if (Array.isArray(collision)) return collision.some(isBlocking)
  if (
    Number.isFinite(collision.x1) && Number.isFinite(collision.y1) &&
    Number.isFinite(collision.x2) && Number.isFinite(collision.y2)
  ) {
    return Math.abs(collision.x2 - collision.x1) > 0 && Math.abs(collision.y2 - collision.y1) > 0
  }
  return Number(collision.w) > 0 && Number(collision.h) > 0
}

function isCollisionBox(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return (
    (Number.isFinite(value.x) &&
      Number.isFinite(value.y) &&
      Number.isFinite(value.w) &&
      Number.isFinite(value.h)) ||
    (Number.isFinite(value.x1) &&
      Number.isFinite(value.y1) &&
      Number.isFinite(value.x2) &&
      Number.isFinite(value.y2))
  )
}

/** Vrai si au moins une variante (ou la collision commune) bloque. */
function metaBlocks(meta) {
  const collisions = Array.isArray(meta.variantCollisions) ? meta.variantCollisions : []
  if (!collisions.length) return isBlocking(meta.collision)
  const count = Math.max(Number(meta.variants) || 1, collisions.length)
  for (let index = 0; index < count; index++) {
    if (isBlocking(collisions[index] ?? meta.collision)) return true
  }
  return false
}

function isCollision(value) {
  return (
    value === false ||
    isCollisionBox(value) ||
    (Array.isArray(value) && value.length > 0 && value.every(isCollisionBox))
  )
}

/**
 * Assets d'un jeu : les overrides et créations vivent dans
 * `data/games/<id>/tiles/<id>.{png,json}`. La lecture remonte ensuite la
 * chaîne `libraries` du manifeste. `map.json` ne référence que des
 * identifiants ; le jeu et ses librairies les plus proches gagnent.
 */
const ASSET_CATALOG_FORMAT = 'codefun-assets-catalog@1'

function assetCatalogRelative(id) {
  return `games/${id}/assets-catalog.json`
}

/** Reads the generated asset catalog, or null when the file is absent or invalid. */
async function readAssetCatalog(store, id) {
  let content
  try {
    content = (await store.deltaStore.getJson(assetCatalogRelative(id))).content
  } catch (error) {
    if (
      error.code === 'not_found' ||
      error.code === 'invalid_json' ||
      error.code === 'invalid_json_envelope'
    ) {
      return null
    }
    throw error
  }
  if (
    !content ||
    content.format !== ASSET_CATALOG_FORMAT ||
    !Array.isArray(content.assets)
  ) {
    return null
  }
  return content.assets
}

async function writeAssetCatalog(store, id, assets) {
  await store.deltaStore.setJson(assetCatalogRelative(id), {
    format: ASSET_CATALOG_FORMAT,
    assets,
  })
}

/** Scans the game chain and builds the complete asset metadata catalog. */
async function buildAssetCatalog(store, id) {
  const delta = store.deltaStore
  const metas = new Map()
  for (const worldId of await store.gameChain(id)) {
    const dir = `games/${worldId}/tiles`
    let listing
    try {
      listing = await delta.listDirectory(dir)
    } catch (error) {
      if (error.code === 'not_found') continue
      throw error
    }
    for (const entry of listing.entries) {
      if (entry.kind !== 'file' || !entry.name.endsWith('.png') || entry.name.endsWith('.shadow.png')) continue
      const assetId = entry.name.slice(0, -4)
      if (!isValidId(assetId) || metas.has(assetId)) continue
      try {
        const meta = (await delta.getJson(`${entry.path}.json`)).content
        if (!isTileMeta(meta, assetId)) throw new Error('métadonnées invalides')
        const hasShadow = await delta.exists(`${dir}/${assetId}.shadow.png`)
        metas.set(assetId, hasShadow ? { ...meta, hasShadow: true } : meta)
      } catch (error) {
        console.warn(`[assets] ${entry.name} ignoré : ${error.message}`)
      }
    }
  }
  return [...metas.values()].sort((a, b) => a.id.localeCompare(b.id))
}

/** Any asset mutation can affect every game using that game as a library. */
async function invalidateAssetCatalogs(store) {
  const delta = store.deltaStore
  const listing = await delta.listDirectory('games')
  for (const entry of listing.entries) {
    if (entry.kind !== 'directory') continue
    try {
      await delta.deleteJson(assetCatalogRelative(entry.name))
    } catch (error) {
      if (error.code !== 'not_found') throw error
    }
  }
}

export class GameAssetStore {
  constructor(store) {
    this.store = store
  }

  async listEffects(id) {
    const delta = this.store.deltaStore
    const effects = new Map()
    for (const worldId of await this.store.gameChain(id)) {
      const dir = `games/${worldId}/effects`
      let listing
      try {
        listing = await delta.listDirectory(dir)
      } catch (error) {
        if (error.code === 'not_found') continue
        throw error
      }
      for (const entry of listing.entries) {
        if (entry.kind !== 'file') continue
        let effectId = ''
        let metaPath = ''
        let binaryPath = ''
        if (/\.png$/i.test(entry.name)) {
          effectId = entry.name.slice(0, -4)
          metaPath = `${entry.path}.json`
          binaryPath = entry.path
        } else if (entry.name.endsWith('.json')) {
          effectId = entry.name.slice(0, -5)
          metaPath = entry.path
        } else {
          continue
        }
        if (!isValidId(effectId) || effects.has(effectId)) continue
        try {
          const meta = (await delta.getJson(metaPath)).content
          if (!isEffectMeta(meta, effectId)) throw new Error('métadonnées invalides')
          if (meta.kind === 'image' && !meta.sourceAsset) {
            if (!binaryPath) binaryPath = `${dir}/${effectId}.png`
            if (!(await delta.exists(binaryPath))) throw new Error('PNG manquant')
          }
          effects.set(effectId, meta)
        } catch (error) {
          console.warn(`[effects] ${entry.name} ignoré : ${error.message}`)
        }
      }
    }
    return [...effects.values()].sort((a, b) => a.id.localeCompare(b.id))
  }

  /** Crée ou remplace un effet du jeu (image PNG + JSON, image référencée + JSON, ou JS + JSON). */
  async writeEffect(id, effectId, meta, png = null) {
    if (!isValidId(effectId)) throw new ValidationError('invalid effect id')
    if (!isEffectMeta(meta, effectId)) throw new ValidationError('invalid effect metadata')
    if (meta.kind === 'image' && !meta.sourceAsset) {
      if (!png || png.toString('latin1', 1, 4) !== 'PNG') throw new ValidationError('invalid PNG')
    }
    const delta = this.store.deltaStore
    const base = `games/${id}/effects`
    if (meta.kind === 'image' && meta.sourceAsset) {
      await delta.setJson(`${base}/${effectId}.json`, meta)
      try {
        await delta.deleteFile(`${base}/${effectId}.png`)
      } catch (error) {
        if (error.code !== 'not_found' && error.code !== 'invalid_meta') throw error
      }
    } else if (meta.kind === 'image') {
      await delta.putFile(`${base}/${effectId}.png`, png, { content: meta })
      try {
        await delta.deleteJson(`${base}/${effectId}.json`)
      } catch (error) {
        if (error.code !== 'not_found') throw error
      }
    } else {
      await delta.setJson(`${base}/${effectId}.json`, meta)
      try {
        await delta.deleteFile(`${base}/${effectId}.png`)
      } catch (error) {
        if (error.code !== 'not_found' && error.code !== 'invalid_meta') throw error
      }
    }
    return meta
  }

  /** Supprime le JSON et le PNG éventuel d'un effet du jeu. */
  async deleteEffect(id, effectId) {
    if (!isValidId(effectId)) throw new ValidationError('invalid effect id')
    const delta = this.store.deltaStore
    const base = `games/${id}/effects`
    let removed = false
    try {
      await delta.deleteJson(`${base}/${effectId}.json`)
      removed = true
    } catch (error) {
      if (error.code !== 'not_found') throw error
    }
    try {
      await delta.deleteFile(`${base}/${effectId}.png`)
      removed = true
    } catch (error) {
      if (error.code !== 'not_found' && error.code !== 'invalid_meta') throw error
    }
    return removed
  }

  async list(id) {
    const delta = this.store.deltaStore
    const metas = new Map()
    // Priorité au jeu : on parcourt la chaîne dans l'ordre et on ignore
    // les identifiants déjà trouvés dans un jeu plus prioritaire.
    for (const worldId of await this.store.gameChain(id)) {
      const dir = `games/${worldId}/tiles`
      let listing
      try {
        listing = await delta.listDirectory(dir)
      } catch (error) {
        if (error.code === 'not_found') continue
        throw error
      }
      for (const entry of listing.entries) {
        if (entry.kind !== 'file') continue
        if (entry.name.endsWith('.shadow.png')) continue
        let assetId = ''
        let meta = null
        if (entry.name.endsWith('.png')) {
          assetId = entry.name.slice(0, -4)
          if (!isValidId(assetId) || metas.has(assetId)) continue
          try {
            meta = (await delta.getJson(`${entry.path}.json`)).content
          } catch {
            continue
          }
        } else if (entry.name.endsWith('.json')) {
          assetId = entry.name.slice(0, -5)
          if (!isValidId(assetId) || metas.has(assetId)) continue
          try {
            meta = (await delta.getJson(entry.path)).content
            if (!(await delta.exists(`${dir}/${assetId}.png`))) continue
          } catch {
            continue
          }
        } else {
          continue
        }
        try {
          if (!isTileMeta(meta, assetId)) throw new Error('métadonnées invalides')
          metas.set(assetId, meta)
        } catch (error) {
          console.warn(`[assets] ${entry.name} ignoré : ${error.message}`)
        }
      }
    }
    return [...metas.values()]
      .map((meta) => {
        const usages = Array.isArray(meta.usages) ? meta.usages : []
        const mapUsage = usages.find((usage) => usage.map)
        return {
          id: meta.id,
          name: meta.name,
          kind: mapUsage?.map === 'ground' ? 'ground' : 'decor',
          usages,
          solid: usages.some((usage) => usage.map && metaBlocks(usage)),
          w: meta.w,
          h: meta.h,
          anim: meta.anim,
          variants: meta.variants,
          colors: meta.colors,
        }
      })
      .sort((a, b) => a.id.localeCompare(b.id))
  }

  /** Icônes UI disponibles dans le jeu et ses librairies. */
  async listIcons(id) {
    const delta = this.store.deltaStore
    const icons = new Set()
    for (const worldId of await this.store.gameChain(id)) {
      const dir = `games/${worldId}/ui/codefun/icons`
      let listing
      try {
        listing = await delta.listDirectory(dir)
      } catch (error) {
        if (error.code === 'not_found') continue
        throw error
      }
      for (const entry of listing.entries) {
        if (entry.kind === 'file' && entry.name.endsWith('.png')) {
          icons.add(entry.name.slice(0, -4))
        }
      }
    }
    return [...icons].sort((a, b) => a.localeCompare(b))
  }

  /** Métadonnées complètes des assets, pour le cache du jeu. */
  async listFull(id) {
    const cached = await readAssetCatalog(this.store, id)
    if (cached) return cached
    const assets = await buildAssetCatalog(this.store, id)
    if (typeof this.store.deltaStore.setJson === 'function') {
      try {
        await writeAssetCatalog(this.store, id, assets)
      } catch (error) {
        console.warn(`[assets] catalogue non enregistré: ${error.message}`)
      }
    }
    return assets
  }

  async write(id, assetId, meta, png) {
    if (!isValidId(assetId)) throw new ValidationError('invalid asset id')
    if (!isTileMeta(meta, assetId)) throw new ValidationError('invalid Codefun metadata')
    if (png.toString('latin1', 1, 4) !== 'PNG') throw new ValidationError('invalid PNG')

    const delta = this.store.deltaStore
    const pngPath = `games/${id}/tiles/${assetId}.png`
    const colors = extractImageColors(png)
    const storedMeta = colors ? { ...meta, colors } : meta
    await delta.putFile(pngPath, png, { content: storedMeta })
    try {
      await delta.deleteJson(`games/${id}/tiles/${assetId}.json`)
    } catch (error) {
      if (error.code !== 'not_found') throw error
    }
    await invalidateAssetCatalogs(this.store)

    const usages = Array.isArray(storedMeta.usages) ? storedMeta.usages : []
    const mapUsage = usages.find((usage) => usage.map)
    return {
      id: storedMeta.id,
      name: storedMeta.name,
      kind: mapUsage?.map === 'ground' ? 'ground' : 'decor',
      usages,
      solid: usages.some((usage) => usage.map && metaBlocks(usage)),
      colors: storedMeta.colors,
    }
  }

  /** Supprime un asset créé dans le jeu. Les assets de librairie sont protégés. */
  async remove(id, assetId) {
    if (!isValidId(assetId)) throw new ValidationError('invalid asset id')
    const delta = this.store.deltaStore
    for (const worldId of (await this.store.gameChain(id)).slice(1)) {
      if (
        (await delta.exists(`games/${worldId}/tiles/${assetId}.png`)) ||
        (await delta.exists(`games/${worldId}/tiles/${assetId}.json`))
      ) {
        return false
      }
    }
    const pngPath = `games/${id}/tiles/${assetId}.png`
    const jsonPath = `games/${id}/tiles/${assetId}.json`
    const hasPng = await delta.exists(pngPath)
    const hasJson = await delta.exists(jsonPath)
    if (!hasPng && !hasJson) return false
    if (hasPng) await delta.deleteFile(pngPath)
    if (hasJson) await delta.deleteJson(jsonPath)
    await invalidateAssetCatalogs(this.store)
    return true
  }
}


function isImageColors(value) {
  return (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof value.background === 'string' &&
    /^#[0-9a-fA-F]{6}$/.test(value.background) &&
    typeof value.border === 'string' &&
    /^#[0-9a-fA-F]{6}$/.test(value.border)
  )
}

/** Métadonnées valides d'un asset du jeu (fichier `.json` à côté du PNG). */
function isTileMeta(meta, id) {
  const usages = meta && Array.isArray(meta.usages) ? meta.usages : []
  const usageIds = new Set()
  return (
    meta &&
    typeof meta === 'object' &&
    !Array.isArray(meta) &&
    meta.format === 'codefun-tile@1' &&
    meta.id === id &&
    typeof meta.name === 'string' &&
    typeof meta.w === 'number' &&
    typeof meta.h === 'number' &&
    typeof meta.anim === 'number' &&
    typeof meta.variants === 'number' &&
    (meta.collision === undefined || isCollision(meta.collision)) &&
    (meta.variantCollisions === undefined ||
      (Array.isArray(meta.variantCollisions) &&
        meta.variantCollisions.length > 0 &&
        meta.variantCollisions.length <= meta.variants &&
        meta.variantCollisions.every(isCollision))) &&
    (meta.orientation === undefined ||
      meta.orientation === 'horizontal' ||
      meta.orientation === 'vertical') &&
    (meta.colors === undefined || isImageColors(meta.colors)) &&
    (meta.usages === undefined || Array.isArray(meta.usages)) &&
    usages.every((usage) => {
      if (!isAssetUsage(usage)) return false
      if (usageIds.has(usage.id)) return false
      usageIds.add(usage.id)
      return true
    })
  )
}

function isAssetUsage(usage) {
  if (!usage || typeof usage !== 'object' || Array.isArray(usage)) return false
  if (!isValidId(usage.id) || typeof usage.name !== 'string' || !usage.name.trim()) return false
  const hasMap = usage.map === 'ground' || usage.map === 'decor'
  if (usage.map !== undefined && !hasMap) return false
  const hasItem = usage.item === true
  if (usage.item !== undefined && typeof usage.item !== 'boolean') return false
  if (!hasMap && !hasItem) return false
  if (hasItem && !isValidId(usage.itemId)) return false
  if (
    usage.itemId !== undefined &&
    (typeof usage.itemId !== 'string' || !isValidId(usage.itemId))
  ) {
    return false
  }
  if (usage.filters !== undefined) {
    if (!Array.isArray(usage.filters)) return false
    for (const filter of usage.filters) {
      if (!filter || typeof filter !== 'object' || Array.isArray(filter)) return false
      if (typeof filter.preset === 'string') {
        if (!isValidId(filter.preset)) return false
      } else if (Array.isArray(filter.ops)) {
        if (!filter.ops.length || !filter.ops.every(isFilterOp)) return false
      } else {
        return false
      }
    }
  }
  if (usage.category !== undefined && typeof usage.category !== 'string') return false
  if (usage.tags !== undefined) {
    if (!Array.isArray(usage.tags) || !usage.tags.every((tag) => typeof tag === 'string')) {
      return false
    }
  }
  if (
    usage.dither !== undefined &&
    usage.dither !== 'bayer2' &&
    usage.dither !== 'bayer3' &&
    usage.dither !== 'bayer4' &&
    usage.dither !== 'nearest' &&
    usage.dither !== 'truecolor'
  ) {
    return false
  }
  if (!hasMap) return true
  if (usage.collision !== undefined && !isCollision(usage.collision)) return false
  if (
    usage.variantCollisions !== undefined &&
    (!Array.isArray(usage.variantCollisions) ||
      !usage.variantCollisions.length ||
      !usage.variantCollisions.every(isCollision))
  ) {
    return false
  }
  if (
    usage.orientation !== undefined &&
    usage.orientation !== 'horizontal' &&
    usage.orientation !== 'vertical'
  ) {
    return false
  }
  if (
    usage.walkCost !== undefined &&
    (typeof usage.walkCost !== 'number' || usage.walkCost < 1 || usage.walkCost > 1000)
  ) {
    return false
  }
  if (
    usage.tileCenter !== undefined &&
    (!usage.tileCenter ||
      typeof usage.tileCenter !== 'object' ||
      Array.isArray(usage.tileCenter) ||
      typeof usage.tileCenter.x !== 'number' ||
      typeof usage.tileCenter.y !== 'number')
  ) {
    return false
  }
  if (
    usage.shadow !== undefined &&
    (!usage.shadow ||
      typeof usage.shadow !== 'object' ||
      Array.isArray(usage.shadow) ||
      typeof usage.shadow.asset !== 'string')
  ) {
    return false
  }
  return true
}


function isFilterPreview(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  if (typeof value.asset !== 'string' || !isValidId(value.asset)) return false
  if (value.variant === undefined) return true
  if (typeof value.variant === 'number') return Number.isInteger(value.variant) && value.variant >= 0
  return typeof value.variant === 'string' && value.variant.length > 0
}

function isFilterOp(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  switch (value.type) {
    case 'adjust':
      return (
        typeof value.hue === 'number' && Number.isFinite(value.hue) &&
        typeof value.contrast === 'number' && Number.isFinite(value.contrast) &&
        typeof value.luminance === 'number' && Number.isFinite(value.luminance)
      )
    case 'replace_color':
      return (
        Array.isArray(value.mappings) &&
        value.mappings.length > 0 &&
        value.mappings.every((mapping) =>
          mapping &&
          typeof mapping === 'object' &&
          !Array.isArray(mapping) &&
          typeof mapping.from === 'string' && /^#[0-9a-fA-F]{6}$/.test(mapping.from) &&
          typeof mapping.to === 'string' && /^#[0-9a-fA-F]{6}$/.test(mapping.to)
        )
      )
    case 'pixelate':
      return (
        typeof value.size === 'number' &&
        Number.isInteger(value.size) &&
        value.size >= 1 &&
        value.size <= 64
      )
    case 'rotate':
      return (
        typeof value.angle === 'number' &&
        Number.isFinite(value.angle) &&
        Math.abs(value.angle) <= 360 &&
        Math.round(value.angle / 90) * 90 === value.angle
      )
    case 'dither':
      return (
        value.mode === 'bayer2' ||
        value.mode === 'bayer3' ||
        value.mode === 'bayer4' ||
        value.mode === 'nearest'
      )
    default:
      return false
  }
}

/** Métadonnées valides d'un effet plein écran ou d'un preset de filtre. */
function isEffectMeta(meta, id) {
  const common =
    meta &&
    typeof meta === 'object' &&
    !Array.isArray(meta) &&
    meta.format === 'codefun-effect@1' &&
    meta.id === id &&
    typeof meta.name === 'string' &&
    (meta.kind === 'image' || meta.kind === 'js' || meta.kind === 'filter')
  if (!common) return false
  if (meta.kind === 'filter') {
    return (
      Array.isArray(meta.ops) &&
      meta.ops.length > 0 &&
      meta.ops.every(isFilterOp) &&
      (meta.preview === undefined || isFilterPreview(meta.preview))
    )
  }
  if (
    typeof meta.duration !== 'number' ||
    !Number.isFinite(meta.duration) ||
    meta.duration <= 0
  ) {
    return false
  }
  if (meta.kind === 'js') {
    return (
      typeof meta.preset === 'string' &&
      meta.preset.length > 0 &&
      (meta.params === undefined ||
        (meta.params &&
          typeof meta.params === 'object' &&
          !Array.isArray(meta.params)))
    )
  }
  return (
    Number.isInteger(meta.frames) &&
    meta.frames > 0 &&
    Number.isInteger(meta.frameWidth) &&
    meta.frameWidth > 0 &&
    Number.isInteger(meta.frameHeight) &&
    meta.frameHeight > 0 &&
    (meta.fps === undefined || (typeof meta.fps === 'number' && meta.fps > 0)) &&
    (meta.loop === undefined || typeof meta.loop === 'boolean') &&
    (meta.sourceAsset === undefined ||
      (typeof meta.sourceAsset === 'string' && isValidId(meta.sourceAsset))) &&
    (meta.sourceVariant === undefined ||
      (Number.isInteger(meta.sourceVariant) && meta.sourceVariant >= 0)) &&
    (meta.sourceVariants === undefined ||
      (Number.isInteger(meta.sourceVariants) && meta.sourceVariants > 0)) &&
    (meta.sound === undefined ||
      (typeof meta.sound === 'string' && isValidId(meta.sound))) &&
    (meta.cameraShake === undefined ||
      (meta.cameraShake &&
        typeof meta.cameraShake === 'object' &&
        !Array.isArray(meta.cameraShake) &&
        (meta.cameraShake.duration === undefined ||
          (typeof meta.cameraShake.duration === 'number' && meta.cameraShake.duration > 0)) &&
        (meta.cameraShake.amplitude === undefined ||
          (typeof meta.cameraShake.amplitude === 'number' && meta.cameraShake.amplitude > 0)) &&
        (meta.cameraShake.frequency === undefined ||
          (typeof meta.cameraShake.frequency === 'number' && meta.cameraShake.frequency > 0))))
  )
}

/** Identifiant d'asset audio du jeu. */
const AUDIO_EXT = /\.(mp3|ogg|wav|m4a|mid)$/i
const MIDI_EXT = /\.mid$/i
const AUDIO_KINDS = new Set(['music', 'sound'])

function audioDirName(kind) {
  if (kind === 'music') return 'musics'
  if (kind === 'sound') return 'sounds'
  throw new ValidationError('invalid audio type')
}

function isAudioSource(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return false
  if (source.type === 'file') {
    return typeof source.file === 'string' && AUDIO_EXT.test(source.file)
  }
  if (source.type === 'midi') {
    return typeof source.file === 'string' && MIDI_EXT.test(source.file)
  }
  const validParams = (params) =>
    Array.isArray(params) &&
    params.length > 0 &&
    params.length <= 21 &&
    params.every((value) => typeof value === 'number' && Number.isFinite(value))
  if (source.type === 'zzfx') {
    return validParams(source.params)
  }
  if (source.type === 'zzfx-sequence') {
    return (
      Array.isArray(source.parts) &&
      source.parts.length > 0 &&
      source.parts.length <= 32 &&
      source.parts.every(validParams)
    )
  }
  return false
}

function isAudioMeta(meta, id, kind) {
  return (
    meta &&
    typeof meta === 'object' &&
    !Array.isArray(meta) &&
    meta.format === 'codefun-audio@1' &&
    meta.id === id &&
    meta.kind === kind &&
    typeof meta.name === 'string' &&
    isAudioSource(meta.source) &&
    typeof meta.volume === 'number' &&
    meta.volume >= 0 &&
    meta.volume <= 1 &&
    typeof meta.loop === 'boolean' &&
    typeof meta.license === 'string' &&
    meta.license.trim().length > 0
  )
}

const AUDIO_CATALOG_FORMAT = 'codefun-audio-catalog@1'

function audioCatalogRelative(id) {
  return `games/${id}/audio-catalog.json`
}

async function readAudioCatalog(store, id) {
  let content
  try {
    content = (await store.deltaStore.getJson(audioCatalogRelative(id))).content
  } catch (error) {
    if (
      error.code === 'not_found' ||
      error.code === 'invalid_json' ||
      error.code === 'invalid_json_envelope'
    ) {
      return null
    }
    throw error
  }
  if (
    !content ||
    content.format !== AUDIO_CATALOG_FORMAT ||
    !Array.isArray(content.audio)
  ) {
    return null
  }
  return content.audio
}

async function writeAudioCatalog(store, id, audio) {
  await store.deltaStore.setJson(audioCatalogRelative(id), {
    format: AUDIO_CATALOG_FORMAT,
    audio,
  })
}

async function invalidateAudioCatalogs(store) {
  const delta = store.deltaStore
  const listing = await delta.listDirectory('games')
  for (const entry of listing.entries) {
    if (entry.kind !== 'directory') continue
    try {
      await delta.deleteJson(audioCatalogRelative(entry.name))
    } catch (error) {
      if (error.code !== 'not_found') throw error
    }
  }
}

/** Scans the game chain and builds the complete audio metadata catalog. */
async function buildAudioCatalog(store, id) {
  const delta = store.deltaStore
  const out = new Map()
  for (const kind of ['music', 'sound']) {
    for (const worldId of await store.gameChain(id)) {
      const dir = `games/${worldId}/${audioDirName(kind)}`
      let listing
      try {
        listing = await delta.listDirectory(dir)
      } catch (error) {
        if (error.code === 'not_found') continue
        throw error
      }
      for (const entry of listing.entries) {
        if (entry.kind !== 'file') continue
        let meta
        let assetId = ''
        if (AUDIO_EXT.test(entry.name)) {
          try {
            meta = (await delta.getJson(`${entry.path}.json`)).content
            assetId = typeof meta?.id === 'string' ? meta.id : ''
            if (
              (meta?.source?.type === 'file' || meta?.source?.type === 'midi') &&
              meta.source.file !== entry.name
            ) {
              continue
            }
          } catch {
            continue
          }
        } else if (entry.name.endsWith('.json')) {
          assetId = entry.name.slice(0, -5)
          try {
            meta = (await delta.getJson(entry.path)).content
          } catch {
            continue
          }
        } else {
          continue
        }
        if (!isValidId(assetId)) continue
        const key = `${kind}:${assetId}`
        if (out.has(key)) continue
        try {
          if (!isAudioMeta(meta, assetId, kind)) throw new Error('invalid audio metadata')
          if (meta.source.type === 'file' || meta.source.type === 'midi') {
            const filePath = `${dir}/${meta.source.file}`
            if (!(await delta.exists(filePath))) throw new Error('missing audio file')
          }
          out.set(key, meta)
        } catch (error) {
          console.warn(`[audio] ${entry.name} ignored: ${error.message}`)
        }
      }
    }
  }
  return [...out.values()].sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`))
}

/**
 * Assets audio d'un jeu : `data/games/<id>/musics` et `sounds`.
 * Chaque fichier audio a un JSON `codefun-audio@1` à côté.
 *
 * La lecture remonte la chaîne `libraries` comme les tuiles : le jeu courant
 * gagne, puis ses librairies dans l'ordre. Les écritures restent locales au
 * jeu courant et créent donc un override.
 */
export class GameAudioStore {
  constructor(store) {
    this.store = store
  }

  async list(id) {
    const cached = await readAudioCatalog(this.store, id)
    if (cached) return cached
    const audio = await buildAudioCatalog(this.store, id)
    if (typeof this.store.deltaStore.setJson === 'function') {
      try {
        await writeAudioCatalog(this.store, id, audio)
      } catch (error) {
        console.warn(`[audio] catalog not saved: ${error.message}`)
      }
    }
    return audio
  }

  async resolve(id, kind, assetId) {
    if (!AUDIO_KINDS.has(kind)) throw new ValidationError('invalid audio type')
    if (!isValidId(assetId)) throw new ValidationError('invalid audio id')
    const delta = this.store.deltaStore
    for (const worldId of await this.store.gameChain(id)) {
      const dir = `games/${worldId}/${audioDirName(kind)}`
      let meta = null
      let fileRel = ''
      for (const extension of ['mp3', 'ogg', 'wav', 'm4a', 'mid']) {
        const candidate = `${dir}/${assetId}.${extension}`
        if (!(await delta.exists(candidate))) continue
        try {
          const candidateMeta = (await delta.getJson(`${candidate}.json`)).content
          if (
            isAudioMeta(candidateMeta, assetId, kind) &&
            (candidateMeta.source.type === 'file' || candidateMeta.source.type === 'midi')
          ) {
            meta = candidateMeta
            fileRel = candidate
            break
          }
        } catch {
          // Try the next extension.
        }
      }
      if (!meta) {
        let listing
        try {
          listing = await delta.listDirectory(dir)
        } catch (error) {
          if (error.code === 'not_found') continue
          throw error
        }
        for (const entry of listing.entries) {
          if (entry.kind !== 'file' || !AUDIO_EXT.test(entry.name)) continue
          try {
            const candidateMeta = (await delta.getJson(`${entry.path}.json`)).content
            if (
              isAudioMeta(candidateMeta, assetId, kind) &&
              (candidateMeta.source.type === 'file' || candidateMeta.source.type === 'midi') &&
              candidateMeta.source.file === entry.name
            ) {
              meta = candidateMeta
              fileRel = entry.path
              break
            }
          } catch {
            // Ignore invalid companions.
          }
        }
      }
      if (!meta || !fileRel) continue
      const found = await delta.getFile(fileRel)
      return { bytes: found.bytes, revision: found.revision, meta }
    }
    return null
  }

  /** Crée ou met à jour un asset zzfx (fichier JSON uniquement, pas de WAV). */
  async write(id, kind, assetId, meta) {
    if (!AUDIO_KINDS.has(kind)) throw new ValidationError('invalid audio type')
    if (!isValidId(assetId)) throw new ValidationError('invalid audio id')
    if (!isAudioMeta(meta, assetId, kind)) throw new ValidationError('invalid audio metadata')
    if (meta.source.type !== 'zzfx' && meta.source.type !== 'zzfx-sequence') throw new ValidationError('only zzfx sounds are editable')
    const delta = this.store.deltaStore
    const jsonPath = `games/${id}/${audioDirName(kind)}/${assetId}.json`
    let existing = null
    try {
      existing = (await delta.getJson(jsonPath)).content
    } catch (error) {
      if (error.code !== 'not_found' && error.code !== 'invalid_json' && error.code !== 'invalid_json_envelope') {
        throw error
      }
    }
    if (existing?.source?.type === 'file') {
      throw new ValidationError('this audio is a file, not a zzfx sound')
    }
    await delta.setJson(jsonPath, meta)
    await invalidateAudioCatalogs(this.store)
    return meta
  }

  /** Crée ou remplace un asset audio fichier (MP3, OGG, WAV, M4A). */
  async writeFile(id, kind, assetId, meta, fileName, data) {
    if (!AUDIO_KINDS.has(kind)) throw new ValidationError('invalid audio type')
    if (!isValidId(assetId)) throw new ValidationError('invalid audio id')
    if (!/^[A-Za-z_][A-Za-z0-9_]*\.(mp3|ogg|wav|m4a|mid)$/i.test(fileName)) {
      throw new ValidationError('invalid audio file name')
    }
    if (!isAudioMeta(meta, assetId, kind)) throw new ValidationError('invalid audio metadata')
    if (
      (meta.source.type !== 'file' && meta.source.type !== 'midi') ||
      meta.source.file !== fileName
    ) {
      throw new ValidationError('invalid audio file source')
    }
    const delta = this.store.deltaStore
    const dir = `games/${id}/${audioDirName(kind)}`
    await delta.putFile(`${dir}/${fileName}`, data, { content: meta })
    try {
      await delta.deleteJson(`${dir}/${assetId}.json`)
    } catch (error) {
      if (error.code !== 'not_found') throw error
    }
    await invalidateAudioCatalogs(this.store)
    return meta
  }

  /** Supprime un asset zzfx du jeu (les assets fichier restent intacts). */
  async remove(id, kind, assetId) {
    if (!AUDIO_KINDS.has(kind)) throw new ValidationError('invalid audio type')
    if (!isValidId(assetId)) throw new ValidationError('invalid audio id')
    const delta = this.store.deltaStore
    const dir = `games/${id}/${audioDirName(kind)}`
    const jsonPath = `${dir}/${assetId}.json`
    try {
      const existing = (await delta.getJson(jsonPath)).content
      if (existing?.source?.type === 'zzfx' || existing?.source?.type === 'zzfx-sequence') {
        await delta.deleteJson(jsonPath)
        await invalidateAudioCatalogs(this.store)
        return true
      }
    } catch (error) {
      if (error.code !== 'not_found' && error.code !== 'invalid_json' && error.code !== 'invalid_json_envelope') {
        throw error
      }
    }
    for (const extension of ['mp3', 'ogg', 'wav', 'm4a', 'mid']) {
      const candidate = `${dir}/${assetId}.${extension}`
      if (!(await delta.exists(candidate))) continue
      try {
        const meta = (await delta.getJson(`${candidate}.json`)).content
        if (
          isAudioMeta(meta, assetId, kind) &&
          (meta.source.type === 'file' || meta.source.type === 'midi') &&
          meta.source.file === `${assetId}.${extension}`
        ) {
          await delta.deleteFile(candidate)
          await invalidateAudioCatalogs(this.store)
          return true
        }
      } catch {
        // Ignore invalid companions and try the next extension.
      }
    }
    return false
  }
}
