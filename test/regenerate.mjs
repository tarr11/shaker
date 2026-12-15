// Exercise the offline-to-editor path, then regenerate every embedded clip.
import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const root = process.env.STUDIO_URL || 'http://127.0.0.1:8371'
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const desk = await browser.newPage()
  await desk.goto(pathToFileURL('test-artifacts/listening/index.html').href)
  const entries = await desk.locator('article').evaluateAll((cards) =>
    cards.map((card) => ({
      title: card.querySelector('strong').textContent,
      wav: card.querySelector('[download$=".wav"]').href.split(',')[1],
      recipe: card.querySelector('[download$=".json"]').href.split(',')[1],
      edit: card.querySelector('[target="_blank"]').href,
    })),
  )
  assert.equal(entries.length, 32)
  for (const { title, wav, recipe, edit } of entries) {
    const url = new URL(edit)
    assert.equal(url.hash, '#recipe=' + recipe)
    const water = url.pathname === '/water'
    const bytes = Buffer.from(recipe, 'base64')
    const object = JSON.parse(bytes)
    if (['Cup meets bar', 'Flow'].includes(title)) {
      const page = await browser.newPage()
      if (process.env.LOCAL_UI)
        await page.route('**/*', (route) => {
          if (route.request().method() !== 'GET') return route.continue()
          const path = new URL(route.request().url()).pathname
          const file = {
            '/': 'index.html',
            '/studio.js': 'studio.js',
            '/water': 'water.html',
            '/water.js': 'water.js',
            '/style.css': 'style.css',
          }[path]
          return file ? route.fulfill({ path: 'physics/studio/' + file }) : route.continue()
        })
      await page.goto(root + url.pathname + url.hash)
      if (water)
        await page.waitForFunction(
          () =>
            document.querySelector('#name').textContent === 'flow' &&
            !document.querySelector('#wav').disabled,
        )
      else
        await page.waitForFunction(
          () => document.querySelector('#label').textContent === 'LISTENING DESK',
        )
      const [file] = await Promise.all([page.waitForEvent('download'), page.click('#save')])
      const { readFile } = await import('node:fs/promises')
      assert.deepEqual(JSON.parse(await readFile(await file.path())), object)
      await page.close()
    }
    const res = await fetch(root + (water ? '/water' : '/hit'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bytes,
    })
    if (!res.ok) throw Error(await res.text())
    const actual = Buffer.from(await res.arrayBuffer())
    assert(actual.equals(Buffer.from(wav, 'base64')), title + ' differs from embedded WAV')
  }
  console.log(entries.length + ' embedded WAVs regenerated exactly')
} finally {
  await browser.close()
}
