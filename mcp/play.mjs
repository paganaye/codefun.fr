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
      process.env.CODEFUN_PLAY_URL ?? 'http://127.0.0.1:3001'
    ).replace(/\/+$/, '')
    this.statePath = resolve(
      process.env.CODEFUN_PLAY_STATE ?? DEFAULT_STATE_PATH,
    )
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

  async requireOpen() {
    if (!this.browser || this.browser.closed || !this.current) {
      throw new Error('Game is not open. Call game_open with a game id first.')
    }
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
