import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
const root = fileURLToPath(new URL('.', import.meta.url))
const read = (file) => readFileSync(resolve(root, file), 'utf8')
const engine = read('engine.mjs')
if (createHash('sha256').update(engine).digest('hex') !== read('engine.sha256').split(' ')[0])
  throw Error('Renderer changed')
const files = readdirSync(resolve(root, 'scenes'))
  .filter((f) => f.endsWith('.json'))
  .sort()
if (files.length !== 20) throw Error('Expected twenty scenes')
const scenes = files.map((f) => JSON.parse(read('scenes/' + f)))
const output = resolve(process.argv[2] ?? 'test-artifacts/twenty')
mkdirSync(output, { recursive: true })
const html = read('index.html')
  .replace(/import .* from '.\/engine.mjs'/, () => engine.replace(/^export /gm, ''))
  .replace(/\/\*SCENES\*\/\s*\[\]/, () => JSON.stringify(scenes).replaceAll('<', '\\u003c'))
if (!html.includes('function render(') || html.includes('/*SCENES*/')) throw Error('Template mismatch')
writeFileSync(resolve(output, 'index.html'), html)
