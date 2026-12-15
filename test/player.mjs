// Exercise the browser module as shipped, with ordinary relative URLs.
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const base = process.env.STUDIO_URL || 'http://127.0.0.1:8371'
const plan = await readFile('clients/game/soundlab.json')
const response = await fetch(base + '/v1/game', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: plan,
})
assert.equal(response.status, 200)
const dir = await mkdtemp(join(tmpdir(), 'soundlab-web-'))
const browser = await chromium.launch()
try {
  const zip = join(dir, 'sounds.zip')
  await writeFile(zip, Buffer.from(await response.arrayBuffer()))
  execFileSync('python3', ['-m', 'zipfile', '-e', zip, dir])
  assert.deepEqual(
    await readFile(join(dir, 'soundlab-player.mjs')),
    await readFile('clients/game/soundlab-player.mjs'),
  )
  const page = await browser.newPage()
  page.setDefaultTimeout(6000)
  let fail = true
  await page.route('http://sound.test/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/')
      return route.fulfill({ contentType: 'text/html', body: '<button>Play</button>' })
    if (path === '/audio/events.json' && fail) {
      fail = false
      return route.fulfill({ status: 503 })
    }
    if (path === '/soundlab-player.mjs')
      return route.fulfill({
        path: join(dir, 'soundlab-player.mjs'),
        contentType: 'text/javascript',
      })
    if (!path.startsWith('/audio/')) return route.abort()
    return route.fulfill({ path: join(dir, path.slice(7)) })
  })
  await page.goto('http://sound.test/')
  await page.evaluate(async () => {
    const { createSoundlabPlayer } = await import('/soundlab-player.mjs')
    const ctx = new AudioContext(),
      output = ctx.createGain()
    const split = ctx.createChannelSplitter(2)
    output.connect(ctx.destination)
    output.connect(split)
    const meters = [0, 1].map((i) => {
      const meter = ctx.createAnalyser()
      split.connect(meter, i)
      return meter
    })
    window.levels = () =>
      meters.map((m) => {
        const pcm = new Float32Array(m.fftSize)
        m.getFloatTimeDomainData(pcm)
        return Math.max(...pcm.map(Math.abs))
      })
    window.ctx = ctx
    window.player = createSoundlabPlayer({ output, maxVoices: 2 })
    document.querySelector('button').onclick = async () => {
      await player.unlock()
      player.play('cart.move', { emitter: 'a', pan: -1 })
    }
  })
  await assert.rejects(
    page.evaluate(() => player.preload()),
    /503/,
  )
  await page.click('button')
  await page.waitForFunction(() => levels()[0] > 0.0001 && levels()[1] < 0.00001)
  await page.evaluate(() => player.play('cart.move', { emitter: 'a', pan: 1 }))
  await page.waitForFunction(() => levels()[1] > 0.0001 && levels()[0] < 0.00001)
  assert.equal(await page.evaluate(() => player.activeLoops), 1)
  const result = await page.evaluate(async () => {
    player.play('cart.move', { emitter: 'b' })
    const blocked = player.play('chime.catch')
    player.stop('cart.move', 'a')
    for (let i = 0; i < 5; i++) player.play('chime.catch', { speed: -1.7 })
    const counts = [player.activeVoices, player.activeLoops]
    player.setMuted(true)
    const muted = player.play('chime.catch')
    player.setMuted(false)
    const stopped = player.activeVoices
    await player.dispose()
    const state = ctx.state
    await ctx.close()
    return { blocked, muted, counts, stopped, state }
  })
  assert.deepEqual(result, {
    blocked: false,
    muted: false,
    counts: [2, 1],
    stopped: 0,
    state: 'running',
  })
  console.log(
    'Standalone player retry, stereo motion, emitter IDs, voice limit, mute and shared bus passed',
  )
} finally {
  await browser.close()
  await rm(dir, { recursive: true, force: true })
}
