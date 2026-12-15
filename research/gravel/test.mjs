import assert from 'node:assert/strict'
import { chromium, webkit, devices } from 'playwright'
const browser = process.env.GAIT_WEBKIT
  ? await webkit.launch({ executablePath: process.env.GAIT_WEBKIT })
  : await chromium.launch()
try {
  const p = await browser.newPage({ ...devices['iPhone 13'] })
  p.setDefaultTimeout(7500)
  const errors = []
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  const external = []
  await p.route(/^https?:/, (route) => {
    if (route.request().isNavigationRequest()) return route.continue()
    external.push(route.request().url())
    return route.abort()
  })
  await p.goto(process.env.GRAVEL_URL)
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await p.tap('#both')
  await p.waitForFunction(() => document.querySelector('#real').getAttribute('aria-pressed') === 'true')
  await p.waitForFunction(
    () => document.querySelector('#synth').getAttribute('aria-pressed') === 'true',
  )
  await p.waitForFunction(() => document.querySelector('#both').textContent.includes('Play'))
  await p.tap('#transfer')
  for (const value of ['match', 'compact', 'original']) {
    await p.selectOption('select', value)
    await p.tap('#synth')
    await p.waitForFunction(
      () => document.querySelector('#synth').getAttribute('aria-pressed') === 'true',
    )
    assert.equal(await p.getAttribute('#scene', 'href'), 'transfer-' + value + '.json')
    await p.tap('#synth')
  }
  assert.deepEqual(external, [])
  await p.evaluate(() => {
    window.AudioContext = class {
      constructor() {
        throw Error('blocked')
      }
    }
    context = null
  })
  await p.tap('#both')
  await p.waitForFunction(() => document.querySelector('#status').textContent.includes('blocked'))
  assert.deepEqual(errors, [])
  console.log('A/B playback and alternate scenes passed')
} finally {
  await browser.close()
}
