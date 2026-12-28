import { randomInt } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const TOKEN_LENGTH = 16
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{8,120}$/
const HEX_TOKEN = /^[0-9A-F]{16}$/

export function devOwnerTokenPath() {
  const root = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  return join(root, 'codefun', 'dev-owner-token')
}

export function formatDevOwnerToken(token) {
  return token.match(/.{1,4}/g)?.join(' ') ?? ''
}

function generateDevOwnerToken() {
  for (;;) {
    let token = ''
    for (let index = 0; index < TOKEN_LENGTH; index += 1) {
      token += TOKEN_ALPHABET[randomInt(TOKEN_ALPHABET.length)]
    }
    // A grouped dev token must not be mistaken for a 16-hex share code.
    if (!HEX_TOKEN.test(token)) return token
  }
}

export async function loadOrCreateDevOwnerToken(path = devOwnerTokenPath()) {
  try {
    const token = (await readFile(path, 'utf8')).trim()
    if (!TOKEN_PATTERN.test(token)) {
      throw new Error(`Invalid local dev owner token in ${path}`)
    }
    return { token, path }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const token = generateDevOwnerToken()
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  await writeFile(path, `${token}\n`, { mode: 0o600, flag: 'wx' })
  return { token, path }
}
