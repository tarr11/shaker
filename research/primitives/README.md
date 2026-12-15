# Twenty sounds, one renderer

Can an agent make recognizable effects by editing only a scene? The renderer
and checksum were committed in `9ba47bc` before the first scene. All twenty
trials use that renderer, including revisions after listening. The trial uses
no sample library, neural model, physics solver or custom code per effect.
The renderer is a separate experiment, independent of Studio's APIs.

## Listen and reproduce

From the repository root with Node and the project's Playwright installation:

```sh
node research/primitives/build.mjs
node research/primitives/test.mjs
node research/primitives/render.mjs research/primitives/scenes/01.json /tmp/example.wav
```

Open `test-artifacts/twenty/index.html` directly. It embeds the engine
and scenes and works offline. An optional directory argument to build
changes the output location. An optional integer after the WAV path sets
the rendering seed. Rendering needs Node alone. The browser and CLI use
the same DSP module and write 48 kHz mono PCM16.

For a listening trial, get a free-text guess before revealing each scene.
Rate recognition after revealing the name. Save notes before leaving the
page. The page keeps no server-side data. Recognition and realism are
separate judgments. These results are uncontrolled until independent
listeners have rated them. The author selected the sounds and adjusted
parameters by ear. Clip order is fixed. Several scenes have distinct
rhythms that could give the answer away even with poor timbre.

## Author a scene

Start with a short natural-language brief, then encode it as JSON. The
agent supplies the interpretation. The renderer reads numeric scene
parameters only. New effects should require no changes to `engine.mjs`.

```json
{
  "seconds": 1.6,
  "seed": 2,
  "room": [-14, 0.5, 0.012],
  "layers": [
    {
      "at": [0.05, [0.28, -4, 2]],
      "length": 1,
      "source": "pulse",
      "modes": [[590, 0.45, 0], [1322, 0.28, -6]]
    }
  ]
}
```

- Times are seconds. Gains are dB, pitch shifts are semitones. The root
  accepts up to 30 seconds, an integer seed, optional room
  `[wet dB, decay seconds, initial delay]`, and soft saturation `drive`
  from above zero to 10. Peak normalization means gains are relative.
- Each layer can have a source, nested layers or both. Nested layers mix
  before passing through their parent's modes. Child times are relative.
  `length` limits the event including its resonant tail. Otherwise the
  final envelope point or the end of the parent determines the length.
- Sources are `pulse`, `noise`, `sine`, `triangle` and `saw`. A pulse is
  a unit impulse. Use `modes` to turn it into a resonant impact. Use `hz`
  for oscillator frequency or the center of a bandpass on noise, with
  optional `q` for selectivity. Noise without `hz` is broadband.
  `env` controls source level. `bus` controls the whole layer after modes.
  These levels and `hz` accept a number or a piecewise linear curve of
  increasing `[time, value]` pairs. `mod` and `am` take a rate in Hz and
  depth in semitones and dB respectively.
- `modes` lists `[frequency Hz, time to decay 60 dB, level dB]` for each
  damped resonator. Set `dry` in dB to mix in the unfiltered signal.
- `at` lists times or `[time, gain, pitch]` triples. For each entry use
  either `repeat: [count, interval]` or `scatter: [count, window]`.
  `vary` takes maximum deviations for gain, pitch, delay and fractional
  duration. `gain`, `pitch` and `stretch` set their base values.
  Variation changes only parameters that use randomness and room echoes.
- The engine limits recursion, events and rendered frames. It expects
  trusted scene descriptions. It provides approximate DSP effects, with
  no calibrated physical units for loudness or material properties.

To create a new trial outside this fixed set, render a new JSON file
with the CLI. Keep the original scene files for repeatable comparisons.
