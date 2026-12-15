import { chromium, webkit } from 'playwright'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const address = process.argv[2] || 'http://127.0.0.1:8932/'
for (const type of [chromium, webkit]) {
  const mobile = type === webkit
  const browser = await type.launch()
  try {
    const page = await browser.newPage(
      mobile ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {},
    )
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('requestfailed', (r) => console.log('failed', r.url(), r.failure()))
    await page.addInitScript(() => {
      window.strikes = []
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (...args) {
        window.audioContext = this.context
        window.startedAt = this.context.currentTime
        const data = this.buffer.getChannelData(0)
        window.strikes.push({
          peak: data.reduce((m, x) => Math.max(m, Math.abs(x)), 0),
          state: this.context.state,
        })
        return start.apply(this, args)
      }
    })
    page.setDefaultTimeout(12000)
    await page.goto(address)
    const ready = () => page.waitForSelector('#wav:enabled')
    const play = async (selector) => {
      const n = await page.evaluate(() => window.strikes.length)
      if (mobile) await page.tap(selector)
      else await page.click(selector)
      await page.waitForFunction((count) => window.strikes.length > count, n)
      await page.waitForFunction(
        () =>
          window.audioContext.state === 'running' &&
          window.audioContext.currentTime > window.startedAt + 0.03,
      )
      const peak = await page.evaluate(() => window.strikes.at(-1).peak)
      assert.ok(peak > 0.001 && peak < 1)
    }
    await ready()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await play('#strike')
    await play('#model')
    await page.click('[data-object="bell"]')
    await page.selectOption('#room', 'hall')
    await page.selectOption('#striker', 'steel')
    await page.fill('#distance', '2')
    await page.fill('#size', '1.25')
    await play('#strike')
    await ready()
    const download = async (id) => {
      const wait = page.waitForEvent('download')
      await page.click(id)
      return readFileSync(await (await wait).path())
    }
    const wav = await download('#wav'),
      json = await download('#save')
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF')
    assert.equal(wav.readUInt32LE(24), 48000)
    assert.equal(JSON.parse(json).object, 'bell')
    await page.click('[data-object="bottle"]')
    await page.click('[data-material="diamond"]')
    await play('#strike')
    await page.setInputFiles('#file', {
      name: 'example.json',
      mimeType: 'application/json',
      buffer: json,
    })
    await page.waitForFunction(() => document.querySelector('h1').textContent === 'Brass bell')
    await ready()
    assert.ok(wav.equals(await download('#wav')))
    assert.deepEqual(errors, [])
    console.log(
      type.name(),
      address,
      'playback, WAV, scene round trip OK',
      await page.evaluate(() => window.strikes),
    )
  } finally {
    await browser.close()
  }
}
