# Blender auto-Foley

Give Shaker a Blender shot with a bouncing ball and a camera. It finds the
landings in the evaluated animation and synthesizes stereo impacts. Moving
a keyframe in Blender changes the next render. No server or add-on is needed.

## Try the example

Use Blender 4.0 (tested on 4.0.2), Python 3.10+, stable Rust and FFmpeg
with libx264. From the repository root run the following commands.

```sh
mkdir -p target/bounce
blender -b --factory-startup --python-exit-code 1 -P clients/blender/demo.py -- target/bounce/ball.blend
python3 clients/blender/foley.py target/bounce/ball.blend target/bounce/original --film
```

Open `target/bounce/original/shot.mp4`. The camera follows a plastic ball over
oak, glass and brass. The scene uses hand-keyed ballistic arcs and a short
series of diminishing bounces. The keys drive the motion. Shaker computes
the sound independently and leaves the motion alone.

Change two arcs over the glass into three shorter ones and listen again.

```sh
blender -b --disable-autoexec target/bounce/ball.blend --python-exit-code 1 -P clients/blender/edit.py -- target/bounce/edit.blend
python3 clients/blender/foley.py target/bounce/edit.blend target/bounce/revised --film
```

The original has 13 contacts and the revision has 14. The glass hits change
from frames 52, 66 and 80 to 52, 62, 71 and 80. All oak and brass hits keep
their timing. Verify both WAVs with
`python3 clients/blender/check_demo.py target/bounce/original target/bounce/revised`.

Omit `--film` for a faster audio-only pass. Each run replaces
the named outputs in the chosen directory.

## Use your own animation

Set an active camera, then give mesh objects these custom string properties
under Object Properties → Custom Properties.

| Property | Value |
| --- | --- |
| `shaker_role` | `sphere` for a moving solid ball or `panel` for a stationary axis-aligned box |
| `shaker_material` | Optional override for the active material name, such as `oak`, `glass`, `brass` or `plastic`. See [materials](../../physics/src/material.rs). |

Use metre-scale geometry with equal dimensions for each ball and a flat
top for each panel. Bake simulations before exporting. The exporter reads
evaluated transforms with embedded script auto-execution disabled. Use trusted
Blender files and a separate output directory. Keep the frame step at one
and use the normal scene camera render for film output.

```sh
python3 clients/blender/foley.py path/to/scene.blend target/take
python3 clients/blender/foley.py target/take/shot.json target/remix
```

The first command exports `shot.json` and renders `shot.wav`. The second
renders the editable JSON directly. Edit `impacts` to adjust timing, speed
or contact position. Change a panel material in `panels`. Re-export the
Blender file to detect contacts again after editing motion. Times are
seconds from the first frame. Positions are world-space metres. The camera
track records position and the stereo right axis at each frame.

## Scope and checks

- The detector estimates top-face arrivals from sampled sphere positions
  within 1 mm of a panel. It interpolates crossings and estimates incoming
  normal speed from recent motion. It can miss bounces between frames.
  Side impacts, rolling, friction and arbitrary mesh collisions are outside
  this prototype. Run `python3 clients/blender/test_contacts.py` for detector tests.
- Shaker approximates the panel by a grid of cubes and solves up to 32 free
  vibration modes. Decorative supports and bevels are ignored. Each strike
  uses the sphere's radius, estimated mass and speed. Independent hits ring
  for up to two seconds. The shot uses one peak gain across both channels.
- Pressure and propagation delay use camera position at impact. Stereo pan
  and relative distance gain follow the camera through each decay. This is
  a direct path without room reflections, Doppler or occlusion.
