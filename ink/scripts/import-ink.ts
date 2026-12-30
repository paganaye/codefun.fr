import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { importInkStory } from '../src/inkImport.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const sourceFile = join(root, 'TheIntercept.ink')
const outputFile = join(root, 'story.json')

const story = importInkStory(readFileSync(sourceFile, 'utf8'))
writeFileSync(outputFile, `${JSON.stringify(story, null, 2)}\n`)
console.log(`Wrote ${outputFile}: ${story.identifiers.length} identifiers`)
