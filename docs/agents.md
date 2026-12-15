# Shaker for agents

Ask your coding agent to “Add sounds to this game. Respect the existing mixer and test a round.” Use the MCP adapter for local files, or call HTTP directly for a pipeline.

## Use a shared material

Call `soundlab_catalog` to see installed IDs. Use one in `set.material`,
for example `{"preset":"bar","set":{"material":"japanese-hinoki"}}`.
See the [JSON library](../materials/README.md) for local installation and
validation. Restart the worker after an install. Share the material file
with the recipe so another machine can resolve the same ID.

Check `solvers.assignments` for material-specific rub and scrape models.
The render diagnostics name the active extension in `solver`. Install
[solver packages](../extensions/README.md) separately on the worker.

Check `material_properties.definitions` and `material_properties.values`
in the full catalog for shared properties. A binding supplies a default
for one action control. Explicit recipe contacts take precedence. For
example, compare `polished-oak` and `rough-oak` on a board with striker
`scrape` and leave `roughness_um` unset to hear the material difference.

## Add sounds to a game

For game projects, add `--project /path/to/game` to MCP setup. Call `soundlab_discover` first. It reads that directory locally, or the sound folder if no project is set. It never runs the game. Only the agent receives the report, which includes relative paths, handler names, signals and suggested designs. Source stays off the rendering service.

The adapter parses JavaScript, TypeScript, JSX, TSX and inline HTML scripts. A simpler text scan looks for conventional void callback definitions in Unreal C++ (.cpp, .cc) and Unity C# (.cs), and named functions in Godot GDScript (.gd). It does not inspect Blueprints, serialized scenes, macros or animation timelines. For example, verify that OnCollisionEnter runs once for the desired impact, then inspect the game’s audio bus before adding a sound. Rescan after wiring and review any remaining suggestions.

Check the reported lines and columns. Verify that a handler commits a change and avoid triggering a second time on a signal it emits. Review existing audio, previews, retries and undo. The scan looks for common names, signals and board history updates. It can miss events or suggest false positives. It skips symlinks, hidden and common generated directories. Limits are 400 source files, 1 MiB each, 12 MiB total, 10,000 directory entries, 12 levels and 250 candidates. Check skipped, truncated and parseWarnings. Page through candidates with offset and limit. Each page includes the complete draft.

Edit the draft event names and settings, then pass the draft to soundlab_game if it has events. For HTTP or Python, run `node clients/mcp/discover.mjs /path/to/game` after adapter setup. Its draft uses the nested HTTP format below. For other engines inspect the game manually.

Open the repository in your coding agent and ask it to add sounds to the game. The agent can read gameplay code, choose physical designs, call soundlab_game, then connect the assets to existing events through the engine’s audio facilities. The service receives the submitted designs. It does not need your game source. The [playable example](/game) uses browser audio and precomputed WAVs.

```json
{
  "format":"wav",
  "events":[
    {"event":"player.land","design":{"preset":"board","set":{"striker":"mallet"}},"speeds_m_s":[0.5,1.5,3]},
    {"event":"water.enter","design":{"preset":"splash"},"takes":3},
    {"event":"cart.move","design":{"example":"15"}}
  ]
}
```

POST this to /v1/game. In Python call lab.game(events, format="wav"). For MCP move the design fields directly into each event. For WAV output, copy the generated files.runtime directory into your game. It contains only events.json and the referenced WAVs. Use the plan argument to rebake a saved soundlab.json with soundlab_game. Save the plan with your project, outside the shipped assets. It can contain geometry. Rebuild using the same engine version to reproduce the original sound.

Choose wav for dry 24-bit WAVs, unreal for dry 16-bit WAVs and the editor importer. Supply 1–32 unique event names beginning with a letter. Dots and hyphens become underscores in case-insensitive folder names. The entire request fails if any event fails. Keep archives under 256 MiB.

The events.json map lists the clips, gain and loop flag for each event. With nearest_speed choose the closest of 1–6 increasing impact speeds in metres per second. With cycle advance through 1–6 gait or water takes. A single clip uses single. Trigger once per event and stop looping sources on exit. Use the game’s native mixer and spatialization. Keep the event paths and WAVs together. A shipped game needs no Shaker service.

