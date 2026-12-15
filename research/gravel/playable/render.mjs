import { readFileSync, writeFileSync } from 'node:fs'
import { compose } from './compose.mjs'
import { render, wav } from '../../primitives/engine.mjs'
const [file, options = '{}'] = process.argv.slice(2)
if (!file) throw Error('Usage: node render.mjs output-stem [options JSON]')
const scene = compose(
  JSON.parse(readFileSync(new URL('./profile.json', import.meta.url))),
  JSON.parse(options),
)
writeFileSync(file + '.json', JSON.stringify(scene, null, 2) + '\n')
writeFileSync(file + '.wav', wav(render(scene)))
