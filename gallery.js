// All URLs are relative to the playground so the demo works under a project path.
const bench = (setup) => ['Open WebGPU bench', 'bench/?setup=' + setup]
const rows = [
  [
    'Instruments',
    'A guitar made of diamond',
    'One nylon string drives the bridge, soundboard and air inside the body. Listen for how long each body rings.',
    {
      cedar: 'Cedar',
      glass: 'Glass',
      diamond: 'Diamond top',
      all: 'All diamond',
      heavy: 'Diamond + SF₆',
    },
    bench('coupled'),
  ],
  [
    'Voice',
    'From breath to vowels',
    'Air pressure sets the vocal folds in motion. The changing shape of the throat and mouth emphasizes different frequencies. The last sound moves continuously between vowels.',
    {
      'adult-a': 'Ah',
      'adult-e': 'Eh',
      'adult-i': 'Ee',
      'adult-o': 'Oh',
      'adult-u': 'Oo',
      'adult-ai': 'Ah → Ee',
    },
  ],
  [
    'Foley',
    'Shoes, gait and ground',
    'Follow the heel, sole and toe over six steps. Change shoes and surfaces, then compare the full gait model with the early two-impact approach.',
    {
      'walk.oak.trainer': 'Trainers on oak',
      'walk.gravel.boot': 'Boots on gravel',
      'run.concrete.boot': 'Running',
    },
    ['Compare six steps', 'gait.html'],
  ],
  [
    'Foley',
    'Field recording or simulation?',
    'Compare boots recorded on gravel with a reconstruction made from oscillators and filtered noise. The full study tests six more steps.',
    { 'fit-real': 'Recording', 'fit-match': 'Fitted', 'fit-compact': 'Compact' },
    ['Full A/B study', 'gravel/'],
    ['Two-step test', 'gravel/quick.html'],
  ],
  [
    'Objects',
    'What makes a bowl ring?',
    'Keep the shape, strike and listener fixed. Change stiffness, density and internal losses together by switching materials.',
    { '01': 'Ceramic', '02': 'Steel', '03': 'Oak' },
    ['Listening desk · 32 sounds', 'listening.html'],
  ],
  [
    'Games',
    'Chime Catch',
    'Catch falling bells. The speed of a catch selects the impact sound, a rolling loop follows the cart and missed bells splash into water.',
    {},
    ['Play the game', 'game.html'],
  ],
  [
    'Instruments',
    'Six strings, one bridge',
    'Compare high and low E. Then let the five unplucked strings vibrate in response to the high E through the shared bridge.',
    { cedar: 'High E', low: 'Low E', sympathetic: 'Other strings free' },
    bench('coupled'),
  ],
  [
    'Instruments',
    'Inside the guitar',
    'Cover the sound hole, then compare a single knock on two different bodies. During a knock the strings start at rest.',
    { cedar: 'Open', covered: 'Covered', knock: 'Cedar knock', diamondKnock: 'Diamond knock' },
    bench('coupled'),
  ],
  [
    'Instruments',
    'The string on its own',
    'An isolated string drives a magnetic pickup. Compare an ideal string, a stiff wire and a wider grip that smooths the release.',
    { point: 'Ideal', stiff: 'Stiff wire', finger: 'Wide grip' },
    bench('string'),
  ],
  [
    'Instruments',
    'Pickup or microphone?',
    'The piezo senses force at the bridge. The microphones sense air pressure close to the sound hole or farther out. All three hear the same pluck.',
    { piezo: 'Piezo', hole: 'Sound hole', cedar: 'Mic · 25 cm' },
    bench('coupled'),
  ],
  [
    'Voice',
    'A different vocal tract',
    'Keep the vowel “ah” and change the dimensions of the folds and tract. These are generic simulations of sustained vowels, an early step toward speech.',
    { 'adult-a': 'Adult', 'child-a': 'Child', 'giant-a': 'Giant' },
  ],
  [
    'Voice',
    'Change the gas',
    'The same simulated vocal tract resonates differently when the speed of sound changes. Listen for the shift in vowel color.',
    { 'adult-a': 'Air', 'helium-a': 'Helium', 'sf6-a': 'SF₆' },
  ],
  [
    'Foley',
    'A playable gravel walk',
    'A small profile replaces thousands of fitted values. Set the pace, weight and amount of gravel to generate new walks with the same renderer.',
    {},
    ['Generate a walk', 'gravel/play/'],
  ],
  [
    'Foley',
    'Learning from labels',
    'A statistical model predicts how energy changes in different frequency bands using descriptions of steps. Filtered noise follows those curves. No recorded footsteps play in these four examples.',
    {
      'learned-wood': 'Wood',
      'learned-leaves': 'Leaves',
      'learned-snow': 'Snow',
      'learned-gravel': 'Gravel',
    },
    ['View the model', 'https://github.com/tarr11/shaker/blob/main/research/labels/footsteps.py'],
  ],
  [
    'Foley',
    'Heel and toe',
    'The first footstep model uses two timed impacts on a freely vibrating panel. Compare walking and running on oak, concrete and steel.',
    {},
    ['Try the early model', 'footsteps.html'],
  ],
  [
    'Games',
    'Chess pieces and door latches',
    'A faster placement makes the wooden piece hit harder. A stiffer spring shortens the delay between a door stopping and its latch snapping shut.',
    {},
    ['Compare six actions', 'interactions.html'],
  ],
  [
    'Games',
    'Twenty mystery sounds',
    'Can you recognize a sound by ear? Twenty scenes use one frozen set of synthesis tools. Guess, reveal the scene and hear another variation.',
    {},
    ['Take the blind test', 'twenty/'],
  ],
  [
    'Objects',
    'Where you strike',
    'The middle of a bar barely moves for some vibration patterns. Strike near the end and a different set of pitches stands out.',
    { 26: 'Center', 27: 'Quarter', 28: 'End' },
    ['Change the length', 'takes.html'],
  ],
  [
    'Objects',
    'A light tap or a heavy blow',
    'The rods approach the bowl at the same speed. A heavier rod changes both the impulse and how long the surfaces touch.',
    { 29: '10 g rod', 30: '100 g rod' },
  ],
  [
    'Objects',
    'A shell or a solid grid',
    'Two ways to calculate a pipe’s vibrations. One divides the material into small volumes. The other describes the thin wall as a surface.',
    { '04': 'Solid grid', '05': 'Shell', '06': 'Bell shell' },
    ['Open the original prop bench', 'props/'],
  ],
  [
    'Objects',
    'Cardboard folds',
    'Let the panels turn at the folds, stiffen the joints, then lock them together. Listen for changes in the low thump.',
    { '07': 'Flexible', '08': 'Stiff', '09': 'Welded' },
  ],
  [
    'Objects',
    'Air and layers',
    'Compare vented and sealed cardboard. Then hear what happens when thin aluminum or plastic skins are bonded to the panels.',
    { 10: 'Vented', 11: 'Sealed', 24: 'Aluminum', 25: 'Plastic' },
  ],
  [
    'Objects',
    'Multiple contacts',
    'A bead can strike repeatedly, a dropped bottle can bounce and two resonating bodies can exchange force in a collision.',
    { 12: 'Loose bead', 13: 'Bottle drop', 14: 'Cup and bar' },
  ],
  [
    'Objects',
    'Rolling and scraping',
    'A steel ball crosses an oak board. Compare the small, repeated bumps with the sustained sound of sliding contact.',
    { 15: 'Roll', 16: 'Scrape' },
  ],
  [
    'Space & water',
    'A wave through air',
    'Two microphones hear the same pulse. The reference solution plays three times at 1/100 speed. The bench simulates the pressure field on a 3D grid.',
    { near: '48 cm', far: '96 cm' },
    bench('air'),
  ],
  [
    'Space & water',
    'One tile, three spaces',
    'The direct hit stays the same. Different room dimensions and wall absorption change the spacing and strength of the reflections.',
    { 17: 'Outdoors', 18: 'Kitchen', 19: 'Glass hall' },
  ],
  [
    'Space & water',
    'Left or right?',
    'A spaced microphone pair records the same kitchen from two perspectives. Headphones make the small differences in arrival time easier to hear.',
    { 31: 'Source left', 32: 'Source right' },
  ],
  [
    'Space & water',
    'Water in motion',
    'Compare isolated drops with many overlapping events in a splash, pour or steady flow. Water levels are still experimental.',
    { 20: 'Drip', 21: 'Splash', 22: 'Pour', 23: 'Flow' },
  ],
]
const section = document.querySelector('#experiments')
const filters = section.querySelector('nav')
const list = section.querySelector('.catalog')
const live = section.querySelector('[role=status]')
const make = (parent, tag, text) => {
  const el = document.createElement(tag)
  el.textContent = text
  return parent.appendChild(el)
}
let ctx, playing, active, request
function stop() {
  request?.abort()
  if (playing) {
    playing.onended = null
    playing.stop()
    playing.disconnect()
  }
  active?.setAttribute('aria-pressed', 'false')
  request = active = playing = null
  live.textContent = ''
}
window.addEventListener('shaker-strike', stop)
window.addEventListener('pagehide', stop)
async function preview(button, title, url) {
  const same = active === button
  stop()
  if (same) return
  window.dispatchEvent(new Event('shaker-preview'))
  active = button
  active.setAttribute('aria-pressed', 'true')
  const load = (request = new AbortController())
  live.textContent = 'Loading ' + title + '…'
  try {
    ctx ??= new AudioContext()
    await ctx.resume()
    const response = await fetch('experiments/' + url, { signal: load.signal })
    if (!response.ok) throw Error('Unable to load audio')
    const data = await ctx.decodeAudioData(await response.arrayBuffer())
    if (load !== request) return
    let peak = 0
    for (let c = 0; c < data.numberOfChannels; c++)
      for (const s of data.getChannelData(c)) peak = Math.max(peak, Math.abs(s))
    if (!peak) throw Error('Empty preview')
    const gain = ctx.createGain()
    gain.gain.value = (url === 'audio/far.wav' ? 0.21 : 0.42) / peak
    playing = ctx.createBufferSource()
    playing.buffer = data
    playing.connect(gain).connect(ctx.destination)
    playing.onended = stop
    playing.start()
    live.textContent = 'Playing ' + title
  } catch (e) {
    if (load !== request) return
    stop()
    live.textContent = 'Preview unavailable. Tap to retry.'
  }
}
function clip(id) {
  if (id.includes('.')) return 'gait-audio/' + id + '.boost.wav'
  if (id.startsWith('fit-')) return 'gravel/' + id + '.wav'
  return 'audio/' + id + '.wav'
}
for (const [category, name, copy, sounds, ...links] of rows) {
  const card = make(list, 'article', '')
  card.dataset.category = category
  make(card, 'small', category)
  make(card, 'h3', name)
  make(card, 'p', copy)
  const buttons = make(card, 'div', '')
  for (const [id, label] of Object.entries(sounds)) {
    const b = make(buttons, 'button', label)
    b.setAttribute('aria-pressed', 'false')
    b.onclick = () => preview(b, name + ' · ' + label, clip(id))
  }
  for (const [label, url] of links) {
    const link = make(card, 'a', label + ' ↗')
    link.href = url.startsWith('https:') ? url : 'experiments/' + url
    link.onclick = stop
  }
}
for (const category of new Set(['All', ...rows.map((r) => r[0])])) {
  const b = make(filters, 'button', category === 'All' ? 'All ' + rows.length : category)
  b.setAttribute('aria-pressed', String(category === 'All'))
  b.onclick = () => {
    stop()
    for (const item of filters.children) item.setAttribute('aria-pressed', String(item === b))
    for (const card of list.children)
      card.hidden = category !== 'All' && category !== card.dataset.category
  }
}
