import assert from 'node:assert/strict'
import { chromium, webkit, devices } from 'playwright'
import { pathToFileURL } from 'node:url'
const browser = process.env.GAIT_WEBKIT
  ? await webkit.launch({ executablePath: process.env.GAIT_WEBKIT })
  : await chromium.launch()
try {
  const p = await browser.newPage({ ...devices['iPhone 13'] })
  p.setDefaultTimeout(9000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(process.env.GAIT_URL || pathToFileURL('test-artifacts/gait.html').href)
  if (process.env.GAIT_URL) {
    const base = new URL(process.env.GAIT_URL).origin
    const compact = await p.evaluate(() => !!pair.before.mp3)
    for (const path of ['/gait/', '/gait?from=game', '/gait/?from=game']) {
      const page = await fetch(base + path)
      assert.equal(page.status, 200)
      assert((await page.text()).length < (compact ? 120000 : 1000000))
    }
    const direct = base + '/gait.wav'
    const full = await fetch(direct)
    const data = Buffer.from(await full.arrayBuffer())
    assert.equal(data.toString('ascii', 0, 4), 'RIFF')
    assert.equal(data.readUInt32LE(4) + 8, data.length)
    const head = await fetch(direct, { method: 'HEAD' })
    assert.equal(Number(head.headers.get('content-length')), data.length)
    for (const [range, a, b] of [
      ['0-1', 0, 2],
      ['44-', 44, data.length],
      ['-12', data.length - 12, data.length],
    ]) {
      const r = await fetch(direct, { headers: { Range: 'bytes=' + range } })
      assert.equal(r.status, 206)
      assert.equal(r.headers.get('content-range'), 'bytes ' + a + '-' + (b - 1) + '/' + data.length)
      assert.deepEqual(Buffer.from(await r.arrayBuffer()), data.subarray(a, b))
    }
    assert.equal(
      (await fetch(direct, { headers: { Range: 'bytes=' + data.length + '-' } })).status,
      416,
    )
    assert.equal(
      await p.locator('#direct').getAttribute('href'),
      '/gait-audio/walk.oak.trainer.both.boost.wav',
    )
  }
  if (process.env.GAIT_SHOT) await p.screenshot({ path: '/tmp/sl59-gait.png', fullPage: true })
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const isDry = () =>
    p.evaluate(async () => {
      const read = async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer())
      const a = await read(urls.after)
      const b = await read(urls.afterSave)
      return a.every((x, i) => x === b[i])
    })
  assert(!(await isDry()))
  await p.tap('#speaker')
  assert(await isDry())
  await p.tap('#speaker')
  // No streaming endpoint or media player is required for the default pair.
  const requests = []
  p.on('request', (req) => requests.push(req.url()))
  await p.evaluate(() => {
    HTMLMediaElement.prototype.play = () => new Promise(() => {})
    window.levels = [0, 0]
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const analyser = this.context.createAnalyser()
      analyser.fftSize = 4096
      this.connect(analyser)
      const pcm = new Float32Array(analyser.fftSize)
      const measure = () => {
        if (source !== this) return
        analyser.getFloatTimeDomainData(pcm)
        const i = elapsed() >= offset ? 1 : 0
        levels[i] = Math.max(levels[i], ...pcm)
        requestAnimationFrame(measure)
      }
      requestAnimationFrame(measure)
      return start.apply(this, args)
    }
  })
  await p.tap('#listen')
  await p.waitForFunction(() => playing === 'after' && elapsed() > 0)
  await p.tap('#listen')
  await p.waitForFunction(() => !playing)
  await p.tap('#both')
  await p.waitForFunction(() => elapsed() > 0 && $('before').classList.contains('active'))
  await p.waitForFunction(() => elapsed() > offset && $('after').classList.contains('active'))
  await p.waitForFunction(() => !source && !playing)
  assert.deepEqual(
    requests.filter((u) => u.includes('/gait-audio/')),
    [],
  )
  const peaks = await p.evaluate(() => levels)
  console.log('Measured output', peaks)
  assert(peaks.every((x) => x > 0.01))
  if (process.env.GAIT_URL) {
    await p.tap('button[value="boot"]')
    if (await p.locator('#quick').count())
      assert.equal(await p.locator('#quick').getAttribute('href'), '/gait-audio/walk.oak.boot.mp3')
    await p.route('**/gait-audio/walk.oak.boot.*', () => {})
    await p.tap('#after button')
    await p.waitForFunction(() => !playing && $('status').textContent.includes('too long'))
    await p.unroute('**/gait-audio/walk.oak.boot.*')
    await p.tap('#after button')
    await p.waitForFunction(() => elapsed() > 0)
    await p.tap('#after button')
  }
  for (const pace of ['walk', 'run'])
    for (const floor of ['oak', 'concrete', 'gravel'])
      for (const shoe of ['trainer', 'boot']) {
        for (const opt of [pace, floor, shoe]) await p.tap('button[value="' + opt + '"]')
        const values = await p.evaluate(() => [
          pair.before.starts,
          pair.after.starts,
          pair.after.stance,
          pair.after.stones,
        ])
        assert.deepEqual(values[0], values[1])
        assert.equal(values[0].length, 6)
        assert.equal(values[2], pace === 'walk' ? 622 : 244)
        assert.equal(values[3] > 0, floor === 'gravel')
        await p.tap('#after button')
        await p.waitForFunction(() => playing === 'after' && elapsed() > 0)
        await p.tap('#after button')
        assert(await p.evaluate(() => !source && !playing))
      }
  await p.tap('#before button')
  await p.waitForFunction(() => playing === 'before' && elapsed() > 0)
  await p.tap('#after button')
  await p.waitForFunction(() => playing === 'after' && elapsed() > 0)
  const [file] = await Promise.all([p.waitForEvent('download'), p.tap('#after a')])
  assert.equal(file.suggestedFilename(), 'run.gravel.boot.wav')
  assert.deepEqual(errors, [])
  console.log(
    'Sequential comparison, six matched landings, 12 gait selections, switch, stop and download passed',
  )
} finally {
  await browser.close()
}
