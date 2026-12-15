import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
const url = process.argv[2] || 'http://127.0.0.1:8932/'
for (const type of [chromium, webkit]) {
  const mobile = type === webkit
  const browser = await type.launch(
    mobile && process.env.WEBKIT_BIN ? { executablePath: process.env.WEBKIT_BIN } : {},
  )
  try {
    const page = await browser.newPage(
      mobile
        ? { viewport: { width: 375, height: 810 }, isMobile: true, hasTouch: true }
        : { viewport: { width: 1280, height: 900 } },
    )
    page.setDefaultTimeout(14000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
    })
    await page.addInitScript(() => {
      const start = AudioBufferSourceNode.prototype.start
      window.played = 0
      const play = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function () {
        this.addEventListener('playing', () => window.played++, { once: true })
        return play.call(this)
      }
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (
          this.buffer.duration > 0 &&
          this.buffer.getChannelData(0).some((x) => Math.abs(x) > 1e-8)
        )
          window.played++
        return start.apply(this, args)
      }
    })
    await page.goto(url)
    await page.click('.browse')
    const cards = page.locator('.catalog article')
    assert.equal(await cards.count(), 28)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const filters = page.locator('#experiments nav button')
    for (let i = 1; i < (await filters.count()); i++) {
      await filters.nth(i).click()
      assert.ok((await page.locator('.catalog article:visible').count()) > 0)
    }
    await filters.first().click()
    const sounds = page.locator('.catalog button')
    for (let i = 0; i < (await sounds.count()); i++) {
      const b = sounds.nth(i)
      if (mobile) await b.tap()
      else await b.click()
      try {
        await page.waitForFunction((n) => window.played > n, i)
      } catch (e) {
        throw Error(
          (await b.textContent()) +
            ' ' +
            errors +
            ' ' +
            (await page.textContent('.gallery-note span')),
        )
      }
    }
    console.log(type.name(), await sounds.count(), 'previews')
    const paths = await page
      .locator('.catalog a[href^="experiments/"]')
      .evaluateAll((links) => [...new Set(links.map((el) => el.href))])
    for (const path of paths) {
      await page.goto(path, { waitUntil: 'domcontentloaded' })
      const name = path.split('experiments/').pop()
      console.log(type.name(), name)
      if (name.startsWith('bench/')) {
        await page.waitForSelector('#bench-setup', { state: 'attached' })
        assert.equal(await page.inputValue('#bench-setup'), new URL(path).searchParams.get('setup'))
      } else {
        const back = page.locator('a[href$="#experiments"]').first()
        assert.equal(await back.evaluate((a) => a.href), new URL('./#experiments', url).href)
        const key = {
          'twenty/': '#play',
          'gravel/': '#both',
          'gravel/quick.html': '#pair',
          'gravel/play/': '#play',
          'gait.html': '#listen',
          'game.html': '#start',
        }[name]
        if (key) {
          await page.click(key)
          await page.waitForFunction(() => window.played > 0)
        } else if (name === 'props/') {
          await page.waitForFunction(() =>
            document.querySelector('#facts').textContent.includes('resonances'),
          )
          await page.locator('#presets button').first().click()
          await page.waitForFunction(() => window.played > 0)
        } else {
          const desk = name === 'listening.html'
          if (desk) await page.locator('article button').first().click()
          else
            await page
              .locator('audio')
              .first()
              .evaluate((a) => a.play())
          await page.waitForFunction(() =>
            [...document.querySelectorAll('audio')].some((a) => a.currentTime > 0),
          )
        }
      }
      assert.deepEqual(errors, [])
    }
  } finally {
    await browser.close()
  }
}
