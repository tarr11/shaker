import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const run = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit' })
run(
  'cargo',
  'build',
  '--locked',
  '-p',
  'shaker-web',
  '--lib',
  '--profile',
  'web',
  '--target',
  'wasm32-unknown-unknown',
)
const names = ['mug', 'bottle', 'bell']
run(process.execPath, 'research/props/bake.mjs', ...names)
const out = 'target/playground'
cpSync('web/site', out, { recursive: true })
copyFileSync('web/objects.json', out + '/objects.json')
copyFileSync('LICENSE', out + '/LICENSE')
copyFileSync('target/wasm32-unknown-unknown/web/shaker_web.wasm', out + '/shaker.wasm')
for (const n of names) copyFileSync('public/props/' + n + '.json', out + '/' + n + '.json')
writeFileSync(out + '/.nojekyll', '')