Each event has two alternative linear gains. Use mix_gain directly for a starting mix. It targets a sample peak of 0.25 per one-shot or 0.10 per loop, measured across all takes and speeds. To preserve differences such as move versus capture, assign the same mix_group string to both events. The quietest required gain per pascal applies to the group. Use gain instead for calibrated playback at 20 Pa full scale. Do not multiply the two. Leave headroom for simultaneous voices and test the result in the game. Peak matching does not guarantee equal perceived loudness.

Try striker gait for a complete footfall, step for two isolated rubber impacts, peg for a wooden piece or latch for a rubber stop followed by a spring-driven click. [Compare game actions](/interactions). Use soundlab_catalog with striker step to see the controls. The [footstep comparison](/footsteps) and other listening pages from variations match preview peaks at 75% of full scale by default. Choose Boost all equally to preserve relative dynamics or Original levels to hear the calibrated WAVs. Downloads retain original levels.

For Unreal, extract the complete package and execute import_bank.py in the trusted editor project. It imports the Sound Waves and writes SoundlabEvents.csv with the event ID, asset reference, selection mode, speed in cm/s, Gain, MixGain and loop flag. Connect those assets to callbacks in your game. Existing destinations are protected against overwrite.

## Footsteps

[Compare six steps with both models](/gait). Use one gameplay event per foot plant. Each gait clip contains its own heel contact, weight transfer and push-off. Trigger from animation foot contacts and allow decays to overlap. Never trigger again at the forefoot. Supply takes to cycle through seeds, or speeds_m_s to select one of several speeds. A 110 step/min walk lasts about 0.62 s per stance, with landings 0.55 s apart. The gait control stance is contact time divided by the interval between successive steps. Values above 1 give overlapping support. Values below 1 give a flight phase.

For soundlab_game try this MCP input.

```json
{"events":[
  {"event":"foot.walk.oak","preset":"board","takes":6,"set":{"striker":"gait","speed":0.8,
    "contacts":{"gait":{"body_kg":74,"leg_kn_m":18,"cadence":110,"stance":1.14,"sole_mm":18,"seed":42}}}},
  {"event":"foot.run.gravel","preset":"board","takes":6,"set":{"material":"concrete","striker":"gait","speed":1.6,
    "contacts":{"gait":{"cadence":172,"stance":0.7,"roll":0.225,"gravel":0.95,"stone_mm":8,"support_kg":95,"support_mn_m":150,"support_loss":0.6,"cavity_mm":0}}}}
]}
```

Use soundlab_catalog with striker gait for all units and limits. Impact speed is downward landing speed in m/s. Select the material and foundation separately. Changing material alone preserves the current supports. Footsteps use the chosen point as the heel and project the forefoot along bearing_deg. Check diagnostics.gait for contact time, peak load, compression, support frequency, floor travel and the number of stone impacts. For the complete comparison plan use Save game plan on /gait. It is ready for the HTTP game endpoint.

## Browser playback

A WAV game package includes soundlab-player.mjs, available as files.player through MCP. Use it if the game does not already handle sample playback. Copy that file alongside the audio folder returned as files.runtime. For an HTTP ZIP, the directory containing events.json and the sfx folders is the audio directory. Serve the files with your game. Paths resolve from the document URL.

```js
import { createSoundlabPlayer } from './soundlab-player.mjs'
const sfx = createSoundlabPlayer({ directory: './audio/', maxVoices: 8 })
startButton.onclick = async () => {
  await sfx.unlock()
  startGame()
}
function landed(impactSpeed, screenPan) {
  sfx.play('player.land', { speed: impactSpeed, pan: screenPan })
}
function cartMoved(id, pan) {
  sfx.play('cart.move', { emitter: id, pan })
}
function cartStopped(id) {
  sfx.stop('cart.move', id)
}
```

Call preload() early if desired. Await unlock() directly from a user gesture before triggering events. Playback uses mix_gain, absolute speed in m/s, alternating gait or water takes, and stereo pan from −1 to 1. Update a moving loop by calling play again with the same event and emitter ID. Repeated requests for the same loop update its pan. At the voice limit the oldest one-shot fades out, or the new request returns false if every slot holds a loop. The limit counts active voices and excludes brief fade tails. Pass an existing AudioNode as output to use the game's bus. Set volume to adjust master gain (default 0.65). Use setMuted(true), stopAll() on reset, and dispose() when unloading. Unmuting requires starting ongoing loops again.

