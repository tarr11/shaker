// Compose only JSON. The unchanged primitives renderer does all synthesis.
export function compose(
  profile,
  { pace = 76, weight = 50, gravel = 50, seed = 42, count = 6, starts } = {},
) {
  for (const [x, min, max] of [
    [pace, 55, 145],
    [weight, 0, 100],
    [gravel, 0, 100],
    [count, 1, 12],
    [seed, 0, 4294967295],
  ]) {
    if (!Number.isInteger(x) || x < min || x > max) throw RangeError('Invalid walk control')
  }
  let state = seed
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  const signed = () => random() + random() - 1
  const w = (weight - 50) / 50,
    g = gravel / 50,
    period = 60 / pace
  const rhythm = profile.onsets.map((t, i, a) =>
    i ? ((t - a[i - 1]) / (a.at(-1) - a[0])) * (a.length - 1) : 1,
  )
  let clock = count === 1 ? 0.07 : 0.27
  const at = Array.from({ length: count }, (_, i) => {
    if (i) clock += period * (rhythm[1 + ((i - 1) % (rhythm.length - 1))] + 0.047 * signed())
    const t = starts ? starts[i] : clock
    if (!Number.isFinite(t) || t < 0.05) throw RangeError('Invalid start')
    return [
      Math.round((t - 0.046) * 10000) / 10000,
      +(2.8 * signed() + (i % 2 ? 0.95 : -0.95)).toFixed(2),
      +(0.66 * signed()).toFixed(2),
    ]
  })
  const speed = Math.pow(period / 0.79, 0.38)
  const voices = profile.bands.map(({ hz, q, levels, spread }, i) => {
    const body = i <= 2
    const tilt = body ? 8 * w - 0.6 : i <= 4 ? 1.2 * w + 0.8 : -2.5 * w - 0.6
    const pitch = body ? -3 * w : i < 6 ? -1.15 * w : 0
    const env = profile.ms.map((t, k) => {
      const time = 0.046 + 0.001 * t * (t <= 0 ? 1 : speed * (body ? 1 + 0.23 * w : 1))
      const grit = i < 3 ? 0 : i < 5 ? Math.min(1, Math.max(0, (t - 34) / 32)) : 1
      const level =
        levels[k] +
        grit * 20 * Math.log10(0.035 + 0.965 * Math.sqrt(g)) +
        (t >= 45 && t <= 150 && i > 2 ? -3 : 0)
      return [+time.toFixed(5), +level.toFixed(1)]
    })
    env[0][1] = env.at(-1)[1] = -85
    return {
      length: 0.68,
      source: q ? 'noise' : 'sine',
      hz,
      ...(q ? { q } : {}),
      gain: tilt,
      pitch,
      vary: [Math.min(8, spread * 1.75), body ? 0.7 : 2.7, 0, body ? 0.18 : 0.198],
      env,
    }
  })
  const layers = [{ name: 'Plant and roll', at, length: 0.8, layers: voices }]
  // Schedule scatter independently so changing its density preserves the boot.
  if (gravel > 0) {
    layers.push({
      name: 'Shifting stones',
      at,
      length: 0.82,
      gain: 10 * Math.log10(g),
      layers: [
        {
          at: [0.062],
          length: 0.56,
          vary: [7, 1.5, 0.023, 0.23],
          bus: [
            [0, -25],
            [0.022, -4],
            [0.059, 0],
            [0.094, -3],
            [0.151, -9],
            [0.218, -14],
            [0.44, -19],
            [0.56, -60],
          ],
          layers: [
            {
              source: 'noise',
              hz: 1290,
              q: 0.85,
              scatter: [Math.round(8 + 20 * g), 0.39],
              vary: [11, 13, 0, 0.48],
              env: [
                [0, -59],
                [0.001, -25],
                [0.004, -33],
                [0.017, -70],
              ],
            },
            {
              source: 'noise',
              hz: 7050,
              q: 1.1,
              scatter: [Math.round(10 + 50 * g), 0.49],
              vary: [9, 11, 0, 0.42],
              env: [
                [0, -64],
                [0.0008, -30],
                [0.002, -34],
                [0.006, -72],
              ],
            },
          ],
        },
        {
          source: 'noise',
          hz: 2470,
          q: 1.5,
          at: [0.122],
          vary: [12, 9, 0.041, 0.38],
          env: [
            [0, -64],
            [0.003, -27],
            [0.011, -29],
            [0.022, -46],
            [0.06, -74],
          ],
        },
        {
          source: 'noise',
          hz: 910,
          q: 1.7,
          at: [0.407],
          vary: [12, 6, 0.144, 0.26],
          env: [
            [0, -68],
            [0.036, -62],
            [0.054, -58],
            [0.117, -64],
            [0.16, -76],
          ],
        },
      ],
    })
  }
  if (gravel > 0) {
    layers.push({
      name: 'Loose grit',
      at,
      length: 0.81,
      gain: -7 + 10 * Math.log10(g),
      layers: [
        {
          at: [0.046],
          length: 0.75,
          bus: [
            [0, -32],
            [0.028, -4],
            [0.089, 0],
            [0.24, -7],
            [0.55, -10],
            [0.75, -24],
          ],
          layers: [
            {
              scatter: [Math.round(40 * g), 0.73],
              source: 'noise',
              hz: 2760,
              q: 0.95,
              vary: [11, 15, 0, 0.56],
              env: [
                [0, -51],
                [0.001, -37],
                [0.005, -44],
                [0.015, -71],
              ],
            },
            {
              scatter: [Math.ceil(18 * g), 0.71],
              source: 'noise',
              hz: 490,
              q: 1.1,
              vary: [8, 10, 0, 0.36],
              env: [
                [0, -66],
                [0.004, -44],
                [0.015, -47],
                [0.052, -75],
              ],
            },
          ],
        },
      ],
    })
  }
  const seconds = +(at.at(-1)[0] + 0.86).toFixed(5)
  return { name: 'Gravel walk', seconds, seed, drive: 0.38, layers }
}
