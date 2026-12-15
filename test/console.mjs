import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
import { readFile } from 'node:fs/promises'
const root = process.env.STUDIO_URL || 'http://127.0.0.1:8371'
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 880 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  if (process.env.LOCAL_UI)
    await page.route('**/api', (route) => route.fulfill({ path: 'physics/studio/api.html' }))
  await page.goto(root + '/api')
  const run = async () => {
    await page.click('#run')
    await page.waitForFunction(() => !document.querySelector('#run').disabled)
    assert.match(await page.innerText('#status'), /200/, await page.innerText('#output'))
  }
  await run()
  await page.locator('#audio').evaluate((a) => a.play())
  await page.waitForFunction(() => document.querySelector('audio').currentTime > 0)
  const hz = JSON.parse(await page.innerText('#output')).first_hz
  assert(hz > 1000)
  if (process.env.LOCAL_UI) await page.screenshot({ path: '/tmp/sl47-api.png' })
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
  assert.equal((await readFile(await download.path())).toString('ascii', 0, 4), 'RIFF')
  await page.setViewportSize(devices['iPhone 13'].viewport)
  const count = await page.locator('#example option').count()
  assert(count >= 10)
  for (let i = 0; i < count; i++) {
    await page.selectOption('#example', String(i))
    await page.selectOption('#language', 'MCP')
    assert(JSON.parse(await page.innerText('#snippet')).name.startsWith('soundlab_'))
    await page.selectOption('#language', 'curl')
    assert((await page.innerText('#snippet')).includes(root + '/v1/'))
    await page.selectOption('#language', 'Python')
    assert((await page.innerText('#snippet')).includes('urlopen'))
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await run()
    if (i === 4) assert(JSON.parse(await page.innerText('#output')).within_one_percent)
  }
  await page.selectOption('#example', '0')
  await page.fill('#body', '{"preset":"bad"}')
  await page.click('#run')
  await page.waitForFunction(
    () => document.querySelector('#status').textContent === 'Request failed',
  )
  assert.match(await page.innerText('#output'), /Unknown preset/)
  assert(await page.locator('#download').isHidden())
  await page.click('#reset')
  await run()
  assert.deepEqual(errors, [])
  console.log('API console examples, playback, snippets, mobile layout and recovery passed')
} finally {
  await browser.close()
}
