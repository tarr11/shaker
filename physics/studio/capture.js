// Capture is opt-in. No microphone samples leave the page before Measure.
const $ = (id) => document.getElementById(id)
function recording(samples, rate) {
  const data = new DataView(new ArrayBuffer(44 + samples.length * 2))
  function tag(offset, text) {
    for (let i = 0; i < text.length; i++) data.setUint8(offset + i, text.charCodeAt(i))
  }
  tag(0, 'RIFF')
  data.setUint32(4, data.byteLength - 8, true)
  tag(8, 'WAVEfmt ')
  data.setUint32(16, 16, true)
  data.setUint16(20, 1, true)
  data.setUint16(22, 1, true)
  data.setUint32(24, rate, true)
  data.setUint32(28, rate * 2, true)
  data.setUint16(32, 2, true)
  data.setUint16(34, 16, true)
  tag(36, 'data')
  data.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++)
    data.setInt16(44 + i * 2, Math.round(32767 * Math.min(1, Math.max(-1, samples[i]))), true)
  return new Blob([data.buffer], { type: 'audio/wav' })
}

export function tapRecorder(stop, measure) {
  const dialog = document.createElement('dialog')
  dialog.id = 'tapRecorder'
  dialog.innerHTML = `
    <div class="dialogHead"><h2>Record a tap</h2><button id="cancelTap">Close</button></div>
    <p>Set your device down near the object. Once recording starts, tap the object once and let it ring for four seconds.</p>
    <p>The recording stays in this tab until you choose Measure. Studio then receives the clip to find resonances. The recipe contains no recording.</p>
    <p id="tapMessage" role="status"></p>
    <div class="exports">
      <button id="startTap">Start microphone</button>
      <button id="listenTap" hidden>Listen</button>
      <button id="useTap" hidden>Measure</button>
    </div>`
  document.body.append(dialog)
  const message = $('tapMessage'),
    start = $('startTap'),
    listen = $('listenTap'),
    use = $('useTap')
  const preview = new Audio()
  let attempt = null,
    take = null,
    url = null
  const release = () => {
    if (!attempt) return
    clearTimeout(attempt.timeout)
    attempt.stream?.getTracks().forEach((t) => t.stop())
    attempt.node?.disconnect()
    attempt.ctx.close().catch(() => {})
    attempt = null
    start.disabled = false
  }
  const discard = () => {
    release()
    preview.pause()
    preview.removeAttribute('src')
    if (url) URL.revokeObjectURL(url)
    take = url = null
    listen.hidden = use.hidden = true
    listen.textContent = 'Listen'
  }
  const failed = (current, reason) => {
    if (current !== attempt) return
    release()
    message.textContent = reason
  }
  $('recordTap').onclick = () => {
    stop()
    discard()
    start.textContent = 'Start microphone'
    start.disabled = !navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode
    message.textContent = start.disabled
      ? 'Recording needs HTTPS or localhost and a browser with microphone support. You can import a WAV instead.'
      : ''
    dialog.showModal()
  }
  $('cancelTap').onclick = () => dialog.close()
  dialog.onclose = discard
  window.addEventListener('pagehide', discard)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && attempt) failed(attempt, 'Recording stopped when the page was hidden.')
  })
  start.onclick = async () => {
    discard()
    start.disabled = true
    message.textContent = 'Waiting for microphone access…'
    let current
    try {
      current = attempt = { ctx: new AudioContext() }
      const ctx = current.ctx
      current.timeout = setTimeout(
        () => failed(current, 'Microphone did not start. Check permission and retry.'),
        30000,
      )
      const ready = Promise.all([ctx.resume(), ctx.audioWorklet.addModule('/tap-input.js')])
      const input = navigator.mediaDevices
        .getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        })
        .then((stream) => {
          if (attempt !== current) stream.getTracks().forEach((t) => t.stop())
          else current.stream = stream
        })
      await Promise.all([ready, input])
      if (attempt !== current) return
      const node = (current.node = new AudioWorkletNode(ctx, 'tap-input'))
      const source = ctx.createMediaStreamSource(current.stream)
      node.port.onmessage = ({ data }) => {
        if (attempt !== current) return
        const rate = ctx.sampleRate
        release()
        let peak = 0
        for (const sample of data) peak = Math.max(peak, Math.abs(sample))
        start.textContent = 'Record again'
        if (peak < 1 / 32767) {
          message.textContent = 'No signal. Check the microphone and try again.'
          return
        }
        take = recording(data, rate)
        preview.src = url = URL.createObjectURL(take)
        listen.hidden = use.hidden = false
        message.textContent =
          peak >= 0.999
            ? 'Possible clipping. Try a softer tap.'
            : 'Microphone off. Listen or measure this tap.'
      }
      source.connect(node).connect(ctx.destination)
      clearTimeout(current.timeout)
      current.timeout = setTimeout(
        () => failed(current, 'No audio received. Check the microphone and retry.'),
        7500,
      )
      message.textContent = 'Recording · tap once now'
    } catch (err) {
      if (!current) {
        start.disabled = false
        message.textContent = err.message
      } else
        failed(
          current,
          err.name === 'NotAllowedError'
            ? 'Microphone permission denied. Import a WAV or allow access to retry.'
            : err.message,
        )
    }
  }
  preview.onended = () => {
    listen.textContent = 'Listen'
  }
  listen.onclick = async () => {
    if (!preview.paused) {
      preview.pause()
      listen.textContent = 'Listen'
      return
    }
    try {
      preview.currentTime = 0
      await preview.play()
      listen.textContent = 'Stop'
    } catch (err) {
      message.textContent = err.message
    }
  }
  use.onclick = () => {
    const file = take
    discard()
    dialog.close()
    if (file) measure(file)
  }
}
