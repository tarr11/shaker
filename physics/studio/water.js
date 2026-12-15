import { editRoom } from './room.js'
const $ = (id) => document.getElementById(id)
const { presets, rooms } = await (await fetch('/water-presets')).json()
const fields = {
  radius_mm: 'Radius · mm',
  spread: 'Log radius spread',
  height_m: 'Fall · m',
  volume_ml: 'Volume · ml',
  air_percent: 'Entrained air · %',
  seconds: 'Duration · s',
  seed: 'Seed',
}
let recipe,
  ctx,
  source,
  blob,
  meta,
  revision = 0,
  playing = 0
const buttons = []
for (const [k, title] of Object.entries(fields)) {
  const l = document.createElement('label')
  const span = document.createElement('span')
  span.textContent = title
  const input = document.createElement('input')
  input.id = k
  input.type = 'number'
  input.step = k === 'seed' ? 1 : 'any'
  input.oninput = () => {
    recipe[k] = input.valueAsNumber
    invalidate()
  }
  l.append(span, input)
  $('params').append(l)
}
for (const [name] of rooms) $('space').add(new Option(name))
$('editRoom').onclick = () => {
  stop()
  editRoom(recipe.room || rooms[1][1], (room) => select({ ...recipe, room }))
}
$('space').onchange = () => {
  if ($('space').value === 'Custom') return
  $('space').options.length = rooms.length + 1
  recipe.room = rooms[$('space').selectedIndex - 1]?.[1] ?? null
  invalidate()
}
for (const r of presets) {
  const b = document.createElement('button')
  b.textContent = r.kind[0].toUpperCase() + r.kind.slice(1)
  b.onclick = () => select(r)
  buttons.push(b)
  $('presets').append(b)
}
function stop() {
  playing++
  if (source) {
    source.onended = null
    source.stop()
    source = null
  }
  $('listen').textContent = '▶ Listen'
}
function invalidate() {
  stop()
  revision++
  blob = meta = null
  $('wav').disabled = true
  $('stats').textContent = ''
  $('message').textContent = 'Press Listen to render changes.'
  draw()
}
function select(r) {
  if (
    !presets.some((p) => p.kind === r.kind) ||
    (r.room &&
      !['size', 'listener', 'source', 'absorption'].every(
        (k) =>
          Array.isArray(r.room[k]) &&
          r.room[k].length === (k === 'absorption' ? 6 : 3) &&
          r.room[k].every(Number.isFinite),
      )) ||
    !Object.keys(fields).every((k) => Number.isFinite(r[k]))
  )
    throw Error('Choose a Soundlab water recipe.')
  recipe = structuredClone(r)
  invalidate()
  buttons.forEach((b, i) => b.classList.toggle('active', r.kind === presets[i].kind))
  $('name').textContent = r.kind
  for (const k in fields) $(k).value = r[k]
  $('volume_ml').previousElementSibling.textContent = ['pour', 'flow'].includes(r.kind)
    ? 'Flow · ml/s'
    : 'Volume · ml'
  $('air_percent').parentElement.style.display = r.kind === 'drip' ? 'none' : ''
  $('space').options.length = rooms.length + 1
  const room = rooms.findIndex(([, v]) => JSON.stringify(v) === JSON.stringify(r.room))
  if (r.room && room === -1) $('space').add(new Option('Custom'))
  $('space').selectedIndex = r.room && room === -1 ? rooms.length + 1 : room + 1
  render()
}
function draw() {
  const c = $('graph'),
    g = c.getContext('2d'),
    w = c.clientWidth,
    h = c.clientHeight
  c.width = w * 2
  c.height = h * 2
  g.scale(2, 2)
  if (!meta) return
  const y = (f) => 10 + ((h - 38) * Math.log(20000 / f)) / Math.log(50)
  g.font = '12px Arial'
  for (const f of [16000, 8000, 4000, 2000, 1000, 500]) {
    g.fillStyle = '#aeb8b9'
    g.fillText(f >= 1000 ? f / 1000 + ' kHz' : '500 Hz', 0, y(f) + 4)
    g.fillStyle = '#414848'
    g.fillRect(52, y(f), w - 52, 1)
  }
  // Stack the bubbles in resonance bands. A radius of each point
  // scales inversely with frequency for the same ambient pressure.
  const bins = Array.from({ length: Math.floor((h - 35) / 9) }, () => [])
  for (const [, hz] of meta.events) {
    const row = Math.max(0, Math.min(bins.length - 1, Math.floor((y(hz) - 10) / 9)))
    bins[row].push(hz)
  }
  const max = Math.max(1, ...bins.map((row) => row.length))
  const gap = Math.min(13, (w - 70) / max)
  g.fillStyle = '#93e6ffb0'
  for (const row of bins) {
    row.sort((a, b) => a - b)
    row.forEach((hz, i) => {
      g.beginPath()
      g.arc(60 + gap * i, y(hz), Math.min(5, 1 + 3500 / hz), 0, Math.PI * 2)
      g.fill()
    })
  }
  g.fillText('Bubbles by resonant frequency', 52, h - 3)
}
window.addEventListener('resize', draw)
async function render() {
  const id = ++revision
  $('message').textContent = 'Rendering…'
  try {
    const res = await fetch('/water', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(recipe),
    })
    if (!res.ok) throw Error(await res.text())
    const data = await res.blob()
    if (id !== revision) return
    meta = JSON.parse(res.headers.get('X-Soundlab'))
    blob = data
    $('stats').textContent =
      meta.audible.toLocaleString() +
      ' audible bubbles · ' +
      meta.entrained_ml.toPrecision(3) +
      ' ml air · ' +
      (meta.loop ? 'Loop' : 'One shot')
    $('message').textContent = meta.clipped
      ? 'Clipping. Reduce volume or fall height.'
      : '48 kHz · 24-bit · ' +
        (meta.channels === 2 ? 'stereo · ' : '') +
        meta.distance.toFixed(1) +
        ' m · ' +
        meta.peak_pa.toPrecision(3) +
        ' Pa peak'
    $('wav').disabled = false
    draw()
    return true
  } catch (e) {
    if (id === revision) $('message').textContent = e.message
  }
}
$('listen').onclick = async () => {
  if (source) return stop()
  const token = ++playing
  try {
    ctx ??= new AudioContext()
    await ctx.resume()
    if (token !== playing || (!blob && !(await render())) || token !== playing) return
    const data = await ctx.decodeAudioData(await blob.arrayBuffer())
    if (token !== playing) return
    let peak = 0
    for (let ch = 0; ch < data.numberOfChannels; ch++)
      for (const x of data.getChannelData(ch)) peak = Math.max(peak, Math.abs(x))
    const gain = ctx.createGain()
    gain.gain.value = 0.4 / Math.max(peak, 1e-6)
    source = ctx.createBufferSource()
    source.buffer = data
    source.loop = meta.loop
    source.connect(gain).connect(ctx.destination)
    source.onended = () => {
      source = null
      $('listen').textContent = '▶ Listen'
    }
    source.start()
    $('listen').textContent = '■ Stop'
  } catch (e) {
    $('message').textContent = e.message
  }
}
$('vary').onclick = () => select({ ...recipe, seed: (recipe.seed + 1) >>> 0 })
function download(data, ext) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(data)
  a.download = recipe.kind + '-' + recipe.seed + '.' + ext
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
$('wav').onclick = () => download(blob, 'wav')
$('save').onclick = () => download(new Blob([JSON.stringify(recipe, null, 2)]), 'json')
$('load').onclick = () => $('file').click()
$('file').onchange = async (e) => {
  try {
    select(JSON.parse(await e.target.files[0].text()))
  } catch (err) {
    $('message').textContent = err.message
  }
  e.target.value = ''
}
if (location.hash.startsWith('#recipe=')) {
  try {
    const bytes = Uint8Array.from(atob(location.hash.slice(8)), (c) => c.charCodeAt(0))
    const entry = JSON.parse(new TextDecoder().decode(bytes))
    select(entry)
  } catch {
    select(presets[2])
    $('message').textContent = 'Could not open this example. Import the downloaded recipe instead.'
  }
} else {
  select(presets[2])
}

for (const id of ['pack', 'unreal']) {
  $(id).onclick = async () => {
    const token = revision
    $(id).disabled = true
    $('message').textContent = 'Baking four dry takes…'
    try {
      const result = await fetch('/water-' + id, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(recipe),
      })
      if (!result.ok) throw Error(await result.text())
      const bank = await result.blob()
      if (token !== revision) return
      download(bank, id + '.zip')
      $('message').textContent = 'Four dry takes · consecutive seeds · 48 kHz'
    } catch (e) {
      if (token === revision) $('message').textContent = e.message
    } finally {
      $(id).disabled = false
    }
  }
}
