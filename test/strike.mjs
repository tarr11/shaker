import { chromium, devices } from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ ...devices['iPhone 13'] })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error))
  if (process.env.LOCAL_UI)
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url()).pathname
      if (['/', '/style.css', '/studio.js'].includes(url))
        return route.fulfill({ path: 'physics/studio' + (url === '/' ? '/index.html' : url) })
      return route.continue()
    })
  let renders = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/hit')) renders++
  })
  await page.addInitScript(() => {
    window.plays = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const result = start.apply(this, args)
      window.plays.push([this.context.state, this.buffer.duration])
      return result
    }
  })
  await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:8371')
  await page.waitForSelector('#shelf .active')
  const plays = () => page.evaluate(() => window.plays)
  for (const [index, target] of ['#play', '#play', '#view', '#play', '#play'].entries()) {
    await page.tap(target, target === '#view' ? { position: { x: 177, y: 228 } } : {})
    await page.waitForFunction((n) => window.plays.length >= n, index + 1)
    await page.waitForSelector('#play:enabled')
    assert.equal((await plays()).length, index + 1)
  }
  assert.equal(renders, 2)
  await page.press('#play', 'Enter')
  await page.waitForFunction(() => window.plays.length === 6)
  for (const [state, duration] of await plays()) {
    assert.equal(state, 'running')
    assert(duration > 0)
  }
  await page.reload()
  await page.waitForSelector('#shelf .active')
  await page.evaluate(() => {
    const resume = AudioContext.prototype.resume
    Object.defineProperty(AudioContext.prototype, 'state', {
      configurable: true,
      get: () => 'suspended',
    })
    AudioContext.prototype.resume = function () {
      delete AudioContext.prototype.state
      AudioContext.prototype.resume = resume
      return new Promise(() => {})
    }
  })
  await page.tap('#play')
  await page.waitForSelector('#playError:visible')
  assert.match(await page.textContent('#playError'), /Tap again/)
  await page.tap('#play')
  await page.waitForFunction(() => window.plays.length === 1)
  assert.deepEqual(errors, [])
  console.log('Touch strikes, replay, keyboard and audio recovery passed')
} finally {
  await browser.close()
}
