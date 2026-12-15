import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import fs from 'node:fs/promises'
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:8371')
  const ready = () => page.waitForSelector('#shelf button.active')
  const download = async (selector) => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)])
    return fs.readFile(await file.path())
  }
  await ready()
  await page.selectOption('#material', 'oak')
  await page.click('#properties summary')
  await page.fill('#density_kg_m3', '623')
  await page.click('#myMaterials')
  await page.fill('#substanceName', 'Cabinet oak')
  await page.click('#keepMaterial button')
  await page.waitForSelector('.substance')
  const saved = JSON.parse(await download('.substance button:has-text("JSON")'))
  assert.equal(saved.label, 'Cabinet oak')
  assert.equal(saved.properties.density_kg_m3, 623)
  await page.reload()
  await ready()
  const mesh = (await download('#usd')).toString()
  const duplicate = mesh.slice(mesh.indexOf('def Mesh')).replace('Mesh "Bowl"', 'Mesh "Other"')
  const third = duplicate.replace('Mesh "Other"', 'Mesh "Metal"').replace('"ceramic"', '"steel"')
  await page.setInputFiles('#file', {
    name: 'cups.usda',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from([mesh, duplicate, third].join('\n')),
  })
  await page.waitForSelector('#scene:visible')
  await page.waitForFunction(() => document.querySelector('#label').textContent === 'IMPORTED')
  await page.click('#myMaterials')
  await page.click('button:has-text("Replace 2")')
  await page.click('button:has-text("Confirm 2")')
  await page.waitForSelector('#materials', { state: 'hidden' })
  assert.equal(await page.inputValue('#material'), 'oak')
  for (const [value, name, material] of [
    ['1', 'Other', 'oak'],
    ['2', 'Metal', 'steel'],
    ['0', 'Bowl', 'oak'],
  ]) {
    await page.selectOption('#scene', value)
    await page.waitForFunction((n) => document.querySelector('#name').textContent === n, name)
    const data = JSON.parse(await download('#save'))
    assert.equal(data.material, material)
    if (material === 'oak') assert.equal(data.properties.density_kg_m3, 623)
  }
  await page.click('#myMaterials')
  await page.click('button:has-text("Remove")')
  await page.click('button:has-text("Confirm")')
  await page.waitForSelector('.substance', { state: 'detached' })
  await page.click('#closeMaterials')
  assert.equal(JSON.parse(await download('#save')).properties.density_kg_m3, 623)
  assert.deepEqual(errors, [])
  console.log('Material library and selective scene replacement passed')
} finally {
  await browser.close()
}
