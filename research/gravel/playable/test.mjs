import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, webkit, devices } from 'playwright'
import { compose } from './compose.mjs'
import { render, rate, wav } from '../../primitives/engine.mjs'
const profile = JSON.parse(readFileSync(new URL('./profile.json', import.meta.url)))
const model = (opts) => compose(profile, opts)
const check = model()
assert.deepEqual(check, model({ seed: 42 }))
assert.notDeepEqual(check, model({ seed: 43 }))
assert.throws(() => model({ pace: 0 }))
assert.deepEqual(model({ weight: 100 }).layers[0].at, model({ gravel: 0 }).layers[0].at)
assert.ok(model({ pace: 145 }).seconds < model({ pace: 55 }).seconds)
const points = (s) =>
  (s.env?.length ?? 0) + (s.bus?.length ?? 0) + (s.layers ?? []).reduce((a, l) => a + points(l), 0)
console.log('Control points:', points(check))
for (const options of [
  { weight: 0, gravel: 0, pace: 55, count: 1 },
  { weight: 100, gravel: 100, pace: 145, count: 12 },
  { weight: 100, gravel: 1, pace: 55, count: 12 },
]) {
  const s = model(options),
    x = render(s)
  assert.equal(s.layers[0].at.length, options.count)
  assert.ok(x.every((v) => Number.isFinite(v) && Math.abs(v) < 0.89))
  for (const [t] of s.layers[0].at)
    assert.ok(
      x.subarray(Math.round(t * rate), Math.round((t + 0.135) * rate)).some((v) => Math.abs(v) > 0.01),
    )
}
const browser = process.env.GAIT_WEBKIT
  ? await webkit.launch({ executablePath: process.env.GAIT_WEBKIT })
  : await chromium.launch()
try {
  const page = await browser.newPage({ ...devices['iPhone 13'] })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  await page.addInitScript(() => {
    window.peak = 0
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const analyser = this.context.createAnalyser()
      this.connect(analyser)
      const pcm = new Float32Array(analyser.fftSize)
      function measure() {
        analyser.getFloatTimeDomainData(pcm)
        window.peak = Math.max(...pcm, window.peak)
        if (window.peak < 0.02) requestAnimationFrame(measure)
      }
      measure()
      return start.apply(this, args)
    }
  })
  await page.goto(
    process.env.WALK_URL ?? pathToFileURL(resolve('test-artifacts/gravel/play/index.html')).href,
  )
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.tap('#play')
  await page.waitForFunction(() => window.peak > 0.02)
  await page.tap('#play')
  await page.tap('#next')
  await page.waitForFunction(() => document.querySelector('#status').textContent.includes('Step 2'))
  assert.equal(await page.textContent('#take'), 'TAKE 43')
  await page.tap('#play')
  await page.selectOption('#count', '1')
  for (const id of ['pace', 'weight', 'gravel']) await page.locator('#' + id).press('End')
  await page.tap('#play')
  await page.waitForFunction(() => document.querySelector('#status').textContent === 'Step 1 / 1')
  const save = async (id) => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.tap('#' + id)])
    return readFileSync(await d.path())
  }
  const s = JSON.parse(await save('json'))
  const target = model({ seed: 43, count: 1, pace: 145, weight: 100, gravel: 100 })
  assert.deepEqual(s, JSON.parse(JSON.stringify(target)))
  const pcm = await save('audio')
  assert.equal(pcm.toString('ascii', 0, 4), 'RIFF')
  assert.equal(pcm.length, wav(render(s)).length)
  await page.tap('#reset')
  assert.equal(await page.inputValue('#weight'), '50')
  assert.deepEqual(errors, [])
  console.log('Playback, controls, downloads and seed passed')
} finally {
  await browser.close()
}