## Start with a listening decision

Call soundlab_variations with the following arguments. The same JSON works with POST /v1/variations.

```json
{
  "base": {"preset":"bar", "set":{"material":"brass","striker":"rod"}},
  "takes": [
    {"label":"Original"},
    {"label":"Short", "set":{"size_mm":250}},
    {"label":"Long", "set":{"size_mm":500}}
  ]
}
```

An MCP client gets files.page and one results entry per letter with WAV and recipe paths. For HTTP, unpack the ZIP and open index.html. The HTML embeds the audio and recipes, so you can share it on its own. Use letter keys to replay, hide details for an unlabeled comparison, then pick a take. The page works offline and contains the source geometry from each recipe. Selection stays on the device. Tell the agent the letter, or save the selected JSON. For B, pass results[1].recipe to soundlab_export with format unreal. Over HTTP, send the contents of B.json in the recipe field of POST /v1/unreal.

Each take starts from the same base. Use a unique label and optional set, room or dimensions_mm. HTTP also accepts a list of independent labeled designs without base. The service validates all 2–6 designs before solving and returns the whole set or an error naming the offending take. Keep each recipe under 16 MiB and the combined serialized recipes under 48 MiB. The manifest format soundlab-takes-1 records the label, id, relative files and diagnostics. Compare levels, clipping, solver warnings and the limited flag before choosing.

## Work backward from a physical target

Try soundlab_resize with {"preset":"bar","set":{"material":"brass"},"first_hz":880}. For HTTP, POST {"design":{"preset":"bar","set":{"material":"brass"}},"first_hz":880} to /v1/resize. In Python use lab.resize({"preset":"bar"}, mass_kg=0.25).

Specify exactly one target. Resizing changes the primary prop’s longest side, wall and skin thicknesses by a common factor. It leaves material, contact, any second prop and the room alone. Mass scales with the cube of length. The initial frequency estimate uses inverse length. The engine solves the resized geometry and reports before, after, signed error_percent and within_one_percent. Always check the achieved value. Discretization, flexible joints and changes in the audible modes can affect accuracy. The lowest mode may be quiet.

Use fit instead when the geometry is fixed and you have a measured reference.

## Use this server from another computer

Download /soundlab-mcp.zip from a trusted Studio server. Unzip and run the command shown on /api inside the soundlab-mcp folder on the computer running your agent. Use Node 22+ and npm. The adapter needs no Rust installation. For a full repository checkout you can also supply --url to setup:mcp.

The adapter connects over stdio to your agent and uses the selected server’s HTTP API. Use HTTPS or a loopback HTTP origin. Only choose a host you trust to process your designs, imported geometry and WAVs. Your agent writes outputs and history locally. The remote option never silently switches hosts or falls back to another solver.

## Local MCP server

From the repository root with Rust and Node 22 or later installed, run

```sh
npm run setup:mcp -- "$HOME/Soundlab"
```

Setup builds the release solver, installs the locked adapter dependencies with npm ci, creates the folder, checks the MCP connection and prints configuration. It leaves agent settings untouched. For an existing installation, add --check to test without installing or creating anything. Use npm run --silent setup:mcp -- "$HOME/Soundlab" --check --format json for machine-readable output. Choose toml for Codex.

Configure a stdio server in your agent. Use absolute paths visible to the agent process. Replace both example paths.

```json
{
  "mcpServers": {
    "soundlab": {
      "command": "node",
      "args": ["/path/to/soundlab/clients/mcp/server.mjs", "/path/to/sound-folder"]
    }
  }
}
```

For Codex, the equivalent config.toml entry is

```toml
[mcp_servers.soundlab]
command = "node"
args = ["/path/to/soundlab/clients/mcp/server.mjs", "/path/to/sound-folder"]
tool_timeout_sec = 300
```

The [official TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) handles MCP over stdio. The adapter starts its own Rust process on a temporary loopback port. No shared Studio session or API key is needed. The port is unauthenticated and intended for a trusted local computer. Use a dedicated existing folder with trusted assets. Inputs are relative to that folder. New outputs go into unique sound-* directories. The adapter checks resolved input paths and does not overwrite recipes. Avoid concurrent untrusted changes to the folder. Paths refer to the machine running the server.

