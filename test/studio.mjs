import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import fs from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1330, height: 840 } })
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e)
    console.error(e)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text())
  })
  if (process.env.LOCAL_UI)
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url()).pathname
      if (['/', '/style.css', '/studio.js', '/collection.js'].includes(url))
        return route.fulfill({ path: 'physics/studio' + (url === '/' ? '/index.html' : url) })
      return route.continue()
    })
  await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:8371')
  await page.waitForSelector('#shelf button.active')
  const hit = async (action) => {
    const request = page.waitForResponse((r) => r.url().endsWith('/hit'))
    await action()
    const response = await request
    assert.equal(response.status(), 200)
    await page.waitForSelector('#wav:enabled')
    return JSON.parse(response.headers()['x-soundlab'])
  }
  const first = await hit(() => page.click('#play'))
  assert(first.first_hz > 0)
  await page.screenshot({ path: '/tmp/soundlab-studio.png' })
  await page.click('#inspect')
  await page.waitForSelector('#modePanel:visible')
  await page.selectOption('#mode', '1')
  await page.waitForFunction(
    () =>
      document.querySelector('#mode').value === '1' && !document.querySelector('#inspect').disabled,
  )
  await page.uncheck('#motion')
  await page.screenshot({ path: '/tmp/soundlab-modes.png', fullPage: true })
  await page.click('#inspect')
  await page.waitForSelector('#modePanel', { state: 'hidden' })
  const other = await hit(() => page.click('#view'))
  assert.notDeepEqual(first.node, other.node)
  assert.equal(first.solve_seconds, other.solve_seconds)
  await page.selectOption('#material', 'steel')
  assert(await page.isDisabled('#wav'))
  const changed = await hit(() => page.click('#play'))
  assert.notEqual(changed.mass_kg, first.mass_kg)
  async function download(id) {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click(id)])
    return fs.readFile(await file.path())
  }
  const recipe = await download('#save')
  assert.equal(JSON.parse(recipe).material, 'steel')
  const wave = await download('#wav')
  const aimed = await hit(() => page.click('#hearView'))
  assert(aimed.cached)
  assert(Math.abs(Math.hypot(...aimed.receiver) - 1) < 1e-8)
  assert.notDeepEqual(aimed.receiver, changed.receiver)
  assert.notDeepEqual(await download('#wav'), wave)
  assert.deepEqual(JSON.parse(await download('#save')).receiver, aimed.receiver)
  await page.click('#resetMic')
  await hit(() => page.click('#play'))
  assert.deepEqual(await download('#wav'), wave)
  assert.equal(wave.toString('ascii', 0, 4), 'RIFF')
  await page.check('#match')
  assert.match(await page.textContent('#decay'), /First mode decay/)
  await page.click('#halt')
  assert.deepEqual(await download('#wav'), wave)
  await page.uncheck('#match')
  assert.equal((await download('#pack')).toString('ascii', 0, 2), 'PK')
  await page.getByText('Pipe', { exact: true }).first().click()
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Pipe')
  await page.click('#compareRes')
  await page.waitForSelector('#resReport:visible')
  assert.equal(await page.locator('#resTable button').count(), 2)
  await page.locator('#resTable button').last().click()
  const report = JSON.parse(await download('#resReport'))
  assert.equal(report.recipe.name, 'Pipe')
  assert(report.detailed.mass_kg > 3)
  await page.click('#useDetail')
  assert.equal(await page.inputValue('#detail'), 'true')
  await page.selectOption('#detail', 'false')
  await page.selectOption('#shell', 'true')
  const thin = await hit(() => page.click('#play'))
  assert(thin.first_hz > 0)
  assert.equal(JSON.parse(await download('#save')).shell, true)
  assert.match((await download('#usd')).toString(), /soundlab:shell = true/)
  await page.setInputFiles('#file', {
    name: 'saved.json',
    mimeType: 'application/json',
    buffer: recipe,
  })
  await page.waitForFunction(() => document.querySelector('#label').textContent === 'IMPORTED')
  await hit(() => page.click('#play'))
  assert.deepEqual(await download('#wav'), wave)
  await page.selectOption('#striker', 'pair3')
  const paired = await hit(() => page.click('#play'))
  assert(paired.partner_mass_kg > 0)
  await page.selectOption('#striker', 'rattle')
  const bead = await hit(() => page.click('#play'))
  assert(bead.impact_times.length >= 2)
  await page.selectOption('#striker', 'roll')
  const rolled = await hit(() => page.click('#play'))
  assert(rolled.loop)
  assert.match(await page.textContent('#play'), /Stop/)
  await page.click('#play')
  assert.match(await page.textContent('#play'), /Roll/)
  await page.selectOption('#striker', 'drop')
  const dropped = await hit(() => page.click('#play'))
  assert(dropped.impact_times.length > 1)
  await page.selectOption('#space', 'Kitchen')
  const wet = await hit(() => page.click('#play'))
  assert.equal(wet.distance, 2)
  assert(wet.seconds > dropped.seconds)
  const ir = await download('#ir')
  assert.equal(ir.readUInt16LE(20), 3)
  assert.equal(ir.length - 8, ir.readUInt32LE(4))
  const usd = await download('#usd')
  assert(usd.toString().startsWith('#usda'))
  await page.getByRole('button', { name: 'Board', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Board')
  await page.setInputFiles('#file', {
    name: 'Bowl.usda',
    mimeType: 'application/octet-stream',
    buffer: usd,
  })
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Bowl')
  assert.equal(await page.inputValue('#material'), 'steel')
  await page.click('#properties summary')
  await page.setInputFiles('#recording', { name: 'test.wav', mimeType: 'audio/wav', buffer: wave })
  await page.waitForSelector('#peaks:visible')
  await page.selectOption('#peaks', '0')
  assert(Number(await page.inputValue('#first_hz')) > 0)
  await page.click('#comparePeaks')
  await page.waitForSelector('#comparison[open]')
  const { report: resonanceReport } = JSON.parse(await download('#savePeaks'))
  assert.equal(resonanceReport.rows[0].kind, 'reference')
  assert.equal(resonanceReport.scored, resonanceReport.rows.length - 1)
  const matches = resonanceReport.rows.filter((r) => r.kind === 'match')
  assert.equal(matches.length, resonanceReport.matched)
  assert.equal(new Set(matches.map((r) => r.model.number)).size, matches.length)
  for (const r of matches) assert(Math.abs(r.model.error_percent) <= 2.001)
  await page.click('#closePeaks')
  await page.fill('#first_hz', '1200')
  await page.fill('#t60', '0.3')
  await page.click('#fit')
  await page.waitForFunction(() =>
    document.querySelector('#status').textContent.includes('Fit applied'),
  )
  const fitted = await hit(() => page.click('#play'))
  assert(Math.abs(fitted.first_hz - 1200) < 1)
  assert(Math.abs(fitted.first_t60 - 0.3) < 0.001)
  const material = await download('#saveMaterial')
  await page.click('#resetMaterial')
  await page.setInputFiles('#file', {
    name: 'material.json',
    mimeType: 'application/json',
    buffer: material,
  })
  await page.waitForFunction(
    () => document.querySelector('#properties summary').textContent === 'Custom material',
  )
  await page.click('#properties summary')
  await page.selectOption('#striker', 'scrape')
  const loop = await hit(() => page.click('#play'))
  assert(loop.loop)
  assert.equal(loop.seconds, 2)
  await page.selectOption('#space', 'Kitchen')
  const wetLoop = await hit(() => page.click('#play'))
  assert.equal(wetLoop.seconds, 2)
  await page.fill('#words', 'drop a brass bell in a glass hall')
  await page.press('#words', 'Enter')
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Bell')
  assert.equal(await page.inputValue('#space'), 'Glass hall')
  assert.equal(await page.inputValue('#striker'), 'drop')
  assert.equal(await page.inputValue('#material'), 'brass')
  await hit(() => page.click('#play'))
  assert.equal((await download('#unreal')).toString('ascii', 0, 2), 'PK')
  const second = usd
    .toString()
    .slice(usd.toString().indexOf('def Mesh'))
    .replace('Mesh "Bowl"', 'Mesh "Second"')
  await page.setInputFiles('#file', {
    name: 'pair.usda',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(usd.toString() + '\n' + second + '\ndef Mesh "Bad" {}\n'),
  })
  await page.waitForSelector('#skipped:visible')
  assert((await page.textContent('#skipped')).includes('/Bad'))
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Bowl')
  await page.selectOption('#material', 'pine')
  await page.selectOption('#scene', '1')
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Second')
  await page.selectOption('#scene', '0')
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Bowl')
  assert.equal(await page.inputValue('#material'), 'pine')
  await page.selectOption('#scene', '1')
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Second')
  await page.selectOption('#material', 'glass')
  const savedScene = await download('#saveScene')
  assert.equal(JSON.parse(savedScene).selected, 1)
  await page.reload()
  await page.waitForSelector('#shelf button.active')
  await page.setInputFiles('#file', {
    name: 'saved.json',
    mimeType: 'application/json',
    buffer: savedScene,
  })
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Second')
  assert.equal(await page.inputValue('#material'), 'glass')
  assert((await page.textContent('#skipped')).includes('/Bad'))
  await page.selectOption('#scene', '0')
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Bowl')
  assert.equal(await page.inputValue('#material'), 'pine')
  const group = await download('#wavScene')
  execFileSync(
    'python3',
    [
      '-c',
      `
import io, json, sys, zipfile
z = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
report = json.loads(z.read('scene.json'))
assert len(report) == 3 and any('error' in r for r in report)
assert 'import_bank.py' not in z.namelist()
for folder, material in zip([r['folder'] for r in report if 'folder' in r], ['pine', 'glass'], strict=True):
    assert json.loads(z.read(folder+'/recipe.json'))['material'] == material
    assert json.loads(z.read(folder+'/manifest.json'))['bits'] == 24
`,
    ],
    { input: group },
  )
  assert.equal((await download('#bakeScene')).toString('ascii', 0, 2), 'PK')
  await page.fill('#words', 'sealed cardboard box 3 mm wall')
  await page.press('#words', 'Enter')
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Case')
  const sealed = await hit(() => page.click('#play'))
  assert(Math.abs(sealed.cavity_litres - 10.08) < 0.001)
  const boxWave = await download('#wav')
  await page.selectOption('#sealed', 'false')
  const vented = await hit(() => page.click('#play'))
  assert.equal(vented.mass_kg, sealed.mass_kg)
  assert.notDeepEqual(boxWave, await download('#wav'))
  await page.fill('#words', 'cardboard box')
  await page.press('#words', 'Enter')
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Carton')
  assert.equal(await page.inputValue('#crease_n'), '4')
  const flexible = await hit(() => page.click('#play'))
  await page.fill('#crease_n', '0')
  const welded = await hit(() => page.click('#play'))
  assert.equal(welded.mass_kg, flexible.mass_kg)
  assert.notEqual(welded.first_hz, flexible.first_hz)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: '/tmp/soundlab-mobile.png', fullPage: true })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
  console.log('Studio browser checks passed')
} finally {
  await browser.close()
}
