import { tapRecorder } from './capture.js'
import { materialShelf } from './materials.js'
import { editRoom } from './room.js'
import { collection } from '/collection.js'
import * as T from 'three'
import { OrbitControls } from '/OrbitControls.js'
const $ = (id) => document.getElementById(id)
const fields = [
  'material',
  'size_mm',
  'wall_mm',
  'crease_n',
  'shell',
  'sealed',
  'detail',
  'speed',
  'striker',
]
const colors = {
  brass: 0xc68a32,
  ceramic: 0x367f91,
  glass: 0x62a486,
  steel: 0x798998,
  aluminium: 0xc4cad1,
  oak: 0xab653d,
  pine: 0xd8a060,
  plastic: 0xdf633c,
  cardboard: 0xbb8858,
  concrete: 0x83807b,
  rubber: 0x303335,
  diamond: 0xc3deee,
}
const scene = new T.Scene(),
  view = $('view'),
  camera = new T.PerspectiveCamera(34, 1, 0.01, 50)
const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
view.append(renderer.domElement)
const controls = new OrbitControls(camera, renderer.domElement)
controls.enablePan = false
controls.minDistance = 0.7
controls.maxDistance = 6
function draw() {
  renderer.render(scene, camera)
}
controls.addEventListener('change', draw)
function home() {
  camera.position.set(0.88, 1.1, 1.76).multiplyScalar(Math.max(1, 1 / camera.aspect))
  controls.update()
  draw()
}
$('home').onclick = home
new ResizeObserver(() => {
  camera.aspect = view.clientWidth / view.clientHeight
  camera.updateProjectionMatrix()
  renderer.setSize(view.clientWidth, view.clientHeight)
  if (!camera.position.length()) home()
  else draw()
}).observe(view)
const light = new T.DirectionalLight(0xfff7e9, 2.6),
  edge = new T.DirectionalLight(0xfff9e8, 2)
light.position.set(-3, 6, 4)
edge.position.set(2, 2, -3)
const surface = new T.Mesh(
  new T.BufferGeometry(),
  new T.MeshStandardMaterial({ side: T.DoubleSide }),
)
const marker = new T.Mesh(
  new T.SphereGeometry(0.018),
  new T.MeshBasicMaterial({ color: 0xff6030, depthTest: false }),
)
marker.renderOrder = 2
scene.add(surface, light, edge, new T.HemisphereLight(0xfffbee, 0xa8a797, 1.55), marker)
let recipe,
  busy = false,
  wav,
  sound,
  audio,
  metadata
