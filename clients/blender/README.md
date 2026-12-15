# Blender auto-Foley

Give Shaker a Blender shot with a bouncing ball and a camera. It finds the
landings in the evaluated animation and synthesizes stereo impacts. Moving
a keyframe in Blender changes the next render. No server or add-on is needed.

New to Shaker? [Follow the step-by-step Blender guide](../../docs/guides/blender.md)
to inspect the hit frames and change how a panel sounds without touching its shader.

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

## Try a rotating striker and two chimes

The second example swings an oak block into the sides of solid brass and
aluminum cylinders. Edit the swing timing and lengthen the aluminum rod from
39 to 52 cm. The pitch change comes from solving the new geometry. The
rotation and positions are keyed in Blender, with no sound markers.

```sh
mkdir -p target/chimes
blender -b --factory-startup --python-exit-code 1 -P clients/blender/chimes.py -- target/chimes/original.blend
blender -b --factory-startup --python-exit-code 1 -P clients/blender/chimes.py -- target/chimes/edit.blend --edit
python3 clients/blender/foley.py target/chimes/original.blend target/chimes/original --film
python3 clients/blender/foley.py target/chimes/edit.blend target/chimes/edit --film
```

Expect contacts on frames 13, 34, 55, 76 and 97 in the first movie and 13,
29, 46, 76 and 97 in the second. Run the Blender geometry checks with
`blender -b --factory-startup --python-exit-code 1 -P clients/blender/test_mesh.py`.

## Use your own animation

Set an active camera, then give mesh objects these custom string properties
under Object Properties → Custom Properties.

| Property | Value |
| --- | --- |
| `shaker_role` | `sphere` for a moving solid ball or `striker` for a moving rigid mesh. Use `panel` for a stationary axis-aligned box or `mesh` for a stationary closed solid |
| `shaker_material` | Optional override for the active material name, such as `oak`, `glass`, `brass` or `plastic`. See [materials](../../physics/src/material.rs). |

You can also [install a material](../../materials/README.md). For example,
set `shaker_material` to `japanese-hinoki` after installing the sample.
The Foley renderer looks up the ID when rendering the JSON.

For `striker`, give the object an optional **float** property `shaker_radius`
in metres (default 0.005). It sets the local contact stiffness through the
tip radius in the Hertz model. Mass comes from mesh volume and density.
Use a closed mesh with constant scale and vertex order. Include vertices
where the prop is supposed to make contact, for example around a heel.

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
  This fast path handles sphere-on-panel only. Run `python3 clients/blender/test_contacts.py` for detector tests.
- With a mesh target or striker, Blender sweeps a sphere or individual
  striker vertices along straight segments between evaluated frames against
  a triangle search tree. Contact positions and normals are in world space.
  It keeps the first arrival per pair per frame and suppresses repeats until
  release. Edge-only contacts, fast curved motion and sparse striker geometry
  can miss. Use a higher frame rate or subdivide the striker where needed.
  Rolling, sustained friction and moving targets are outside this prototype.
- Use one connected, watertight solid per mesh target, up to 100,000 triangles.
  Shaker voxelizes the actual world-oriented triangles on a coarse grid with
  at most 32 cells along its longest dimension and a budget of 1,400 cells.
  Thin walls and small features may disappear. Avoid hollow thin shells.
- Shaker approximates each target by a grid of cubes and solves up to 32 free
  vibration modes. Separate supports are ignored. Each strike
  uses the striker radius, estimated mass and normal speed. Independent hits ring
  for up to two seconds. The shot uses one peak gain across both channels.
- Pressure and propagation delay use camera position at impact. Stereo pan
  and relative distance gain follow the camera through each decay. This is
  a direct path without room reflections, Doppler or occlusion.
