import { chromium } from 'playwright'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const temp = await mkdtemp(join(tmpdir(), 'sl-tap-'))
const input = join(temp, 'tap.wav')
execFileSync('python3', [
  '-c',
  `
import wave, math, struct, sys
with wave.open(sys.argv[1],'wb') as f:
    f.setparams((1,2,48000,0,'NONE','not compressed'))
    for i in range(6*48000):
        t=i/48000-1
        sample=0 if t<0 else 14500*math.sin(2*math.pi*743*t)*math.exp(-9*t)
        f.writeframesraw(struct.pack('<h',int(sample)))
`,
  input,
])
const browser = await chromium.launch({
  args: [
    '--enable-unsafe-swiftshader',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + input,
  ],
})
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(10000)
  const errors = [],
    sent = []
  page.on('pageerror', (e) => errors.push(e))
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/measure')) sent.push(r.postDataBuffer())
  })
  await page.addInitScript(() => {
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    const fetch = window.fetch
    window.fetch = async (url, options) => {
      if (url === '/measure') {
        const wav = new DataView(await options.body.arrayBuffer())
        window.duration = (wav.byteLength - 44) / (2 * wav.getUint32(24, true))
      }
      return fetch(url, options)
    }
    window.mics = []
    navigator.mediaDevices.getUserMedia = async (opts) => {
      const stream = await get(opts)
      window.mics.push(...stream.getAudioTracks())
      return stream
    }
  })
  await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:8371')
  await page.waitForSelector('#shelf button.active')
  await page.click('#properties summary')
  await page.click('#recordTap')
  assert.equal(await page.evaluate(() => mics.length), 0)
  await page.click('#startTap')
  await page.waitForSelector('#useTap:visible')
  assert.deepEqual(await page.evaluate(() => mics.map((t) => t.readyState)), ['ended'])
  await page.click('#listenTap')
  await page.waitForFunction(() => document.querySelector('#listenTap').textContent === 'Stop')
  assert.equal(sent.length, 0)
  await page.click('#useTap')
  await page.waitForSelector('#peaks:visible')
  assert.equal(sent.length, 1)
  assert.equal(await page.evaluate(() => window.duration), 4)
  assert.match(await page.textContent('#peaks'), /74[23]\.\d Hz/)
  await page.click('#recordTap')
  await page.click('#startTap')
  await page.waitForFunction(() => mics.length === 2)
  await page.click('#cancelTap')
  await page.waitForFunction(() => mics.every((t) => t.readyState === 'ended'))
  assert.equal(sent.length, 1)
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Denied', 'NotAllowedError')
    }
  })
  await page.click('#recordTap')
  await page.click('#startTap')
  await page.waitForFunction(() =>
    document.getElementById('tapMessage').textContent.includes('denied'),
  )
  assert.equal(sent.length, 1)
  assert.deepEqual(errors, [])
  console.log(
    'Simulated microphone recovered 743 Hz. Preview, cancel, release and permission denial passed',
  )
} finally {
  await browser.close()
  await rm(temp, { recursive: true, force: true })
}
