// Evaluate relative resonance levels and decay. Use only local lab files.
// cargo build --release --example strength
// node research/props/rust-strength.mjs data/realimpact/64_CeramicMug 4
import { npyLoad } from './npy.mjs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const [dir, step = '4', loss = '0.001'] = process.argv.slice(2).filter((v) => !v.startsWith('--'))
assert(dir, 'Supply a local RealImpact object directory')
const path = (file) => join(dir, 'preprocessed', file)
const { hits } = JSON.parse(readFileSync(join(dir, 'measured.json')))
const ids = npyLoad(path('vertexID.npy')).rows.map((r) => r[0])
const xyz = npyLoad(path('listenerXYZ.npy')).rows
const hz = hits.flatMap((h) => h.peaks.map((p) => p.hz)).sort((a, b) => a - b)
const fit = [hz[0], hz.find((f) => f > hz[0] * 1.02)]
assert(fit[1])
for (const hit of hits) {
  hit.listeners = xyz.filter((_, i) => ids[i] === hit.vertexID).filter((_, i) => i % 6 === 0)
  assert(hit.listeners.length > 0)
}
const interpolate = process.argv.includes('--interpolate')
const input = JSON.stringify({
  interpolate,
  obj: path('transformed.obj'),
  cube_mm: Number(step),
  material: process.env.MATERIAL || 'ceramic',
  loss: Number(loss),
  fit,
  hits,
})
const { rows, ...model } = JSON.parse(
  execFileSync(
    join(process.env.CARGO_TARGET_DIR || 'target', 'release', 'examples', 'strength'),
    [],
    {
      input,
      timeout: 900000,
      env: { ...process.env, RAYON_NUM_THREADS: process.env.RAYON_NUM_THREADS || '4' },
    },
  ),
)
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length
const rms = (a) => Math.sqrt(mean(a.map((x) => x * x)))
// The recordings have an unknown common gain. Estimate it on hit zero.
// No offset per hit, pitch band or frequency. Score all remaining hits.
const reference = rows.filter((r) => r.hit === 0)
const dbOffset = mean(reference.map((r) => r.measured_db - r.predicted_db))
const held = rows.filter((r) => r.hit !== 0)
assert(reference.length && held.length && Number.isFinite(dbOffset))
const score = (low, high) => {
  const band = held.filter((r) => r.measured_hz >= low && r.measured_hz < high)
  if (!band.length) return null
  const errors = band.map((r) => r.predicted_db + dbOffset - r.measured_db)
  const validDecay = band.filter(
    (r) => !r.edge && r.measured_t60 > 0 && Math.abs(r.mode_hz / r.measured_hz - 1) < 0.015,
  )
  const decayErrors = validDecay
    .map((r) => Math.abs(r.mode_t60 / r.measured_t60 - 1) * 100)
    .sort((a, b) => a - b)
  const median = decayErrors.length
    ? mean([
        decayErrors[Math.floor((decayErrors.length - 1) / 2)],
        decayErrors[Math.floor(decayErrors.length / 2)],
      ])
    : null
  const differences = []
  for (const r of band) {
    const other = reference.filter((b) => Math.abs(b.measured_hz / r.measured_hz - 1) < 0.004)
    if (other.length === 1)
      differences.push({
        measured: r.measured_db - other[0].measured_db,
        predicted: r.predicted_db - other[0].predicted_db,
      })
  }
  return {
    pairs: band.length,
    boundary_peaks: band.filter((r) => r.edge).length,
    rms_db: rms(errors),
    within_5db: errors.filter((e) => Math.abs(e) < 5).length,
    decay_pairs: validDecay.length,
    median_abs_t60_percent: median,
    shared_with_first_hit: differences.length,
    change_rms_db: rms(differences.map((d) => d.measured - d.predicted)),
    unchanged_baseline_rms_db: rms(differences.map((d) => d.measured)),
  }
}
const summary = {
  ...model,
  interpolate,
  fit_hz: fit,
  mics_per_hit: hits.map((h) => h.listeners.length),
  db_offset: dbOffset,
  below_6khz: score(0, 6000),
  mid_6_8khz: score(6000, 8000),
  high_8_13khz: score(8000, 13000),
  all: score(0, 13000),
}
console.log(
  JSON.stringify(process.argv.includes('--rows') ? { ...summary, rows } : summary, null, 2),
)