function status(s, error = false) {
  $('status').textContent = s
  $('status').classList.toggle('error', error)
}
async function task(label, fn) {
  if (busy) return
  busy = true
  status(label)
  const buttons = document.querySelectorAll(
    'button:not(#home):not(#wav),fieldset,#mode,#scene,#words',
  )
  buttons.forEach((el) => (el.disabled = true))
  try {
    await fn()
  } catch (error) {
    status(error.message, true)
  } finally {
    busy = false
    buttons.forEach((el) => (el.disabled = false))
  }
}
async function post(path, body, signal) {
  const res = await fetch('/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(await res.text())
  return res
}
const {
  recipes,
  materials,
  material_defaults: materialDefaults,
  contacts,
  controls: toolDefinitions,
  rooms: spaces,
  examples = [],
} = await (await fetch('/library')).json()
$('examples').hidden = !examples.length
for (const link of $('examples').querySelectorAll('a'))
  link.hidden = !examples.includes(link.pathname)
for (const m of materials) {
  $('material').add(new Option(m, m))
  $('skinMaterial').add(new Option(m, m))
}
$('skinMaterial').onchange = () => {
  const material = $('skinMaterial').value
  if (material) {
    const thickness_mm =
      recipe.facing?.thickness_mm ?? Math.max(0.01, +(recipe.wall_mm / 10).toFixed(3))
    recipe.facing = { material, thickness_mm }
    $('skinMm').value = thickness_mm
  } else delete recipe.facing
  invalidate()
}
$('skinMm').oninput = () => {
  recipe.facing.thickness_mm = $('skinMm').valueAsNumber
  invalidate()
}
for (const c of contacts)
  $('striker').add(
    new Option({ rod: 'Steel rod', floor: 'Concrete floor', mallet: 'Rubber mallet' }[c] || c, c),
  )
$('striker').add(new Option('Door stop + latch', 'latch'))
$('striker').add(new Option('Wooden piece', 'peg'))
$('striker').add(new Option('Footstep · full stance', 'gait'))
$('striker').add(new Option('Footstep · two impacts', 'step'))
$('striker').add(new Option('Drop on floor', 'drop'))
$('striker').add(new Option('Rolling steel ball', 'roll'))
$('striker').add(new Option('Loose steel bead', 'rattle'))
$('striker').add(new Option('Fine rub', 'rub'))
$('striker').add(new Option('Coarse scrape', 'scrape'))
const pairs = document.createElement('optgroup')
pairs.label = 'Collide with'
recipes.forEach((r, i) => pairs.append(new Option(r.name, 'pair' + i)))
$('striker').append(pairs)
const presets = await (await fetch('/materials')).json()
const tools = new Map(toolDefinitions)
function showTool() {
  const name = recipe.striker
  const panel = $('toolFields')
  panel.replaceChildren()
  for (const field of tools.get(name) || []) {
    const label = document.createElement('label')
    const box = document.createElement('div')
    const input = document.createElement('input')
    Object.assign(input, {
      id: 'tool-' + field.key,
      type: 'number',
      min: field.min,
      max: field.max,
      step: field.key === 'seed' ? '1' : 'any',
      value:
        recipe.contacts?.[name]?.[field.key] ??
        materialDefaults?.[recipe.material]?.[name]?.[field.key] ??
        field.default,
      title: field.min + '–' + field.max + ' ' + field.unit,
    })
    input.oninput = () => {
      recipe.contacts ??= {}
      recipe.contacts[name] ??= {}
      recipe.contacts[name][field.key] = input.valueAsNumber
      invalidate()
    }
    box.append(input, ' ' + field.unit)
    label.append(field.label, box)
    panel.append(label)
  }
  $('fall').hidden = name !== 'drop'
}
$('resetTool').onclick = () => {
  if (recipe.contacts) {
    delete recipe.contacts[recipe.striker]
    if (!Object.keys(recipe.contacts).length) delete recipe.contacts
  }
  showTool()
  invalidate()
}
$('heightCm').oninput = () => {
  const h = $('heightCm').valueAsNumber
  recipe.speed = Math.sqrt((2 * 9.80665 * h) / 100)
  $('speed').value = recipe.speed
  invalidate()
}
let materialLabel = ''
const keys = ['young_gpa', 'density_kg_m3', 'loss']
function showProperties() {
  showTool()
  const properties = recipe.properties || presets[recipe.material]
  for (const key of keys) $(key).value = +properties[key].toPrecision(9)
  $('properties').querySelector('summary').textContent = recipe.properties
    ? 'Custom material'
    : 'Material properties'
}
for (const key of keys)
  $(key).oninput = () => {
    materialLabel = ''
    recipe.properties = {
      ...(recipe.properties || presets[recipe.material]),
      [key]: Number($(key).value),
    }
    $('properties').querySelector('summary').textContent = 'Custom material'
    invalidate()
  }
$('resetMaterial').onclick = () => {
  materialLabel = ''
  delete recipe.properties
  showProperties()
  invalidate()
}
$('measure').onclick = () => $('recording').click()
$('recording').onchange = () => {
  const [file] = $('recording').files
  $('recording').value = ''
  if (file) measureTap(file)
}
tapRecorder(stopPreview, measureTap)
let recordedPeaks = null
$('closePeaks').onclick = () => $('comparison').close()
$('comparePeaks').onclick = () =>
  task('Comparing resonances…', async () => {
    const selected = $('peaks').value
    const anchor = selected === '' ? null : Number(selected)
    const report = await (await post('compare-peaks', [recipe, recordedPeaks, anchor])).json()
    const count = report.scored
      ? report.matched + ' of ' + report.scored + ' peaks matched'
      : 'No peaks above the reference'
    $('peakScore').textContent =
      count +
      ' · ' +
      report.mode_count +
      ' modes through ' +
      Math.round(report.highest_hz) +
      ' Hz' +
      (report.limited ? ' · Mode limit reached' : '')
    const table = $('peakMatches')
    table.replaceChildren()
    for (const { recording: p, model: m, kind } of report.rows) {
      const row = table.insertRow()
      row.dataset.kind = kind
      for (const text of [
        p.hz.toFixed(1),
        m ? m.hz.toFixed(1) : '—',
        kind === 'reference'
          ? 'Reference'
          : kind === 'below reference'
            ? 'Below'
            : m
              ? m.error_percent.toFixed(2) + '%'
              : 'No match',
        p.t60_seconds?.toFixed(3) || '—',
        m?.t60_seconds?.toFixed(3) || '—',
      ]) {
        row.insertCell().textContent = text
      }
    }
    $('comparison').showModal()
    $('savePeaks').onclick = () =>
      download(
        new Blob([JSON.stringify({ recipe, report }, null, 2)], { type: 'application/json' }),
        '-resonances.json',
      )
    status(count)
  })
function measureTap(file) {
  task('Measuring resonances…', async () => {
    recordedPeaks = null
    $('comparePeaks').hidden = $('peaks').hidden = $('caution').hidden = true
    if (file.size > 16 * 1024 * 1024) throw Error('Recording exceeds 16 MiB')
    const res = await fetch('/measure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    })
    if (!res.ok) throw Error(await res.text())
    const peaks = await res.json()
    $('peaks').replaceChildren(
      new Option('Select a measured peak', ''),
      ...peaks.map(
        (p, i) =>
          new Option(
            p.hz.toFixed(1) +
              ' Hz · ' +
              (p.t60_seconds ? p.t60_seconds.toFixed(3) + ' s' : 'no decay estimate'),
            i,
          ),
      ),
    )
    $('peaks').onchange = () => {
      const p = peaks[$('peaks').value]
      $('first_hz').value = p?.hz.toFixed(2) || ''
      $('t60').value = p?.t60_seconds?.toFixed(4) || ''
    }
    recordedPeaks = peaks
    $('comparePeaks').hidden = $('peaks').hidden = $('caution').hidden = false
    status(peaks.length + ' candidate resonances. Select the first mode to fit.')
  })
}
$('wallFit').onclick = () =>
  task('Estimating wall thickness…', async () => {
    const fit = await (await post('wall', [recipe, Number($('grams').value) / 1000])).json()
    recipe.wall_mm = fit.wall_mm
    $('wall_mm').value = fit.wall_mm
    invalidate()
    status(
      'Estimated wall ' +
        fit.wall_mm.toFixed(2) +
        ' mm · predicted ' +
        Math.round(fit.mass_kg * 1000) +
        ' g. Strike to check.',
    )
  })
$('fit').onclick = () =>
  task('Fitting bulk properties…', async () => {
    const m = {
      first_hz: Number($('first_hz').value),
      mass_kg: $('grams').value ? Number($('grams').value) / 1000 : null,
      t60_seconds: $('t60').value ? Number($('t60').value) : null,
    }
    materialLabel = ''
    recipe.properties = await (await post('fit', [recipe, m])).json()
    showProperties()
    invalidate()
    status('Fit applied. Strike to check the result.')
  })
$('saveMaterial').onclick = () =>
  task('Checking material…', async () => {
    await post('mesh', recipe)
    const material = {
      type: 'soundlab-material-1',
      material: recipe.material,
      properties: recipe.properties || presets[recipe.material],
    }
    download(
      new Blob([JSON.stringify(material, null, 2)], { type: 'application/json' }),
      '-material.json',
    )
    status('Import this material JSON to apply it to another object.')
  })
const rooms = Object.fromEntries(spaces)
$('space').onchange = () => {
  if ($('space').value === 'Custom') return
  $('space').querySelector('[value="Custom"]')?.remove()
  $('distance').disabled = false
  const room = rooms[$('space').value]
  if (room) {
    recipe.room = structuredClone(room)
  } else delete recipe.room
  invalidate()
}
$('editRoom').onclick = () => {
  stopPreview()
  editRoom(recipe.room || rooms.Studio, (room) => {
    recipe.room = room
    $('space').querySelector('[value="Custom"]')?.remove()
    $('space').add(new Option('Custom', 'Custom'))
    $('space').value = 'Custom'
    $('distance').disabled = true
    invalidate()
  })
}
$('distance').oninput = () => {
  recipe.room.listener[0] = recipe.room.source[0] + Number($('distance').value)
  invalidate()
}
$('ir').onclick = () =>
  task('Calculating reflections…', async () => {
    download(await (await post('ir', recipe)).blob(), '-response.wav')
    status('Room response · 48 kHz float · includes direct sound')
  })
let buffer,
  monitorGain,
  peak = 0
function previewGain() {
  if (!monitorGain) return
  const target = $('match').checked ? 0.35 / Math.max(peak, 1e-6) : 1
  monitorGain.gain.setTargetAtTime(target, audio.currentTime, 0.008)
}
$('match').onchange = previewGain
function stopPreview() {
  if (!sound) return
  $('play').classList.remove('sounding')
  sound.stop()
  sound = null
  if ($('play').dataset.resume) {
    $('play').textContent = $('play').dataset.resume
    delete $('play').dataset.resume
  }
}
function invalidate() {
  $('playError').hidden = true
  stopPreview()
  if (grid) closeInspection()
  $('warnings').hidden = true
  $('foldControls').hidden = !recipe.shell
  const skin = recipe.facing
  $('skinFields').hidden = !skin
  $('skinMaterial').value = skin?.material || ''
  if (skin) {
    const core = recipe.wall_mm - 2 * skin.thickness_mm
    const valid = core >= 0.05 - 1e-9 && skin.thickness_mm >= 0.01
    $('coreSize').textContent = valid
      ? +core.toFixed(4) + ' mm ' + recipe.material + ' core'
      : 'Leave at least 0.05 mm for the core.'
    $('crossSection').hidden = !valid
    for (const [i, part] of [...$('crossSection').children].entries()) {
      part.style.backgroundColor =
        '#' + colors[i === 1 ? recipe.material : skin.material].toString(16).padStart(6, '0')
      part.style.flexGrow = i === 1 ? core : skin.thickness_mm
    }
  }
  $('microphone').hidden = !recipe.receiver
  if (recipe.receiver)
    $('micPosition').textContent = 'Mic · ' + recipe.receiver.map((v) => v.toFixed(2)).join(', ')
  const room = recipe.room
  $('channelCount').textContent = room?.stereo ? 'stereo' : 'mono'
  $('listener').hidden = !room
  $('peakLabel').textContent = room ? 'Listener peak' : 'Peak at 1 m'
  if (room) {
    $('distance').hidden = $('distance').disabled
    $('distance').max = room.size[0] - room.source[0] - 0.1
    $('distance').value = room.listener[0] - room.source[0]
    $('metres').textContent =
      Math.hypot(...room.listener.map((v, i) => v - room.source[i])).toFixed(1) + ' m'
  }
  $('wav').textContent = room ? '↓ Wet WAV' : '↓ WAV'

  $('play').textContent =
    '▶  ' +
    ({
      pair: 'Collide',
      step: 'Step',
      gait: 'Step',
      latch: 'Close',
      drop: 'Drop',
      rattle: 'Rattle',
      roll: 'Roll',
      rub: 'Rub',
      scrape: 'Scrape',
    }[recipe.striker] || 'Strike')
  $('pack').textContent =
    '↓ ' +
    ({
      pair: 'Mix + stems',
      step: '3 steps',
      gait: '3 steps',
      latch: '3 closures',
      peg: '3 strikes',
      drop: '3 drops',
      rattle: '3 rattles',
      roll: '3 loops',
      rub: '6 loops',
      scrape: '6 loops',
    }[recipe.striker] || '12-hit pack')
  $('monitor').hidden = true
  buffer = null
  wav = metadata = null
  $('wav').disabled = true
  for (const id of ['mass', 'pitch', 'contact', 'peak']) $(id).textContent = '—'
  if (document.activeElement !== $('heightCm'))
    $('heightCm').value = +((50 * recipe.speed ** 2) / 9.80665).toFixed(4)
  $('tool').querySelector('summary').textContent = recipe.contacts?.[recipe.striker]
    ? 'Custom contact'
    : 'Contact properties'
  $('speedValue').textContent = recipe.speed.toFixed(2) + ' m/s'
  surface.material.color.setHex(colors[skin?.material || recipe.material])
  surface.material.roughness = ['ceramic', 'glass', 'steel', 'diamond'].includes(
    skin?.material || recipe.material,
  )
    ? 0.23
    : 0.65
  marker.position.fromArray(recipe.point)
  draw()
  status('Strike to render this recipe.')
}
const dimensions = ['dimX', 'dimY', 'dimZ'].map($)
function showDimensions() {
  const size = surface.geometry.boundingBox.getSize(new T.Vector3()).toArray()
  dimensions.forEach((input, i) => {
    input.value = +(size[i] * recipe.size_mm).toFixed(4)
    input.dataset.original = input.value
    input.disabled = size[i] === 0
  })
  $('resetShape').hidden = !recipe.proportions
}
function reshape(restore) {
  return task('Resizing the source…', async () => {
    const dims = restore
      ? null
      : dimensions.map((input) => {
          if (input.disabled || input.value === input.dataset.original) return null
          if (!input.checkValidity() || !input.value)
            throw Error('Enter each dimension in millimetres.')
          return input.valueAsNumber
        })
    if (dims && dims.every((v) => v === null)) {
      status('Edit a dimension first.')
      return
    }
    const next = await (await post('reshape', [recipe, dims])).json()
    const tris = await (await post('mesh', next)).json()
    closeCheck()
    originalMesh = null
    recipe = next
    $('size_mm').value = recipe.size_mm
    replaceSurface(tris)
    invalidate()
    status('Dimensions updated. The strike point moved with the surface.')
  })
}
$('reshape').onclick = () => reshape(false)
$('resetShape').onclick = () => reshape(true)
function replaceSurface(tris) {
  surface.geometry.dispose()
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(tris, 3))
  geo.computeVertexNormals()
  surface.geometry = geo
  geo.computeBoundingBox()
  showDimensions()
}
let originalMesh = null,
  cleanedMesh = null,
  issues = null
function closeCheck() {
  $('meshReport').hidden = true
  if (issues) {
    scene.remove(issues)
    issues.geometry.dispose()
    issues.material.dispose()
    issues = null
    draw()
  }
}
$('dismissCheck').onclick = closeCheck
async function showCheck() {
  const report = await (await post('check-mesh', recipe)).json()
  closeCheck()
  if (grid) closeInspection()
  cleanedMesh = report.cleaned
  $('cleanMesh').hidden = !cleanedMesh
  $('restoreMesh').hidden = !originalMesh
  $('meshCounts').textContent = [
    report.triangles + ' triangles',
    ...(report.pieces ? [report.pieces + ' connected parts'] : []),
    report.boundaries + ' open edges',
    report.conflicts + ' winding conflicts',
    report.junctions + ' nonmanifold edges',
    report.duplicates + ' duplicates',
    report.degenerate + ' zero-area faces',
  ].join(' · ')
  const advice = []
  if (report.segments.length) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(report.segments.flat(), 3))
    issues = new T.LineSegments(geo, new T.LineBasicMaterial({ color: 0xfd3465, depthTest: false }))
    issues.renderOrder = 3
    scene.add(issues)
    draw()
    advice.push('Pink marks open or inconsistent edges, up to 5,000.')
  }
  if (report.boundaries)
    advice.push('Open edges can be intentional on a sheet. Check wall thickness.')
  if (report.blocked) advice.push(report.blocked)
  if (cleanedMesh)
    advice.push(
      'Cleanup removes duplicate and zero-area triangles and reverses ' +
        report.reversed +
        ' faces. It leaves holes open.',
    )
  if (!advice.length)
    advice.push('No edge conflicts detected. Check scale and wall thickness before rendering.')
  $('meshAdvice').textContent = advice.join(' ')
  $('meshReport').hidden = false
  $('meshReport').scrollIntoView({ block: 'nearest' })
  status('Source mesh checked.')
}
$('checkMesh').onclick = () => task('Checking source mesh…', showCheck)
function switchMesh(obj, undo) {
  return task('Updating mesh…', async () => {
    const next = { ...recipe, ...(undo ? obj : { obj, proportions: undefined }) }
    const tris = await (await post('mesh', next)).json()
    originalMesh = undo ? null : { obj: recipe.obj, proportions: recipe.proportions }
    recipe = next
    replaceSurface(tris)
    invalidate()
    await showCheck()
  })
}
$('cleanMesh').onclick = () => switchMesh(cleanedMesh, false)
$('restoreMesh').onclick = () => switchMesh(originalMesh, true)
function load(r, index, label = 'IMPORTED', entry = null) {
  return task('Preparing surface…', async () => {
    const tris = await (await post('mesh', r)).json()
    rememberEdits()
    activeEntry = entry
    if (!entry && imported.length) $('scene').value = ''
    materialLabel = ''
    recipe = structuredClone(r)
    $('skinMm').value = recipe.facing?.thickness_mm ?? ''
    showProperties()
    recordedPeaks = null
    $('comparePeaks').hidden = $('peaks').hidden = $('caution').hidden = true
    for (const id of ['first_hz', 'grams', 't60']) $(id).value = ''

    $('space').querySelector('[value="Custom"]')?.remove()
    const space = r.room?.stereo
      ? null
      : r.room
        ? Object.keys(rooms).find(
            (k) =>
              JSON.stringify(rooms[k].size) === JSON.stringify(r.room.size) &&
              JSON.stringify(rooms[k].absorption) === JSON.stringify(r.room.absorption),
          )
        : 'Dry'
    if (!space) $('space').add(new Option('Custom', 'Custom'))
    $('space').value = space || 'Custom'
    $('distance').disabled = Boolean(
      r.room &&
      (!space ||
        r.room.source.some((v, i) => v !== rooms[space].source[i]) ||
        r.room.listener.slice(1).some((v, i) => v !== r.room.source[i + 1]) ||
        r.room.listener[0] - r.room.source[0] < 0.5),
    )
    closeCheck()
    originalMesh = null
    replaceSurface(tris)
    $('name').textContent = r.name
    $('label').textContent =
      index === undefined ? label : String(index + 1).padStart(2, '0') + ' / ' + recipes.length
    for (const [i, b] of [...$('shelf').children].entries())
      b.classList.toggle('active', i === index)
    for (const key of fields) $(key).value = r[key] ?? (key === 'crease_n' ? 0 : false)
    $('striker').querySelector('[value="pair"]')?.remove()
    if (r.partner) {
      $('striker').add(new Option('Saved · ' + r.partner.name, 'pair'))
      $('striker').value = 'pair'
    }
    home()
    invalidate()
  })
}
$('describe').onsubmit = async (e) => {
  e.preventDefault()
  if (busy || !recipe) return
  let next
  await task('Reading description…', async () => {
    next = await (await post('describe', [recipe, $('words').value])).json()
  })
  if (next) {
    const sameSource = activeEntry && next.obj === recipe.obj
    await load(next, undefined, 'CUSTOM', sameSource ? activeEntry : null)
    $('words').value = ''
  }
}
recipes.forEach((r, i) => {
  const button = document.createElement('button')
  button.textContent = r.name
  button.onclick = () => load(r, i)
  $('shelf').append(button)
})
for (const key of fields)
  $(key).oninput = () => {
    const el = $(key)
    recipe[key] =
      key === 'detail' || key === 'shell' || key === 'sealed'
        ? el.value === 'true'
        : el instanceof HTMLInputElement
          ? Number(el.value)
          : el.value
    if (key === 'size_mm') showDimensions()
    if (key === 'shell' && !recipe.shell) {
      delete recipe.facing
      recipe.sealed = false
      $('sealed').value = 'false'
      recipe.crease_n = 0
      $('crease_n').value = 0
    }
    if (key === 'material') {
      materialLabel = ''
      delete recipe.properties
      showProperties()
    }
    if (key === 'striker') {
      if (el.value.startsWith('pair')) {
        if (el.value !== 'pair')
          recipe.partner = structuredClone(recipes[Number(el.value.slice(4))])
        recipe.striker = 'pair'
      } else {
        delete recipe.partner
        el.querySelector('[value="pair"]')?.remove()
      }
      showTool()
    }
    invalidate()
  }
