// Internal experiment. Coarsen a measured scan with vertex clustering, then
// send the resulting meshes through exactly the studio path used by game props.
import fs from 'node:fs'
import assert from 'node:assert/strict'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:8371'
const root = process.argv[2] || 'data/realimpact/64_CeramicMug'
const measured = JSON.parse(fs.readFileSync(root + '/measured.json')).hits
const vertices = [],
  faces = []
for (const line of fs.readFileSync(root + '/preprocessed/transformed.obj', 'utf8').split('\n')) {
  const [cmd, ...args] = line.trim().split(/\s+/)
  if (cmd === 'v') vertices.push(args.slice(0, 3).map(Number))
  if (cmd === 'f') faces.push(args.map((s) => parseInt(s) - 1))
}
const axes = [0, 1, 2].map((k) => vertices.map((p) => p[k]))
const lo = axes.map((a) => a.reduce((a, b) => Math.min(a, b)))
const hi = axes.map((a) => a.reduce((a, b) => Math.max(a, b)))
const span = Math.max(...hi.map((x, k) => x - lo[k]))
const point = measured[0].xyz.map((x, k) => (x - (lo[k] + hi[k]) / 2) / span)
const target = Math.min(...measured.flatMap((h) => h.peaks.map((p) => p.hz)))
function cluster(mm) {
  const groups = new Map(),
    points = []
  const ids = vertices.map((v, i) => {
    const key = mm ? v.map((x) => Math.floor((x * 1000) / mm)).join(',') : i
    if (!groups.has(key)) {
      groups.set(key, points.length)
      points.push({ p: [0, 0, 0], count: 0 })
    }
    const id = groups.get(key),
      g = points[id]
    v.forEach((x, k) => (g.p[k] += x))
    g.count++
    return id + 1
  })
  const polys = faces.map((f) => f.map((i) => ids[i])).filter((f) => new Set(f).size === f.length)
  const lines = points.map(({ p, count }) => 'v ' + p.map((x) => x / count).join(' '))
  lines.push(...polys.map((f) => 'f ' + f.join(' ')))
  return { obj: lines.join('\n'), triangles: polys.length }
}
for (const detail of [false, true]) {
  for (const mm of [0, 4, 8, 12, 16]) {
    const { obj, triangles } = cluster(mm)
    const recipe = {
      name: 'Mug',
      material: 'ceramic',
      size_mm: span * 1000,
      wall_mm: 0,
      point,
      version: 1,
      striker: 'rod',
      speed: 0.65,
      detail,
      obj,
    }
    const response = await fetch(url + '/hit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(recipe),
    })
    if (!response.ok) {
      console.log(JSON.stringify({ mm, triangles, detail, error: await response.text() }))
      continue
    }
    const info = JSON.parse(response.headers.get('x-soundlab'))
    assert((await response.arrayBuffer()).byteLength > 44)
    console.log(
      JSON.stringify({
        mm,
        triangles,
        detail,
        target,
        raw_error_pct: 100 * (info.first_hz / target - 1),
        ...info,
      }),
    )
  }
}