The server offers an optional workflow resource at soundlab://guide. A copy is packaged at skills/soundlab/SKILL.md. Tool results include MCP resource links for individual generated outputs up to 4 MiB. A client can fetch these using resources/read during the same session. The server checks the content against its original digest. For larger files or after restarting, use the returned paths in the configured sound folder.

| Tool | Purpose |
| --- | --- |
| soundlab_examples | Search the listening desk by title, group, id or preset. Use a returned id as example in a design. |
| soundlab_game | Bake a named gameplay event map, speed tiers and alternating takes. Rebuild from a saved plan. |
| soundlab_history | Find past runs in this sound folder with query, limit and offset. Use files.B_recipe to reopen a comparison’s second take. |
| soundlab_catalog | Discover presets. Supply striker for its adjustable controls. |
| soundlab_import | Turn a local OBJ, USD, GLB or self-contained glTF into prop recipes. Check scale and material guesses. |
| soundlab_design | Create a take, or pass a recipe path to edit one. Supply partner for a second ringing prop. Set preview to false to skip rendering. |
| soundlab_variations | Make 2–6 named alternatives from a common base with one listening page. |
| soundlab_inspect | Solve a prop and return mass and resonances without audio. Set limit to control how many modes you see. |
| soundlab_resize | Scale the prop to a target first resonance or mass and check the achieved value. |
| soundlab_compare | Pass recipes, an array of 2–6 paths. Open the returned page alongside its WAVs and JSON files. |
| soundlab_measure | Pass wav and optionally recipe to compare measured and predicted peaks. |
| soundlab_fit | Save a new recipe using measured mass for wall thickness, or a confirmed first resonance for material properties. |
| soundlab_scene | Bake multiple props and return a per-object status index and ZIP. |
| soundlab_export | Pass recipe and format. Choose wav, bank, unreal, ir or usd. |

Start with soundlab_design using {"preset":"bar","set":{"material":"brass","striker":"rod"}}. Pass the returned files.recipe back as recipe with {"set":{"size_mm":250}} for a shorter take. Check diagnostics for clipping and solver warnings. Compare both recipes before exporting. The first mode may be quiet. Confirm correspondence before fitting a recording. See docs/strength.md for calibration limits.

## Continue after a restart

Each new MCP output folder contains soundlab-run.json with a UTC timestamp, operation, brief summary and filenames. It stays with the generated files. The soundlab_history tool searches these summaries, newest first, without loading meshes or WAVs. It skips missing outputs and earlier folders without summaries. Use a query such as "brass short" to match both words. Pass the chosen recipe path directly to another tool. History is local to the configured folder. The HTTP service keeps no history.

## HTTP v1

Start target/release/studio in the repository root. Open /api for live examples with MCP, curl and Python snippets. The [OpenAPI document](/openapi.json) describes the endpoints. Every request is independent. No server filesystem paths are accepted by v1.

```sh
base=http://127.0.0.1:8371
curl -fsS "$base/v1/catalog"
curl -fsS "$base/v1/render" --json '{"preset":"bar","set":{"material":"brass","striker":"rod","size_mm":250}}' -D headers.txt -o bar.wav
curl -fsS "$base/v1/recipe" --json '{"description":"30 cm steel bowl, 6 mm wall, mallet"}' -o bowl.json
curl -fsS "$base/v1/bank" --json '{"preset":"flow","set":{"seed":21}}' -o flow.zip
```

POST the same JSON shape to /v1/inspect (prop mass in kg and modes in Hz with t60 in seconds), /v1/recipe (portable JSON), /v1/render (24-bit WAV), /v1/bank (dry WAV ZIP), /v1/unreal (16-bit game ZIP), /v1/ir (room WAV) or /v1/usd (prop USDA). Render returns JSON diagnostics in the X-Soundlab header. Studio opens the saved recipe JSON. For water use its Water page.

