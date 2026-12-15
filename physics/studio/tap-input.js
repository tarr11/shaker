// Four seconds of unprocessed mono input. Outputs stay silent. Send the
// accumulated samples to the page once so permission can be released.
class TapInput extends AudioWorkletProcessor {
  constructor() {
    super()
    this.take = new Float32Array(Math.round(sampleRate * 4))
    this.cursor = 0
  }
  process(inputs) {
    const channel = inputs[0]?.[0]
    if (!channel?.length) return true
    const count = Math.min(channel.length, this.take.length - this.cursor)
    this.take.set(channel.subarray(0, count), this.cursor)
    this.cursor += count
    if (this.cursor < this.take.length) return true
    this.port.postMessage(this.take, [this.take.buffer])
    return false
  }
}
registerProcessor('tap-input', TapInput)
