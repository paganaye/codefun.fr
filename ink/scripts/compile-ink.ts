import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseInkDocument } from '../src/inkParser.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const sourceFile = join(root, 'TheIntercept.ink')
const outputFile = join(root, 'TheIntercept.json')

const document = parseInkDocument(readFileSync(sourceFile, 'utf8'), 'TheIntercept.ink')
writeFileSync(outputFile, `${JSON.stringify(document, null, 2)}\n`)

const subsections = document.sections.reduce((total, section) => total + section.subsections.length, 0)
console.log(`Wrote ${outputFile}: ${document.sections.length} sections, ${subsections} subsections`)
