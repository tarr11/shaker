// Compare Rust mode exports to RealImpact peaks. Use the lowest pair to fit
// a single stiffness, then score the remaining peaks separately.
import fs from 'node:fs'
import { strict as assert } from 'node:assert'
const read = (path) => JSON.parse(fs.readFileSync(path, 'utf8'))
const [measured, ...paths] = process.argv.slice(2)
assert(paths.length, 'usage: node validate.mjs measured.json modes.json ...')
const peaks = []
for (const p of read(measured)
  .hits.flatMap((h) => h.peaks)
  .sort((a, b) => a.hz - b.hz)) {
  const last = peaks.at(-1)
  if (last && p.hz / last.hz < 1.004) {
    if (p.db > last.db) peaks[peaks.length - 1] = p
  } else peaks.push(p)
}
const truth = peaks.map((x) => x.hz).filter((x) => x < 13000)
assert(truth.length >= 3)
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
// Maximum cardinality, order-preserving match within a fixed tolerance.
// Prevent a single simulated resonance explaining several observations.
function pairs(a, b, tol) {
  let i = 0,
    j = 0,
    n = 0
  while (i < a.length && j < b.length) {
    if (b[j] < a[i] * (1 - tol)) j++
    else if (b[j] > a[i] * (1 + tol)) i++
    else {
      i++
      j++
      n++
    }
  }
  return n
}
for (const file of paths) {
  const { cube, hz, material } = read(file)
  assert(hz.length >= 3 && hz[0] > 0)
  const scale = (truth[0] + truth[1]) / (hz[0] + hz[1])
  const sim = hz.map((x) => x * scale)
  const errors = truth.map((t) => Math.min(...sim.map((s) => Math.abs(s / t - 1) * 100)))
  const held = truth.slice(2),
    pred = sim.slice(2).filter((x) => x < 13000)
  console.log(
    JSON.stringify({
      cube_mm: cube * 1000,
      material,
      raw_first_pair_hz: hz.slice(0, 2),
      fitted_stiffness_ratio: scale ** 2,
      nearest_percent: mean(errors),
      held_out_nearest_percent: mean(errors.slice(2)),
      held_out_within_2_percent: pairs(held, pred, 0.02),
      held_out_measured: held.length,
      held_out_predicted: pred.length,
    }),
  )
}
