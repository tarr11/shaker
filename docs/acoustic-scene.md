# Shaker as an acoustic modeling environment

Design direction, 2026-12-15.
The [implementation audit](#implementation-audit) separates working pieces from goals.

A person should be able to say “add the sounds of a passenger stepping down from the
rickshaw in the rain.” An agent should be able to build the scene, hear the
result, invent a tool to fix a problem, and leave the work editable. If the
director moves the camera or changes the road surface, the agent can revisit
that decision without reconstructing the performance.

The lesson from using Blender for animation is that an agent could build its own
brushes because it already had geometry, operations on that geometry, and a
way to inspect each edit from different angles. Shaker needs the acoustic
equivalent. Start with physically based sound. Treat voice as the long-term
test of how far the same foundations can go.

## What an agent needs to hear

The API and MCP are the primary ways to work. Keep the human interface small,
with dependable playback, comparison and a way to give feedback. Give the
agent access to the actual audio as well as measurements.

For example, when a footstep sounds too sharp, the agent should be able to

1. Loop the landing with enough lead-in to preserve earlier vibrations. Slow
   it down, isolate a frequency band, and hear the shoe and road contributions.
2. Listen at the actor's ear and the camera. Inspect contact force and surface
   motion at the same instant. Determine whether the problem occurs at contact,
   during propagation or in the recording device.
3. Branch the scene, soften the sole, and replay the same motion and random
   choices. Compare at matched loudness for tone and at physical levels for
   balance. Keep the change or undo it.
4. Save the comparison procedure as a reusable tool, including the time range,
   receiver positions and measurements that made the difference audible.

Isolating a recorded contribution and removing a body are different experiments.
Removing a coupled body can change how everything else moves. A tool should
say which experiment it performs.

## What belongs in a scene

- **Space and time.** Geometry, materials, position, orientation and motion
  share units and a clock. Source direction, transmission through solids and
  air, travel time, reflections and receiver motion affect what is heard.
- **Physical interactions.** Bodies retain state across events. A second strike
  meets a moving surface. Where systems affect each other, the solver must
  allow feedback between them. An authored force history is also useful when
  another simulator owns the motion.
- **Receivers.** An ideal probe can inspect pressure or velocity without
  disturbing the scene. A modeled device can change the scene. In a cup
  telephone, the receiving cup loads the string and radiates into the air.
  Microphones, pickups and ears can each have their own geometry and response.
- **Signals.** Synths, recordings, learned sources and effects can work directly
  on signals. A speaker converts a synth signal into motion that excites a room.
  A microphone converts the resulting field back to a signal for a recorder.
  There is no need to simulate the computer running the synth.

Scene meaning should survive a change of hardware. Offer GPU acceleration where
benchmarks show a benefit for the requested workload. Record the backend,
quality settings and approximations so an agent can check speed and audible
differences independently.

## Blender and auto-Foley

The [bouncing-ball prototype](../clients/blender/README.md) reads tagged
objects directly from Blender. Its JSON file holds sphere paths, box bounds, mesh triangles,
camera poses and estimated contacts. The broader workflow below is a design goal.

Use USD to share scene identity, scale, transforms and timing. Keep acoustic
assignments and receivers separately editable so a visual export can be
refreshed. Bind them to stable prim paths and flag broken bindings on reimport.

USD can carry a contact record. The physics engine computes it. Preserve which
engine supplied a force, impulse or sliding trajectory and which values the
agent inferred or authored. When only animation exists, an agent can estimate
foot contact from relative motion and mark uncertain timing for review.
Avoid applying an imported impulse a second time through a local collision solve.

For the rickshaw shot, bind the shoe, step and road, locate the weight transfer,
and listen through the rain at the camera. If the shot is retimed, update the
contacts and render the response again. A change of camera alone should let
the agent reuse the performance. Auto-Foley is one workflow built on these
operations.

## Open libraries and safe tools

Humans and agents should be able to publish and discover materials, assemblies,
behaviors, receivers, instruments, analysis tools and whole workflows. Give
each library a license, version, dependencies, provenance and a runnable
example. Preserve the versions used in a scene.

Opening a scene or inspecting a library must never run its author's scripts.
Prefer declarative data with validation and bounded resource use. Executable
extensions need isolation, explicit capabilities and limits on time, memory
and output. Give them no ambient filesystem, network or process access.
An external Python client runs under its host's permissions. Importing someone
else's scene must never confer those permissions on their code.

Native Studio now supports [WebAssembly sliding force solvers](../extensions/README.md)
for rubbing and scraping. Other solver interfaces and distribution remain open.

## Voice as the long-term test

Imagine one performance driving a character's visible articulation in Blender
and his audible speech in Shaker. A recording or a learned voice could
stand in while the physical model develops. The long-term goal is to model
breath, vibrating folds, changing oral and nasal passages, tongue, jaw, teeth,
palate, lips, turbulence and radiation, with expressive timing.

The architectural test is already concrete. Pressure in the tract acts back
on the folds while the speaker changes the tract shape. The engine needs a
way to evolve interacting parts continuously, alongside ordinary one-way
signal processing. A useful intermediate experiment would be a continuous
vowel transition with synchronized jaw motion and an audible breath.

## Implementation audit

| Existing work | What it demonstrates | What remains |
| --- | --- | --- |
| [Blender auto-Foley](../clients/blender/README.md) | Swept sphere and mesh vertex contacts on stationary objects with a moving listener. | Moving targets, simulated force histories and stable bindings across edits. |
| [Agent interfaces](agents.md) | MCP, HTTP and Python support authoring, rendering and game export. | A shared edit history and audio inspection tools for the same evolving scene. |
| [Rust Studio](../physics/src/studio/mod.rs) and [renderer](../physics/src/render.rs) | Prepared bodies, modal response, paired impacts and specialized interactions. | Compose new assemblies and interactions while retaining state across events without adding a special case for each object. |
| [Guitar](../src/coupled-physics.js), [CPU](../src/coupled-cpu.js) and [WebGPU](../src/coupled-solver.js) | Coupled strings, bridge, board and cavity with multiple execution paths. | Generalize the assembly and measure accuracy and cost on other workloads. |
| [Room](../physics/src/room.rs) and [USD importer](../physics/src/studio/usd.rs) | Rectangular reflections and static mesh import from a flattened layer. | Shared moving world, timed contacts, receiver paths, occlusion and reimport. |
| [Frozen renderer](../research/primitives/engine.mjs) and [gravel walk](../research/gravel/playable/README.md) | A separate tool generates editable scenes with pace, weight and gravel controls. | The fit recreates audible features. It does not establish the actual contact physics or provide a sandbox for third-party code. |
| [Voice](../src/voice.js) and [tests](../test/voice.test.js) | Fold and tract feedback, sustained vowels, soft phonation and pitch tracking. | Nasal coupling, consonants, coordinated articulation and evidence of intelligible, expressive speech. |

## Proposed first integration test

Import a chime tube and two timed strikes from a visual scene and contact log.
Strike again before the first ring fades. Record at two positions, then move
one ideal receiver and verify that the other recording stays unchanged.
Change the tube material, compare both takes and undo the edit. On the same
backend with fixed settings and seed, check that undo restores the original
render. Package the experiment as a reusable example without adding a chime
operation to the engine.

This would test scene identity, persistent vibration, spatial listening and
reversible editing. It would leave two-way mechanical loading for a separate
test such as the cup telephone.