function describe(m) {
  $('warnings').hidden = !m.warnings?.length
  $('warnings').textContent = m.warnings?.join(' ') || ''
  $('pitch').title = m.first_t60
    ? 'First mode decay to −60 dB: ' + m.first_t60.toFixed(3) + ' s'
    : 'No audible resonance'

  $('mass').textContent =
    m.mass_kg < 1 ? Math.round(m.mass_kg * 1000) + ' g' : m.mass_kg.toFixed(2) + ' kg'
  $('pitch').textContent = m.first_hz ? Math.round(m.first_hz) + ' Hz' : '—'
  $('contact').textContent = m.contact_ms.toFixed(2) + ' ms'
  $('peak').textContent = m.peak_db.toFixed(1) + ' dB'
  const limit = m.limited ? ' · Mode limit reached' : ''
  const event = m.loop
    ? '2 s loop · '
    : m.partner_mass_kg
      ? 'With ' + recipe.partner.name + ' · '
      : ['drop', 'rattle', 'step', 'latch', 'gait'].includes(recipe.striker)
        ? m.impact_times.length + ' impacts · '
        : ''
  status(
    event +
      (m.modes ? m.modes + ' modes to ' + Math.round(m.last_hz) + ' Hz' : 'Rigid contact') +
      ' · ' +
      m.cube_mm.toFixed(1) +
      (m.shell ? ' mm facets · ' : ' mm grid · ') +
      (m.cached ? 'Cached solve' : m.solve_seconds.toFixed(2) + ' s solve') +
      limit +
      (m.clipped ? ' · Clipped, lower speed' : ''),
    m.clipped,
  )
}
async function deadline(promise, ms, message) {
  let timer
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(message)), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
async function play() {
  if (busy || !recipe) return
  if (sound?.loop) return stopPreview()
  const button = $('play')
  const action = button.textContent
  $('playError').hidden = true
  // Repeated taps on an already decoded sound can start in the gesture itself.
  if (buffer && audio?.state === 'running') {
    startPreview()
    return
  }
  await task('Rendering sound…', async () => {
    try {
      if (!audio || audio.state === 'closed') audio = new AudioContext()
      if (audio.state !== 'running') {
        button.textContent = 'Starting audio…'
        try {
          await deadline(audio.resume(), 2500, 'Audio did not start. Tap again to retry.')
        } catch (error) {
          audio.close().catch(() => {})
          audio = null
          throw error
        }
      }
      if (!wav) {
        button.textContent = 'Rendering…'
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 90000)
        try {
          const res = await post('hit', recipe, controller.signal)
          metadata = JSON.parse(res.headers.get('X-Soundlab'))
          wav = await res.blob()
        } catch (error) {
          if (controller.signal.aborted) throw Error('Render timed out. Try Preview resolution.')
          throw error
        } finally {
          clearTimeout(timer)
        }
      }
      if (!buffer) {
        button.textContent = 'Decoding…'
        buffer = await deadline(
          audio.decodeAudioData(await wav.arrayBuffer()),
          8000,
          'Audio decoding timed out. Tap to retry.',
        )
        peak = 0
        for (let ch = 0; ch < buffer.numberOfChannels; ch++)
          for (const x of buffer.getChannelData(ch)) peak = Math.max(peak, Math.abs(x))
        $('monitor').hidden = false
        $('decay').textContent = metadata.first_t60
          ? 'First mode decay · ' + metadata.first_t60.toFixed(3) + ' s to −60 dB'
          : 'Rigid impact'
      }
      if (metadata.cavity_litres)
        $('decay').textContent =
          $('decay').textContent.split(' · Air ')[0] +
          ' · Air ' +
          metadata.cavity_litres.toFixed(2) +
          ' L'
      button.textContent = action
      startPreview()
      $('wav').disabled = false
      describe(metadata)
    } catch (error) {
      button.textContent = action
      $('playError').textContent = error.message
      $('playError').hidden = false
      throw error
    }
  })
}
function startPreview() {
  stopPreview()
  sound = audio.createBufferSource()
  sound.buffer = buffer
  sound.loop = metadata.loop
  if (sound.loop) {
    $('play').dataset.resume = $('play').textContent
    $('play').textContent = '■ Stop'
  }
  monitorGain = audio.createGain()
  monitorGain.gain.value = $('match').checked ? 0.35 / Math.max(peak, 1e-6) : 1
  sound.connect(monitorGain).connect(audio.destination)
  const active = sound
  active.onended = () => {
    if (sound === active) {
      sound = null
      $('play').classList.remove('sounding')
    }
  }
  sound.start()
  $('play').classList.add('sounding')
}
$('halt').onclick = stopPreview
// Use the same touch gesture as a direct strike on the mesh. Browsers may
// also synthesize a click after touch release. Keep keyboard activation.
let lastTouch = -Infinity
$('play').addEventListener('pointerup', (event) => {
  if (event.pointerType !== 'touch' || !event.isPrimary || $('play').disabled) return
  const rect = $('play').getBoundingClientRect()
  if (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  )
    return
  lastTouch = performance.now()
  play()
})
$('play').onclick = (event) => {
  if (event.detail && performance.now() - lastTouch < 600) return
  play()
}
$('hearView').onclick = () => {
  recipe.receiver = camera.position.clone().normalize().toArray()
  invalidate()
  play()
}
$('resetMic').onclick = () => {
  delete recipe.receiver
  invalidate()
}
let start
view.addEventListener('pointerdown', (e) => {
  start = e
})
view.addEventListener('pointerup', (e) => {
  if (
    !recipe ||
    busy ||
    grid ||
    !start ||
    e.button !== 0 ||
    Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 4
  )
    return
  const box = view.getBoundingClientRect(),
    ray = new T.Raycaster()
  ray.setFromCamera(
    new T.Vector2(
      (2 * (e.clientX - box.x)) / box.width - 1,
      1 - (2 * (e.clientY - box.y)) / box.height,
    ),
    camera,
  )
  const [hit] = ray.intersectObject(surface)
  if (hit) {
    recipe.point = hit.point.toArray()
    invalidate()
    play()
  }
})
function download(blob, ext) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = recipe.name + '-' + recipe.material + ext
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
$('wav').onclick = () => download(wav, '.wav')
$('save').onclick = () =>
  task('Validating recipe…', async () => {
    await post('mesh', recipe)
    download(new Blob([JSON.stringify(recipe, null, 2)], { type: 'application/json' }), '.json')
    status('Recipe saved with its source mesh.')
  })
