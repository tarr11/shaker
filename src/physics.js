// SI units throughout. Linear, homogeneous, lossless acoustics.
export const C = 343;
export const LENGTH = 3.84;
export const SIGMA = 0.16;
export const DURATION = 0.0044;
export const MICROPHONES = [0.48, 0.96];
export function config(n = 96) {
  if (![64, 96, 128].includes(n)) throw new Error('Choose a grid of 64, 96, or 128.');
  const dx = LENGTH / n;
  const sampleRate = Math.ceil(C * Math.sqrt(3) / (0.9 * dx));
  return { n, dx, sampleRate, dt: 1 / sampleRate, steps: Math.ceil(DURATION * sampleRate), c: C, sigma: SIGMA, length: LENGTH };
}
// For p(r,0)=exp(-r²/(2σ²)), p_t(r,0)=0: set u=r*p and use
// the 1D d'Alembert solution with the odd extension of u(r,0).
export function exactPressure(r, t, sigma = SIGMA, c = C) {
  const a = c * t;
  if (Math.abs(r) < 1e-10) return (1 - a * a / (sigma * sigma)) * Math.exp(-a * a / (2 * sigma * sigma));
  const f = x => x * Math.exp(-x * x / (2 * sigma * sigma));
  return (f(r - a) + f(r + a)) / (2 * r);
}
export function initialField(cfg, t = 0) {
  const { n, dx } = cfg;
  const field = new Float32Array(n ** 3);
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot((x + 0.5) * dx - LENGTH / 2, (y + 0.5) * dx - LENGTH / 2, (z + 0.5) * dx - LENGTH / 2);
    field[x + n * (y + n * z)] = exactPressure(r, t);
  }
  return field;
}
export function peak(values, dt) {
  let i = 0;
  for (let k = 1; k < values.length; k++) if (values[k] > values[i]) i = k;
  const left = values[i - 1], mid = values[i], right = values[i + 1];
  const offset = i > 0 && i < values.length - 1 && left - 2 * mid + right !== 0
    ? 0.5 * (left - right) / (left - 2 * mid + right) : 0;
  return { time: (i + offset) * dt, amplitude: mid - 0.25 * (left - right) * (offset || 0) || mid };
}
export function analyze(samples, cfg) {
  return MICROPHONES.map((r, m) => {
    const recorded = Float32Array.from({ length: cfg.steps + 1 }, (_, i) => samples[i * 2 + m]);
    const reference = Float32Array.from(recorded, (_, i) => exactPressure(r, i * cfg.dt));
    let error = 0, norm = 0;
    for (let i = 0; i < recorded.length; i++) { error += (recorded[i] - reference[i]) ** 2; norm += reference[i] ** 2; }
    return { r, recorded, reference, relativeError: Math.sqrt(error / norm), peak: peak(recorded, cfg.dt), expectedPeak: peak(reference, cfg.dt) };
  });
}
// IEEE float WAV preserves microphone pressures directly, with no normalization.
export function wav(samples, sampleRate, channels = 2) {
  const buffer = new ArrayBuffer(44 + samples.length * 4), v = new DataView(buffer);
  const str = (offset, s) => [...s].forEach((c, i) => v.setUint8(offset + i, c.charCodeAt(0)));
  str(0, 'RIFF'); v.setUint32(4, buffer.byteLength - 8, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * channels * 4, true);
  v.setUint16(32, channels * 4, true); v.setUint16(34, 32, true); str(36, 'data'); v.setUint32(40, samples.length * 4, true);
  samples.forEach((x, i) => v.setFloat32(44 + i * 4, x, true));
  return buffer;
}
