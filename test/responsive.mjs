// Run against an isolated release Studio. Check ordering, not a hardware-
// dependent latency target. Requests arrive over separate HTTP connections.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
const root = process.env.STUDIO_URL || 'http://127.0.0.1:8371'
async function request(path, value) {
  const response = await fetch(
    root + path,
    value
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(value),
        }
      : {},
  )
  assert.equal(response.status, 200)
  return response
}
const { recipes } = await (await request('/library')).json()
const example = recipes[0]
const first = await (await request('/hit', example)).arrayBuffer()
const group = recipes.slice(0, 5).map((r) => ({ path: r.name, outcome: { Ok: r } }))
const start = performance.now()
let finished = false
const baking = request('/scene', group).then(async (response) => {
  finished = true
  const bytes = new Uint8Array(await response.arrayBuffer())
  assert.equal(bytes[0], 80)
})
await new Promise((resolve) => setTimeout(resolve, 60))
assert(!finished)
const mesh = await (await request('/mesh', example)).json()
assert(mesh.length > 0)
const strike = await request('/hit', example)
assert(JSON.parse(strike.headers.get('x-soundlab')).cached)
assert.deepEqual(await strike.arrayBuffer(), first)
const elapsed = performance.now() - start
assert(!finished, 'An export blocked preview or editing')
await baking
console.log(
  'Preview and mesh ready at ' +
    Math.round(elapsed) +
    ' ms during a ' +
    Math.round(performance.now() - start) +
    ' ms export',
)
