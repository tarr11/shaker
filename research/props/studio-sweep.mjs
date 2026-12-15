// Run against a local release studio. Report coverage instead of silently
// dropping invalid, clipped, or bandwidth-limited outputs.
import { strict as assert } from 'node:assert'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:8371'
const { recipes, materials } = await (await fetch(url + '/library')).json()
const full = process.argv.includes('--all')
for (const r of recipes) {
  for (const material of full ? materials : [r.material]) {
    const recipe = { ...r, material, detail: process.argv.includes('--detail') }
    const response = await fetch(url + '/hit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(recipe),
    })
    const label = { name: r.name, material }
    if (!response.ok) {
      console.log(JSON.stringify({ ...label, error: await response.text() }))
      process.exitCode = 1
      continue
    }
    const info = JSON.parse(response.headers.get('x-soundlab'))
    const wave = Buffer.from(await response.arrayBuffer())
    assert.equal(wave.readUInt16LE(34), 24)
    assert(wave.subarray(44).some((x) => x))
    console.log(JSON.stringify({ ...label, ...info }))
  }
}
