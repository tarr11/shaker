import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8')
const engine = read('../../primitives/engine.mjs')
if (
  createHash('sha256').update(engine).digest('hex') !==
  read('../../primitives/engine.sha256').split(' ')[0]
)
  throw Error('Renderer changed')
const html = read('index.html')
  .replace(/import .* from '..\/..\/primitives\/engine.mjs'/, () => engine)
  .replace(/import .* from '.\/compose.mjs'/, () => read('compose.mjs'))
  .replace(/\/\*PROFILE\*\/\s*null/, () => read('profile.json'))
if (
  !html.includes('function render(') ||
  !html.includes('function compose(') ||
  html.includes('/*PROFILE*/')
)
  throw Error('Template mismatch')
const dest = resolve(process.argv[2] ?? 'test-artifacts/gravel/play')
mkdirSync(dest, { recursive: true })
writeFileSync(resolve(dest, 'index.html'), html)
