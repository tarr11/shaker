# Gravel reference study

The reference is the [HQ MP3 preview](https://cdn.freesound.org/previews/452/452629_612689-hq.mp3)
of [footsteps boots heavy gravel ext.wav by kyles](https://freesound.org/people/kyles/sounds/452629/),
released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
The excerpt starts at the beginning of the decoded preview. The first six
footfalls occupy 0–4.735 seconds. The following six occupy 4.735–9.324 seconds.

## Reproduce

From the repository root with Node, FFmpeg, Python 3, NumPy and SciPy.
The study used NumPy 2.5.5 and SciPy 1.18.1. The preview is downloaded
separately and the checksum pins the version used here.

```sh
work=test-artifacts/gravel-work
mkdir -p "$work"
curl -fsSL https://cdn.freesound.org/previews/452/452629_612689-hq.mp3 -o "$work/boots.mp3"
echo "ee84c8900238aa6ee048c589bc67f6a16ae4ad095817c326428c6ad4dff33abf  $work/boots.mp3" | sha256sum -c -
ffmpeg -loglevel error -y -i "$work/boots.mp3" -ar 48000 "$work/full.wav"
python3 research/gravel/fit.py "$work"
python3 research/gravel/build.py "$work" test-artifacts/gravel
node research/primitives/render.mjs "$work/fit-match.json" "$work/check.wav"
cmp "$work/check.wav" "$work/fit-match.wav"
python3 -m http.server 8434 --bind 127.0.0.1 --directory test-artifacts
```

Open http://127.0.0.1:8434/gravel/ or run the Playwright test with
`GRAVEL_URL=http://127.0.0.1:8434/gravel/ node research/gravel/test.mjs`.
The page embeds 32 kHz µ-law previews and starts a Web Audio buffer
directly on tap. No media element or separate file fetch is needed.
Open `quick.html` for two steps per side. Run `quick-test.mjs` with
the same GRAVEL_URL to measure both halves with a Web Audio analyser
while native media playback is stalled.
The playback test blocks subrequests and checks the stalled-player fallback.
The primary WAVs have a fixed gain per clip to reach −30 LUFS. Raw
renderer outputs and the fitted JSON files are available separately.

## What was fitted

The renderer is unchanged from commit 9ba47bc. A separate Python analysis
pass measures ten frequency bands on a 1 ms grid. It estimates the envelopes
of a 67 Hz oscillator and nine filtered noise sources for each footfall.
Seven render-and-compare passes adjust the levels and retain the lowest
whole-excerpt error. Each scene runs with only the frozen renderer and its
JSON. No recorded waveform, phase, sample player or convolution kernel
enters the scene. Detailed time and frequency information **does** enter
the envelopes. The full fit uses 9,523 control points. Simplifying it
leaves 1,348. This is a form of analysis and resynthesis.

The second excerpt reuses the same six envelopes in the same order.
Detected landing times move the gestures, stretching only the quiet edges
outside the central −100 to +210 ms. No levels from the second excerpt
are used to fit these gestures. The earlier scene is retimed to the same
landing schedule in both trials, retaining its built-in variations apart
from start-time jitter. Both excerpts are from one recording.

## Results

Mean absolute band-level error, dB, during active moments, rounded to two decimals.

| Excerpt | Earlier scene | Full fit | Simplified |
| --- | ---: | ---: | ---: |
| First six | 9.38 | 1.88 | 2.61 |
| Next six | 12.21 | 9.71 | 9.48 |

For scoring, match total energy over the excerpt, express band powers
relative to the maximum total frame power of the reference, floor at
−50 dB, and average the absolute differences across all ten bands at
times within 30 dB of the reference peak. The fit minimizes a closely
related full-duration score. Both favor matching the exact timing of
individual clicks. This is neither a listening score nor evidence that
the model recovered physical properties of boots or gravel.
