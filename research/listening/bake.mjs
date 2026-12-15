// Build a standalone listening desk from the local Rust service.
// No recordings or third-party meshes required.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
const dir = process.argv[2] || 'test-artifacts/listening'
const url = process.env.STUDIO_URL || 'http://127.0.0.1:8371'
const request = async (path, recipe) => {
  const res = await fetch(
    url + '/' + path,
    recipe
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(recipe),
        }
      : {},
  )
  if (!res.ok) throw Error(await res.text())
  return res
}
const { examples } = await (await request('v1/examples')).json()
await mkdir(dir, { recursive: true })
const data = [],
  embedded = []
for (const { id, group, title } of examples) {
  const recipe = await (await request('v1/recipe', { example: id })).json()
  const res = await request('v1/render', { example: id })
  const info = JSON.parse(res.headers.get('x-soundlab'))
  const bytes = Buffer.from(await res.arrayBuffer())
  if (info.clipped || !info.peak_pa || bytes.toString('ascii', 0, 4) !== 'RIFF')
    throw Error('Check level of ' + title)
  console.log(id, title, info.peak_pa.toPrecision(3) + ' Pa')
  await writeFile(join(dir, id + '.wav'), bytes)
  await writeFile(join(dir, id + '.json'), JSON.stringify(recipe, null, 2))
  embedded.push({
    wav: 'data:audio/wav;base64,' + bytes.toString('base64'),
    json:
      'data:application/json;base64,' +
      Buffer.from(JSON.stringify(recipe, null, 2)).toString('base64'),
  })
  data.push({
    id,
    group,
    title,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    peak: info.peak_pa,
    loop: info.loop,
    seconds: info.seconds,
    hz: info.first_hz,
    distance: info.distance || 1,
    channels: info.channels,
  })
}
const template = await readFile(new URL('./desk.html', import.meta.url), 'utf8')
await writeFile(
  join(dir, 'index.html'),
  template.replace('/*CLIPS*/ []', () =>
    JSON.stringify(data.map((c, i) => ({ ...c, ...embedded[i] }))),
  ),
)
await writeFile(join(dir, 'manifest.json'), JSON.stringify(data, null, 2))
