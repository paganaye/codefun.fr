import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildInkStory } from '../src/inkStory.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const sourceFile = join(root, 'TheIntercept.ink')
const outputFile = join(root, 'TheIntercept.json')

const story = buildInkStory(readFileSync(sourceFile, 'utf8'), 'TheIntercept.ink')
writeFileSync(outputFile, `${JSON.stringify(story, null, 2)}\n`)

const stitchCount = story.knots.reduce((total, knot) => total + knot.stitches.length, 0)
console.log(
  `Wrote ${outputFile}: ${story.knots.length} knots, ${stitchCount} stitches, ${story.functions.length} functions, ${story.identifiers.length} identifiers`,
)
