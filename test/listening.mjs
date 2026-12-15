import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
const browser = await chromium.launch()
try {
  const p = await browser.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  p.setDefaultTimeout(5000)
  await p.goto(pathToFileURL('test-artifacts/listening/index.html').href)
  const cards = p.locator('article')
  assert.equal(await cards.count(), 32)
  for (const card of await cards.all()) {
    await card.locator('button').click()
    await p.waitForFunction(() => {
      const a = document.querySelector('audio')
      return !a.paused && a.currentTime > 0
    })
    assert.equal(await p.locator('article.active').count(), 1)
  }
  await cards.nth(22).locator('button').click()
  await p.uncheck('input')
  for (const ext of ['wav', 'json']) {
    const [file] = await Promise.all([
      p.waitForEvent('download'),
      cards
        .first()
        .locator('a[download$=".' + ext + '"]')
        .click(),
    ])
    assert.deepEqual(
      await fs.readFile(await file.path()),
      await fs.readFile('test-artifacts/listening/01.' + ext),
    )
  }
  await p.getByRole('button', { name: 'Believable' }).click()
  await p.getByRole('button', { name: 'Wrong decay' }).click()
  assert.equal(await p.textContent('#verdicts'), 'Export verdicts (1)')
  await p.reload()
  const [result] = await Promise.all([p.waitForEvent('download'), p.click('#verdicts')])
  const { records } = JSON.parse(await fs.readFile(await result.path()))
  assert.equal(records.length, 1)
  assert.equal(records[0].choice, 'Wrong decay')
  assert.equal(records[0].matched, false)
  assert.equal(records[0].recipe.kind, 'flow')
  const { createHash } = await import('node:crypto')
  assert.equal(
    records[0].sha256,
    createHash('sha256')
      .update(await fs.readFile('test-artifacts/listening/23.wav'))
      .digest('hex'),
  )
  await cards.nth(22).locator('button').click()
  await p.click('#undo')
  assert(await p.isDisabled('#verdicts'))
  await p.screenshot({ fullPage: true, path: '/tmp/sl-listen.png' })
  await p.setViewportSize({ width: 375, height: 780 })
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
  console.log('Standalone listening desk passed')
} finally {
  await browser.close()
}
