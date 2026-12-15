# Shaker

[**Try Shaker in your browser**](https://douglastarr.com/shaker/) · [Explore the experiments](https://douglastarr.com/shaker/#experiments) · [Build or embed the WebAssembly player](web/README.md)

Shaker is an open-source tool for creating sound with physics. **Our vision is
a sound companion for Blender.** Animate a scene in Blender, then use Shaker
to hear it from anywhere in the scene.

## Hands-on guides

- [Add impact sounds to a Blender shot](docs/guides/blender.md). Check the hit frames, swap glass for wood without changing the shader and render a synchronized movie.
- [Teach Shaker a new material property](docs/guides/properties.md). Bind a surface measurement to a scrape, compare two boards and verify the result through the API.
- [Create audio in ComfyUI](clients/comfyui/README.md). Load a brass strike or oak scrape workflow and connect Shaker to Preview Audio.

## Try Blender auto-Foley

[Render the bouncing-ball example](clients/blender/README.md) or bring your
own tagged Blender shot. Shaker detects a ball landing on oak, glass and brass
and renders stereo sound from the moving camera. Edit the bounce on glass
and render again to hear the new timing. The example includes an editable
contact list, WAV output and an optional synchronized movie.

[Try the chimes](clients/blender/README.md#try-a-rotating-striker-and-two-chimes)
to hear a rotating wooden block hit two metal rods. Lengthen one rod in
Blender and Shaker recalculates how it rings.

## Share materials

[Install a JSON material](materials/README.md) once and use its name in
Blender, Studio, HTTP and MCP. Start from a built-in or export a preset
from Studio’s **My materials**. Adding a material needs no code or rebuild.
[Define a reusable property](materials/README.md#define-a-property-once)
such as surface roughness and hear it affect scraping, rolling and footsteps.

For a custom contact model, [write a WebAssembly solver](extensions/README.md)
for rubbing or scraping and attach it to a material without rebuilding Shaker.

## Where we want to take it

Imagine giving your agent a Blender shot and one direction.

> Add the Foley for the passenger stepping down from the rickshaw. I want to
> hear the wooden step creak, then the crunch of gravel under her boots.

That’s **auto-Foley** — creating sound effects from the action in an animation.
The shot already tells us where the boot moves, how fast it moves and when it
reaches the ground. Here’s how we want Shaker to use that information.

1. **Follow the animation.** Bring in geometry, scale and timing through USD.
   Use contacts from the physics simulation when available. For hand-animated
   motion, let the agent estimate when the heel lands and the toe lifts, and
   flag uncertain moments for review.
2. **Give the objects a sound.** Assign a leather sole, a wooden step and loose
   gravel. Use the motion and materials to drive each interaction. Let the wood
   keep vibrating as the boot hits the road.
3. **Listen from the shot.** Put a virtual microphone beside the camera or
   down by the wheel. Let the agent audition both, isolate the creak and adjust
   it while you listen.

The payoff is in the next edit. Retime the step in Blender and the sound should
follow. Move the microphone and hear the same performance from a new position.
Keep the materials, contact timing and microphone choices editable so a human
or an agent can pick up where the last one left off.

## What works today

You can [strike an object in your browser](https://douglastarr.com/shaker/),
change its material and hear how a room changes the result. The local Studio
can import static USD meshes, simulate impacts and footsteps, and export WAVs
and game sound banks. Agents can [author, audition and export sounds](docs/agents.md)
through **MCP, HTTP or Python**.

Blender auto-Foley supports spheres and moving rigid mesh strikers hitting stationary solid meshes or rectangular panels.
The [acoustic scene design](docs/acoustic-scene.md#blender-and-auto-foley)
explains how they fit into the engine and [what remains to build](docs/acoustic-scene.md#implementation-audit).

Shaker was previously called Soundlab. Existing commands, packages and API identifiers retain the `soundlab` name.

## Quick start

Install a current stable Rust toolchain and Node.js 22.12 or later.
From the repository root, run

```sh
npm ci
cargo run --release --locked --bin studio
```

Open [Studio](http://127.0.0.1:8371) and click the bowl to hear a strike.
The first build can take several minutes. Run `npm test` and
`cargo test --release --workspace --locked` for the JavaScript and Rust unit and integration tests.

[Compare six footsteps](http://127.0.0.1:8371/gait) on a supported oak
floor, concrete and loose gravel. Rebuild the standalone listening page
with `python3 -B clients/python/gait.py` while Studio is running. The game
plan on the page reproduces all 16 tracks from dry banks. When FFmpeg with
libmp3lame is available, the hosted page uses 64 kbps previews and embeds
the first pair. Other previews load on demand. The offline page and WAV
downloads retain the full-range 48 kHz audio.

## “Add sounds to the game”

Open your game project with a coding agent connected to Shaker. Ask it to
find the actual gameplay events, bake the effects with `soundlab_game`, wire
them into the existing audio system and test a round. The agent can keep
`soundlab.json` in source control and regenerate assets when you change a
material or a speed tier. Shipping the game needs no connection to Shaker.

For game projects add `--project /path/to/game` to MCP setup. The local
`soundlab_discover` tool suggests hooks and drafts an event plan from JS,
TS, JSX, TSX, inline HTML and common C++, C# and GDScript callbacks. The coding agent reviews and connects them.
See the [scan limits and mixing guide](docs/agents.md#add-sounds-to-a-game).

[Chime Catch](clients/game/index.html) is a small working example. Its
[event plan](clients/game/soundlab.json) covers five events with nine WAVs.
With Studio running, build and test the standalone game from the repo root.

```sh
python3 -B clients/game/build.py
node test/game.mjs
```

Open [the game](http://127.0.0.1:8371/game) or test-artifacts/game.html.
The game uses the [browser player](clients/game/soundlab-player.mjs) shipped
in WAV packages. It decodes embedded audio on the first play gesture, uses
the suggested mix levels, pans sounds across the field and limits active voices. The cart’s
rolling sound stops when movement ends. Incoming speed selects a bell
impact and successive misses use different splash takes. The test uses
Playwright from the repo’s npm dependencies. After MCP setup, run `npm run test:game` to also compare the embedded WAVs with a fresh MCP export. See the [agent workflow](docs/agents.md)
for Unreal asset import and the event map format.

## Start with an agent

Already running Studio? Open [the API console](http://127.0.0.1:8371/api)
for a downloadable MCP adapter. It can use a trusted Studio host with Node
and npm alone. To render locally from a full checkout, use the command below.

```sh
npm run setup:mcp -- "$HOME/Soundlab"
```

With Rust and Node 22+ installed, this builds the engine, installs the MCP adapter,
creates a sound folder and checks the connection. Use the printed JSON or TOML
in your agent. The [optional Soundlab skill](skills/soundlab/SKILL.md) covers
audition, calibration and batch delivery.
The adapter starts its own local solver. Try asking it to make a brass bar in
three lengths, present a listening page, then export the chosen take for Unreal.
See [setup and examples](docs/agents.md) for exact arguments.

## Start with HTTP or Python

```sh
cargo run --release --bin studio
```

Open the [API console](http://127.0.0.1:8371/api) to test live requests and
copy MCP, curl and Python examples. In another terminal, run `python3 -B clients/python/example.py` for a standalone
listening page. The [Python client](clients/python/soundlab.py) uses only the
standard library. See the [OpenAPI specification](docs/openapi.json).

```sh
curl -fsS http://127.0.0.1:8371/v1/render --json '{"preset":"bar","set":{"material":"brass","striker":"rod"}}' -o bar.wav
```

## Studio

Install viewer dependencies with `npm ci`. If the service is not running yet,
use `cargo run --release --bin studio`. See the [Studio guide](docs/studio.md)
and [design direction](docs/acoustic-scene.md).

Open [127.0.0.1:8371](http://127.0.0.1:8371) and click the bowl to strike it.
The Rust solver runs locally. Import USD, GLB, embedded glTF or OBJ, edit the
material and contact, then save a recipe or export a dry game bank.
Try a “sealed cardboard box 3 mm wall”, inspect its modes, then switch the
air to vented. [Water](http://127.0.0.1:8371/water) has its own experimental
drip, splash, pour and flow models.

For a listening tour, run `node research/listening/bake.mjs` with Studio
running. Open `test-artifacts/listening/index.html` offline or choose Edit
to reopen an example in Studio. See the [Unreal guide](docs/studio.md#unreal-editor)
for baking selected level actors. Run `npm run test:studio` for the end-to-end checks.

## Research

- [Acoustic modeling experiments](docs/experiments.md) cover WebGPU, guitar mechanics, pickups, microphones and the voice prototype.
- [Composition experiments](research/primitives/README.md) use a fixed renderer to build sounds from editable scenes.
- [Playable gravel walk](research/gravel/playable/README.md) turns a fitted recording into a repeatable, adjustable footstep generator.
- The optional [footstep label experiment](research/labels/footsteps.py) has separate [Python dependencies](research/labels/requirements.txt). Its tests use synthetic inputs.

## License

Shaker is available under the [Apache License, Version 2.0](LICENSE).
Dependencies and separately obtained research datasets retain their own licenses.
See the [gravel study](research/gravel/README.md) for recording credits and reproduction instructions.
