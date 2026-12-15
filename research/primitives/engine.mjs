// Soundlab composition experiment. All times in seconds, levels in dB,
// pitch offsets in semitones. Engine has no file access or scene registry.
export const rate = 48000
const tau = Math.PI * 2
const db = (v) => 10 ** (v / 20)
const ratio = (v) => 2 ** (v / 12)
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const frames = (t) => Math.round(t * rate)

function curve(points, fallback) {
  if (points == null) return () => fallback
  if (typeof points === 'number') return () => points
  if (
    !Array.isArray(points) ||
    !points.length ||
    points.some(([t, v], i) => !Number.isFinite(t + v) || t < 0 || (i && t <= points[i - 1][0]))
  )
    throw Error('Invalid curve')
  let i = 0
  return (t) => {
    while (i + 1 < points.length && points[i + 1][0] <= t) i++
    const [a, x] = points[i]
    if (i === points.length - 1 || t <= a) return x
    const [b, y] = points[i + 1]
    return x + ((y - x) * (t - a)) / (b - a)
  }
}

// Constant peak gain bandpass, with bandwidth compensation for broadband drives.
function band(q, broadband) {
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0,
    b,
    c,
    d,
    g
  if (!(q >= 0.1 && q <= 500)) throw Error('Invalid Q')
  return (x, hz, update) => {
    if (update) {
      const w = (tau * clamp(hz, 20, rate * 0.45)) / rate
      const a = Math.sin(w) / (2 * q)
      b = a / (1 + a)
      c = (2 * Math.cos(w)) / (1 + a)
      d = (a - 1) / (1 + a)
      g = broadband ? 0.45 / Math.sqrt(b) : 1
    }
    const y = b * (x - x2) + c * y1 + d * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    return y * g
  }
}

// Parallel second-order damped modes driven by the sum of child signals.
// A unit impulse excites each mode with the specified peak amplitude.
function resonate(x, modes, pitch, dry) {
  const out = Float32Array.from(x, (v) => v * dry)
  for (const [hz, decay, level] of modes) {
    if (!(hz > 0 && decay > 0 && Number.isFinite(level))) throw Error('Invalid mode')
    if (hz * pitch >= rate * 0.46) continue
    const w = (tau * hz * pitch) / rate,
      pole = 0.001 ** (1 / (decay * rate))
    const a = 2 * pole * Math.cos(w),
      b = pole * pole,
      drive = db(level) * Math.sin(w)
    let u = 0,
      v = 0
    for (let i = 0; i < x.length; i++) {
      const y = x[i] * drive + a * u - b * v
      out[i] += y
      v = u
      u = y
    }
  }
  return out
}

function voice(x, node, pitch, stretch, random) {
  const { source, env, hz, q = 1, mod, am } = node
  if (!['pulse', 'noise', 'sine', 'saw', 'triangle'].includes(source)) throw Error('Unknown source')
  if (source === 'pulse') {
    x[0] = 1
    return
  }
  const gain = curve(env, 0),
    frequency = curve(hz, 440)
  const filter = source === 'noise' && hz ? band(q, true) : null
  let phase = 0
  for (let i = 0; i < x.length; i++) {
    const t = i / (rate * stretch)
    const f = frequency(t) * pitch * (mod ? ratio(mod[1] * Math.sin(tau * mod[0] * t)) : 1)
    let y
    if (source === 'noise') {
      y = 2 * random() - 1
      if (filter) y = filter(y, f, i % 8 === 0)
    } else {
      const step = clamp(f / rate, 0, 0.46)
      y = Math.sin(tau * phase)
      if (source === 'triangle') y = 1 - 4 * Math.abs(phase - 0.5)
      if (source === 'saw') {
        // Smooth the discontinuity over one sample on either side.
        y = 2 * phase - 1
        if (phase < step) y += (phase / step - 1) ** 2
        else if (phase > 1 - step) y -= ((phase - 1) / step + 1) ** 2
      }
      phase = (phase + step) % 1
    }
    const tremolo = am ? am[1] * (Math.cos(tau * am[0] * t) - 1) * 0.5 : 0
    x[i] = y * db(gain(t) + tremolo) * Math.min(1, (x.length - i) / 48)
  }
}

