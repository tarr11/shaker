import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import fs from 'node:fs/promises'
const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const p = await b.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e))
  if (process.env.LOCAL_UI)
    await p.route('**/*', async (route) => {
      const file = new URL(route.request().url()).pathname
      if (['/', '/style.css', '/studio.js', '/collection.js'].includes(file))
        return route.fulfill({ path: 'physics/studio' + (file === '/' ? '/index.html' : file) })
      return route.continue()
    })
  p.setDefaultTimeout(10000)
  await p.goto(process.env.STUDIO_URL || 'http://127.0.0.1:8371')
  await p.waitForSelector('#shelf button.active')
  for (const [i, name] of ['Cup', 'Bar'].entries()) {
    await p.getByRole('button', { name, exact: true }).click()
    await p.waitForFunction((n) => document.querySelector('#name').textContent === n, name)
    await p.click('#myProps')
    await p.click('#keep button')
    await p.waitForFunction((n) => document.querySelectorAll('.saved').length === n, i + 1)
    await p.click('#closeCollection')
  }
  await p.reload()
  await p.waitForSelector('#shelf button.active')
  await p.click('#myProps')
  await p.waitForSelector('.saved')
  assert.equal(await p.locator('.saved').count(), 2)
  for (const el of await p.locator('.saved input').all()) await el.check()
  await p.click('#blind')
  await p.waitForSelector('#compare:visible')
  await p.click('#voteA')
  assert.equal(await p.textContent('#reveal'), '')
  await p.click('#hearA')
  await p.click('#hearB')
  await p.click('#voteB')
  await p.waitForFunction(() => document.querySelector('#reveal').textContent.includes('Cup'))
  const [file] = await Promise.all([p.waitForEvent('download'), p.click('#verdicts')])
  const votes = JSON.parse(await fs.readFile(await file.path()))
  assert.equal(votes.records.length, 1)
  assert.equal(votes.records[0].choice, 'B')
  await p.locator('.saved').first().getByText('Pair').click()
  await p.waitForFunction(() => document.querySelector('#striker').value === 'pair')
  await p.click('#play')
  await p.waitForSelector('#wav:enabled')
  assert.match(await p.textContent('#status'), /With Bar/)
  assert.deepEqual(errors, [])
  console.log('Collection and blind comparison passed')
} finally {
  await b.close()
}
