import { createEngine } from './engine.js?v=2'
async function bytes(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw Error('Could not load ' + url)
  return new Uint8Array(await res.arrayBuffer())
}
let engine, object
const cache = new Map()
self.onmessage = async ({ data: scene }) => {
  try {
    const name = scene.object
    if (!['mug', 'bottle', 'bell'].includes(name)) throw Error('Unknown model')
    engine ??= await createEngine(await bytes('shaker.wasm?v=2'))
    if (object !== name) {
      if (!cache.has(name)) cache.set(name, await bytes(name + '.json'))
      object = null
      engine.load(cache.get(name))
      object = name
    }
    const wav = engine.render(scene)
    postMessage({ wav, measurements: engine.measurements() }, [wav])
  } catch (error) {
    postMessage({ error: error.message })
  }
}