$('unreal').onclick = () =>
  task('Baking Unreal Editor bank…', async () => {
    download(await (await post('unreal', recipe)).blob(), '-Unreal.zip')
    status('Unreal bank ready · extract and read README.txt for import instructions')
  })
$('pack').onclick = () =>
  task('Rendering variations…', async () => {
    download(await (await post('pack', recipe)).blob(), '.zip')
    status(
      'Dry pack ready · ' +
        (recipe.partner
          ? 'Mix and two stems'
          : recipe.striker === 'latch'
            ? 'Door latch'
            : ['step', 'gait'].includes(recipe.striker)
              ? 'Footsteps'
              : recipe.striker === 'peg'
                ? 'Wooden piece'
                : recipe.striker === 'drop'
                  ? 'Floor drops'
                  : recipe.striker === 'rattle'
                    ? 'Loose bead'
                    : recipe.striker === 'roll'
                      ? 'Rolling ball'
                      : ['rub', 'scrape'].includes(recipe.striker)
                        ? '2 textures'
                        : '4 contacts') +
        ' × 3 speeds · recipe and manifest included',
    )
  })
$('usd').onclick = () =>
  task('Exporting object…', async () => {
    download(await (await post('usd', recipe)).blob(), '.usda')
    status('Exported primary mesh and material. Save recipe for the full event.')
  })