Use preset, example or recipe (an embedded JSON object over HTTP). GET /v1/examples lists the listening desk. For example, send {"example":"12"} to /v1/render for the loose bead in a case. Supply set in the same request to revise it. The identifier is a two-digit string. A controlled prop description can start from the default bowl. Naming an object in description resets its settings. Next, room selects a space or dry. Then set replaces individual top-level fields. Changing material clears custom properties. Contacts are replaced as a complete map. Finally dimensions_mm specifies XYZ spans with null for unchanged axes. Use size_mm separately for uniform scaling. A wall thickness of zero uses the existing volume. Speed is in m/s. Water controls include radius_mm, spread, height_m, volume_ml, air_percent, seconds and seed. The flow preset is periodic.

Use application/json and stay under 16 MiB per request. Errors include error.code, error.message and error.retryable. Correct the input after a 400. When the queue returns 503, respect Retry-After in seconds. This is a local authoring service. Keep it off the public internet.

## Import and calibrate with HTTP

The MCP adapter uses the v1 operations for all physics and imports. History reads local run summaries. The three binary input routes require Content-Type application/octet-stream. Send raw file bytes.

| POST | Body | Result |
| --- | --- | --- |
| /v1/import/obj | JSON with name and obj text | entries with path and recipe |
| /v1/import/usd | USD bytes | entries with path and recipe or error |
| /v1/import/gltf | GLB or embedded glTF bytes | entries with path and recipe or error |
| /v1/measure | WAV bytes | peaks in ascending frequency order |
| /v1/compare-peaks | JSON with design, peaks and optional anchor | matched, scored and per-peak rows |
| /v1/fit | JSON with design, mode and measurements | fit and a new recipe |

Here design is any /v1/recipe request. For mode wall, supply only mass_kg. For mode material, supply first_hz and optionally mass_kg and t60_seconds. A zero-based anchor in /v1/compare-peaks marks a confirmed first mode. Exclude that peak and lower frequencies from validation. Check the remaining matches before trusting the calibration. Anchor is optional when the first mode is uncertain.

```sh
curl -fsS "$base/v1/inspect" --json '{"preset":"bar","set":{"material":"brass"}}'
curl -fsS "$base/v1/fit" --json '{"design":{"preset":"bar","set":{"material":"brass"}},"mode":"material","first_hz":1100}' -o fit.json
curl -fsS "$base/v1/measure" -H 'Content-Type: application/octet-stream' --data-binary @bar.wav
```

## Python without extra packages

After starting the HTTP service, run `python3 -B clients/python/example.py` from the repository root. It builds a portable listening page in test-artifacts/takes.html and verifies that the chosen recipe recreates its WAV. Set STUDIO_URL to change the example server. For your own script, put clients/python on PYTHONPATH.

```python
from pathlib import Path
from soundlab import Soundlab

lab = Soundlab()
design = {"preset": "bar", "set": {"material": "brass", "striker": "rod"}}
prop = lab.recipe(**design)
wav, diagnostics = lab.render(recipe=prop)
print(diagnostics["first_hz"], diagnostics["clipped"])
Path("bar.wav").write_bytes(wav)
Path("bar.zip").write_bytes(lab.export("unreal", recipe=prop))
```

The client returns bytes for binary exports, dictionaries for JSON responses and a ZipFile for variations. A SoundlabError exposes status, code and retryable. Only explicit retryable service errors are retried, twice by default.

## Bake a level

Use soundlab_import on a local scene. Read every page of results, check path and inferred settings, then pass selected paths and their files.recipe values to soundlab_scene. You may override individual materials or dimensions in the same call. For example, use the following MCP arguments to create two different banks from a common object.

```json
{
  "format": "unreal",
  "entries": [
    {"path":"/Room/Bar", "preset":"bar", "set":{"material":"brass"}},
    {"path":"/Room/Beam", "preset":"bar", "set":{"material":"oak"}}
  ]
}
```

For POST /v1/scene and Python lab.scene, place each design under a design key. An entry looks like {"path":"/Room/Bar","design":{"preset":"bar","set":{"material":"brass"}}}. Paths are unique identifiers in the index. The service assigns numbered folder names.

Choose wav or unreal and supply 1–32 prop entries. Keep requests under 16 MiB and resulting banks under 512 MiB combined. Split larger scenes into smaller groups. Invalid request structure, duplicate paths and a batch with no playable props fail the call. If some designs cannot be resolved or rendered, the ZIP contains the successful banks. Check scene.json for each path’s folder or error before using the result. MCP also returns rendered and failed counts. Correct failed rows and resubmit only those entries.
