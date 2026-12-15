import { chromium, devices } from 'playwright'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ ...devices['iPhone 13'] })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.addInitScript(() => {
    window.hits = []
    window.signal = 0
    const decoded = new WeakMap()
    const decode = AudioContext.prototype.decodeAudioData
    AudioContext.prototype.decodeAudioData = async function (buffer) {
      const bytes = new Uint8Array(buffer)
      const file = Object.keys(sounds).find((name) => {
        const binary = atob(sounds[name])
        return binary.length === bytes.length && bytes.every((x, i) => x === binary.charCodeAt(i))
      })
      const result = await decode.call(this, buffer)
      decoded.set(result, file)
      return result
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const file = decoded.get(this.buffer)
      hits.push({ file, loop: this.loop })
      return start.apply(this, args)
    }
  })
  await page.goto(process.env.GAME_URL || pathToFileURL('test-artifacts/game.html').href)
  page.setDefaultTimeout(8000)
  if (process.env.GAME_SCREEN) await page.screenshot({ path: '/tmp/sl-game.png' })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.tap('#start')
  await page.waitForFunction(() => window.hits.length > 0)
  await page.evaluate(() => {
    const analyser = audio.createAnalyser()
    analyser.fftSize = 4096
    master.connect(analyser)
    const pcm = new Float32Array(analyser.fftSize)
    function check() {
      analyser.getFloatTimeDomainData(pcm)
      window.signal = Math.max(window.signal, ...pcm)
      requestAnimationFrame(check)
    }
    check()
  })
  await page.waitForFunction(() => hits.some((x) => x.file.includes('chime_catch')))
  await page.waitForFunction(() => signal > 0.001)
  await page.keyboard.down('ArrowRight')
  await page.waitForFunction(() => hits.some((x) => x.loop))
  await page.keyboard.up('ArrowRight')
  await page.waitForFunction(() => player.activeLoops === 0)
  await page.tap('#mute')
  assert(await page.evaluate(() => muted && master.gain.value === 0 && player.activeVoices === 0))
  const prior = await page.evaluate(() => hits.length)
  await page.evaluate(() => {
    target = 65
    for (let i = 0; i < 12; i++) step(0.02)
  })
  assert.equal(await page.evaluate(() => hits.length), prior)
  await page.tap('#mute')
  // Accelerate the real simulation, moving the cart out of the way for
  // three consecutive misses and catching the remaining bells.
  await page.evaluate(() => {
    for (let i = 0; i < 2200 && playing; i++) {
      target = turn < 4 ? 610 : lanes[turn] || cart
      step(1 / 100)
    }
  })
  const result = await page.evaluate(() => ({
    hits,
    playing,
    score,
    signal,
    loops: player.activeLoops,
  }))
  assert(!result.playing)
  assert.equal(result.loops, 0)
  const misses = result.hits.filter((x) => x.file.includes('chime_miss'))
  assert.equal(new Set(misses.map((x) => x.file)).size, 3)
  const catches = result.hits.filter((x) => x.file.includes('chime_catch'))
  assert.equal(catches.length, result.score)
  assert.equal(catches.length + misses.length, 10)
  assert.equal(new Set(catches.map((x) => x.file)).size, 3)
  assert.equal(result.hits.filter((x) => x.file.includes('round_finish')).length, 1)
  await page.tap('#start')
  await page.waitForFunction(() => playing && score === 0)
  assert.deepEqual(errors, [])
  console.log(
    'Game start, catches, alternating splashes, movement loop, mute and replay passed. Peak output',
    result.signal,
  )
} finally {
  await browser.close()
}
