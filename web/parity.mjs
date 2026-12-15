// Check actual samples against the native build, including room reflections.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createEngine } from './site/engine.js'
const root = 'target/playground'
const api = await createEngine(readFileSync(root + '/shaker.wasm'))
const samples = (data) => new Int16Array(data.slice(44))
for (const [object, material, room, striker] of [
  ['mug', 'ceramic', 'dry', 'wood'],
  ['bottle', 'glass', 'studio', 'rubber'],
  ['bell', 'brass', 'hall', 'steel'],
  ['mug', 'diamond', 'dry', 'wood'],
]) {
  const path = root + '/' + object + '.json'
  api.load(readFileSync(path))
  const scene = {
    object,
    material,
    room,
    striker,
    version: 1,
    point: [0.3, 0.82],
    size: 1,
    speed: 1,
    distance: 1,
  }
  const browser = samples(api.render(scene))
  assert.throws(() => api.render({ ...scene, size: -1 }))
  writeFileSync('target/reference.json', JSON.stringify(scene))
  execFileSync('target/debug/shaker-web', [path, 'target/reference.json', 'target/reference.wav'], {
    env: { ...process.env, RAYON_NUM_THREADS: '2' },
  })
  const native = samples(Uint8Array.from(readFileSync('target/reference.wav')).buffer)
  assert.equal(browser.length, native.length)
  assert.ok(browser.some((x) => Math.abs(x) > 500))
  const diff = browser.reduce((d, v, i) => Math.max(d, Math.abs(v - native[i])), 0)
  console.log(
    object,
    material,
    room,
    browser.length,
    'samples, maximum difference',
    diff,
    'PCM steps',
  )
  assert.ok(diff <= 1)
}
