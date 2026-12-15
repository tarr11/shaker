import { chromium, webkit, devices } from 'playwright'
const browser = process.env.GAIT_WEBKIT
  ? await webkit.launch({ executablePath: process.env.GAIT_WEBKIT })
  : await chromium.launch()
try {
  const p = await browser.newPage({ ...devices['iPhone 13'] })
  p.setDefaultTimeout(5000)
  p.on('pageerror', (e) => console.error(e))
  await p.addInitScript(() => {
    HTMLMediaElement.prototype.play = () => new Promise(() => {})
    window.peaks = [0, 0]
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      const analyser = this.context.createAnalyser()
      this.connect(analyser)
      const arr = new Float32Array(analyser.fftSize)
      const began = this.context.currentTime
      const measure = () => {
        const t = this.context.currentTime - began
        if (t > 3.4) return
        analyser.getFloatTimeDomainData(arr)
        const i = +(t >= 1.9)
        peaks[i] = Math.max(peaks[i], ...arr)
        requestAnimationFrame(measure)
      }
      requestAnimationFrame(measure)
      return start.apply(this, args)
    }
  })
  await p.goto(new URL('quick.html', process.env.GRAVEL_URL).href)
  await p.tap('#pair')
  await p.waitForFunction(() => window.peaks.every((x) => x > 0.1))
  console.log(await p.evaluate(() => window.peaks))
  await p.waitForFunction(() => document.querySelector('#state').textContent === 'Ready')
  for (const id of ['a', 'b']) {
    await p.tap('#' + id)
    await p.waitForFunction(
      (id) => document.querySelector('#state').textContent.startsWith(id.toUpperCase() + ' ·'),
      id,
    )
  }
} finally {
  await browser.close()
}
