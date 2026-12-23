#!/usr/bin/env node
/**
 * Small Chrome DevTools Protocol driver for testing Codefun in a real browser.
 *
 * It needs only Chrome and Node's built-in WebSocket/fetch. The browser can be
 * driven from a scenario module:
 *
 *   node tools/chrome.mjs --url http://127.0.0.1:5173/g2/p1/s1 scenario.mjs
 *
 * The scenario default-exports an async function receiving the Browser driver.
 */
import { spawn } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const CHROME = process.env.CHROME_PATH ?? 'google-chrome'

const KEYS = {
  Enter: { code: 'Enter', key: 'Enter', vk: 13 },
  Escape: { code: 'Escape', key: 'Escape', vk: 27 },
  Tab: { code: 'Tab', key: 'Tab', vk: 9 },
  Space: { code: 'Space', key: ' ', vk: 32 },
  ArrowUp: { code: 'ArrowUp', key: 'ArrowUp', vk: 38 },
  ArrowDown: { code: 'ArrowDown', key: 'ArrowDown', vk: 40 },
  ArrowLeft: { code: 'ArrowLeft', key: 'ArrowLeft', vk: 37 },
  ArrowRight: { code: 'ArrowRight', key: 'ArrowRight', vk: 39 },
  KeyE: { code: 'KeyE', key: 'e', vk: 69 },
  KeyI: { code: 'KeyI', key: 'i', vk: 73 },
  KeyP: { code: 'KeyP', key: 'p', vk: 80 },
  Slash: { code: 'Slash', key: '/', vk: 191 },
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms))
}

function keyDefinition(name) {
  const definition = KEYS[name]
  if (!definition) {
    throw new Error(`Unknown key "${name}" (known: ${Object.keys(KEYS).join(', ')})`)
  }
  return definition
}

function waitForDebuggerUrl(child) {
  return new Promise((resolveUrl, rejectUrl) => {
    let stderr = ''
    const timer = setTimeout(() => {
      cleanup()
      rejectUrl(new Error(`Chrome did not expose a DevTools URL\n${stderr}`))
    }, 15000)
    const onData = (chunk) => {
      stderr += chunk.toString()
      const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderr)
      if (!match) return
      cleanup()
      resolveUrl(match[1])
    }
    const onError = (error) => {
      cleanup()
      rejectUrl(new Error(`Unable to launch Chrome: ${error.message}`))
    }
    const onExit = (code, signal) => {
      cleanup()
      rejectUrl(new Error(`Chrome exited before DevTools was ready (code ${code}, signal ${signal})\n${stderr}`))
    }
    function cleanup() {
      clearTimeout(timer)
      child.stderr.off('data', onData)
      child.off('error', onError)
      child.off('exit', onExit)
    }
    child.stderr.on('data', onData)
    child.on('error', onError)
    child.on('exit', onExit)
  })
}

async function pageWebSocketUrl(browserWsUrl) {
  const url = new URL(browserWsUrl)
  const response = await fetch(`http://${url.host}/json/list`)
  const targets = await response.json()
  const page = targets.find((target) => target.type === 'page')
  if (!page?.webSocketDebuggerUrl) throw new Error('Chrome did not expose a page target')
  return page.webSocketDebuggerUrl
}

export class Browser {
  constructor({ ws, child, profileDir }) {
    this.ws = ws
    this.child = child
    this.profileDir = profileDir
    this.nextId = 0
    this.pending = new Map()
    this.listeners = new Map()
    this.closed = false
    ws.addEventListener('message', (event) => this.handleMessage(event))
    ws.addEventListener('close', () => {
      this.closed = true
      for (const pending of this.pending.values()) {
        pending.reject(new Error(`${pending.method}: Chrome connection closed`))
      }
      this.pending.clear()
    })
  }

