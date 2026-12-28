import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome } from '../tools/chrome.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_STATE_PATH = resolve(ROOT, '.tmp/play-agent.json')
const SAVE_ID = /^g\d+_p\d+_g(\d+)$/
const TOKEN = /^[A-Za-z0-9_-]{8,120}$/

/** Reads the visible game UI plus the runtime snapshot exposed by the game. */
function readBrowserState() {
  const game = window.codefun
  if (!game) return null
  const visible = (element) =>
    Boolean(element) &&
    element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== 'hidden'
  const snapshot = game.snapshot()

  const dialogueElement = document.querySelector('#game-dialogue')
  let dialogue = null
  if (visible(dialogueElement)) {
    const label = dialogueElement.querySelector('[aria-live="polite"]')
    const buttons = [...dialogueElement.querySelectorAll('button')]
    const prompt = dialogueElement.querySelector('input')
    dialogue = {
      text: label?.textContent ?? '',
      choices: buttons.map((button) => button.textContent.replace(/^\s*▶\s*/, '').trim()),
      selected: Math.max(
        0,
        buttons.findIndex((button) => button.textContent.includes('▶')),
      ),
      prompt: prompt && visible(prompt) ? { value: prompt.value } : null,
    }
  }

  const dynamicElement = document.querySelector('#game-dynamic-dialog')
  const inventoryElement = document.querySelector('#game-inventory')
  const menuElement = document.querySelector('#game-menu')

  return {
    ...snapshot,
    walking: game.walking(),
    dialogueOpen: game.dialogueOpen(),
    dialogue,
    ui: {
      inventoryOpen: visible(inventoryElement),
      menuOpen: visible(menuElement),
      dynamicDialog: visible(dynamicElement) ? { text: dynamicElement.innerText } : null,
    },
  }
}

function readBrowserView(size) {
  const game = window.codefun
  const map = game.mapObject
  const snapshot = game.snapshot()
  const player = snapshot.player
  const floor = player.floor
  const mapId = map.data.id

  const npcQueries = new Set()
  map.forEachNpc((x, y, npcFloor, npc) => {
    const query = npc?.char || npc?.npc || npc?.id || npc?.name
    if (query) npcQueries.add(String(query))
  })
  const actorsById = new Map()
  for (const query of npcQueries) {
    const found = game.getActor(query)
    const actors = Array.isArray(found) ? found : found ? [found] : []
    for (const actor of actors) {
      if (!actor || actor.map !== mapId || actor.floor !== floor) continue
      actorsById.set(actor.id, {
        id: actor.id,
        name: actor.name,
        x: actor.x,
        y: actor.y,
      })
    }
  }
  const actors = [...actorsById.values()]

  const tileRef = (asset, variant) => asset
    ? (variant ? `${asset}@${variant}` : asset)
    : undefined
  const originX = player.x - Math.floor(size / 2)
  const originY = player.y - Math.floor((size - 1) / 2)
  const rows = []
  for (let row = 0; row < size; row++) {
    const y = originY + size - 1 - row
    const cells = []
    for (let column = 0; column < size; column++) {
      const x = originX + column
      if (!map.isInside(x, y)) {
        cells.push(null)
        continue
      }
      const cell = {
        x,
        y,
        walkable: map.isWalkableTile(x, y, floor),
      }
      const ground = map.groundIdAt(x, y, floor)
      if (ground) cell.ground = tileRef(ground, map.groundVariantAt(x, y, floor))
      const surface = map.surfaceAt(x, y, floor)
      if (surface) cell.surface = tileRef(surface, map.surfaceVariantAt(x, y, floor))
      const wallS = map.wallExtAt(x, y, floor)
      if (wallS) cell.wallS = tileRef(wallS, map.wallExtVariantAt(x, y, floor))
      const wallN = map.wallIntAt(x, y, floor)
      if (wallN) cell.wallN = tileRef(wallN, map.wallIntVariantAt(x, y, floor))
      const roof = map.roofAt(x, y, floor)
      if (roof) cell.roof = tileRef(roof, map.roofVariantAt(x, y, floor))
      const decor = map.decorAt(x, y, floor)
      if (decor) {
        cell.decor = tileRef(decor, map.decorVariantAt(x, y, floor))
        const tint = map.decorTintAt(x, y, floor)
        if (tint) cell.decorTint = tint
        const flip = map.decorFlipAt(x, y, floor)
        if (flip) cell.decorFlip = flip
        const offset = map.decorOffsetAt(x, y, floor)
        if (offset && (offset.x || offset.y)) cell.decorOffset = offset
      }
      const cellNpcs = actors.filter((actor) => actor.x === x && actor.y === y)
      if (cellNpcs.length) cell.npcs = cellNpcs
      if (player.x === x && player.y === y) cell.player = true
      cells.push(cell)
    }
    rows.push(cells)
  }
  return {
    map: mapId,
    floor,
    size,
    player: {
      x: player.x,
      y: player.y,
      facing: player.facing,
    },
    region: {
      minX: originX,
      maxX: originX + size - 1,
      minY: originY,
      maxY: originY + size - 1,
    },
    rows,
  }
}

