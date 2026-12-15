const $ = (id) => document.getElementById(id)
const params = ['size', 'speed', 'distance', 'room', 'striker']
const defaults = (object) => ({
  version: 1,
  object,
  material: models[object].material,
  size: 1,
  speed: 1,
  distance: 1,
  striker: 'wood',
  room: 'dry',
  point: [0.3, object === 'bell' ? 0.12 : 0.82],
})
let models, scene, context, source, samples, audio, current, worker, timer, busy, pending
let waveform = [],
  frame
const status = (text, error = false) => {
  $('status').textContent = text
  $('status').classList.toggle('error', error)
}
const message = 'Rendered locally in your browser'
const key = () => JSON.stringify(scene)
const title = (word) => word[0].toUpperCase() + word.slice(1)
const unit = { distance: ' m', speed: ' m/s', size: '×' }
const profile = () => {
  const model = models[scene.object]
  return model.profile.slice(0, model.profile.findIndex((p) => p[1] === model.height) + 1)
}
// Project the front half of the rotational shell using the stills' orthographic camera.
function position(x, height) {
  const { width, height: h } = models[scene.object]
  const scale = 2 / 2.7 / Math.max(width, h)
  const path = profile(),
    z = height * h
  const i = Math.max(
    1,
    path.findIndex((p) => p[1] >= z),
  )
  const [a, start] = path[i - 1],
    [b, end] = path[i]
  const r = a + ((b - a) * (z - start)) / (end - start)
  return [
    0.5 + x * r * scale,
    0.5 + ((h / 2 - z) * 0.938 + r * Math.sqrt(1 - x * x) * 0.348) * scale,
  ]
}
function show() {
  const model = models[scene.object]
  $('title').textContent = title(scene.material) + ' ' + scene.object
  for (const field of ['object', 'material']) {
    document
      .querySelectorAll('[data-' + field + ']')
      .forEach((el) => el.setAttribute('aria-pressed', String(el.dataset[field] === scene[field])))
  }
  for (const id of params) {
    const el = $(id)
    el.value = scene[id]
    if (!unit[id]) continue
    el.style.setProperty('--v', ((el.valueAsNumber - el.min) / (el.max - el.min)) * 100 + '%')
    el.previousElementSibling.textContent = scene[id].toFixed(id === 'speed' ? 1 : 2) + unit[id]
  }
  const path = 'images/' + scene.object + '-' + scene.material + '.webp'
  if ($('image').getAttribute('src') !== path) $('image').src = path
  const zoom = 0.8 + (0.18 * (scene.size - 0.6)) / 1.2
  $('model').style.transform = 'scale(' + zoom + ')'
  $('measure').style.height =
    ((zoom * 0.69 * model.height) / Math.max(model.height, model.width)) * 100 + '%'
  $('measure').firstChild.textContent = +((model.height * scene.size) / 10).toFixed(2) + ' cm'
  const [x, y] = position(...scene.point)
  $('spot').style.left = x * 100 + '%'
  $('spot').style.top = y * 100 + '%'
  $('model').disabled = $('strike').disabled = $('save').disabled = false
  $('play').disabled = $('wav').disabled = current !== key()
  $('how').setAttribute('aria-busy', String(current !== key()))
  document.querySelectorAll('.ab button').forEach((b) => {
    b.setAttribute('aria-pressed', String(String(scene[b.parentNode.dataset.field]) === b.value))
    b.disabled = false
  })
}
function draw(fraction = 0) {
  const canvas = $('wave'),
    ctx = canvas.getContext('2d')
  const dpr = window.devicePixelRatio || 1
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  canvas.width = w * dpr
  canvas.height = h * dpr
  ctx.scale(dpr, dpr)
  for (let i = 0; i < w; i += 3) {
    const size = Math.max(2, (waveform[Math.floor((i / w) * waveform.length)] || 0) * (h - 2))
    ctx.fillStyle = i / w < fraction ? '#e95124' : '#426963'
    ctx.fillRect(i, (h - size) / 2, 2, size)
  }
}
new ResizeObserver(() => draw()).observe($('wave'))
function describe({ contactMs, peakForceN, lowestHz, modes, travelMs }) {
  $('subject').textContent = scene.material + ' ' + scene.object
  $('contact').textContent = contactMs.toFixed(3) + ' ms'
  $('force').textContent = 'Time in contact · ' + peakForceN.toFixed(1) + ' N peak force'
  $('lowest').textContent = lowestHz
    ? Math.round(lowestHz).toLocaleString('en-US') + ' Hz'
    : 'Above range'
  $('count').textContent = lowestHz
    ? 'Lowest resonance · ' + modes + ' vibration patterns'
    : 'No resonances below 20 kHz'
  $('travel').textContent = travelMs.toFixed(2) + ' ms'
  $('path').textContent = 'Travel time to the mic · ' + scene.distance.toFixed(2) + ' m away'
  $('how').removeAttribute('aria-busy')
}
function received(wav) {
  audio = wav
  const pcm = new Int16Array(wav, 44)
  samples = Float32Array.from(pcm, (v) => v / 32768)
  waveform = []
  for (let i = 0; i < 600; i++) {
    let max = 0
    for (let j = Math.floor((i * pcm.length) / 600); j < ((i + 1) * pcm.length) / 600; j++)
      max = Math.max(max, Math.abs(samples[j]))
    waveform.push(Math.sqrt(max))
  }
  const peak = Math.max(...waveform)
  waveform = waveform.map((x) => x / peak)
  $('wave').ariaLabel = 'Waveform, square-root amplitude'
  $('play').disabled = $('wav').disabled = false
  $('play').ariaLabel = 'Play'
  $('wave').title = 'Preview · square-root amplitude'
  $('wave').nextElementSibling.textContent = (pcm.length / 48000).toFixed(2) + ' s'
  draw()
}
function stop() {
  cancelAnimationFrame(frame)
  if (source) {
    source.onended = null
    source.stop()
    source.disconnect()
    source = null
  }
  $('play').ariaLabel = 'Play'
  $('play').querySelector('path').setAttribute('d', 'M7 4v16l13-8Z')
  draw()
}
function listen() {
  stop()
  const buffer = context.createBuffer(1, samples.length, 48000)
  buffer.copyToChannel(samples, 0)
  source = context.createBufferSource()
  source.buffer = buffer
  source.connect(context.destination)
  source.onended = stop
  source.start()
  $('play').ariaLabel = 'Stop'
  $('play').querySelector('path').setAttribute('d', 'M5 5h14v14H5Z')
  const start = context.currentTime
  const update = () => {
    draw((context.currentTime - start) / buffer.duration)
    frame = requestAnimationFrame(update)
  }
  update()
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $('spot').animate(
      [{ boxShadow: '0 0 0 0 #ff6b39cc' }, { boxShadow: '0 0 0 52px #ff6b3900' }],
      480,
    )
  }
}
function failed(text) {
  clearTimeout(timer)
  worker?.terminate()
  worker = null
  pending = busy = false
  status(text + ' · Tap Strike to retry.', true)
}
function render() {
  if (busy) return
  if (key() === current) {
    if (pending) listen()
    pending = false
    status(message)
    return
  }
  try {
    worker ??= new Worker('worker.js?v=2', { type: 'module' })
    busy = true
    const requested = key()
    status('Rendering ' + scene.object + '…')
    const timeout = setTimeout(() => failed('Render timed out'), 35000)
    worker.onerror = () => {
      clearTimeout(timeout)
      failed('Could not start renderer')
    }
    worker.onmessage = ({ data }) => {
      clearTimeout(timeout)
      busy = false
      if (data.error) return failed(data.error)
      if (requested !== key()) return render()
      current = requested
      describe(data.measurements)
      received(data.wav)
      status(message)
      if (pending) listen()
      pending = false
    }
    worker.postMessage(scene)
  } catch (e) {
    failed(e.message)
  }
}
function edit() {
  pending = false
  stop()
  show()
  clearTimeout(timer)
  timer = setTimeout(render, 75)
}
window.addEventListener('shaker-preview', () => {
  pending = false
  stop()
})
function strike() {
  window.dispatchEvent(new Event('shaker-strike'))
  try {
    context ??= new AudioContext()
    context.resume().catch(() => status('Audio blocked. Tap Strike to retry.', true))
    pending = true
    clearTimeout(timer)
    render()
  } catch (e) {
    status(e.message, true)
  }
}
function download(blob, extension) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'shaker-' + scene.material + '-' + scene.object + '.' + extension
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
function valid(s) {
  if (
    !s ||
    s.version !== 1 ||
    typeof s.object !== 'string' ||
    !Object.hasOwn(models, s.object) ||
    !['glass', 'ceramic', 'brass', 'diamond'].includes(s.material) ||
    Object.keys(s).sort().join() !== Object.keys(defaults(s.object)).sort().join() ||
    !Array.isArray(s.point) ||
    s.point.length !== 2 ||
    !s.point.every(Number.isFinite) ||
    Math.abs(s.point[0]) > 1 ||
    s.point[1] < 0 ||
    s.point[1] > 1
  )
    return false
  return params.every((id) => {
    const el = $(id)
    return unit[id]
      ? Number.isFinite(s[id]) &&
          s[id] >= +el.min &&
          s[id] <= +el.max &&
          Math.abs(s[id] / el.step - Math.round(s[id] / el.step)) < 1e-6
      : [...el.options].some((o) => o.value === s[id])
  })
}
async function init() {
  const res = await fetch('objects.json')
  if (!res.ok) throw Error('Model list unavailable')
  models = await res.json()
  scene = defaults('mug')
  $('objects')
    .querySelectorAll('button')
    .forEach(
      (b) =>
        (b.onclick = () => {
          scene = defaults(b.dataset.object)
          edit()
        }),
    )
  $('materials')
    .querySelectorAll('button')
    .forEach(
      (b) =>
        (b.onclick = () => {
          scene.material = b.dataset.material
          edit()
        }),
    )
  for (const id of params)
    $(id).oninput = () => {
      scene[id] = unit[id] ? $(id).valueAsNumber : $(id).value
      edit()
    }
  document.querySelectorAll('.ab button').forEach(
    (b) =>
      (b.onclick = () => {
        const field = b.parentNode.dataset.field
        scene[field] = field === 'size' ? Number(b.value) : b.value
        show()
        strike()
      }),
  )
  $('reset').onclick = () => {
    scene = defaults(scene.object)
    edit()
  }
  $('model').onclick = (e) => {
    if (e.detail) {
      const box = $('image').getBoundingClientRect()
      const x = (e.clientX - box.left) / box.width,
        y = (e.clientY - box.top) / box.height
      let best = Infinity
      for (let i = -24; i <= 24; i++)
        for (let j = 0; j <= 48; j++) {
          const p = [i / 24, j / 48],
            [a, b] = position(...p)
          const d = (a - x) ** 2 + (b - y) ** 2
          if (d < best) {
            best = d
            scene.point = p
          }
        }
      show()
    }
    strike()
  }
  $('strike').onclick = strike
  $('play').onclick = () => (source ? stop() : strike())
  document.onkeydown = (e) => {
    if (e.code === 'Space' && !e.repeat && !e.target.closest('button,input,select')) {
      e.preventDefault()
      strike()
    }
  }
  $('wav').onclick = () => download(new Blob([audio], { type: 'audio/wav' }), 'wav')
  $('save').onclick = () =>
    download(new Blob([JSON.stringify(scene, null, 2)], { type: 'application/json' }), 'json')
  $('open').onclick = () => $('file').click()
  $('file').onchange = async () => {
    const file = $('file').files[0]
    $('file').value = ''
    if (!file) return
    try {
      if (file.size > 8192) throw Error()
      const next = JSON.parse(await file.text())
      if (!valid(next)) throw Error()
      scene = next
      edit()
    } catch {
      status('Choose a Shaker playground scene JSON file.', true)
    }
  }
  show()
  render()
}
init().catch((e) => status(e.message + ' · Reload the page.', true))
