import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, webkit, devices } from 'playwright'
import { render, rate, wav } from './engine.mjs'
const browser = process.env.GAIT_WEBKIT
  ? await webkit.launch({ executablePath: process.env.GAIT_WEBKIT })
  : await chromium.launch()
try {
  const p = await browser.newPage({ ...devices['iPhone 13'] })
  const errors = []
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  p.setDefaultTimeout(5000)
  await p.goto(process.env.TWENTY_URL ?? pathToFileURL(resolve('test-artifacts/twenty/index.html')).href)
  await p.waitForSelector('#grid button')
  assert.equal(await p.locator('#grid button').count(), 20)
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await p.fill('#guess', 'a test guess')
  await p.tap('#play')
  await p.waitForFunction(() => document.querySelector('#play').textContent.includes('Stop'))
  await p.tap('#next')
  assert.equal(await p.inputValue('#guess'), '')
  await p.tap('#prev')
  assert.equal(await p.inputValue('#guess'), 'a test guess')
  await p.tap('#reveal')
  await p.tap('#rating button:last-child')
  await p.tap('#vary')
  await p.waitForFunction(() => document.querySelector('#play').textContent.includes('Stop'))
  await p.tap('#play')
  for (const key of ['save', 'recipe', 'results']) {
    const [d] = await Promise.all([p.waitForEvent('download'), p.tap('#' + key)])
    const bytes = readFileSync(await d.path())
    if (key === 'save') assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
    if (key === 'recipe') assert.equal(JSON.parse(bytes).seed, 687)
    if (key === 'results') assert.equal(JSON.parse(bytes)[0].rating, 'Got it')
  }
  await p.tap('#all')
  for (let i = 1; i <= 20; i++) {
    const id = String(i).padStart(2, '0')
    const s = JSON.parse(readFileSync(new URL('./scenes/' + id + '.json', import.meta.url)))
    const pcm = render(s)
    assert.ok(pcm.some((v) => Math.abs(v) > 0.8))
    assert.ok(pcm.every((v) => Number.isFinite(v) && Math.abs(v) < 0.89))
    assert.equal(pcm.length, Math.round(s.seconds * rate))
    assert.equal(wav(pcm).length, 44 + 2 * pcm.length)
    assert.deepEqual(pcm, render({ ...s, name: 'anonymous' }))
    await p
      .locator('#grid button')
      .nth(i - 1)
      .tap()
    assert.equal(await p.textContent('#title'), s.name)
    await p.tap('#play')
    await p.waitForFunction(() => document.querySelector('#play').textContent.includes('Stop'))
  }
  assert.deepEqual(errors, [])
  console.log('All 20 renders, playback controls, notes and downloads passed')
} finally {
  await browser.close()
}
