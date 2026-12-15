import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const p = await browser.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e))
  await p.goto(process.env.STUDIO_URL || 'http://127.0.0.1:8371')
  await p.waitForSelector('#shelf button.active')
  await p.getByRole('button', { name: 'Board', exact: true }).click()
  await p.waitForFunction(() => document.querySelector('#name').textContent === 'Board')
  await p.click('#axes summary')
  const sizes = async () =>
    Promise.all(['X', 'Y', 'Z'].map(async (axis) => Number(await p.inputValue('#dim' + axis))))
  const hit = async () => {
    const [response] = await Promise.all([
      p.waitForResponse((r) => r.url().endsWith('/hit')),
      p.click('#play'),
    ])
    assert(response.ok())
    await p.waitForSelector('#wav:enabled')
    return JSON.parse(response.headers()['x-soundlab'])
  }
  assert.deepEqual(await sizes(), [450, 32, 148])
  const orig = await hit()
  await p.fill('#dimX', '720')
  await p.click('#reshape')
  await p.waitForFunction(() => document.querySelector('#size_mm').value === '720')
  assert.deepEqual(await sizes(), [720, 32, 148])
  const next = await hit()
  assert(next.mass_kg > orig.mass_kg)
  assert(next.first_hz < orig.first_hz)
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save')])
  const recipe = JSON.parse(await readFile(await d.path()))
  assert.equal(recipe.proportions[0], 1)
  assert(Math.abs(recipe.point[2] * 720 - 0.03 * 450) < 1e-6)
  await p.click('#resetShape')
  await p.waitForSelector('#resetShape', { state: 'hidden' })
  assert.deepEqual(await sizes(), [720, 51.2, 236.8])
  await p.fill('#words', 'make it 20 cm deep')
  await p.press('#words', 'Enter')
  await p.waitForFunction(() => document.querySelector('#dimZ').value === '200')
  assert.deepEqual(await sizes(), [720, 51.2, 200])
  assert.deepEqual(errors, [])
  console.log('Independent axes, pitch change, contact alignment and verbal reshape passed')
} finally {
  await browser.close()
}
