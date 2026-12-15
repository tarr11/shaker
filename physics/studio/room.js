// Shared by prop and water authoring. The server owns acoustic calculations.
const walls = ['Left', 'Right', 'Front', 'Back', 'Floor', 'Ceiling']
const $ = (id) => document.getElementById(id)
const dialog = document.createElement('dialog')
dialog.id = 'spaceEditor'
dialog.innerHTML = `
  <div class="dialogHead"><h2>Listening space</h2><button id="discardRoom">Cancel</button></div>
  <div class="roomLayout">
   <div>
    <p>Drag the source or listener in the floor plan. Coordinates are in metres.</p>
    <canvas id="floorPlan" aria-label="Room floor plan with source and listener"></canvas>
    <div class="planKey"><span>S &nbsp; Source</span><span>L &nbsp; Listener</span></div>
    <div id="roomPoints"><div class="pointRow axisLabels"><span>Metres</span><span>X</span><span>Y</span><span>Z</span></div></div>
    <label>Microphones<select id="arrayType">
      <option value="mono">Single</option><option value="stereo">Spaced pair</option>
    </select></label>
    <div id="pairControls" hidden>
      <label>Spacing<div><input id="spacing" type="number" min="1" max="100" step="any"> cm</div></label>
      <label>Facing<div><input id="facing" type="number" min="0" max="360" step="any"> °</div></label>
      <p>Clockwise from the back wall (+Y). The arrow shows facing. Arrival times below refer to the centre.</p>
    </div>
   </div>
   <div>
     <h3>Energy absorbed</h3>
     <div id="roomWalls"></div>
     <p>0% reflects all energy. 100% removes the reflection. Absorption is constant across frequencies.</p>
     <h3>Direct and first reflections</h3>
     <div id="arrivals"></div>
   </div>
  </div>
  <p id="roomError" hidden role="alert"></p>
  <p id="roomStatus" role="status"></p>
  <div class="exports">
   <button id="readRoom">Load</button><input id="roomFile" type="file" accept=".json" hidden>
   <button id="writeRoom">↓ Room</button>
   <button id="writeResponse">↓ Response</button>
   <button id="applyRoom">Apply</button>
  </div>`
document.body.append(dialog)
let draft,
  commit,
  geometry,
  drag,
  revision = 0,
  debounce
