# Add impact sounds to a Blender shot

Start with an animation you can hear, then change the sound of one object
without touching its appearance or animation. The same workflow works on
your own shot. Shaker reads Blender's evaluated motion, finds contacts and
renders stereo audio from the scene camera. No add-on or server is required.

## 1. Render a reference take

Use a Shaker source checkout, Blender 4.0.2 on your PATH, Python 3.10+ and
stable Rust with Cargo. Run the commands from the repository root in one
Bash shell. The first build can take several minutes. This example uses a
fresh project library so it leaves your installed materials alone.

```sh
mkdir -p target
take=$(mktemp -d "$PWD/target/ball.XXXXXX")
export SHAKER_MATERIALS="$take/library"
echo "$take"
blender -b --factory-startup --python-exit-code 1 -P clients/blender/demo.py -- "$take/ball.blend"
python3 clients/blender/foley.py "$take/ball.blend" "$take/original"
```

Play `original/shot.wav` inside the printed folder. The plastic ball lands
on oak, glass and brass. Open `ball.blend` to see its path. For playback
in Blender, add the WAV as a sound strip in the Video Sequencer starting
at the scene's **first frame**. The WAV includes the time before the first
impact. Aligning its start with the first bounce would shift every hit late.

## 2. Check the timing

The exporter also wrote `original/shot.json`. Inspect the contact list before
changing the sound. This command prints the frame, target and incoming speed.

```sh
python3 - "$take/original/shot.json" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    shot = json.load(f)
for hit in shot["impacts"]:
    frame = shot["first_frame"] + hit["time"] * shot["fps"]
    print(f'{frame:6.1f}  {hit["panel"]:10s}  {hit["speed"]:.2f} m/s')
PY
```

Expect 13 hits, including glass at frames 52, 66 and 80. The contact time
is when the ball touches the surface. The sound reaches the camera slightly
later because Shaker includes propagation delay.

## 3. Change the sound of the glass panel

Keep the glass shader and give the panel the acoustic properties of
[Japanese hinoki](../../materials/japanese-hinoki.json). This first pass
edits a **copy** of the exported shot, so you can compare the same impacts
without running Blender again.

```sh
cargo build --locked --release --bin studio
target/release/studio materials install materials/japanese-hinoki.json
python3 - "$take" <<'PY'
import json, sys
from pathlib import Path
folder = Path(sys.argv[1])
shot = json.loads((folder / "original/shot.json").read_text())
shot["panels"]["glass"]["material"] = "japanese-hinoki"
(folder / "hinoki.json").write_text(json.dumps(shot, indent=2))
PY
python3 clients/blender/foley.py "$take/hinoki.json" "$take/remix"
```

Listen to `remix/shot.wav` around 1.7–2.7 seconds. The timing stays fixed.
Listen for the change in pitch and decay. Shaker sets one peak gain per
shot, so absolute playback levels can differ across takes.

## 4. Keep the edit in Blender

A new export reads the Blender objects again. To keep the change, open
`ball.blend`, select the object named **glass** in the Outliner and go to
**Object Properties → Custom Properties**. Add a property, edit it, set
its type to **String**, name it `shaker_material` and give it the value
`japanese-hinoki`. Save a copy as `edited.blend` next to `ball.blend`.

An agent working inside Blender can make the same edit in the Python console.

```python
bpy.data.objects["glass"]["shaker_material"] = "japanese-hinoki"
```

For a synchronized movie, install FFmpeg with libx264 and run the following.
This renders every frame. Omit `--film` for quick audio passes.

```sh
python3 clients/blender/foley.py "$take/edited.blend" "$take/final" --film
```

Open `final/shot.mp4`. The film command takes a Blender file. JSON input
supports audio only. Use a separate output folder for each take because
rerunning a command replaces its outputs.

## Bring your own shot

Choose an active camera and set the frame range with step 1. Bake any
simulation first. Tag each participating object with a **String** custom
property named `shaker_role`. Leave scenery untagged.

| Object | Role | What Shaker expects |
| --- | --- | --- |
| Moving ball | `sphere` | A fixed diameter on all three axes |
| Moving rigid prop | `striker` | A closed mesh with stable vertex order and scale |
| Stationary board | `panel` | An axis-aligned box. A sphere lands on its top face |
| Stationary bell or rod | `mesh` | One closed, connected solid. Thin hollow walls can disappear |

Give each tagged object a `shaker_material` string or use the active Blender
material's name. The override wins. The exporter lowercases the active name,
so `Oak` resolves to `oak` while `Oak.001` needs an override. Shader settings
such as Blender's Roughness do not supply physical parameters. Check IDs
with `target/release/studio materials list` in the same shell.

For example, place a 10 cm diameter ball over a level panel whose top is
at Z = 0 m. Key the centre above 5 cm on the preceding frame, at 5 cm on
the hit frame, then above it again. Keep the ball over the panel footprint.
Render the saved file with `python3 clients/blender/foley.py my-shot.blend target/my-take`.

| Symptom | First check |
| --- | --- |
| No contacts | Check the roles, active camera and frame range. A ball already resting on frame one has no arrival. |
| Missing side hit | Use a solid `mesh` target. Add vertices near a rigid striker's contact point and sample fast motion at a higher frame rate. |
| Unknown material | Check the ID and library path on the rendering machine. A new shell needs the same absolute `SHAKER_MATERIALS` path. |
| Old timing after a keyframe edit | Render the saved `.blend` again. The JSON contains a snapshot of the previous motion. |

Use trusted Blender files. For mesh limits, contact detection and a second
worked example, see [the chimes and exporter reference](../../clients/blender/README.md).
The exporter currently detects impacts. To model a continuous scrape,
[define a surface property](properties.md) and render that action in Studio.