let sceneRows = []
let imported = []
$('saveScene').onclick = () =>
  task('Checking scene recipes…', async () => {
    rememberEdits()
    const project = {
      type: 'soundlab-scene-1',
      selected: Math.max(0, imported.indexOf(activeEntry)),
      rows: sceneRows,
    }
    await post('project', project)
    download(new Blob([JSON.stringify(project)], { type: 'application/json' }), '-Scene.json')
    status('Scene saved with all source meshes and edits.')
  })
for (const [id, route, format] of [
  ['bakeScene', 'scene', 'Unreal'],
  ['wavScene', 'scene-wav', 'WAV'],
]) {
  $(id).onclick = () =>
    task('Baking ' + imported.length + ' props…', async () => {
      rememberEdits()
      const file = await (await post(route, sceneRows)).blob()
      download(file, '-' + format + '-Scene.zip')
      status(format + ' scene ready. Read scene.json for bank folders and any skipped meshes.')
    })
}
let activeEntry = null
function rememberEdits() {
  if (activeEntry) activeEntry.outcome.Ok = structuredClone(recipe)
}
async function pickEntry(index) {
  const entry = imported[index]
  await load(entry.outcome.Ok, undefined, 'IMPORTED', entry)
}
$('scene').onchange = () => pickEntry(Number($('scene').value))
function openScene(rows, selected) {
  const failed = rows.filter((e) => e.outcome.Err)
  const valid = rows.filter((e) => e.outcome.Ok)
  if (!valid.length) throw Error(failed[0]?.outcome.Err || 'No usable mesh')
  sceneRows = rows
  imported = valid
  const placeholder = new Option('Return to imported scene…', '')
  placeholder.disabled = true
  $('scene').replaceChildren(placeholder, ...imported.map((r, i) => new Option(r.path, i)))
  $('scene').value = String(selected)
  $('sceneTools').hidden = false
  $('skipped').hidden = !failed.length
  $('skipped').textContent =
    failed.length + ' skipped · ' + failed.map((e) => e.outcome.Err).join(' · ')
  return pickEntry(selected)
}
$('open').onclick = () => $('file').click()
$('file').onchange = async (e) => {
  const [file] = e.target.files
  if (!file) return
  e.target.value = ''
  try {
    if (file.size > 16 * 1024 * 1024) throw Error('File exceeds 16 MiB')
    const gltf = /\.(glb|gltf)$/i.test(file.name)
    if (gltf || /\.usd[ac]?$/i.test(file.name)) {
      const res = await fetch(gltf ? '/import-gltf' : '/import-usd', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file,
      })
      if (!res.ok) throw Error(await res.text())
      return openScene(await res.json(), 0)
    }
    const text = await file.text()
    if (/\.json$/i.test(file.name)) {
      const data = JSON.parse(text)
      if (data.type === 'soundlab-scene-1') {
        const project = await (await post('project', data)).json()
        return openScene(project.rows, project.selected)
      }
      if (data.type === 'soundlab-material-1') {
        const next = { ...recipe, material: data.material, properties: data.properties }
        await post('mesh', next)
        recipe = next
        materialLabel = typeof data.label === 'string' ? data.label : ''
        $('material').value = recipe.material
        showProperties()
        invalidate()
        return
      }
      return load(data)
    }
    const name = file.name.replace(/\.obj$/i, '')
    await load(await (await post('import-obj', [name, text])).json())
  } catch (error) {
    status(error.message, true)
  }
}
// The mesh and solved grid share source coordinates. Only the display speed
// and displacement magnitude are exaggerated for viewing.
let grid = null,
  raf = 0
