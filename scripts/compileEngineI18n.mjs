import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { DeltaStore } from '../server/deltastore.ts'

const root = process.cwd()
const deltastoreRoot = process.env.DELTASTORE_DIR ?? join(root, 'deltastore')
const srcDir = join(root, 'src')
const overlayFile = join(root, 'src', 'i18n', 'fr.json')
const delta = new DeltaStore(join(deltastoreRoot, 'store'))
await delta.init()

function walk(dir) {
  const files = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...walk(file))
    else if (entry.isFile() && /\.(ts|vue|js)$/.test(entry.name)) files.push(file)
  }
  return files
}

const T_CALL = /\bt\(\s*(['"`])((?:\\.|(?!\1)[\s\S])*?)\1\s*,\s*(['"`])([^'"`]+)\3/g
const entries = new Map()

for (const file of walk(srcDir)) {
  const rel = relative(root, file).replaceAll('\\', '/')
  if (rel === 'src/game/scriptLanguage.ts') continue
  const source = readFileSync(file, 'utf8')
  const lines = source.split('\n')
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]
    const trimmed = line.trim()
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue
    T_CALL.lastIndex = 0
    for (let match; (match = T_CALL.exec(line)); ) {
      const text = match[2]
      const key = match[4]
      if (!text || !key || entries.has(key)) continue
      entries.set(key, {
        key,
        source: text,
        sourceLanguage: 'en',
        literalType: 'string',
        role: 'message',
        context: { kind: 'engine', file: rel, line: index + 1, column: match.index + 1 },
        translatable: true,
      })
    }
  }
}

let overlay = { strings: {} }
try {
  overlay = JSON.parse(readFileSync(overlayFile, 'utf8'))
} catch {
  // Optional overlay.
}
const frStrings = {}
for (const entry of entries.values()) {
  const translated = overlay?.strings?.[entry.key]
  if (typeof translated === 'string') frStrings[entry.key] = translated
}

await delta.setJson('i18n/engine/en.json', {
  format: 'codefun-i18n@1',
  language: 'en',
  sourceLanguage: 'en',
  strings: Object.fromEntries([...entries.values()].map((entry) => [entry.key, entry.source])),
})
await delta.setJson('i18n/engine/fr.json', {
  format: 'codefun-i18n@1',
  language: 'fr',
  sourceLanguage: 'en',
  strings: frStrings,
})

console.log(`[i18n:engine] ${entries.size} entrée(s) -> deltastore/store/i18n/engine`)