function space(x, [wet, decay, delay], random) {
  if (!(decay > 0 && delay >= 0 && delay < 2)) throw Error('Invalid space')
  const y = new Float32Array(x)
  // Parallel damped feedback delays with irregular early reflections.
  for (let j = 0; j < 12; j++) {
    const n = frames(0.013 + 0.0037 * j + 0.003 * random()),
      ring = new Float32Array(n)
    const lag = frames(delay + j * 0.0018 + random() * 0.002)
    const feedback = 0.001 ** (n / (rate * decay)),
      gain = (db(wet) / Math.sqrt(12)) * (j % 2 ? 1 : -1)
    let low = 0
    for (let i = 0; i + lag < x.length; i++) {
      const k = i % n
      low += 0.52 * (x[i] + feedback * ring[k] - low)
      ring[k] = low
      y[i + lag] += gain * low
    }
  }
  return y
}

export function render(scene, seed = scene.seed ?? 1) {
  if (!(scene.seconds > 0 && scene.seconds <= 30 && Number.isInteger(seed)))
    throw Error('Invalid scene')
  let state = seed >>> 0,
    budget = 60000000,
    events = 0
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
  const vary = (v) => (random() + random() - 1) * (v ?? 0)
  const out = new Float32Array(frames(scene.seconds))
  function emit(parent, node, basePitch, scale, depth) {
    if (depth > 10 || ++events > 50000) throw Error('Too many events')
    const [dg, dp, dt, ds] = node.vary ?? []
    function event(start, g = 0, p = 0) {
      if (++events > 50000) throw Error('Too many events')
      const offset = frames(Math.max(0, start + vary(dt)) * scale)
      if (offset >= parent.length) return
      const pitch = basePitch * ratio((node.pitch ?? 0) + p + vary(dp))
      const gain = db((node.gain ?? 0) + g + vary(dg))
      const stretch = scale * (node.stretch ?? 1) * (1 + vary(ds))
      const duration = node.length ?? (Array.isArray(node.env) ? node.env.at(-1)[0] : undefined)
      const n = Math.min(
        parent.length - offset,
        duration == null ? parent.length : frames(duration * stretch),
      )
      if (!(n > 0 && pitch > 0 && gain >= 0 && stretch > 0)) throw Error('Invalid event')
      budget -= n * (1 + (node.modes?.length ?? 0))
      if (budget < 0) throw Error('Render budget exceeded')
      let x = new Float32Array(n)
      if (node.source) voice(x, node, pitch, stretch, random)
      if (node.layers) for (const child of node.layers) emit(x, child, pitch, stretch, depth + 1)
      if (!node.layers && !node.source) throw Error('Missing source or layers')
      if (node.modes) x = resonate(x, node.modes, pitch, db(node.dry ?? -120))
      const envelope = curve(node.bus, 0)
      for (let i = 0; i < n; i++)
        parent[i + offset] += x[i] * gain * (node.bus ? db(envelope(i / (rate * stretch))) : 1)
    }
    for (const item of node.at ?? [0]) {
      const [t, g, p] = Array.isArray(item) ? item : [item]
      const [count, interval] = node.repeat ?? node.scatter ?? [1, 0]
      if (!Number.isInteger(count) || count < 1 || count > 10000) throw Error('Invalid count')
      for (let i = 0; i < count; i++) event(t + interval * (node.scatter ? random() : i), g, p)
    }
  }
  for (const node of scene.layers) emit(out, node, 1, 1, 0)
  const y = scene.room ? space(out, scene.room, random) : out
  let peak = 0,
    past = 0,
    high = 0
  for (let i = 0; i < y.length; i++) {
    high = y[i] - past + 0.997 * high
    past = y[i]
    y[i] = high * Math.min(1, i / 48, (y.length - 1 - i) / 2400)
    peak = Math.max(peak, Math.abs(y[i]))
  }
  if (!Number.isFinite(peak) || peak < 1e-12) throw Error('Silent or unstable scene')
  const drive = scene.drive ?? 1.45
  if (!(drive > 0 && drive <= 10)) throw Error('Invalid drive')
  const norm = 0.88 / Math.tanh(drive)
  for (let i = 0; i < y.length; i++) y[i] = norm * Math.tanh((drive * y[i]) / peak)
  return y
}

export function wav(samples) {
  const bytes = new Uint8Array(44 + 2 * samples.length),
    view = new DataView(bytes.buffer)
  const put = (i, s) => bytes.set(new TextEncoder().encode(s), i)
  put(0, 'RIFF')
  put(8, 'WAVEfmt ')
  put(36, 'data')
  for (const [i, v] of [
    [4, bytes.length - 8],
    [16, 16],
    [24, rate],
    [28, 2 * rate],
    [40, bytes.length - 44],
  ])
    view.setUint32(i, v, true)
  for (const [i, v] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    view.setUint16(i, v, true)
  samples.forEach((s, i) => view.setInt16(44 + 2 * i, Math.round(clamp(s, -1, 1) * 32767), true))
  return bytes
}
