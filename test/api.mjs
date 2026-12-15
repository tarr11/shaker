// Exercise the same contract an agent without an MCP client can call.
import assert from 'node:assert/strict'
const base = process.env.STUDIO_URL || 'http://127.0.0.1:8371'
const spec = await (await fetch(base + '/openapi.json')).json()
assert.equal(spec.openapi, '3.1.0')
assert((await (await fetch(base + '/agents')).text()).includes('soundlab_design'))
async function call(op, value, status = 200) {
  const path = '/v1/' + op
  assert(spec.paths[path])
  const response = await fetch(
    base + path,
    value
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
          body: JSON.stringify(value),
        }
      : {},
  )
  assert.equal(response.status, status, response.status === status ? '' : await response.text())
  return response
}
const { examples } = await (await call('examples')).json()
assert.equal(examples.length, 32)
assert.equal(new Set(examples.map((item) => item.id)).size, 32)
await call('recipe', { example: '99' }, 400)
await call('recipe', { example: '01', preset: 'bar' }, 400)
const catalog = await (await call('catalog')).json()
assert.equal(catalog.objects.length, 14)
assert(!JSON.stringify(catalog).includes('"obj"'))
for (const item of [...catalog.objects, ...catalog.water]) {
  const r = await (await call('recipe', { preset: item.preset || item.kind })).json()
  assert.equal(r.name || r.kind, item.preset || item.kind)
}
for (const bad of [
  {},
  { preset: 'bar', recipe: {} },
  { preset: 'bell', set: { size: 30 } },
  { preset: 'bar', set: { obj: 'abc' } },
  { preset: 'pour', set: { seconds: 90 } },
  { preset: 'flow', description: 'bowl' },
  { preset: 'bar', dimensions_mm: [100, 30, 40], set: { size_mm: 200 } },
]) {
  await call('recipe', bad, 400)
}
const recipe = await (
  await call('recipe', { description: '30 cm steel bowl, 6 mm wall, mallet' })
).json()
assert.equal(recipe.size_mm, 300)
assert.equal(recipe.wall_mm, 6)
const edited = await (
  await call('recipe', { recipe, room: 'Kitchen', set: { material: 'brass' } })
).json()
assert.equal(edited.material, 'brass')
assert(edited.room)
assert.equal(edited.obj, recipe.obj)
const sample = { preset: 'bar', set: { material: 'brass', striker: 'rod' } }
const hit = await call('render', sample)
const meta = JSON.parse(hit.headers.get('x-soundlab'))
assert(meta.first_hz > 0)
const summary = await (await call('inspect', sample)).json()
assert.equal(summary.modes[0].hz, meta.first_hz)
assert.equal(summary.mass_kg, meta.mass_kg)
assert(!('positions' in summary))
assert(spec.paths['/v1/variations'])

const legacy = await fetch(base + '/hit', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: await (await call('recipe', sample)).text(),
})
assert.deepEqual(Buffer.from(await hit.arrayBuffer()), Buffer.from(await legacy.arrayBuffer()))
for (const [op, body, magic] of [
  ['render', { preset: 'drip' }, 'RIFF'],
  ['ir', { recipe: edited }, 'RIFF'],
  ['usd', sample, '#usda'],
  ['bank', { preset: 'drip' }, 'PK'],
  ['unreal', { preset: 'drip' }, 'PK'],
]) {
  const bytes = Buffer.from(await (await call(op, body)).arrayBuffer())
  assert.equal(bytes.toString('ascii', 0, magic.length), magic)
}
console.log('HTTP API discovery, recipe editing, compatibility, validation and exports passed')

const problem = await (await call('recipe', { preset: 'waterfall' }, 400)).json()
assert.equal(problem.error.code, 'invalid_request')
assert.equal(problem.error.retryable, false)
const binary = async (op, data) => {
  const r = await fetch(base + '/v1/' + op, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: data,
  })
  assert.equal(r.status, 200, r.ok ? '' : await r.text())
  return r.json()
}
const calibration = await (
  await call('fit', { mode: 'material', design: sample, first_hz: 1100 })
).json()
assert.deepEqual(calibration.fit, calibration.recipe.properties)
const tuned = await (await call('inspect', { recipe: calibration.recipe })).json()
assert(Math.abs(tuned.modes[0].hz - 1100) < 1)
await call('fit', { mode: 'wall', design: sample, first_hz: 200, mass_kg: 0.1 }, 400)
const { peaks } = await binary('measure', await (await call('render', sample)).arrayBuffer())
const comparison = await (await call('compare-peaks', { design: sample, peaks, anchor: 0 })).json()
assert.equal(comparison.scored, peaks.length - 1)
const { entries } = await binary('import/usd', await (await call('usd', sample)).arrayBuffer())
assert.equal(entries[0].recipe.material, 'brass')
const fromObj = await (
  await call('import/obj', { name: 'steel bar', obj: entries[0].recipe.obj })
).json()
assert.equal(fromObj.entries.length, 1)
assert.equal(fromObj.entries[0].recipe.material, 'steel')
console.log(
  'Versioned import, measurement, held-out comparison, calibration and JSON errors passed',
)
const resized = await (await call('resize', { design: sample, first_hz: 880 })).json()
assert.equal(resized.recipe.material, 'brass')
assert(resized.within_one_percent)
assert(Math.abs(resized.after.first_hz - 880) < 1)
assert(resized.recipe.size_mm > resized.before.size_mm)
const verify = await (await call('inspect', { recipe: resized.recipe })).json()
assert.equal(verify.modes[0].hz, resized.after.first_hz)
for (const goal of [{}, { first_hz: 880, mass_kg: 1 }, { first_hz: 20 }, { mass_kg: -1 }])
  await call('resize', { design: sample, ...goal }, 400)
const box = {
  preset: 'carton',
  set: { wall_mm: 3, shell: true, facing: { material: 'aluminium', thickness_mm: 0.2 } },
}
const reference = await (await call('inspect', box)).json()
const heavier = await (
  await call('resize', { design: box, mass_kg: reference.mass_kg * 1.331 })
).json()
assert(Math.abs(heavier.scale - 1.1) < 1e-6)
assert(Math.abs(heavier.recipe.facing.thickness_mm - 0.22) < 1e-6)
assert(Math.abs(heavier.recipe.wall_mm - 3.3) < 1e-6)
assert(heavier.within_one_percent)
console.log('Target resize verified', resized.after, heavier.error_percent)
