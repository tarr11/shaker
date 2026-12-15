# Teach Shaker a new material property

Make two oak boards with identical mass, stiffness and damping. Give their
surfaces different grain spacing, then scrape each at the same speed. A
final render will prove the new property caused the difference.

## Choose how the number will affect sound

| What you want to change | Where to put it |
| --- | --- |
| The way a solid rings when struck, including [Blender impacts](blender.md) | Start with the [standard material fields](../../materials/README.md#author-one) such as density, stiffness and loss. |
| A default for an existing action, such as grain spacing for a scrape | Define a property and bind it to the action control as below. |
| A measurement for another tool, such as moisture content | Omit `bindings`. The catalog exposes the value. It stays silent until a model reads it. |
| A new law for how a surface generates force | Write a [rub or scrape solver](../../extensions/README.md) that reads the property. |

A property definition specifies what a number means. A material supplies
its value. A binding tells an action where to use it. One definition can
serve many materials and several actions.

## 1. Create a project library

Run the examples from the repository root in one Bash shell with stable
Rust and Python 3.10+. The project lives under `target` for this exercise.
Copy the library somewhere permanent before cleaning build outputs.

```sh
cargo build --locked --release --bin studio
studio=target/release/studio
work=$(mktemp -d "$PWD/target/grain.XXXXXX")
export SHAKER_MATERIALS="$work/library"
echo "$work"
```

## 2. Define surface spacing

In the built-in sliding model, `grain_mm` controls the distance between
points in a random surface profile. At a fixed speed, the tool encounters
more variations per second on the finer surface. This describes texture
along the sliding path. It does not model wood grain direction.

To find controls for another action, call `soundlab_catalog` with
`{"striker":"scrape"}` or inspect `controls` in `GET /v1/catalog`.
Both rub and scrape accept `grain_mm` in millimetres from 0.1 to 10.

```sh
cat > "$work/surface-spacing.json" <<'JSON'
{
  "type": "shaker-property-1",
  "id": "surface-spacing",
  "description": "Spacing between sampled heights along the sliding path.",
  "unit": "mm",
  "min": 0.1,
  "max": 10,
  "bindings": {"scrape": "grain_mm", "rub": "grain_mm"}
}
JSON
"$studio" materials check "$work/surface-spacing.json"
"$studio" materials install "$work/surface-spacing.json"
```

`check` validates without installing. Units must match exactly, including
case. Shaker passes the number through without scaling. For multiple
bindings choose a range that fits **every** control. A dimensionless
property uses `"unit": ""`. Random seeds cannot be bound.

## 3. Give two materials different values

Export the built-in oak definition to preserve all six physical fields.
This script gives each copy a unique ID and one new value. The numbers
are illustrative. Replace them with measurements for a real material.

```sh
"$studio" materials show oak > "$work/oak.json"
python3 - "$work" <<'PY'
import json, sys
from pathlib import Path
folder = Path(sys.argv[1])
oak = json.loads((folder / "oak.json").read_text())
for name, spacing in [("fine-oak", 0.25), ("coarse-oak", 4)]:
    board = dict(oak, id=name, properties={"surface-spacing": spacing})
    (folder / f"{name}.json").write_text(json.dumps(board, indent=2))
PY
for name in fine-oak coarse-oak; do
  "$studio" materials check "$work/$name.json"
  "$studio" materials install "$work/$name.json"
done
"$studio" materials properties
```

Look for `values.fine-oak.surface-spacing` equal to 0.25 and
`values.coarse-oak.surface-spacing` equal to 4. Installation places the
definition in `library/properties/` and the materials in `library/`.
Leave the original oak export outside that folder. Built-in IDs are reserved.

## 4. Listen and prove the binding works

This uses the included Python client and a temporary local worker. It
writes two WAVs into the printed project folder, then makes a third render
with an explicit recipe override. No Python packages are required.

```sh
PYTHONPATH=clients/python python3 - "$work" <<'PY'
from pathlib import Path
import subprocess, sys
from soundlab import Soundlab

folder = Path(sys.argv[1])
with subprocess.Popen(["target/release/studio", "agent-worker"],
                      stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                      text=True) as worker:
    lab = Soundlab(worker.stdout.readline().strip())

    def scrape(material, **controls):
        settings = dict(material=material, striker="scrape", speed=0.35,
                        contacts={"scrape": {"load_n": 20, **controls}})
        wav, info = lab.render(preset="board", set=settings)
        print(material, controls, "peak pressure in Pa", info["peak_pa"])
        return wav

    fine = scrape("fine-oak")
    coarse = scrape("coarse-oak")
    (folder / "fine.wav").write_bytes(fine)
    (folder / "coarse.wav").write_bytes(coarse)
    assert fine != coarse
    assert fine == scrape("coarse-oak", grain_mm=0.25)
    print("The override reproduced fine.wav exactly.")
PY
```

The raw WAVs preserve simulated levels and may be quiet. Compare the
texture at a comfortable playback level. The last check forces the coarse
board to use the fine spacing. Matching WAV bytes confirm that the
difference comes from this control. An explicit recipe value wins over
the material binding, which wins over the action default.

## Use it from an agent

Start or restart the MCP worker with the same absolute `SHAKER_MATERIALS`
path. For a remote worker, install the files on the machine that renders.
Check `material_properties.values` in the full `soundlab_catalog`. Send this
design to `soundlab_design` or `POST /v1/render`.

```json
{
  "preset": "board",
  "set": {
    "material": "fine-oak",
    "striker": "scrape",
    "speed": 0.35,
    "contacts": {"scrape": {"load_n": 20}}
  }
}
```

Share the property definition and both material files with the recipe.
Install definitions before dependent materials. Installation refuses
to overwrite files. Use a fresh ID if the meaning or unit changes.

## If you hear no difference

- Check that the action appears in `bindings`. The Blender exporter handles
  impacts, so changing spacing here has no effect on a bouncing ball.
- Remove any explicit `contacts.scrape.grain_mm` from the recipe. Check
  `solvers.assignments` for a custom solver that might ignore grain spacing.
- Check the active library with `materials list` and restart old workers.
  Two properties on one material cannot supply the same action control.
- If no existing control expresses the physics, follow the
  [ridged oak example](../../extensions/README.md). It uses an unbound
  `ridge-spacing` value to generate regular pulses in a separate WebAssembly
  module. The built-in random surface model has no such periodicity.
