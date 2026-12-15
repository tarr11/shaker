# Does moving the strike change the right resonances?

**One ceramic mug, five hit positions, 100 microphone positions per hit.** The Rust model predicts useful changes below 6 kHz. Across the full band the answer depends heavily on resolution. These results do not establish absolute level or generalize to other objects.

## Reproduce locally

The RealImpact data stays out of the repository. Use the existing local mug directory containing measured.json and the preprocessed mesh, vertexID.npy and listenerXYZ.npy.

```sh
cargo build --release --example strength
for grid in 4 3 2.5 2; do
  node research/props/rust-strength.mjs data/realimpact/64_CeramicMug "$grid"
  node research/props/rust-strength.mjs data/realimpact/64_CeramicMug "$grid" --interpolate
done
```

The Rust example solves the raw surface using 50 modes, a fixed loss factor of 0.001 and one effective stiffness fitted to the two lowest observed pitches. The drive is a unit impulse along the nearest scanned triangle's normal. The mean power spectrum uses every sixth receiver, a 131072-point FFT at 48 kHz and the same falling half-window as the JavaScript comparison. A measured peak looks for the strongest simulated response within 1.5% of its pitch. A maximum on the search boundary can be a missed resonance. The report counts these and includes them in the level score. T60 comparisons omit boundary maxima and require a nearby mode. Use `--rows` to inspect the matches.

## Level error

The recording scale is unknown. One dB offset estimated from the first hit is applied to the scores for the other four hits. These are RMS errors over 52 measured peak and hit combinations, including 14 below 6 kHz, 5 between 6 and 8 kHz and 33 between 8 and 13 kHz. The fit uses pitches from this object and the assumed loss came from this mug. Only the level offset is held fixed from hit one.

| Grid | Fitted stiffness | Below 6 kHz | 6–8 kHz | 8–13 kHz | Overall |
|---|---:|---:|---:|---:|---:|
| 4 mm | 34.38 GPa | 4.65 dB | 5.56 dB | 12.50 dB | 10.39 dB |
| 3 mm | 38.25 GPa | 2.77 dB | 5.40 dB | 16.39 dB | 13.24 dB |
| 2.5 mm | 40.07 GPa | 6.23 dB | 7.43 dB | 13.76 dB | 11.66 dB |
| 2 mm | 42.15 GPa | 6.95 dB | 6.98 dB | 11.29 dB | 9.93 dB |

## Change with strike location

For each measured peak also seen unambiguously on the first hit within 0.4%, compare the change in dB between hits. This cancels any common level offset. The baseline predicts zero change. There are 38 comparisons, only seven of them below 6 kHz. The alternate drive distributes the impulse to the four nodes on the closest voxel face by bilinear interpolation.

| Grid | Below 6 kHz | 8–13 kHz | All, nearest surface node | All, interpolated |
|---|---:|---:|---:|---:|
| No change | 8.34 dB | 9.28 dB | 9.36 dB | 9.36 dB |
| 4 mm | 2.45 dB | 11.01 dB | 9.65 dB | 10.48 dB |
| 3 mm | 3.32 dB | 11.00 dB | 9.58 dB | 10.27 dB |
| 2.5 mm | 3.90 dB | 11.65 dB | 10.66 dB | 10.45 dB |
| 2 mm | 2.69 dB | 8.09 dB | 7.22 dB | 6.50 dB |

The two band columns use the nearest surface node. Interpolation improved the full-band change score at 2 mm but worsened both coarser results. It stays in the experiment. Before changing the production drive, check other objects and investigate whether high-band peak matching is confusing nearby modes. The effective stiffness still changes with resolution. Keep that uncertainty separate from errors in how the strike couples to the mesh.

## Cross-check on a second shape

A frequency check on two [RealImpact](https://github.com/samuel-clarke/RealImpact) objects shows why a single stiffness fit needs independent validation. Take peaks below 13 kHz present on at least three of five strikes within a 0.15% interval. Use one strongest peak per strike and the median across strikes. Count ordered one-to-one matches within 2%. Then scale all calculated frequencies by the ratio of the sums of the lowest two observed and calculated frequencies. Exclude those first two from both sets for the last two columns. The nearest-frequency statistic permits reuse and measures error even for unmatched observations.

| Object | Grid mm | Raw matches | Held-out matches | Median nearest error |
|---|---:|---:|---:|---:|
| Ceramic mug | 4 | 2/13 | 10/11 | 0.61% |
| Ceramic mug | 3 | 3/13 | 9/11 | 0.69% |
| Glass goblet | 4 | 1/4 | 1/2 | 7.61% |
| Glass goblet | 3 | 1/4 | 0/2 | 7.87% |
| Glass goblet | 2.5 | 2/4 | 0/2 | 8.66% |
| Glass goblet | 2 | 2/4 | 1/2 | 9.22% |

The goblet has only four recurring peaks around 1887, 3672, 4860 and 11001 Hz. Correspondence of its first two peaks to the first two modes is doubtful. Finer voxels did not resolve this. Treat the fit as exploratory. These scores do not measure timbre, extra predicted peaks or listener preference.

After preparing each object's measured.json with research/props/realimpact.mjs, run the following for the goblet. Substitute 64_CeramicMug, ceramic and grids 4 and 3 for the mug.

```sh
dir=data/realimpact/94_GlassGoblet
for grid in 4 3 2.5 2; do
  target/release/soundlab modes "$dir/preprocessed/transformed.obj" --cube "$grid" --material glass --count 50 --out "$dir/model-$grid.json"
done
node research/props/recurring.mjs "$dir/measured.json" "$dir"/model-*.json
```
