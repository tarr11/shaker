import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import fs from 'node:fs/promises'
const root = process.env.STUDIO_URL || 'http://127.0.0.1:8371'
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const p = await browser.newPage()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(12000)
  if (process.env.LOCAL_UI)
    await p.route('**/*', (route) => {
      const url = new URL(route.request().url()).pathname
      const file = {
        '/': 'index.html',
        '/water': 'water.html',
        '/style.css': 'style.css',
        '/studio.js': 'studio.js',
        '/water.js': 'water.js',
        '/room.js': 'room.js',
      }[url]
      if (file && route.request().method() === 'GET')
        return route.fulfill({ path: 'physics/studio/' + file })
      return route.continue()
    })
  const save = async (id) => {
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#' + id)])
    return fs.readFile(await d.path())
  }
  await p.goto(root)
  await p.waitForSelector('#shelf button.active')
  await p.click('#editRoom')
  await p.waitForSelector('#applyRoom:enabled')
  assert.equal(await p.locator('#arrivals div').count(), 7)
  await p.fill('#listenerAxis0', '1')
  await p.waitForFunction(() => document.getElementById('roomStatus').textContent.includes('25 cm'))
  assert(await p.isDisabled('#applyRoom'))
  await p.fill('#listenerAxis0', '4')
  await p.fill('#sizeAxis0', '8')
  await p.fill('#listenerAxis1', '2.5')
  await p.locator('#absorb1').press('End')
  await p.waitForSelector('#applyRoom:enabled')
  assert.equal(await p.locator('#arrivals div').count(), 6)
  await p.screenshot({ path: '/tmp/sl-room.png' })
  const plan = await p.locator('#floorPlan').boundingBox()
  const scale = Math.min((plan.width - 52) / 8, (plan.height - 56) / 4)
  const x = plan.x + plan.width / 2,
    y = plan.y + plan.height / 2 - scale * 0.5
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + scale, y)
  await p.mouse.up()
  assert.equal(await p.inputValue('#listenerAxis0'), '5')
  await p.selectOption('#arrayType', 'stereo')
  await p.fill('#spacing', '40')
  await p.fill('#facing', '90')
  await p.waitForSelector('#applyRoom:enabled')
  const room = await save('writeRoom')
  assert.deepEqual(JSON.parse(room).stereo, { spacing_cm: 40, facing_deg: 90 })
  const ir = await save('writeResponse')
  assert.equal(JSON.parse(room).absorption[1], 1)
  assert.equal(ir.readUInt16LE(20), 3)
  assert.equal(ir.readUInt16LE(22), 2)
  assert.equal(ir.readUInt32LE(44), (ir.length - 56) / 8)
  await p.click('#applyRoom')
  assert.equal(await p.inputValue('#space'), 'Custom')
  assert.deepEqual(await save('ir'), ir)
  await p.click('#play')
  await p.waitForSelector('#wav:enabled')
  const prop = await save('wav')
  assert.equal(prop.readUInt16LE(22), 2)
  assert.equal(prop.readUInt16LE(32), 6)
  assert.equal(prop.readUInt32LE(28), 48000 * 6)
  assert.equal((prop.length - 44) % 6, 0)
  assert.equal(await p.textContent('#channelCount'), 'stereo')
  assert(prop.some((byte, i) => i >= 44 && (i - 44) % 6 < 3 && byte !== prop[i + 3]))
  await p.click('#editRoom')
  await p.fill('#sizeAxis0', '10')
  await p.click('#discardRoom')
  assert.deepEqual(JSON.parse(await save('save')).room, JSON.parse(room))
  await p.selectOption('#space', 'Dry')
  assert(await p.isHidden('#listener'))
  await p.goto(root + '/water')
  await p.waitForSelector('#wav:enabled')
  await p.setViewportSize({ width: 375, height: 768 })
  await p.click('#editRoom')
  await p.setInputFiles('#roomFile', {
    name: 'room.json',
    mimeType: 'application/json',
    buffer: room,
  })
  await p.waitForFunction(() => document.getElementById('sizeAxis0').value === '8')
  await p.waitForSelector('#applyRoom:enabled')
  assert(await p.locator('#spaceEditor').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await p.click('#applyRoom')
  await p.waitForSelector('#wav:enabled')
  assert.deepEqual(JSON.parse(await save('save')).room, JSON.parse(room))
  assert.equal((await save('wav')).readUInt16LE(22), 2)
  assert.deepEqual(errors, [])
  console.log('Room design, response and cross-editor transfer passed')
} finally {
  await browser.close()
}
