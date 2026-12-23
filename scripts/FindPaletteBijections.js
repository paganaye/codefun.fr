/**
 * Liste les images qui sont identiques à une bijection de palette près.
 *
 * Deux images sont considérées équivalentes si elles ont les mêmes dimensions
 * et si l'on peut remplacer chaque couleur de l'une par une couleur de l'autre
 * sans changer la disposition des pixels. La correspondance est déduite de la
 * première apparition de chaque couleur : inutile de tester les permutations.
 *
 * Usage :
 *   node scripts/FindPaletteBijections.js [dossiers...] [--json fichier]
 *
 * Par défaut, scanne la bibliothèque deltastore/store/games/g1.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyzePngFile, paletteMapping } from './paletteBijections.js'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_ROOT = join(ROOT, 'deltastore/store/games/g1')

function parseArgs(argv) {
  const roots = []
  let jsonPath = null

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--json') {
      jsonPath = argv[++i]
      if (!jsonPath) throw new Error('--json attend un chemin de fichier')
    } else if (arg.startsWith('--')) {
      throw new Error(`Option inconnue : ${arg}`)
    } else {
      roots.push(resolve(arg))
    }
  }

  return {
    roots: roots.length > 0 ? roots : [DEFAULT_ROOT],
    jsonPath: jsonPath ? resolve(jsonPath) : null,
  }
}

function collectPngs(dir, files) {
  if (!existsSync(dir)) throw new Error(`Dossier introuvable : ${dir}`)
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      collectPngs(path, files)
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.png')) {
      files.push(path)
    }
  }
}

function analyze(file) {
  try {
    return analyzePngFile(file)
  } catch (error) {
    return { file, error: error instanceof Error ? error.message : String(error) }
  }
}

function main() {
  const { roots, jsonPath } = parseArgs(process.argv.slice(2))
  const files = []
  for (const root of roots) collectPngs(root, files)

  const groups = new Map()
  const errors = []

  for (const [index, file] of files.entries()) {
    if (index > 0 && index % 200 === 0) {
      console.error(`Analyse ${index}/${files.length}…`)
    }

    const result = analyze(file)
    if (result.error) {
      errors.push(result)
      continue
    }

    const group = groups.get(result.hash)
    if (group) {
      group.push(result)
    } else {
      groups.set(result.hash, [result])
    }
  }

  const equivalent = [...groups.values()]
    .filter((group) => group.length > 1)
    .sort((a, b) => b.length - a.length || a[0].file.localeCompare(b[0].file))

  const report = {
    roots: roots.map((root) => relative(ROOT, root)),
    imageCount: files.length,
    errorCount: errors.length,
    groupCount: equivalent.length,
    groups: equivalent.map((group) => {
      const [reference, ...others] = group
      return {
        size: group.length,
        width: reference.width,
        height: reference.height,
        files: group.map((item) => relative(ROOT, item.file)),
        mappings: others.map((other) => ({
          file: relative(ROOT, other.file),
          mapping: paletteMapping(reference, other),
        })),
      }
    }),
    errors: errors.map((error) => ({
      file: relative(ROOT, error.file),
      error: error.error,
    })),
  }

  console.log(`Images analysées : ${files.length}`)
  console.log(`Groupes de bijection : ${equivalent.length}`)
  console.log(`Images dans ces groupes : ${equivalent.reduce((sum, group) => sum + group.length, 0)}`)
  if (errors.length > 0) console.log(`Images illisibles : ${errors.length}`)

  for (const [index, group] of equivalent.entries()) {
    console.log(`\n#${index + 1} - ${group.length} images - ${group[0].width}×${group[0].height}`)
    for (const item of group) console.log(`  ${relative(ROOT, item.file)}`)

    const [reference, ...others] = group
    if (others.length > 0) {
      console.log('  bijection (référence -> suivante) :')
      for (const item of paletteMapping(reference, others[0])) {
        console.log(`    ${item.from} => ${item.to}`)
      }
    }
  }

  if (jsonPath) {
    mkdirSync(dirname(jsonPath), { recursive: true })
    writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`)
    console.log(`\nRapport JSON : ${jsonPath}`)
  }
}

main()
