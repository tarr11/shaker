// Package only named public outputs. Never copy the whole local research directory.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { build as vite } from 'vite'
import { build } from 'esbuild'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
const root = 'target/playground/experiments'
const from = 'test-artifacts'
const read = (path) => readFileSync(path, 'utf8')
function write(file, bytes) {
  const path = resolve(root, file)
  mkdirSync(resolve(path, '..'), { recursive: true })
  writeFileSync(path, bytes)
}
function page(file, html) {
  const back = '../'.repeat(file.split('/').length) + '#experiments'
  const link =
    '<a style="display:inline-block;margin:12px 16px;font:600 14px system-ui;color:inherit;text-decoration:underline" href="' +
    back +
    '">← Shaker experiments</a>'
  const content = html
    .replace(/\bSoundlab\b/g, 'Shaker')
    .replace(/\bSOUNDLAB\b/g, 'SHAKER')
    .replace('</title>', '</title><link rel="icon" href="' + back.split('#')[0] + 'mark.svg">')
    .replace(/<body>/i, '<body>' + link)
  write(
    file,
    content.includes(link) ? content : content.replace('</style>', '</style><body>' + link),
  )
}
const run = (file, ...args) => execFileSync(process.execPath, [file, ...args], { stdio: 'inherit' })
const copy = (path, dest = path) => write(dest, readFileSync(from + '/' + path))
for (const n of ['takes', 'footsteps', 'interactions', 'game'])
  page(n + '.html', read(from + '/' + n + '.html'))
page(
  'gait.html',
  read(from + '/gait-web.html')
    .replaceAll('/gait-audio/', 'gait-audio/')
    .replace('/gait.wav', 'gait-audio/walk.oak.trainer.both.boost.wav'),
)
for (const pace of ['walk', 'run'])
  for (const floor of ['concrete', 'oak', 'gravel'])
    for (const shoe of ['trainer', 'boot', 'before']) {
      if (shoe === 'before' && floor === 'gravel') continue
      const id = 'gait-audio/' + [pace, floor, shoe].join('.')
      for (const ext of [
        '.mp3',
        '.wav',
        '.boost.wav',
        ...(shoe === 'before' ? [] : ['.both.wav', '.both.boost.wav']),
      ])
        copy(id + ext)
    }
const clips = JSON.parse(read(from + '/listening/manifest.json'))
for (const clip of clips) {
  if (!/^\d\d$/.test(clip.id)) throw Error('Unexpected example')
  copy('listening/' + clip.id + '.wav', 'audio/' + clip.id + '.wav')
}
page(
  'listening.html',
  read(from + '/listening/index.html').replace(
    /const edit = document.createElement\('a'\)[\s\S]*?\.append\(edit\)/,
    '',
  ),
)
for (const phase of ['fit', 'transfer']) {
  copy('gravel/' + phase + '-ab.mp3')
  copy('gravel/' + phase + '-real.wav')
  for (const version of ['original', 'match', 'compact'])
    for (const ext of ['.wav', '-raw.wav', '.json']) copy('gravel/' + phase + '-' + version + ext)
}
for (const name of ['index', 'quick'])
  page('gravel/' + name + '.html', read(from + '/gravel/' + name + '.html'))
for (const [script, dir] of [
  ['primitives', 'twenty'],
  ['gravel/playable', 'gravel/play'],
]) {
  run('research/' + script + '/build.mjs', root + '/' + dir)
  page(dir + '/index.html', read(root + '/' + dir + '/index.html'))
}
const props = await build({
  entryPoints: ['src/hit-page.js'],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
})
page(
  'props/index.html',
  read('hit.html')
    .replace('/src/hit-page.js', './bench.js')
    .replace(/<link rel="preconnect".*$/m, ''),
)
write('props/bench.js', props.outputFiles[0].contents)
for (const name of ['mug', 'bottle', 'pipe', 'crate']) {
  const path = 'public/props/' + name + '.json'
  if (!existsSync(path)) run('research/props/bake.mjs', name)
  write('props/props/' + name + '.json', readFileSync(path))
}
await vite({ base: './', publicDir: false, build: { outDir: root + '/bench', emptyOutDir: true } })
const index = read('web/site/index.html')
  .replace('<html lang="en">', '<html lang="en" data-gallery>')
  .replace('<!--EXPERIMENTS-->', '<script type="module" src="gallery.js?v=3"></script>')
writeFileSync('target/playground/index.html', index)
