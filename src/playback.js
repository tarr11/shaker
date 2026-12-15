// A listening sequence only: preserve pressure samples, rate, and stereo balance.
// Silence gives the audio output time to open; repetition makes a 4.4 ms pulse
// distinguishable from a missed click. Raw exports remain a single recording.
export function listeningBuffer(context, result) {
  const rate = result.cfg.sampleRate;
  const starts = [0.35, 1.10, 1.85].map(t => Math.round(t * rate));
  const frames = starts.at(-1) + result.cfg.steps + 1 + Math.round(0.25 * rate);
  const buffer = context.createBuffer(2, frames, rate);
  result.microphones.forEach((mic, channel) => {
    const output = buffer.getChannelData(channel);
    starts.forEach(start => output.set(mic.recorded, start));
  });
  return buffer;
}
