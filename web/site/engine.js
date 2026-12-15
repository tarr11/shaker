// One engine per worker. Model bytes come from the static build, never from scene files.
export async function createEngine(wasm) {
  const {
    instance: { exports: api },
  } = await WebAssembly.instantiate(wasm)
  function copy(bytes) {
    const address = api.buffer(bytes.byteLength)
    if (!address || !bytes.byteLength) throw Error('Invalid input size')
    new Uint8Array(api.memory.buffer, address, bytes.byteLength).set(bytes)
  }
  return {
    load(bytes) {
      copy(bytes)
      if (!api.load()) throw Error('Invalid vibration model')
    },
    measurements() {
      const [contactMs, peakForceN, lowestHz, modes, travelMs] = Array.from({ length: 5 }, (_, i) =>
        api.measurement(i),
      )
      return { contactMs, peakForceN, lowestHz, modes, travelMs }
    },
    render(scene) {
      copy(new TextEncoder().encode(JSON.stringify(scene)))
      const length = api.play()
      if (!length) throw Error('Invalid scene or silent strike')
      const ptr = api.buffer(0)
      return api.memory.buffer.slice(ptr, ptr + length)
    },
  }
}