  handleMessage(event) {
    let message
    try {
      message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data))
    } catch {
      return
    }
    if (message.id !== undefined) {
      const pending = this.pending.get(message.id)
      if (!pending) return
      this.pending.delete(message.id)
      if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`))
      else pending.resolve(message.result)
      return
    }
    if (!message.method) return
    for (const listener of this.listeners.get(message.method) ?? []) {
      listener(message.params)
    }
  }

  send(method, params = {}) {
    if (this.closed) return Promise.reject(new Error(`${method}: Chrome connection closed`))
    const id = (this.nextId += 1)
    return new Promise((resolveResult, rejectResult) => {
      this.pending.set(id, { resolve: resolveResult, reject: rejectResult, method })
      try {
        this.ws.send(JSON.stringify({ id, method, params }))
      } catch (error) {
        this.pending.delete(id)
        rejectResult(error)
      }
    })
  }

  on(method, listener) {
    const listeners = this.listeners.get(method) ?? []
    listeners.push(listener)
    this.listeners.set(method, listeners)
    return () => {
      const current = this.listeners.get(method)
      if (!current) return
      this.listeners.set(method, current.filter((item) => item !== listener))
    }
  }

  async evaluate(expression, options = {}) {
    const { awaitPromise = true, returnByValue = true, userGesture = true } = options
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise,
      returnByValue,
      userGesture,
    })
    if (result.exceptionDetails) {
      const exception = result.exceptionDetails.exception
      throw new Error(exception?.description ?? result.exceptionDetails.text ?? 'Evaluation failed')
    }
    return result.result?.value
  }

  async waitFor(expression, options = {}) {
    const { timeout = 30000, interval = 100, label = expression } = options
    const deadline = Date.now() + timeout
    let lastError = null
    while (Date.now() < deadline) {
      try {
        const value = await this.evaluate(`Boolean(${expression})`)
        if (value) return value
      } catch (error) {
        lastError = error
      }
      await sleep(interval)
    }
    throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`)
  }

  async navigate(url) {
    await this.send('Page.navigate', { url })
  }

  async keyDown(name) {
    const key = keyDefinition(name)
    await this.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      code: key.code,
      key: key.key,
      windowsVirtualKeyCode: key.vk,
      nativeVirtualKeyCode: key.vk,
    })
  }

  async keyUp(name) {
    const key = keyDefinition(name)
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      code: key.code,
      key: key.key,
      windowsVirtualKeyCode: key.vk,
      nativeVirtualKeyCode: key.vk,
    })
  }

  async press(name, hold = 0) {
    await this.keyDown(name)
    if (hold > 0) await sleep(hold)
    await this.keyUp(name)
  }

  async type(text) {
    await this.send('Input.insertText', { text })
  }

  async screenshot(path) {
    const result = await this.send('Page.captureScreenshot', { format: 'png' })
    const file = resolve(process.cwd(), path)
    await writeFile(file, Buffer.from(result.data, 'base64'))
    return file
  }

  sleep(ms) {
    return sleep(ms)
  }

  async close() {
    if (this.closed) return
    this.closed = true
    try {
      this.ws.close()
    } catch {
      // Ignore a connection that is already gone.
    }
    if (this.child.exitCode === null) {
      this.child.kill('SIGTERM')
      await Promise.race([
        new Promise((resolveExit) => this.child.once('exit', resolveExit)),
        sleep(1500).then(() => {
          if (this.child.exitCode === null) this.child.kill('SIGKILL')
        }),
      ])
    }
    await rm(this.profileDir, { recursive: true, force: true }).catch(() => {})
  }
}

export async function launchChrome(options = {}) {
  const {
    url = 'about:blank',
    headless = true,
    chromePath = CHROME,
    windowSize = '1280,900',
    args = [],
  } = options
  const profileDir = await mkdtemp(join(tmpdir(), 'codefun-chrome-'))
  const chromeArgs = [
    ...(headless ? ['--headless'] : []),
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-dev-shm-usage',
    '--autoplay-policy=no-user-gesture-required',
    '--hide-scrollbars',
    `--window-size=${windowSize}`,
    ...(headless ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []),
    ...args,
    'about:blank',
  ]
  const child = spawn(chromePath, chromeArgs, { stdio: ['ignore', 'ignore', 'pipe'] })
  const browserWsUrl = await waitForDebuggerUrl(child)
  const pageWsUrl = await pageWebSocketUrl(browserWsUrl)
  const ws = new WebSocket(pageWsUrl)
  await new Promise((resolveOpen, rejectOpen) => {
    ws.addEventListener('open', resolveOpen, { once: true })
    ws.addEventListener('error', () => rejectOpen(new Error('Unable to connect to the Chrome page')), {
      once: true,
    })
  })
  const browser = new Browser({ ws, child, profileDir })
  await browser.send('Page.enable')
  await browser.send('Runtime.enable')
  if (url && url !== 'about:blank') await browser.navigate(url)
  return browser
}

const USAGE = `Usage: node tools/chrome.mjs [options] [scenario.mjs]

Options:
  --url <url>          Navigate to this URL before running the scenario
  --wait <expression>  Wait until a JavaScript expression in the page is truthy
  --eval <expression>  Evaluate an expression and print its JSON value
  --screenshot <path>  Save a PNG screenshot
  --headful            Launch a visible Chrome window
  --help               Show this help

A scenario module default-exports an async function that receives the Browser.
`

async function main(argv) {
  const options = {
    url: 'about:blank',
    wait: null,
    evaluate: null,
    screenshot: null,
    scenario: null,
    headless: true,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const next = () => {
      index += 1
      if (index >= argv.length) throw new Error(`${arg} needs a value`)
      return argv[index]
    }
    if (arg === '--url') options.url = next()
    else if (arg === '--wait') options.wait = next()
    else if (arg === '--eval') options.evaluate = next()
    else if (arg === '--screenshot') options.screenshot = next()
    else if (arg === '--headful') options.headless = false
    else if (arg === '--help' || arg === '-h') {
      console.log(USAGE)
      return
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option ${arg}`)
    } else if (options.scenario) {
      throw new Error('Only one scenario module can be given')
    } else {
      options.scenario = arg
    }
  }
  const browser = await launchChrome({ headless: options.headless })
  try {
    if (options.url !== 'about:blank') await browser.navigate(options.url)
    if (options.wait) await browser.waitFor(options.wait)
    if (options.evaluate) {
      console.log(JSON.stringify(await browser.evaluate(options.evaluate), null, 2))
    }
    if (options.screenshot) {
      const file = await browser.screenshot(options.screenshot)
      console.log(`wrote ${file}`)
    }
    if (options.scenario) {
      const module = await import(pathToFileURL(resolve(options.scenario)).href)
      if (typeof module.default !== 'function') {
        throw new Error('The scenario module must default-export an async function')
      }
      await module.default(browser)
    }
  } finally {
    await browser.close()
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(process.argv[1]).href : ''
if (import.meta.url === invokedPath) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error?.stack ?? String(error))
    process.exitCode = 1
  })
}
