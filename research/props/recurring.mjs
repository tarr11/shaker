// A predefined cross-object check. Require peaks on a majority of the five
// strikes, before looking at simulated frequencies or amplitudes.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const [path, ...models] = process.argv.slice(2)
assert(path && models.length, 'node recurring.mjs measured.json modes.json ...')
const { hits } = read(path)
const median = (xs) => {
  const sorted = xs.toSorted((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid] + sorted[mid - 1]) / 2
}
const groups = []
const peaks = hits.flatMap((h, i) => h.peaks.map((p) => ({ ...p, i }))).sort((a, b) => a.hz - b.hz)
for (const p of peaks) {
  if (p.hz >= 13000) continue
  let group = groups.at(-1)
  // Adjacent hits can report slightly different frequencies. Never count a
  // single hit twice or allow a sequence of merges to widen the interval.
  if (!group || p.hz > group.min * 1.0015) {
    groups.push((group = []))
    group.min = p.hz
  }
  const idx = group.findIndex((x) => x.i === p.i)
  if (idx < 0) group.push(p)
  else if (p.db > group[idx].db) group[idx] = p
}
const recurring = groups
  .filter((g) => g.length > hits.length / 2)
  .map((g) => ({
    hz: median(g.map((p) => p.hz)),
    strikes: g.length,
    db: median(g.map((p) => p.db)),
    decay: median(g.filter((p) => p.t60 > 0).map((p) => p.t60)) || null,
  }))
const observed = recurring.map((p) => p.hz)
assert(observed.length >= 3, 'Too few repeatable peaks for holdout')
function count(a, b, tolerance) {
  let i = 0,
    j = 0,
    n = 0
  while (i < a.length && j < b.length) {
    if (b[j] < a[i] * (1 - tolerance)) j++
    else if (b[j] > a[i] * (1 + tolerance)) i++
    else {
      i++
      j++
      n++
    }
  }
  return n
}
function stats(measured, predicted) {
  const error = measured.map((f) => 100 * Math.min(...predicted.map((p) => Math.abs(p / f - 1))))
  return {
    observed: measured.length,
    predicted: predicted.length,
    within_2_percent: count(measured, predicted, 0.02),
    within_5_percent: count(measured, predicted, 0.05),
    median_nearest_error_percent: median(error),
  }
}
const results = models.map((file) => {
  const { cube, material, hz, mass } = read(file)
  const factor = (observed[0] + observed[1]) / (hz[0] + hz[1])
  const scaled = hz.map((f) => f * factor)
  return {
    cube_mm: cube * 1000,
    material,
    mass,
    first_two: hz.slice(0, 2),
    raw: stats(
      observed,
      hz.filter((f) => f < 13000),
    ),
    stiffness_ratio: factor ** 2,
    fitted_first_pair: scaled.slice(0, 2),
    held: stats(
      observed.slice(2),
      scaled.slice(2).filter((f) => f < 13000),
    ),
  }
})
console.log(JSON.stringify({ recurring, results }, null, 2))
