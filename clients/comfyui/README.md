# Shaker for ComfyUI

Build a physical sound with five nodes and connect it to any ComfyUI node
that accepts `AUDIO`. Start with a brass bar struck in a room or an oak
board scraped in dry mono. Both workflows end in **Preview Audio**.

## Install

1. Start Shaker Studio. From the root of a [Shaker checkout](https://github.com/tarr11/shaker)
   with stable Rust installed, run `cargo run --locked --release --bin studio`.
   Leave it running. Check that [the catalog](http://127.0.0.1:8371/v1/catalog)
   returns JSON. Skip this step if Studio is already running.
2. Copy the **shaker** folder next to this guide into your ComfyUI
   installation's `custom_nodes` folder. The resulting path should be
   `ComfyUI/custom_nodes/shaker/__init__.py`. The adapter uses ComfyUI's
   existing NumPy and PyTorch. It needs no model weights or extra packages.
3. Restart ComfyUI. Drag [brass-bar.json](brass-bar.json) onto the canvas and
   click **Run**. Play the result in Preview Audio. Change `size_mm` from
   380 to 250 and run again to hear how shortening the bar changes the pitch.
4. Load [oak-scrape.json](oak-scrape.json). Try changing the speed from
   0.4 to 0.8 m/s while keeping the surface fixed. Connect **Shaker Render**
   to **Save Audio** to keep a file beyond the preview session.

## Build a graph

Find the nodes under **audio → Shaker**. Connect **Material → Object**,
then plug **Object**, **Interaction** and **Environment** into **Render**.
The first four nodes just assemble settings. Render requests a recipe and
audio from Studio when the workflow runs.

| Node | What to change |
| --- | --- |
| Material | Enter a built-in or installed ID such as `brass`, `oak` or `glass`. Leave `properties_json` at `{}` or supply all three overrides, e.g. `{"young_gpa":11,"density_kg_m3":700,"loss":0.03}`. |
| Object | Choose a preset and set its longest side in millimetres. Pick a size that leaves room for the preset wall thickness. |
| Interaction | Choose an action and speed in m/s. Use `{}` for the action and material defaults. Try `{"mass_g":30,"radius_mm":5}` with rod or `{"load_n":12,"roughness_um":45}` with scrape. |
| Environment | Choose a named room. Set microphone spacing to 0 for mono or 1–100 cm for stereo. Facing sets the pair's orientation in degrees. Dry always returns mono. |
| Render | Leave normalize on for listening. Turn it off for comparisons where relative level matters. |

Render returns 48 kHz audio, a Studio recipe JSON string and a diagnostics
JSON string. Connect the strings to text display nodes to inspect them.
Normalization applies one gain across channels to reach a peak of 0.8
unless silent. Diagnostics report the original physical result plus
`comfy_gain`. Normalizing cannot recover clipping in the source WAV.

## Libraries and servers

Studio reads the material library. Install custom materials and solvers on
that machine and restart Studio after edits. For a new property, use its
material ID and leave the matching action control unset. For example,
remove `roughness_um` from the oak workflow to hear a material's own
roughness. Check `/v1/catalog` for material IDs, actions and control units.
ComfyUI can cache an unchanged graph. After editing the library, restart
ComfyUI or change an input to force a fresh render.

By default the nodes use `http://127.0.0.1:8371` from the **ComfyUI server**.
For a separate machine or container, set `SHAKER_URL` to a trusted reachable
Studio base URL in ComfyUI's environment before startup. Omit `/v1`.
Keep Studio private. The local service has no authentication. Workflows
cannot choose a server, install code or launch Studio.

Each render produces one object sound. The adapter does not infer events
from video or import a Blender timeline. You can connect its audio to
downstream video or mixing nodes.

Tested with ComfyUI 0.49.0 on CPU. To run the integration checks, build
the release Studio binary and run `python test/comfyui.py` from the Shaker
root using ComfyUI's Python environment.
