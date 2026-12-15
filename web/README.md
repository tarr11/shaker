# Shaker in the browser

Open the [playground](https://douglastarr.com/shaker/). Tap the mug near its
rim, then near the base. Use **Strike** to repeat the last impact. Try the
same location with different materials or a different room.

Under [What you’re hearing](https://douglastarr.com/shaker/#how), compare
the steel and rubber strikers, two sizes, or the sound with and without
reflections. Each comparison updates the instrument and plays the result.

**WAV** saves the sound you hear (48 kHz, mono, 16-bit PCM). **Scene** saves
the settings as JSON. Use **Open scene** to play that file again. Scenes refer
to the three built-in objects by name and are specific to the playground.
They contain no executable code, file paths or URLs. Audio and scene edits
stay in the browser.

## How it works

- The build runs the existing JavaScript shell solver to compute the shapes,
  natural frequencies and effective masses of the mug, bottle and bell. No
  recorded audio is bundled. Only the selected object's data is fetched.
- A Web Worker uses the Rust physics crate with the Studio feature disabled.
  It retunes the modes for material and uniform scale, maps the selected point
  to the nearest surface node, solves the contact, computes the vibration and
  radiation, then applies the rectangular room response. The microphone moves
  along a line in front of the object. The dry setting retains travel time and
  distance attenuation.
- The browser caches the latest WAV for instant replay. Web Audio plays its
  PCM samples directly. The waveform uses square-root amplitude for visibility.
- This is an audition model. The modal basis is fixed, so changes in Poisson's
  ratio and detailed construction are approximate. High modes are truncated,
  the mug has no handle and the bottle contains no liquid. Playback gain
  compresses level differences and limits peaks. The WAV is unsuitable for
  absolute pressure measurements.

## Build and test

From the repository root with stable Rust, rustup, Node.js 22.12+ and Python 3, run

```sh
rustup target add wasm32-unknown-unknown
npm run build:web
python3 -m http.server 8932 --bind 127.0.0.1 -d target/playground
```

Open [localhost](http://127.0.0.1:8932/). The contents of
`target/playground/` can be served from any static host under a subpath.
Use HTTPS or localhost. No cross-origin isolation or server process for sound
generation is required. GitHub Pages serves the root of the `gh-pages` branch.

With the static server still running, in another terminal run

```sh
npm ci
npx playwright install chromium webkit
npm run test:web
```

The parity test compares the WebAssembly output with native Rust sample by
sample. The browser tests check playback, parameter changes, downloads and
scene round trips. The product stills are checked in. To regenerate a still,
move its WebP file aside and run `blender -b -t 4 -P web/illustrate.py`
with Blender 4.0.

## Embed the engine

Copy the static build to a directory called `shaker` beside your page.
In a module script, create a worker and send it a scene. Send subsequent
requests after the previous response arrives. A user gesture may be needed
to play the resulting WAV.

```js
const worker = new Worker('./shaker/worker.js', { type: 'module' })
worker.onmessage = ({ data }) => {
  if (data.error) throw new Error(data.error)
  const url = URL.createObjectURL(new Blob([data.wav], { type: 'audio/wav' }))
  const player = new Audio(url)
  player.controls = true
  document.body.append(player)
}
worker.postMessage({
  version: 1, object: 'mug', material: 'ceramic', size: 1,
  point: [0.3, 0.82], striker: 'wood', speed: 1, distance: 1, room: 'dry'
})
```

The point is the horizontal fraction of the local radius (−1 to 1) and
the height fraction (0 to 1). Size is a multiplier, speed is in m/s, and
distance is in metres. On success the worker returns a WAV ArrayBuffer in `data.wav` and a
`data.measurements` object. It reports total contact time (`contactMs`),
peak force (`peakForceN`), lowest modeled resonance (`lowestHz`, zero
if none), number of retained modes (`modes`) and time of flight for the
direct path (`travelMs`). These are model predictions. The lowest mode
can be barely audible for a particular strike. Failures return `data.error`.

## Experiment gallery

The [public gallery](https://douglastarr.com/shaker/#experiments) adds
on-demand previews and standalone experiments to the instrument. The
standalone WebAssembly build above omits the gallery. Neither build needs
a running backend once deployed.

To build the full gallery, start with the prerequisites above, Bash,
FFmpeg with libmp3lame, and Python 3.11 or newer in a virtual environment.
Install dependencies with `npm ci` and
`python3 -m pip install -r research/labels/requirements.txt`.

Two studies require local data.

1. Follow the [gravel study](../research/gravel/README.md#reproduce) through
   the build.py step to populate `test-artifacts/gravel/`. This study includes
   trimmed, level-adjusted excerpts of [boots on gravel by kyles](https://freesound.org/people/kyles/sounds/452629/)
   ([CC0](https://creativecommons.org/publicdomain/zero/1.0/)).
2. Get Footstep-set.zip from [An audio dataset for sound effect variations by Yunyi Liu](https://doi.org/10.5281/zenodo.14286414)
   ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Run
   `python3 research/labels/footsteps.py --train /path/to/Footstep-set.zip`.
   This saves statistics under `data/footsteps/`. Only new filtered-noise
   renders derived from those statistics go into the site.

Run `npm run build:gallery` from the repository root. The build starts a
temporary loopback Studio server, renders the examples, stops it, computes
the guitar and vocal previews, and builds the browser experiments. Serve
`target/playground/` as above and run `npm run test:gallery`. To test a
deployment use `node web/gallery-test.mjs https://example.org/shaker/`.

The WebGPU bench uses the original real-time views. Its gallery previews
use the CPU models for the coupled guitar and isolated string, and the
analytic reference for the air pulse. The voice previews use the public
generic vocal tract model. The gallery scales preview peaks for listening
and preserves the distance ratio for the two pulse examples. The listening
desk offers the original Rust WAVs and recipes for comparison.