function closeInspection() {
  cancelAnimationFrame(raf)
  if (grid) {
    scene.remove(grid)
    grid.geometry.dispose()
    grid.material.dispose()
    grid = null
  }
  surface.visible = marker.visible = true
  $('inspect').textContent = 'Inspect solve'
  $('modePanel').hidden = true
  $('hint').textContent = 'Click to strike · Drag to orbit · Scroll to zoom'
  draw()
}
function inspect(index) {
  return task('Preparing vibration modes…', async () => {
    closeCheck()
    const model = await (await post('inspect', [recipe, index])).json()
    closeInspection()
    surface.visible = marker.visible = false
    $('inspect').textContent = 'Show surface'
    $('modePanel').hidden = !model.modes.length
    $('mode').replaceChildren(
      ...model.modes.map((m, i) => new Option(i + 1 + ' · ' + Math.round(m.hz) + ' Hz', i)),
    )
    $('mode').value = index
    const m = model.modes[index]
    $('hint').textContent =
      (m ? 'Slow motion · ' + m.t60.toFixed(3) + ' s decay' : 'Rigid contact') +
      ' · ' +
      model.cell_mm.toFixed(1) +
      (recipe.shell ? ' mm facets' : ' mm cells')
    const geometry = new T.BufferGeometry()
    const position = new T.Float32BufferAttribute(model.positions, 3)
    geometry.setAttribute('position', position)
    geometry.setIndex(model.quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]))
    const base = new T.Color(0xcbd5c8),
      pos = new T.Color(0xd84a17),
      neg = new T.Color(0x1355ae)
    const colors = model.normal_motion.flatMap((n) =>
      base
        .clone()
        .lerp(n < 0 ? neg : pos, Math.sqrt(Math.abs(n)))
        .toArray(),
    )
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    grid = new T.Mesh(
      geometry,
      new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide }),
    )
    scene.add(grid)
    function frame(time) {
      const phase = $('motion').checked ? Math.sin(time * 0.004) : 0
      for (let i = 0; i < position.array.length; i++) {
        position.array[i] = model.positions[i] + phase * 0.035 * model.displacement[i]
      }
      position.needsUpdate = true
      draw()
      if (m && $('motion').checked) raf = requestAnimationFrame(frame)
    }
    $('motion').onchange = () => {
      cancelAnimationFrame(raf)
      frame(performance.now())
    }
    frame(performance.now())
    $('warnings').hidden = !model.warnings.length
    $('warnings').textContent = model.warnings.join(' ')
    status(
      model.cells +
        (recipe.shell ? ' facets' : ' cells') +
        ' · Blue and orange mark opposite directions of surface movement.',
    )
  })
}
$('motion').checked = !matchMedia('(prefers-reduced-motion: reduce)').matches
$('inspect').onclick = () => (grid ? closeInspection() : inspect(0))
$('mode').onchange = () => inspect(Number($('mode').value))

