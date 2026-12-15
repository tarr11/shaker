// Exercise Studio with GLB files produced by an independent writer.
import { BoxGeometry, Mesh, MeshStandardMaterial, Scene } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer()
    this.onloadend()
  }
}
const scene = new Scene()
const mat = new MeshStandardMaterial()
mat.name = 'BrushedAluminum'
const bar = new Mesh(new BoxGeometry(0.35, 0.05, 0.04), mat)
bar.name = 'Bar'
const copy = bar.clone()
copy.position.x = 4
copy.name = 'Copy'
scene.add(bar, copy)
const buffer = Buffer.from(await new GLTFExporter().parseAsync(scene, { binary: true }))
const temp = await mkdtemp(join(tmpdir(), 'sl-glb-'))
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  await page.goto(process.env.STUDIO_URL || 'http://127.0.0.1:8371')
  await page.waitForSelector('#shelf button.active')
  await page.setInputFiles('#file', { name: 'bars.glb', mimeType: 'model/gltf-binary', buffer })
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Bar')
  assert.equal(await page.inputValue('#material'), 'aluminium')
  assert(Math.abs(Number(await page.inputValue('#size_mm')) - 350) < 0.01)
  await page.click('#play')
  await page.waitForSelector('#wav:enabled')
  const pitch = await page.textContent('#pitch')
  await page.selectOption('#scene', '1')
  await page.waitForFunction(() => document.querySelector('#name').textContent === 'Copy')
  await page.click('#play')
  await page.waitForSelector('#wav:enabled')
  assert.equal(await page.textContent('#pitch'), pitch)
  assert.match(await page.textContent('#status'), /Cached solve/)
  assert.deepEqual(errors, [])
  const path = join(temp, 'test.glb')
  await writeFile(path, buffer)
  await page.selectOption('#material', 'steel')
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#saveScene')])
  const saved = join(temp, 'edited.json')
  await file.saveAs(saved)
  const edited = join(temp, 'edited')
  execFileSync(process.env.STUDIO_BIN || 'target/release/studio', ['batch', saved, edited])
  assert.deepEqual(
    JSON.parse(await readFile(join(edited, 'index.json'))).map((r) => r.material),
    ['aluminium', 'steel'],
  )
  const dir = join(temp, 'bake')
  execFileSync(process.env.STUDIO_BIN || 'target/release/studio', ['batch', path, dir])
  const index = JSON.parse(await readFile(join(dir, 'index.json')))
  assert.deepEqual(
    index.map((r) => r.name),
    ['Bar', 'Copy'],
  )
  console.log('Three.js GLB through browser and batch passed')
} finally {
  await browser.close()
  await rm(temp, { recursive: true, force: true })
}