function identityScript({ origin, identity }) {
  return `(() => {
  try {
    if (location.origin !== ${JSON.stringify(origin)}) return
    const identity = ${JSON.stringify(identity)}
    localStorage.setItem('codefun.identities.v1', JSON.stringify([identity]))
    localStorage.setItem('codefun.identity.active.v1', identity.id)
  } catch {
    // Storage can be unavailable on about:blank and error pages.
  }
})()`
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function waitForStable(timeoutMs, quietMs) {
  return new Promise((resolve) => {
    const started = performance.now()
    let quietSince = 0
    const tick = () => {
      const walking = Boolean(window.codefun?.walking?.())
      if (!walking) {
        if (!quietSince) quietSince = performance.now()
        if (performance.now() - quietSince >= quietMs) {
          resolve(true)
          return
        }
      } else {
        quietSince = 0
      }
      if (performance.now() - started >= timeoutMs) {
        resolve(false)
        return
      }
      setTimeout(tick, 40)
    }
    tick()
  })
}

function assertNoBlockingUi(state, action) {
  if (
    state.dialogueOpen
    || state.ui.inventoryOpen
    || state.ui.menuOpen
    || state.ui.dynamicDialog
  ) {
    throw new Error(
      `Cannot ${action} while a dialogue or UI is open. `
        + 'Use game_state or game_screen to inspect it first.',
    )
  }
}

class PlaySession {
  constructor() {
    this.baseUrl = (
      process.env.CODEFUN_PLAY_URL ?? process.env.CODEFUN_URL ?? 'https://codefun.fr'
    ).replace(/\/+$/, '')
    this.statePath = resolve(
      process.env.CODEFUN_PLAY_STATE ?? DEFAULT_STATE_PATH,
    )
    this.checkpointsPath = `${this.statePath}.checkpoints.json`
    this.saved = null
    this.browser = null
    this.current = null
  }

  async loadState() {
    if (this.saved) return this.saved
    try {
      this.saved = JSON.parse(await readFile(this.statePath, 'utf8'))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      this.saved = { token: randomBytes(24).toString('base64url'), saves: {} }
    }
    if (typeof this.saved.token !== 'string' || !TOKEN.test(this.saved.token)) {
      throw new Error(`Invalid agent token in ${this.statePath}`)
    }
    if (!this.saved.saves || typeof this.saved.saves !== 'object') this.saved.saves = {}
    return this.saved
  }

  async saveState() {
    await mkdir(dirname(this.statePath), { recursive: true })
    await writeFile(this.statePath, JSON.stringify(this.saved, null, 2), { mode: 0o600 })
  }

  async loadCheckpoints() {
    try {
      const checkpoints = JSON.parse(await readFile(this.checkpointsPath, 'utf8'))
      if (!checkpoints || typeof checkpoints !== 'object' || Array.isArray(checkpoints)) {
        throw new Error(`Invalid checkpoints file: ${this.checkpointsPath}`)
      }
      return checkpoints
    } catch (error) {
      if (error.code === 'ENOENT') return {}
      throw error
    }
  }

  async saveCheckpoints(checkpoints) {
    await mkdir(dirname(this.checkpointsPath), { recursive: true })
    await writeFile(
      this.checkpointsPath,
      JSON.stringify(checkpoints, null, 2),
      { mode: 0o600 },
    )
  }

  async api(path, { method = 'GET', body } = {}) {
    const state = await this.loadState()
    let response
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${state.token}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch (error) {
      throw new Error(
        `Cannot reach the game server at ${this.baseUrl}: ${errorMessage(error)}. `
          + 'Is it running? Set CODEFUN_PLAY_URL to the game URL.',
      )
    }
    const text = await response.text()
    let payload = null
    try {
      payload = text ? JSON.parse(text) : null
    } catch {
      payload = null
    }
    if (!response.ok) {
      throw new Error(
        `${method} ${path} failed with ${response.status}: ${payload?.error ?? text}`,
      )
    }
    return payload
  }

  async ensureReady() {
    const health = await this.api('/api/health')
    if (!health?.ok) throw new Error(`Game server at ${this.baseUrl} is not healthy`)
    const state = await this.loadState()
    const me = await this.api('/api/me')
    const uid = me?.player?.uid
    if (!uid) throw new Error('Unable to resolve the agent player')
    if (state.uid !== String(uid)) {
      state.uid = String(uid)
      await this.saveState()
    }
  }

  async ensureSave(gameId) {
    const state = await this.loadState()
    const listed = await this.api('/api/saves')
    const saves = Array.isArray(listed?.saves) ? listed.saves : []
    let save = saves.find((entry) => entry.id === state.saves[gameId])
      ?? saves.find((entry) => entry.game === gameId)
    if (!save) {
      const created = await this.api('/api/saves', { method: 'POST', body: { game: gameId } })
      save = created?.save
    }
    if (!save?.id) throw new Error(`Unable to open a save for ${gameId}`)
    state.saves[gameId] = save.id
    await this.saveState()
    const match = SAVE_ID.exec(save.id)
    if (!match) throw new Error(`Unexpected save id: ${save.id}`)
    return {
      id: save.id,
      game: save.game,
      owner: save.owner,
      number: Number(match[1]),
    }
  }

  async findSave(gameId) {
    const state = await this.loadState()
    const listed = await this.api('/api/saves')
    const saves = Array.isArray(listed?.saves) ? listed.saves : []
    return saves.find((entry) => entry.id === state.saves[gameId])
      ?? saves.find((entry) => entry.game === gameId)
      ?? null
  }

  async readLocalMap(gameId, mapId) {
    await this.ensureReady()
    const save = await this.findSave(gameId)
    if (!save) throw new Error(`No agent save for ${gameId}; call game_open first.`)
    const loaded = await this.api(`/api/saves/${encodeURIComponent(save.id)}`)
    const data = loaded?.save?.shared?.maps?.[mapId]
      ?? { vars: {}, tiles: {}, npcs: {} }
    return { scope: 'local', game: gameId, map: mapId, saveId: save.id, data }
  }

  async writeLocalMap(gameId, mapId, data) {
    await this.ensureReady()
    const save = await this.findSave(gameId)
    if (!save) throw new Error(`No agent save for ${gameId}; call game_open first.`)
    const state = await this.loadState()
    state.saves[gameId] = save.id
    await this.saveState()
    const loaded = await this.api(`/api/saves/${encodeURIComponent(save.id)}`)
    const current = loaded?.save
    if (!current?.shared) throw new Error('Unable to read the current save')
    const maps = { ...(current.shared.maps ?? {}), [mapId]: data }
    const batchId = `mcp-map-${Date.now()}-${randomBytes(4).toString('hex')}`
    const response = await this.api(`/api/saves/${encodeURIComponent(save.id)}/instance`, {
      method: 'PATCH',
      body: { batchId, patch: { replace: { maps } } },
    })
    return {
      scope: 'local',
      game: gameId,
      map: mapId,
      saveId: save.id,
      batchId,
      instanceRevision: response?.revision ?? null,
    }
  }

  async open(gameId) {
    await this.ensureReady()
    const save = await this.ensureSave(gameId)
    const url = `${this.baseUrl}/${save.game}/${save.owner}/s${save.number}`
    if (this.browser && !this.browser.closed && this.current?.url === url) {
      return this.state()
    }

    const state = await this.loadState()
    const identity = {
      id: 'agent',
      label: 'Agent',
      token: state.token,
      ...(state.uid ? { uid: state.uid } : {}),
    }
    if (!this.browser || this.browser.closed || this.current?.baseUrl !== this.baseUrl) {
      await this.close()
      try {
        this.browser = await launchChrome({ url: 'about:blank' })
      } catch (error) {
        throw new Error(`Unable to launch Chrome: ${errorMessage(error)}`)
      }
      await this.browser.send('Page.addScriptToEvaluateOnNewDocument', {
        source: identityScript({ origin: new URL(this.baseUrl).origin, identity }),
      })
    }

    await this.browser.send('Page.bringToFront').catch(() => {})
    await this.browser.navigate(url)
    await this.browser.waitFor(
      'window.codefun && typeof window.codefun.snapshot === "function" && window.codefun.snapshot().map',
      { timeout: 60000, label: 'game boot' },
    )
    this.current = { game: save.game, save: save.id, url, baseUrl: this.baseUrl }
    return this.state()
  }

  async readCurrentSave() {
    await this.requireOpen()
    // Let pending instance patches reach the server; player state is overlaid
    // from the live runtime below.
    await new Promise((resolve) => setTimeout(resolve, 200))
    const live = await this.state()
    const loaded = await this.api(`/api/saves/${encodeURIComponent(this.current.save)}`)
    const save = loaded?.save
    if (!save?.shared || !save.player?.playervars) {
      throw new Error('Unable to read the current save')
    }
    const playervars = {
      ...save.player.playervars,
      ...live.playervars,
      player: live.player,
      inventory: live.bag?.items ?? live.playervars?.inventory ?? [],
    }
    return {
      game: save.game,
      saveId: save.id,
      shared: save.shared,
      player: { playervars },
    }
  }

  async getSave() {
    return this.readCurrentSave()
  }

  async captureCheckpoint(name) {
    const document = await this.readCurrentSave()
    const checkpoints = await this.loadCheckpoints()
    const createdAt = new Date().toISOString()
    checkpoints[name] = {
      game: document.game,
      saveId: document.saveId,
      createdAt,
      shared: document.shared,
      player: document.player,
    }
    await this.saveCheckpoints(checkpoints)
    return {
      name,
      game: document.game,
      saveId: document.saveId,
      createdAt,
    }
  }

  async restoreCheckpoint(name, scope = 'both') {
    const checkpoints = await this.loadCheckpoints()
    const checkpoint = checkpoints[name]
    if (!checkpoint) {
      const names = Object.keys(checkpoints)
      throw new Error(
        `Unknown checkpoint: ${name}`
          + (names.length ? ` (available: ${names.join(', ')})` : ' (none saved)'),
      )
    }
    if (!['both', 'instance', 'player'].includes(scope)) {
      throw new Error(`Invalid restore scope: ${scope}`)
    }
    await this.close()
    await this.ensureReady()
    const save = await this.ensureSave(checkpoint.game)
    const loaded = await this.api(`/api/saves/${encodeURIComponent(save.id)}`)
    const current = loaded?.save
    if (!current?.shared || !current.player) {
      throw new Error('Unable to read the current save')
    }
    const shared = scope === 'player' ? current.shared : checkpoint.shared
    const player = scope === 'instance' ? current.player : checkpoint.player
    await this.api(`/api/saves/${encodeURIComponent(save.id)}`, {
      method: 'PUT',
      body: { shared, player },
    })
    return this.open(checkpoint.game)
  }

  async requireOpen() {
    if (!this.browser || this.browser.closed || !this.current) {
      throw new Error('Game is not open. Call game_open with a game id first.')
    }
  }

  activeGame() {
    return this.current?.game ?? null
  }

  async checkpointGame(name) {
    const checkpoints = await this.loadCheckpoints()
    return checkpoints[name]?.game ?? null
  }

  async waitForStable() {
    await this.browser.evaluate(`(${waitForStable.toString()})(10000, 200)`)
  }

  async focusGame() {
    await this.browser
      .evaluate('window.codefun && window.codefun.handle && typeof window.codefun.handle.start === "function" ? (window.codefun.handle.start(), true) : false')
      .catch(() => {})
  }

  async state() {
    await this.requireOpen()
    let snapshot
    try {
      snapshot = await this.browser.evaluate(`(${readBrowserState.toString()})()`)
    } catch (error) {
      throw new Error(`Unable to read game state: ${errorMessage(error)}`)
    }
    if (!snapshot) throw new Error('Game runtime did not expose its state')
    return {
      game: this.current.game,
      save: this.current.save,
      url: this.current.url,
      ...snapshot,
    }
  }

  async screenshot() {
    await this.requireOpen()
    await this.browser.evaluate(
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    )
    const result = await this.browser.send('Page.captureScreenshot', { format: 'png' })
    if (!result?.data) throw new Error('Chrome returned an empty screenshot')
    return result.data
  }

  async view(size) {
    await this.requireOpen()
    try {
      const view = await this.browser.evaluate(`(${readBrowserView.toString()})(${size})`)
      if (!view) throw new Error('Game runtime did not expose a view')
      return view
    } catch (error) {
      throw new Error(`Unable to read game view: ${errorMessage(error)}`)
    }
  }

  async walkTo({ x, y, floor }) {
    await this.requireOpen()
    const before = await this.state()
    assertNoBlockingUi(before, 'walk')
    const floorExpression = floor === undefined
      ? 'snapshot.player.floor'
      : JSON.stringify(floor)
    await this.browser.evaluate(`(async () => {
  const game = window.codefun
  const snapshot = game.snapshot()
  const floor = ${floorExpression}
  if (floor !== snapshot.player.floor) {
    throw new Error('Walking can only target the current floor. Use stairs to change floor.')
  }
  await game.playerWalkTo({ x: ${JSON.stringify(x)}, y: ${JSON.stringify(y)}, floor })
  return true
})()`)
    await this.waitForStable()
    return this.state()
  }

  async interact() {
    await this.requireOpen()
    const before = await this.state()
    assertNoBlockingUi(before, 'interact')
    await this.focusGame()
    await this.browser.press('KeyE')
    await this.waitForStable()
    return this.state()
  }

  async advance() {
    await this.requireOpen()
    const before = await this.state()
    if (before.ui.dynamicDialog) {
      throw new Error('The script dialog is open; game_advance does not handle it yet.')
    }
    if (!before.dialogue) throw new Error('No dialogue is open.')
    if (before.dialogue.prompt) throw new Error('A text prompt is open; use game_type.')
    if (before.dialogue.choices.length > 0) {
      throw new Error('Dialogue choices are open; use game_choose.')
    }
    await this.focusGame()
    await this.browser.press('Enter')
    await this.waitForStable()
    return this.state()
  }

  async choose(index) {
    await this.requireOpen()
    const before = await this.state()
    if (!before.dialogue) throw new Error('No simple dialogue is open.')
    if (!before.dialogue.choices[index]) {
      throw new Error(
        `Invalid choice index ${index}; available: ${before.dialogue.choices.length}`,
      )
    }
    const clicked = await this.browser.evaluate(`(() => {
  const buttons = [...document.querySelectorAll('#game-dialogue button')]
  const button = buttons[${JSON.stringify(index)}]
  if (!button) return false
  button.click()
  return true
})()`)
    if (!clicked) throw new Error(`Choice ${index} is no longer available`)
    await this.waitForStable()
    return this.state()
  }

  async typeText(text) {
    await this.requireOpen()
    const before = await this.state()
    if (!before.dialogue?.prompt) throw new Error('No text prompt is open.')
    const focused = await this.browser.evaluate(`(() => {
  const input = document.querySelector('#game-dialogue input')
  if (!input) return false
  input.focus()
  input.select()
  return true
})()`)
    if (!focused) throw new Error('The text prompt input is not available')
    await this.browser.type(text)
    await this.browser.press('Enter')
    await this.waitForStable()
    return this.state()
  }

  async wait(ms) {
    await this.requireOpen()
    await new Promise((resolve) => setTimeout(resolve, ms))
    return this.state()
  }

  async close() {
    const browser = this.browser
    this.browser = null
    this.current = null
    if (!browser) return
    if (!browser.closed) {
      // Navigating away fires the game's pagehide handler, which flushes the
      // player and instance save before Chrome is terminated.
      await browser.navigate('about:blank').catch(() => {})
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
    await browser.close().catch(() => {})
  }
}

export const playSession = new PlaySession()

export async function closePlaySession() {
  await playSession.close()
}