if (location.hash.startsWith('#recipe=')) {
  try {
    const bytes = Uint8Array.from(atob(location.hash.slice(8)), (c) => c.charCodeAt(0))
    const entry = JSON.parse(new TextDecoder().decode(bytes))
    await load(entry, undefined, 'LISTENING DESK')
    if (!recipe) throw Error('Invalid example')
  } catch {
    await load(recipes[0], 0)
    status('Could not open this example. Import the downloaded recipe instead.', true)
  }
} else {
  await load(recipes[0], 0)
}

collection({ current: () => recipe, load, post, stop: stopPreview })

// Audition two resolutions of the current recipe without changing the saved event.
let comparisonSound, comparisonReport
$('closeRes').onclick = () => $('resolutions').close()
$('resolutions').onclose = () => comparisonSound?.stop()
$('resReport').onclick = () =>
  download(
    new Blob([JSON.stringify(comparisonReport, null, 2)], { type: 'application/json' }),
    '-comparison.json',
  )
$('useDetail').onclick = () => {
  $('resolutions').close()
  $('detail').value = 'true'
  $('detail').dispatchEvent(new Event('input'))
}
$('compareRes').onclick = async () => {
  if (busy) return
  stopPreview()
  const dialog = $('resolutions')
  $('resTable').replaceChildren()
  $('resReport').hidden = $('useDetail').hidden = true
  $('resNote').textContent = 'Solving preview…'
  dialog.showModal()
  const snapshot = structuredClone(recipe)
  const results = []
  await task('Comparing resolutions…', async () => {
    $('closeRes').disabled = false
    try {
      for (const detail of [false, true]) {
        if (!dialog.open) return
        const label = detail ? 'Detailed' : 'Preview'
        $('resNote').textContent = 'Solving ' + label.toLowerCase() + '…'
        const res = await post('hit', { ...snapshot, detail })
        const info = JSON.parse(res.headers.get('X-Soundlab'))
        const data = await res.arrayBuffer()
        results.push(info)
        const card = document.createElement('div')
        const h = document.createElement('h3')
        h.textContent = label
        card.append(h)
        for (const row of [
          info.mass_kg.toPrecision(4) + ' kg',
          info.first_hz ? info.first_hz.toFixed(1) + ' Hz' : 'Rigid contact',
          info.peak_db.toFixed(1) + ' dB peak',
          info.cells + (info.shell ? ' facets' : ' cells'),
          info.modes + ' modes' + (info.limited ? ' (limit)' : ''),
          ...info.warnings,
        ]) {
          const line = document.createElement('p')
          line.textContent = row
          card.append(line)
        }
        const hear = document.createElement('button')
        hear.textContent = '▶ ' + label
        hear.onclick = async () => {
          audio ??= new AudioContext()
          await audio.resume()
          const decoded = await audio.decodeAudioData(data.slice(0))
          if (!dialog.open) return
          comparisonSound?.stop()
          comparisonSound = audio.createBufferSource()
          comparisonSound.buffer = decoded
          comparisonSound.connect(audio.destination)
          comparisonSound.start()
        }
        card.append(hear)
        $('resTable').append(card)
      }
      const [a, b] = results
      const change = (x, y) => ((y / x - 1) * 100).toFixed(1) + '%'
      $('resNote').textContent =
        'Detailed vs preview · mass ' +
        change(a.mass_kg, b.mass_kg) +
        (a.first_hz && b.first_hz ? ' · first mode ' + change(a.first_hz, b.first_hz) : '')
      comparisonReport = { recipe: snapshot, preview: a, detailed: b }
      $('resReport').hidden = false
      $('useDetail').hidden = recipe.detail
      status('Compared preview and detailed solves.')
    } catch (e) {
      $('resNote').textContent = e.message
      throw e
    }
  })
  if (results.length !== 2 && dialog.open === false) status('Comparison closed.')
}

function matchingMeshes() {
  if (!activeEntry) return []
  return imported.filter(
    (entry) => entry === activeEntry || entry.outcome.Ok.material === recipe.material,
  )
}
materialShelf({
  current: () => ({
    label: materialLabel,
    material: recipe.material,
    properties: recipe.properties || presets[recipe.material],
  }),
  validate: async (m) => {
    await post('mesh', { ...recipe, material: m.material, properties: m.properties })
  },
  matches: () => matchingMeshes().length,
  stop: stopPreview,
  apply: async (m, all) => {
    const next = { ...recipe, material: m.material, properties: m.properties }
    const targets = all ? matchingMeshes() : []
    // Validate the whole edit before applying any of it.
    await post('mesh', next)
    for (const row of targets) {
      if (row !== activeEntry)
        await post('mesh', { ...row.outcome.Ok, material: m.material, properties: m.properties })
    }
    for (const row of targets) {
      row.outcome.Ok.material = m.material
      row.outcome.Ok.properties = structuredClone(m.properties)
    }
    recipe = next
    materialLabel = m.label || ''
    $('material').value = m.material
    showProperties()
    invalidate()
    status(all ? 'Updated ' + targets.length + ' scene meshes.' : 'Applied saved material.')
  },
})
