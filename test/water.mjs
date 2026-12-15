import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import fs from 'node:fs/promises'
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  await page.goto((process.env.STUDIO_URL || 'http://127.0.0.1:8371') + '/water')
  await page.waitForSelector('#wav:enabled')
  await page.screenshot({ path: '/tmp/sl-water.png' })
  const download = async (id) => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#' + id)])
    return fs.readFile(await file.path())
  }
  const initial = await download('wav')
  for (const id of ['pack', 'unreal'])
    assert.equal((await download(id)).toString('ascii', 0, 2), 'PK')
  assert.equal(initial.readUInt16LE(34), 24)
  const recipe = await download('save')
  assert.equal(JSON.parse(recipe).kind, 'pour')
  await page.click('#vary')
  assert.notDeepEqual(await download('wav'), initial)
  for (const name of ['Drip', 'Splash', 'Flow']) {
    await page.getByRole('button', { name, exact: true }).click()
    await page.waitForSelector('#wav:enabled')
    assert.equal(await page.textContent('#name'), name.toLowerCase())
  }
  await page.selectOption('#space', { label: 'Kitchen' })
  await page.click('#listen')
  await page.waitForFunction(() => document.querySelector('#listen').textContent.includes('Stop'))
  assert.match(await page.textContent('#stats'), /Loop/)
  assert.match(await page.textContent('#message'), /2.0 m/)
  await page.click('#listen')
  await page.fill('#radius_mm', '0')
  await page.click('#listen')
  await page.waitForFunction(() =>
    document.querySelector('#message').textContent.includes('radius'),
  )
  assert(await page.isDisabled('#wav'))
  await page.setInputFiles('#file', {
    name: 'pour.json',
    mimeType: 'application/json',
    buffer: recipe,
  })
  assert.deepEqual(await download('wav'), initial)
  await page.setViewportSize({ width: 375, height: 780 })
  await page.screenshot({ path: '/tmp/sl-water-mobile.png', fullPage: true })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
  console.log('Water browser checks passed')
} finally {
  await browser.close()
}
