import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

const base = process.env.STUDIO_URL || 'http://127.0.0.1:8371'
const post = (op, data) =>
  fetch(base + '/v1/' + op, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
const label = '</script><script>window.bad=true</script>'
const batch = {
  base: { preset: 'drip' },
  takes: [{ label }, { label: 'Bigger', set: { radius_mm: 1.4 } }],
}
for (const invalid of [
  { ...batch, takes: [{ label: 'a' }] },
  { ...batch, takes: [{ label: 'a' }, { label: 'a' }] },
  { ...batch, takes: [{ label: 'a' }, { label: 'b', preset: 'pour' }] },
  { ...batch, takes: [{ label: 'a' }, { label: 'b', set: { radius_mm: 0 } }] },
]) {
  const r = await post('variations', invalid)
  assert.equal(r.status, 400)
  assert.match(await r.text(), /Take B|2–6/)
}
const response = await post('variations', batch)
assert.equal(response.status, 200)
const dir = await mkdtemp(join(tmpdir(), 'soundlab-takes-'))
const browser = await chromium.launch()
try {
  const file = join(dir, 'batch.zip')
  await writeFile(file, Buffer.from(await response.arrayBuffer()))
  execFileSync('python3', ['-m', 'zipfile', '-e', file, dir])
  const page = await browser.newPage({ ...devices['iPhone 13'] })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  const expected = await readFile(join(dir, 'B.wav'))
  const single = join(dir, 'standalone.html')
  await writeFile(single, await readFile(join(dir, 'index.html')))
  await rm(join(dir, 'B.wav'))
  await rm(join(dir, 'B.json'))
  await page.goto(pathToFileURL(single).href)
  assert.equal(await page.locator('h2').first().innerText(), label)
  assert.equal(await page.evaluate(() => !!window.bad), false)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('#blind').click()
  assert(!(await page.locator('h2').first().isVisible()))
  await page.keyboard.press('b')
  await page.waitForFunction(() => document.querySelectorAll('audio')[1].currentTime > 0)
  await page.getByRole('button', { name: 'Pick B' }).click()
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#choice').click(),
  ])
  const recipe = JSON.parse(await readFile(await download.path()))
  assert.equal(recipe.radius_mm, 1.4)
  const audio = await post('render', { recipe })
  assert.deepEqual(Buffer.from(await audio.arrayBuffer()), expected)
  const quiet = await post('variations', {
    base: { preset: 'board', set: { striker: 'step' } },
    takes: [
      { label: 'walk', set: { speed: 0.8 } },
      { label: 'run', set: { speed: 1.6 } },
    ],
  })
  await writeFile(file, Buffer.from(await quiet.arrayBuffer()))
  execFileSync('python3', ['-m', 'zipfile', '-e', file, dir])
  await page.goto(pathToFileURL(join(dir, 'index.html')).href)
  const peaks = () =>
    page.evaluate(async () =>
      Promise.all(
        [...document.querySelectorAll('audio')].map(async (audio) => {
          const data = new DataView(await (await fetch(audio.src)).arrayBuffer())
          let max = 0
          for (let i = 44; i < data.byteLength; i += 3) {
            const sample = data.getInt16(i + 1, true) * 256 + data.getUint8(i)
            max = Math.max(max, Math.abs(sample))
          }
          return max
        }),
      ),
    )
  assert.equal(await page.locator('#monitor').inputValue(), 'matched')
  const target = Math.round(0.75 * 8388607)
  assert.deepEqual(await peaks(), [target, target])
  await page.keyboard.press('a')
  await page.waitForFunction(() => players.get('A').currentTime > 0)
  await page.selectOption('#monitor', 'shared')
  const shared = await peaks()
  assert.equal(shared[1], target)
  await page.selectOption('#monitor', 'original')
  const original = await peaks()
  assert(original[0] < original[1] && original[1] < target / 20)
  assert(Math.abs(shared[0] - (target * original[0]) / original[1]) < 1)
  const wav = await readFile(join(dir, 'A.wav'))
  const [downloaded] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('footer a').first().click(),
  ])
  assert.deepEqual(await readFile(await downloaded.path()), wav)
  await page.selectOption('#monitor', 'matched')
  assert.deepEqual(await peaks(), [target, target])
  assert.deepEqual(errors, [])
  console.log('Named variations, offline mobile audition, selection and exact replay passed')
} finally {
  await browser.close()
  await rm(dir, { recursive: true, force: true })
}
