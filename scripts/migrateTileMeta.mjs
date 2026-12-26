#!/usr/bin/env node
/**
 * Converts stored tile metadata from codefun-tile@1 to codefun-tile@2 and
 * invalidates the generated asset catalogs so they are rebuilt on the next
 * request.
 *
 * Usage:
 *   node scripts/migrateTileMeta.mjs [--deltastore <dir>] [--apply]
 *
 * Defaults to $DELTASTORE_DIR or ./deltastore. Without --apply it only prints
 * what would change.
 */
import { readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const MOVED_FIELDS = [
  'kind',
  'mapUsages',
  'mapUsage',
  'collision',
  'orientation',
  'tileCenter',
  'tags',
  'role',
  'layer',
  'variantCollisions',
  'walkCost',
  'walkSound',
  'autotile',
  'digInto',
  'impassable',
  'category',
]

function parseArgs() {
  const args = process.argv.slice(2)
  let deltastore = process.env.DELTASTORE_DIR ?? join(ROOT, 'deltastore')
  let apply = false
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--apply') {
      apply = true
    } else if (arg === '--deltastore') {
      deltastore = args[++index]
    } else {
      throw new Error(`unknown argument: ${arg}`)
    }
  }
  if (!deltastore) throw new Error('missing --deltastore value')
  return { deltastore: resolve(deltastore), apply }
}

function convertTile(old) {
  const next = { ...old, format: 'codefun-tile@2' }
  const mapUsages = Array.isArray(old.mapUsages) ? old.mapUsages : []
  if (mapUsages.length === 0) {
    delete next.mapUsages
    return next
  }
  for (const field of MOVED_FIELDS) delete next[field]
  next.usages = mapUsages.map((entry) => {
    const kind = entry.type ?? old.kind
    const usage = { id: old.id, name: old.name }
    if (Array.isArray(old.tags) && old.tags.length > 0) usage.tags = old.tags
    for (const field of ['role', 'layer', 'autotile', 'impassable', 'digInto', 'category']) {
      if (field in old) usage[field] = old[field]
    }
    const map = { id: old.id }
    for (const field of ['orientation', 'tileCenter', 'collision', 'variantCollisions', 'walkSound', 'walkCost']) {
      const value = entry[field] ?? old[field]
      if (value !== undefined) map[field] = value
    }
    usage[kind] = map
    return usage
  })
  return next
}

async function listTileFiles(gamesDir) {
  const files = []
  const games = await readdir(gamesDir, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  for (const game of games) {
    if (!game.isDirectory()) continue
    const tilesDir = join(gamesDir, game.name, 'tiles')
    const entries = await readdir(tilesDir, { withFileTypes: true }).catch((error) => {
      if (error.code === 'ENOENT') return []
      throw error
    })
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.png.json')) {
        files.push(join(tilesDir, entry.name))
      }
    }
  }
  return files.sort()
}

async function main() {
  const { deltastore, apply } = parseArgs()
  const storeDir = join(deltastore, 'store')
  const gamesDir = join(storeDir, 'games')
  const tileFiles = await listTileFiles(gamesDir)
  let converted = 0
  let skipped = 0
  let invalid = 0
  for (const file of tileFiles) {
    let envelope
    try {
      envelope = JSON.parse(await readFile(file, 'utf8'))
    } catch {
      invalid += 1
      console.warn(`[migrate] invalid JSON: ${file}`)
      continue
    }
    const content = envelope?.content
    if (content?.format !== 'codefun-tile@1') {
      skipped += 1
      continue
    }
    converted += 1
    if (!apply) continue
    envelope.revision = (Number(envelope.revision) || 0) + 1
    envelope.content = convertTile(content)
    await writeFile(file, `${JSON.stringify(envelope)}\n`)
  }

  const catalogs = []
  const games = await readdir(gamesDir, { withFileTypes: true }).catch(() => [])
  for (const game of games) {
    if (!game.isDirectory()) continue
    catalogs.push(join(gamesDir, game.name, 'assets-catalog.json'))
  }
  let removedCatalogs = 0
  for (const catalog of catalogs) {
    try {
      await readFile(catalog)
    } catch {
      continue
    }
    removedCatalogs += 1
    if (apply) await rm(catalog, { force: true })
  }

  const mode = apply ? 'applied' : 'dry run'
  console.log(
    `[migrate] ${mode}: ${converted} tile file(s) converted, ${skipped} already current, ` +
      `${invalid} invalid, ${removedCatalogs} catalog(s) ${apply ? 'removed' : 'to remove'}`,
  )
  if (!apply) console.log('[migrate] rerun with --apply to write changes')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
