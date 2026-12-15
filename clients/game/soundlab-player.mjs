// Browser runtime for a trusted Soundlab WAV package. No server is needed
// for embedded samples. For files, point directory at the events.json folder.
export function createSoundlabPlayer({
  directory = './audio/',
  events,
  sounds,
  output,
  volume = 0.65,
  maxVoices = 12,
} = {}) {
  if (!Number.isInteger(maxVoices) || maxVoices < 1) throw Error('Expected a positive voice limit')
  const base = new URL(directory.replace(/\/?$/, '/'), document.baseURI)
  let audio = output?.context,
    master,
    loading,
    ready = false,
    muted = false,
    disposed = false
  const samples = new Map(),
    voices = new Set(),
    loops = new Map(),
    cycle = new Map()
  async function fetchFile(name) {
    const r = await fetch(new URL(name, base))
    if (!r.ok) throw Error('Cannot load ' + name + ' (' + r.status + ')')
    return r
  }
  async function load() {
    if (!events) {
      const manifest = await (await fetchFile('events.json')).json()
      if (manifest.version !== 1 || !manifest.events) throw Error('Expected Soundlab events v1')
      events = manifest.events
    }
    const files = new Set(
      Object.values(events).flatMap((cue) => cue.clips.map((clip) => clip.file)),
    )
    for (const file of files) {
      if (!/^sfx_[a-z0-9_]+\/take_[0-9]{2}\.wav$/.test(file)) throw Error('Unknown clip path')
    }
    const decoded = await Promise.all(
      [...files].map(async (file) => {
        const data = sounds
          ? Uint8Array.from(atob(sounds[file]), (c) => c.charCodeAt(0)).buffer
          : await (await fetchFile(file)).arrayBuffer()
        return [file, await audio.decodeAudioData(data)]
      }),
    )
    if (disposed) return
    for (const [file, pcm] of decoded) samples.set(file, pcm)
    ready = true
  }
  function preload() {
    if (disposed) throw Error('Player is closed')
    if (!master) {
      audio ??= new AudioContext()
      master = audio.createGain()
      master.gain.value = muted ? 0 : volume
      master.connect(output || audio.destination)
    }
    loading ??= load().catch((err) => {
      loading = null
      throw err
    })
    return loading
  }
  // Invoke directly inside a gesture so resume starts before any fetch awaits.
  async function unlock() {
    const pending = preload()
    await Promise.all([audio.resume(), pending])
  }
  function retire(v, immediate = false) {
    voices.delete(v)
    if (loops.get(v.id) === v) loops.delete(v.id)
    const now = audio.currentTime
    if (!immediate) {
      v.gain.cancelScheduledValues(now)
      v.gain.setTargetAtTime(0, now, 0.004)
    }
    v.node.stop(now + (immediate ? 0 : 0.025))
  }
  const loopId = (key, emitter) => JSON.stringify([key, emitter])
  function stop(key, emitter = '') {
    const voice = loops.get(loopId(key, emitter))
    if (voice) retire(voice)
  }
  function play(key, { speed = 0, pan = 0, emitter = '' } = {}) {
    if (!ready || muted || disposed) return false
    if (!Object.hasOwn(events, key)) throw Error('Unknown audio event ' + key)
    const cue = events[key]
    const id = loopId(key, emitter)
    const position = Math.max(-1, Math.min(1, pan))
    const current = loops.get(id)
    let clip = cue.clips[0]
    if (cue.select === 'nearest_speed') {
      for (const option of cue.clips)
        if (
          Math.abs(option.speed_m_s - Math.abs(speed)) < Math.abs(clip.speed_m_s - Math.abs(speed))
        )
          clip = option
    }
    if (current) {
      if (cue.select !== 'nearest_speed' || current.file === clip.file) {
        current.pan.setTargetAtTime(position, audio.currentTime, 0.012)
        return true
      }
      retire(current)
    }
    if (voices.size >= maxVoices) {
      const oldest = [...voices].find((v) => !v.node.loop)
      if (!oldest) return false
      retire(oldest)
    }
    if (cue.select === 'cycle') {
      const i = cycle.get(key) || 0
      clip = cue.clips[i]
      cycle.set(key, (i + 1) % cue.clips.length)
    }
    const node = audio.createBufferSource(),
      level = audio.createGain(),
      panner = audio.createStereoPanner()
    panner.pan.value = position
    node.buffer = samples.get(clip.file)
    node.loop = cue.loop
    const target = cue.mix_gain ?? cue.gain
    level.gain.value = target
    node.connect(level).connect(panner).connect(master)
    const voice = { node, gain: level.gain, pan: panner.pan, id, file: clip.file }
    voices.add(voice)
    if (node.loop) {
      level.gain.setValueAtTime(0, audio.currentTime)
      level.gain.linearRampToValueAtTime(target, audio.currentTime + 0.015)
      loops.set(id, voice)
    }
    node.onended = () => {
      voices.delete(voice)
      if (loops.get(id) === voice) loops.delete(id)
      node.disconnect()
      level.disconnect()
      panner.disconnect()
    }
    node.start()
    return true
  }
  function stopAll() {
    for (const v of voices) retire(v, true)
    cycle.clear()
  }
  function setMuted(value) {
    muted = !!value
    if (muted) stopAll()
    if (master) master.gain.value = muted ? 0 : volume
  }
  async function dispose() {
    if (disposed) return
    disposed = true
    stopAll()
    samples.clear()
    master?.disconnect()
    if (audio && !output) await audio.close()
  }
  return {
    preload,
    unlock,
    play,
    stop,
    stopAll,
    setMuted,
    dispose,
    get activeVoices() {
      return voices.size
    },
    get activeLoops() {
      return loops.size
    },
  }
}
