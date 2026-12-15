// Everything in this collection stays in IndexedDB until the user exports it.
// Audio buffers exist only while a listening trial is open.
const $ = (id) => document.getElementById(id)
let db
function open() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('soundlab-props', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('props', { keyPath: 'id', autoIncrement: true })
      request.result.createObjectStore('votes', { keyPath: 'id', autoIncrement: true })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
function transact(store, operation) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    const request = operation(tx.objectStore(store))
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}
export function collection({ current, load, post, stop }) {
  const dialog = $('collection'),
    message = $('localStatus')
  let records = [],
    trial = null,
    playing,
    context
  let preparing = false
  const showError = (err) => {
    message.textContent = err.message
  }
  function reset() {
    trial = null
    playing?.stop()
    $('compare').hidden = true
    $('reveal').textContent = ''
  }
  function button(label, action) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    b.onclick = () => Promise.resolve(action(b)).catch(showError)
    return b
  }
  async function display() {
    reset()
    records = await transact('props', (s) => s.getAll())
    const list = $('items')
    list.replaceChildren()
    for (const record of records.slice().reverse()) {
      const r = record.recipe
      const row = document.createElement('div')
      row.className = 'saved'
      const checkbox = document.createElement('input')
      checkbox.type = 'checkbox'
      checkbox.value = record.id
      checkbox.onchange = () => {
        reset()
        message.textContent = ''
      }
      const label = document.createElement('label')
      label.append(checkbox, r.name + ' · ' + r.material)
      row.append(
        label,
        button('Open', () => {
          dialog.close()
          load(r, undefined, 'SAVED')
        }),
        button('Pair', () => {
          const partner = { ...r, striker: 'rod' }
          delete partner.partner
          delete partner.room
          dialog.close()
          load({ ...current(), striker: 'pair', partner }, undefined, 'CUSTOM')
        }),
        button('Remove', async (b) => {
          if (b.textContent === 'Remove') {
            b.textContent = 'Confirm'
            return
          }
          await transact('props', (s) => s.delete(record.id))
          await display()
        }),
      )
      list.append(row)
    }
    message.textContent = records.length
      ? 'Select two props for a listening test. Pair uses the saved prop as a second body.'
      : 'Keep a recipe here to start your collection.'
  }
  $('myProps').onclick = async () => {
    stop()
    $('propName').value = current().name
    dialog.showModal()
    try {
      db ??= await open()
      await display()
    } catch (err) {
      showError(err)
    }
  }
  $('closeCollection').onclick = () => dialog.close()
  dialog.onclose = reset
  $('keep').onsubmit = async (e) => {
    e.preventDefault()
    const name = $('propName').value.trim()
    if (!name || preparing) return
    try {
      const recipe = { ...current(), name }
      await post('mesh', recipe)
      await transact('props', (s) => s.add({ recipe }))
      await display()
    } catch (err) {
      showError(err)
    }
  }
  $('blind').onclick = async () => {
    if (preparing) return
    const chosen = [...document.querySelectorAll('#items input:checked')].map((el) =>
      records.find((r) => r.id === Number(el.value)),
    )
    if (chosen.length !== 2) {
      message.textContent = 'Select exactly two recipes.'
      return
    }
    reset()
    preparing = true
    const attempt = { chosen, buffers: [], heard: new Set() }
    trial = attempt
    message.textContent = 'Rendering both recipes…'
    if (crypto.getRandomValues(new Uint8Array(1))[0] & 1) chosen.reverse()
    try {
      context ??= new AudioContext()
      await context.resume()
      for (const record of chosen) {
        const res = await post('hit', record.recipe)
        if (attempt !== trial) return
        attempt.buffers.push(await context.decodeAudioData(await res.arrayBuffer()))
      }
      if (attempt !== trial) return
      $('compare').hidden = false
      message.textContent = 'Listen to both sounds, then choose.'
      $('compare').scrollIntoView({ block: 'nearest' })
    } catch (err) {
      reset()
      showError(err)
    } finally {
      preparing = false
    }
  }
  function play(i) {
    if (!trial || trial.buffers.length !== 2) return
    playing?.stop()
    playing = context.createBufferSource()
    playing.buffer = trial.buffers[i]
    playing.connect(context.destination)
    playing.start()
    trial.heard.add(i)
  }
  $('hearA').onclick = () => play(0)
  $('hearB').onclick = () => play(1)
  async function vote(choice) {
    if (!trial || trial.voted) return
    if (trial.heard.size < 2) {
      message.textContent = 'Play both sounds first.'
      return
    }
    const attempt = trial
    attempt.voted = true
    const [a, b] = attempt.chosen.map((x) => x.recipe)
    try {
      await transact('votes', (s) => s.add({ a, b, choice }))
      if (attempt !== trial) return
      $('reveal').textContent =
        'A · ' + a.name + ' / ' + a.material + '     B · ' + b.name + ' / ' + b.material
      message.textContent = 'Saved preference · ' + choice
    } catch (err) {
      attempt.voted = false
      showError(err)
    }
  }
  $('voteA').onclick = () => vote('A')
  $('voteB').onclick = () => vote('B')
  $('tie').onclick = () => vote('Tie')
  $('verdicts').onclick = async () => {
    try {
      const records = await transact('votes', (s) => s.getAll())
      const a = document.createElement('a')
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify({ version: 1, records }, null, 2)], { type: 'application/json' }),
      )
      a.download = 'soundlab-verdicts.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 30000)
    } catch (err) {
      showError(err)
    }
  }
}
