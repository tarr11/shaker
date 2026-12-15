import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:8371')
  await page.waitForSelector('#shelf .active')
  async function hit() {
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/hit')),
      page.click('#play'),
    ])
    if (!res.ok()) throw Error(await res.text())
    await page.waitForSelector('#wav:enabled')
    return JSON.parse(res.headers()['x-soundlab'])
  }
  async function save(id) {
    const [d] = await Promise.all([page.waitForEvent('download'), page.click(id)])
    return readFile(await d.path())
  }
  await page.fill('#words', 'sealed cardboard box 3 mm wall')
  await page.press('#words', 'Enter')
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Case')
  const bare = await hit()
  const bareWav = await save('#wav')
  await page.selectOption('#skinMaterial', 'aluminium')
  await page.fill('#skinMm', '0.2')
  assert.match(await page.textContent('#coreSize'), /2.6 mm cardboard/)
  const covered = await hit()
  assert(covered.mass_kg > bare.mass_kg)
  assert(Math.abs(covered.cavity_litres - bare.cavity_litres) < 1e-10)
  assert.notEqual(covered.first_hz, bare.first_hz)
  assert.notEqual(covered.first_t60, bare.first_t60)
  const usd = await save('#usd')
  const wav = await save('#wav')
  const recipe = await save('#save')
  await page.selectOption('#skinMaterial', '')
  assert((await hit()).cached)
  assert.deepEqual(await save('#wav'), bareWav)
  await page.setInputFiles('#file', {
    name: 'layered.json',
    mimeType: 'application/json',
    buffer: recipe,
  })
  await page.waitForFunction(() => document.querySelector('#skinMaterial').value === 'aluminium')
  await hit()
  assert.deepEqual(await save('#wav'), wav)
  await page.selectOption('#shell', 'false')
  assert(!JSON.parse(await save('#save')).facing)
  await page.setInputFiles('#file', {
    name: 'layered.usda',
    mimeType: 'application/octet-stream',
    buffer: usd,
  })
  await page.waitForFunction(() => document.querySelector('#skinMaterial').value === 'aluminium')
  assert.equal(await page.inputValue('#skinMm'), '0.2')
  await page.fill('#skinMm', '1.5')
  await page.click('#play')
  await page.waitForSelector('#playError:visible')
  assert.match(await page.textContent('#playError'), /core/)
  assert.deepEqual(errors, [])
  console.log('Bonded skins, cache, JSON audio and USD round trip passed')
} finally {
  await browser.close()
}
