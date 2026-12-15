# Playable gravel walk

A scene generator for the frozen Soundlab renderer. Its only runtime inputs
are a 1.3 KB profile and a few controls. No samples, network calls, fitted
per-step curves or Python dependencies are needed at playback time.

From the repository root with Node, generate a six-step walk or one game cue.

```sh
node research/gravel/playable/render.mjs /tmp/walk '{"pace":92,"weight":68,"gravel":44,"seed":73}'
node research/gravel/playable/render.mjs /tmp/step '{"count":1,"seed":93}'
node research/gravel/playable/build.mjs
node research/gravel/playable/test.mjs
```

Each render writes a mono 48 kHz WAV and a matching JSON scene. Pass the
JSON to `research/primitives/render.mjs` to reproduce the WAV. The build
checks the frozen engine digest and emits a stand-alone browser instrument
at `test-artifacts/gravel/play/index.html`. Tests use Playwright.

## Controls

All controls are integers. `pace` is a target of 55–145 steps/minute,
default 76. It also affects the duration of contact. `count` accepts 1–12
steps, default 6. Optional `starts` in seconds specifies the exact nominal
landing schedule for analysis, with at least 50 ms of lead-in. `seed`
accepts 0 through 4294967295, default 42. The same seed and controls
reproduce the same performance. `weight` and `gravel` range from 0 to
100, both defaulting to 50. Their mappings are hand-authored.

- Weight alters low-frequency level, pitch and contact duration. It has
  no calibrated relationship to a person's mass.
- Gravel changes the high-frequency component of the shared sound along
  with the density and level of two additional particle layers. Zero
  removes the particles. It cannot infer how the boots sound on another
  surface from this recording.
- Each generated walk is peak-normalized. For individual cues the game's
  gain should reflect the force of the landing.

## Derivation and evaluation

First reproduce the [gravel fit](../README.md) from kyles' [CC0 recording](https://freesound.org/people/kyles/sounds/452629/).
Then run these commands with the same Python environment.

```sh
python3 research/gravel/playable/reduce.py test-artifacts/gravel-work/fit-match.json
python3 research/gravel/playable/analyze.py test-artifacts/gravel-work
```

The reduction aligns each step at the first strong broadband contact,
averages power in 18 unequal time bins per voice and takes the median
across the six steps. It retains level spread and relative rhythm. The
model has 180 shared envelope points and 40 additional hand-authored
points for particle bursts and their gain envelopes. Those 220 points
are stored once in the scene regardless of walk length. This count
excludes event times, gains, random spreads and other parameters.

The evaluation reuses the previous study's active band-level error. It
aligns nominal contact 14 ms before each measured peak, averages six
seeds and checks the effect of control extremes across four seeds.
Randomized clicks are penalized when they occur at different times.
Neither a recording of a different person nor independent weight or
surface measurements were available for validation.

Across seeds 42–47 the mean errors were 5.55 dB on the source six steps
and 9.79 dB on the next six. The detailed reconstruction scored 1.88 dB
and 9.71 dB respectively. The reduction trades reconstruction accuracy
for editability and does not improve prediction of later steps.
