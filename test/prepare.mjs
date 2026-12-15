import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const root = process.env.STUDIO_URL || 'http://127.0.0.1:8371'
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error))
  await page.goto(root)
  await page.waitForSelector('#shelf button.active')
  const source = 'v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3\nf 1 4 3\nf 3 2 1\n'
  await page.setInputFiles('#file', {
    name: 'Sheet.obj',
    mimeType: 'text/plain',
    buffer: Buffer.from(source),
  })
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Sheet')
  await page.click('#checkMesh')
  await page.waitForSelector('#meshReport:visible')
  assert.match(await page.textContent('#meshCounts'), /1 winding conflicts/)
  await page.click('#cleanMesh')
  await page.waitForSelector('#restoreMesh:visible')
  assert.match(await page.textContent('#meshCounts'), /0 winding conflicts/)
  assert.match(await page.textContent('#meshCounts'), /4 open edges/)
  await page.selectOption('#material', 'steel')
  await page.click('#restoreMesh')
  await page.waitForSelector('#cleanMesh:visible')
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#save')])
  const recipe = JSON.parse(await readFile(await file.path()))
  assert.equal(recipe.obj, source)
  assert.equal(recipe.material, 'steel')
  await page.click('#dismissCheck')
  await page.click('#examples summary')
  const [desk] = await Promise.all([
    page.context().waitForEvent('page'),
    page.click('a[href="/listen"]'),
  ])
  await desk.waitForSelector('article')
  assert.equal(await desk.locator('article').count(), 32)
  assert.equal(
    await desk
      .locator('article [target="_blank"]')
      .first()
      .evaluate((a) => a.origin),
    new URL(root).origin,
  )
  assert.deepEqual(errors, [])
  console.log('Mesh cleanup, undo and private listening links passed')
} finally {
  await browser.close()
}
