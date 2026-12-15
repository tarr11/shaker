# Write a sliding contact solver

A material author can replace the contact model for `rub`, `scrape` or both.
Your WebAssembly module computes a series of normal forces in newtons.
Shaker applies friction, solves the object's vibration and renders the
microphone and room. You can distribute the module independently of Shaker.

The [ridged oak example](ridges/ridges.c) models a point sliding over regularly
spaced parabolic ridges. Force varies with indentation to the power 1.5.
The example scales each pulse to maintain the requested average load and
rounds the number of crossings to make a periodic signal. At 0.4 m/s, 2 mm
spacing gives 200 pulses per second. Change the spacing to 4 mm for 100.
The board's resonances determine which harmonics stand out. This is an
illustrative surface model with no measured oak calibration.

## Try it in a private library

Build Studio once with `cargo build --locked --release --bin studio`.
From the repository root, use Clang with the wasm32 target, wasm-ld and
Python 3 to build just the extension.

```sh
mkdir -p target/ridges
clang --target=wasm32 -O2 -nostdlib \
  -Wl,--no-entry,--strip-all,--export=shaker_input,--export=shaker_force \
  -o target/ridges/ridges.wasm extensions/ridges/ridges.c
python3 extensions/pack.py extensions/ridges/manifest.json \
  target/ridges/ridges.wasm target/ridges/ridges-v1.json
export SHAKER_MATERIALS="$(mktemp -d)"
studio=target/release/studio
"$studio" solvers check target/ridges/ridges-v1.json
"$studio" solvers install target/ridges/ridges-v1.json
"$studio" materials install extensions/ridges/ridge-spacing.json
"$studio" materials install extensions/ridges/ridged-oak.json
"$studio" solvers list
"$studio"
```

Use the same environment for MCP or restart your worker after installation.
Check `solvers.definitions` and `solvers.assignments` in `GET /v1/catalog`
or `soundlab_catalog`. Send this to `POST /v1/render` or `soundlab_design`.

```json
{"preset":"board","set":{"material":"ridged-oak","striker":"scrape","speed":0.4}}
```

Look for `solver: "ridges-v1"` in render diagnostics. To compare spacings,
copy [the material](ridges/ridged-oak.json), give it a new ID, change
`properties.ridge-spacing` to 4 and install that file. Both materials share
the same module. For the automated integration test run
`python3 -B test/solver-extension.py` with the release binary built.

## Publish a solver

Ship the packed solver JSON, any [property definitions](../materials/README.md)
and the material JSON as separate files. Include source and license information.
Choose a new versioned solver ID for changed behavior. Installation refuses
to overwrite existing IDs. A recipe references a material by ID, so anyone
reproducing a render needs the same library.

The [manifest](ridges/manifest.json) declares the ABI, solver ID and an
ordered list of up to 32 required properties. The packer adds `wasm_base64`.
The complete JSON must fit in 16 KiB. The material maps actions to solver IDs
in `"solvers": {"scrape": "ridges-v1", "rub": "ridges-v1"}`. Each required
property must have a value and its registered unit must match exactly.
Unassigned actions keep their built-in behavior. This first interface covers
native Studio sliding contact only. Impacts, rolling, gait, Blender collision
rendering, the browser playground and object mode calculations are unchanged.

## shaker-sliding-force-1

Export two functions from a standalone WebAssembly module with no imports.
Each render gets a fresh instance. Shaker calls
`shaker_input(i32 slot, f64 value) -> void` once per supplied slot in order.
Ignore unknown slots. Inputs use SI units unless specified.

| Slot | Value |
| --- | --- |
| 0, 1 | Sample rate in Hz, sample count (currently 48000 and 96000) |
| 2, 3, 4 | Speed in m/s, load in N, friction coefficient |
| 5, 6, 7 | Grain length in m, roughness in m, seed |
| 8, 9 | Young's modulus in Pa, density in kg/m³ |
| 10, 11 | Poisson ratio, loss factor |
| 12, 13 | Contact Young's modulus in Pa, restitution |
| 14 | Body mass in kg |
| 15–17 | Contact node x, y, z in model space in m |
| 18 | 0 for rub, 1 for scrape |
| 32–63 | Custom values in manifest order, in the declared units |

Shaker then calls `shaker_force(i32 frame) -> f64` for each frame from zero
through sample count minus one. Return a finite normal force from 0 to 1000 N
inclusive. The frequency-domain response assumes a periodic signal and skips
DC. A constant load alone produces silence. The module decides how to use
its inputs. It receives no feedback from the vibrating object.

## Execution boundary

Treat the library directory, including any `SHAKER_MATERIALS` override, as
trusted configuration. Review a solver before installing it. Anyone able
to select an installed material for rendering can trigger its assigned solver.
Material files and recipes cannot install modules. Checking, installing,
listing and inspecting validate modules without executing guest code.

Studio interprets WebAssembly with wasmi. There are no host imports, WASI,
filesystem or network APIs. Per instance, Studio allows one linear memory
up to 2 MiB, one table up to 1024 elements, recursion depth 64 and 24 million
fuel units shared by startup, input and force calls. Fuel limits interpreter work. Elapsed time varies by machine. A trap, invalid output or exhausted budget fails the
render with the solver ID. Shaker never silently substitutes a different force.
