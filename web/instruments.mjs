// Audio previews of the reference physics for browsers without WebGPU.
import { mkdirSync, writeFileSync } from 'node:fs'
import { runCoupledCpu } from '../src/coupled-cpu.js'
import { recordBoardPressure } from '../src/board-radiation.js'
import { recordPickup, pcmWav } from '../src/recording.js'
import { exactPressure } from '../src/physics.js'
import { stringConfig, modalDisplacement } from '../src/string-physics.js'
import { renderVoice } from '../src/voice.js'

const dir = 'target/playground/experiments/audio'
mkdirSync(dir, { recursive: true })
const rate = 48000
function save(id, audio) {
  const peak = audio.reduce((m, s) => Math.max(m, Math.abs(s)), 0)
  if (!(peak > 0 && Number.isFinite(peak))) throw Error('Invalid audio ' + id)
  const codes = Int16Array.from(audio, (s, i) =>
    Math.round(((24000 * s) / peak) * Math.min(1, (audio.length - 1 - i) / 480)),
  )
  writeFileSync(dir + '/' + id + '.wav', new Uint8Array(pcmWav(codes, rate)))
  console.log(id, audio.length)
}
for (const [voice, vowel] of [
  ['adult', 'a'],
  ['adult', 'i'],
  ['adult', 'u'],
  ['adult', 'o'],
  ['adult', 'e'],
  ['adult', ['a', 'i']],
  ['child', 'a'],
  ['giant', 'a'],
  ['helium', 'a'],
  ['sf6', 'a'],
]) {
  save(voice + '-' + [vowel].flat().join(''), renderVoice({ voice, vowel, seconds: 1.15 }).audio)
}
for (const [name, d] of [
  ['near', 0.48],
  ['far', 0.96],
]) {
  // Repeat the analytic reference pulse at 1/100 speed with the same gain ratio.
  const a = Float32Array.from({ length: rate * 1.6 }, (_, i) =>
    exactPressure(d, (i % (rate * 0.56)) / rate / 100),
  )
  const peak = Math.max(...a.map(Math.abs))
  const gain = (0.7 * 32767 * (0.48 / d)) / peak
  writeFileSync(
    dir + '/' + name + '.wav',
    new Uint8Array(
      pcmWav(
        Int16Array.from(a, (v) => v * gain),
        rate,
      ),
    ),
  )
}
for (const [name, contactWidth, bendingRigidity] of [
  ['point', 0, 0],
  ['stiff', 0, undefined],
  ['finger', 0.018, undefined],
]) {
  const cfg = stringConfig({ contactWidth, bendingRigidity, duration: 1.4 })
  const displacement = Float32Array.from({ length: cfg.samples }, (_, i) =>
    modalDisplacement(cfg.pickup * cfg.length, i / rate, cfg, 48),
  )
  const velocity = displacement.map((x, i) => (i ? (x - displacement[i - 1]) * rate : 0))
  save(name, recordPickup({ cfg, velocity }, 'magnetic').voltage)
}
for (const [name, options] of Object.entries({
  cedar: {},
  glass: { bodyMaterial: 'glass' },
  diamond: { bodyMaterial: 'diamond' },
  all: { bodyMaterial: 'diamond-all' },
  heavy: { bodyMaterial: 'diamond-all', cavityGas: 'sf6' },
  low: { pluckedString: 'E2' },
  sympathetic: { sympathetic: true },
  covered: { cavity: 'covered' },
  knock: { excitation: 'knock' },
  diamondKnock: { excitation: 'knock', bodyMaterial: 'diamond-all' },
})) {
  const result = await runCoupledCpu({ duration: 2, cavity: 'open', airModes: true, ...options })
  save(name, recordBoardPressure(result, 0.25).pressure)
  if (name === 'cedar') {
    save('piezo', recordPickup(result, 'piezo').voltage)
    save('hole', recordBoardPressure(result, 0.05).pressure)
  }
}
