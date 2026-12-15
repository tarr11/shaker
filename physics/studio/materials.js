// Presets are copied into recipes. Editing a prop or removing a local preset
// never changes any other saved object.
const prefix = 'soundlab-material-1:'
const $ = (id) => document.getElementById(id)
function button(text, fn) {
  const b = document.createElement('button')
  b.textContent = text
  b.type = 'button'
  b.onclick = () =>
    Promise.resolve()
      .then(() => fn(b))
      .catch((error) => message(error.message))
  return b
}
function message(text) {
  $('materialStatus').textContent = text
}
export function materialShelf({ current, validate, apply, matches, stop }) {
  const dialog = document.createElement('dialog')
  dialog.id = 'materials'
  dialog.innerHTML = `
 <div class="dialogHead"><h2>My materials</h2><button id="closeMaterials">Close</button></div>
 <p id="currentSubstance"></p>
 <form id="keepMaterial">
   <input id="substanceName" type="text" maxlength="70" aria-label="Material name" required/>
   <button>Keep a copy</button>
 </form>
 <p id="materialStatus" role="status"></p>
 <div id="savedMaterials"></div>
 <p>These copies stay in this browser. Export JSON to transfer a material. Removing a copy leaves existing recipes intact.</p>`
  document.body.append(dialog)
  const description = ({ material, properties: p }) =>
    material +
    ' · ' +
    Number(p.young_gpa.toPrecision(5)) +
    ' GPa · ' +
    Number(p.density_kg_m3.toPrecision(5)) +
    ' kg/m³ · loss ' +
    Number(p.loss.toPrecision(4))
  const short = (m) => ({
    type: 'soundlab-material-1',
    label: m.label,
    material: m.material,
    properties: m.properties,
  })
  function render() {
    const rows = []
    const list = $('savedMaterials')
    list.replaceChildren()
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key.startsWith(prefix)) continue
      try {
        const row = JSON.parse(localStorage.getItem(key))
        description(row)
        rows.push({ key, ...row })
      } catch {
        message('One saved material could not be read.')
      }
    }
    rows.sort((a, b) => b.created - a.created)
    for (const record of rows) {
      const card = document.createElement('div')
      card.className = 'substance'
      const label = document.createElement('strong')
      label.textContent = record.label
      const details = document.createElement('p')
      details.textContent = description(record)
      const group = document.createElement('div')
      group.append(
        button('Apply', async () => {
          await apply(short(record), false)
          dialog.close()
        }),
      )
      const count = matches()
      if (count > 1) {
        group.append(
          button('Replace ' + count + ' × ' + current().material, async (b) => {
            if (!b.dataset.ready) {
              b.dataset.ready = 'yes'
              b.textContent = 'Confirm ' + count + ' replacements'
              message(
                'All matching meshes in the open scene will use this copy, including any custom values.',
              )
              return
            }
            await apply(short(record), true)
            dialog.close()
          }),
        )
      }
      group.append(
        button('↓ JSON', () => {
          const a = document.createElement('a')
          a.download = record.label + '-material.json'
          a.href = URL.createObjectURL(
            new Blob([JSON.stringify({ ...short(record), label: record.label }, null, 2)], {
              type: 'application/json',
            }),
          )
          a.click()
          setTimeout(() => URL.revokeObjectURL(a.href), 5000)
        }),
        button('Remove', (b) => {
          if (b.textContent !== 'Confirm') {
            b.textContent = 'Confirm'
            return
          }
          localStorage.removeItem(record.key)
          render()
          message('Removed ' + record.label)
        }),
      )
      card.append(label, details, group)
      list.append(card)
    }
    if (!rows.length) list.textContent = 'Keep a material to reuse its properties on other objects.'
  }
  $('closeMaterials').onclick = () => dialog.close()
  $('myMaterials').onclick = () => {
    stop()
    const r = current()
    $('substanceName').value = r.label || r.material
    $('currentSubstance').textContent = description(r)
    message('')
    dialog.showModal()
    try {
      render()
    } catch (error) {
      message(error.message)
    }
  }
  $('keepMaterial').onsubmit = async (e) => {
    e.preventDefault()
    const label = $('substanceName').value.trim()
    if (!label) return message('Give this material a name.')
    const b = e.target.querySelector('button')
    b.disabled = true
    try {
      const record = { ...short(current()), label, created: Date.now() }
      await validate(record)
      localStorage.setItem(prefix + crypto.randomUUID(), JSON.stringify(record))
      render()
      message('Saved ' + label)
    } catch (err) {
      message(err.message)
    } finally {
      b.disabled = false
    }
  }
}