const fields = []
for (const [k, label] of [
  ['size', 'Room size'],
  ['source', 'Source'],
  ['listener', 'Listener'],
]) {
  const row = document.createElement('div')
  row.className = 'pointRow'
  const title = document.createElement('span')
  title.textContent = label
  row.append(title)
  for (const [i, axis] of ['X', 'Y', 'Z'].entries()) {
    const input = document.createElement('input')
    input.id = k + 'Axis' + i
    input.type = 'number'
    input.step = 'any'
    input.setAttribute('aria-label', label + ' ' + axis + ' metres')
    input.title = axis + ' · metres'
    input.oninput = () => {
      draft[k][i] = input.valueAsNumber
      update()
    }
    fields.push(() => {
      input.value = draft[k][i]
    })
    row.append(input)
  }
  $('roomPoints').append(row)
}
for (const [i, title] of walls.entries()) {
  const label = document.createElement('label')
  const input = document.createElement('input')
  const output = document.createElement('output')
  input.type = 'range'
  input.min = 0
  input.max = 100
  input.step = 1
  input.id = 'absorb' + i
  const sync = () => {
    input.value = draft.absorption[i] * 100
    output.textContent = Number(input.value) + '%'
  }
  input.oninput = () => {
    draft.absorption[i] = Number(input.value) / 100
    sync()
    update()
  }
  fields.push(sync)
  label.append(title, input, output)
  $('roomWalls').append(label)
}
async function post(path, value) {
  const res = await fetch('/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  })
  if (!res.ok) throw Error(await res.text())
  return res
}
$('arrayType').onchange = () => {
  if ($('arrayType').value === 'stereo') draft.stereo = { spacing_cm: 18, facing_deg: 0 }
  else delete draft.stereo
  update(true)
}
fields.push(() => {
  $('arrayType').value = draft.stereo ? 'stereo' : 'mono'
  $('pairControls').hidden = !draft.stereo
  if (draft.stereo) {
    $('spacing').value = draft.stereo.spacing_cm
    $('facing').value = draft.stereo.facing_deg
  }
})
for (const [id, field] of [
  ['spacing', 'spacing_cm'],
  ['facing', 'facing_deg'],
]) {
  $(id).oninput = () => {
    draft.stereo[field] = $(id).valueAsNumber
    update()
  }
}
const canvas = $('floorPlan')
function draw() {
  if (!dialog.open) return
  const g = canvas.getContext('2d'),
    w = canvas.clientWidth,
    h = canvas.clientHeight
  canvas.width = w * 2
  canvas.height = h * 2
  g.scale(2, 2)
  geometry = null
  if (!draft.size.every((v) => v >= 1 && v <= 100)) return
  const [x, y] = draft.size
  const scale = Math.min((w - 52) / x, (h - 56) / y)
  const ox = (w - x * scale) / 2,
    oy = (h + y * scale) / 2
  const pos = (key) => [ox + draft[key][0] * scale, oy - draft[key][1] * scale]
  geometry = { ox, oy, scale, pos }
  g.fillStyle = '#242b26'
  g.fillRect(ox, oy - y * scale, x * scale, y * scale)
  g.strokeStyle = '#93a096'
  g.strokeRect(ox, oy - y * scale, x * scale, y * scale)
  g.fillStyle = '#abbbb2'
  g.font = '12px Arial'
  g.textAlign = 'center'
  g.fillText('Back · ' + x + ' m', w / 2, oy - y * scale - 9)
  g.fillText('Front · Y = 0', w / 2, oy + 19)
  g.save()
  g.translate(ox - 10, h / 2)
  g.rotate(-Math.PI / 2)
  g.fillText(y + ' m', 0, 0)
  g.restore()
  g.strokeStyle = '#abb7ad'
  g.setLineDash([4, 4])
  g.beginPath()
  g.moveTo(...pos('source'))
  g.lineTo(...pos('listener'))
  g.stroke()
  if (draft.stereo && Number.isFinite(draft.stereo.facing_deg)) {
    g.save()
    g.translate(...pos('listener'))
    g.rotate((draft.stereo.facing_deg * Math.PI) / 180)
    g.setLineDash([])
    g.strokeStyle = '#93e6ff'
    g.lineWidth = 2
    g.beginPath()
    g.moveTo(0, 0)
    g.lineTo(0, -24)
    g.lineTo(-5, -18)
    g.moveTo(0, -24)
    g.lineTo(5, -18)
    const half = (scale * draft.stereo.spacing_cm) / 200
    g.moveTo(-half, 0)
    g.lineTo(half, 0)
    g.stroke()
    g.restore()
  }
  for (const [k, text, color] of [
    ['source', 'S', '#c7f97a'],
    ['listener', 'L', '#93e6ff'],
  ]) {
    const [a, b] = pos(k)
    if (!Number.isFinite(a + b)) continue
    g.fillStyle = color
    g.beginPath()
    g.arc(a, b, 11, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#141712'
    g.font = 'bold 12px Arial'
    g.fillText(text, a, b + 4)
  }
}
new ResizeObserver(draw).observe(canvas)
canvas.onpointerdown = (e) => {
  if (!geometry) return
  const d = (k) => {
    const [x, y] = geometry.pos(k)
    return Math.hypot(e.offsetX - x, e.offsetY - y)
  }
  drag = d('source') < d('listener') ? 'source' : 'listener'
  if (d(drag) > 24) {
    drag = null
    return
  }
  canvas.setPointerCapture(e.pointerId)
}
canvas.onlostpointercapture = () => {
  drag = null
}
canvas.onpointermove = (e) => {
  if (!drag || !geometry) return
  const { ox, oy, scale } = geometry
  const xy = [(e.offsetX - ox) / scale, (oy - e.offsetY) / scale]
  for (let i = 0; i < 2; i++)
    draft[drag][i] = Math.min(draft.size[i] - 0.05, Math.max(0.05, Math.round(xy[i] * 100) / 100))
  update(true)
}
function enabled(value) {
  for (const key of ['applyRoom', 'writeRoom', 'writeResponse']) $(key).disabled = !value
}
function update(sync = false) {
  $('roomError').hidden = true
  if (sync) for (const fn of fields) fn()
  draw()
  enabled(false)
  $('arrivals').replaceChildren()
  $('roomStatus').textContent = 'Checking placement…'
  clearTimeout(debounce)
  const id = ++revision
  debounce = setTimeout(async () => {
    try {
      if (
        ![
          ...draft.source,
          ...draft.listener,
          ...draft.absorption,
          ...draft.size,
          ...Object.values(draft.stereo || {}),
        ].every(Number.isFinite)
      )
        throw Error('Complete each coordinate.')
      const paths = await (await post('room', draft)).json()
      if (id !== revision) return
      for (const p of paths) {
        const line = document.createElement('div')
        for (const value of [
          p.surface,
          p.delay_ms.toFixed(2) + ' ms',
          p.relative_db.toFixed(1) + ' dB',
        ]) {
          const span = document.createElement('span')
          span.textContent = value
          line.append(span)
        }
        $('arrivals').append(line)
      }
      $('roomStatus').textContent =
        paths[0].distance_m.toFixed(2) + ' m direct · levels relative to direct sound'
      enabled(true)
    } catch (e) {
      if (id === revision) $('roomStatus').textContent = e.message
    }
  }, 100)
}
function download(blob, ext) {
  const link = document.createElement('a')
  link.download = 'Soundlab-room.' + ext
  link.href = URL.createObjectURL(blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 3000)
}
$('writeRoom').onclick = () =>
  download(new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' }), 'json')
$('writeResponse').onclick = async () => {
  try {
    download(await (await post('room-ir', draft)).blob(), 'wav')
  } catch (e) {
    $('roomStatus').textContent = e.message
  }
}
$('readRoom').onclick = () => $('roomFile').click()
$('roomFile').onchange = async (e) => {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  const id = ++revision
  enabled(false)
  try {
    if (file.size > 65536) throw Error('Choose a room JSON file.')
    const next = JSON.parse(await file.text())
    await post('room', next)
    if (id !== revision) return
    draft = next
    update(true)
  } catch (err) {
    if (id === revision) {
      update(true)
      $('roomError').hidden = false
      $('roomError').textContent = 'Could not load this room. ' + err.message
    }
  }
}
$('discardRoom').onclick = () => dialog.close()
$('applyRoom').onclick = () => {
  dialog.close()
  commit(structuredClone(draft))
}
dialog.onclose = () => {
  revision++
  clearTimeout(debounce)
  drag = null
}
export function editRoom(room, apply) {
  draft = structuredClone(room)
  commit = apply
  dialog.showModal()
  update(true)
}
