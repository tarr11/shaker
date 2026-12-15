# Shaker prop studio

Run `npm ci`, then `cargo run --release --bin studio` from the checkout.
Open [the studio](http://127.0.0.1:8371). The Rust process binds to loopback,
serves its own UI and keeps separate queues for editing, previews and bank
exports. A second tab can play a preview while an export runs. The two solve
workers have independent caches and share the Rayon worker pool. A full queue
returns a busy response. No login or external
service is needed. Use a current WebGL 2 browser. To pick a different port
run `cargo run --release --bin studio -- serve 9000`.

[Try it](#try-it) · [Bring a mesh](#bring-a-mesh) · [Inspect the solve](#inspect-the-solve) · [Fitting a measured prop](#fitting-a-measured-prop) · [Contact](#contact) · [Water](#water) · [Rooms](#design-a-listening-space) · [Audio contract](#audio-contract) · [Offline use](#offline-use) · [Unreal Editor](#unreal-editor) · [Run the checks](#run-the-checks)

## Try it

1. Click the bowl near its rim. Click near the base. The object stays the same,
   so the server reuses the solve. Drag to rotate. Use **Hear from here** to sample the sound
   in the current viewing direction.
2. Change ceramic to steel. Double the longest side **and** the wall thickness
   for a uniform enlargement. The first mode should drop roughly an octave.
3. Select **Drop on floor** for a sequence of bounces. Speed means speed at
   first contact. Select a prop under **Collide with** to hear both bodies.
4. Try **Kitchen** and **Glass hall** at the same distance. Change distance to
   hear propagation delay and attenuation. **Dry** returns the original source.
5. **Save recipe** downloads an editable JSON file. Import the file to recreate
   the object and event. Save before switching props. Edits live in the page
   until saved. **USD** exports the primary object's shape and properties.
   **WAV** saves the current render. **Pack** always exports dry engine assets.

### Short descriptions

Try `a 40 cm steel pipe with 5 mm walls`, `drop a brass bell in a glass hall`,
`make it twice as large`, `change it to oak` or `against a tile`. Press Enter
to prepare the recipe and click Strike to render. Naming a prop starts from
that preset. Otherwise a description updates the current recipe. Absolute
size changes leave wall thickness alone. Half and double scale both.

This is a limited vocabulary. Use names from the shelf, material and contact
menus, mm, cm, m, in, m/s, dry, kitchen, studio, outdoors, glass hall, preview
or detailed. The command line starts from the bowl preset.

```sh
target/release/studio describe 'a 50 cm brass pipe with 6 mm walls' pipe.json
target/release/studio hit pipe.json pipe.wav
```

### Shape dimensions

Use **Longest side** to scale the geometry uniformly. Under **Shape dimensions**, edit one or more dimensions and click **Apply dimensions**. Width follows local X, height Y and depth Z. Try `oak board 60 cm wide 2 cm high 12 cm deep`, then `make it 90 cm wide`. Unspecified axes keep their current length. The strike follows the surface. Wall and skin thicknesses stay fixed. The wall setting adds material to an ideal surface, so it can increase the finished dimensions.

**Original proportions** keeps the current longest side and restores the source aspect ratios. JSON preserves the source OBJ and edited proportions together. USD bakes the proportions into the vertices. Applying mesh cleanup also creates a new source geometry. A planar mesh must stay flat on its zero axis. Use a positive wall for thickness.

### Microphone direction

Orbit to the side of the prop you want to hear and click **Hear from here**. This sets the preview microphone one metre from the centre of mass along the camera direction. Zoom and subsequent camera motion leave it in place. **Reset mic** restores the reference orientation. JSON and USD preserve this unit vector (`receiver` and `soundlab:receiver`). A paired event uses the same direction in each prop’s local axes. Rooms convolve this directional source with a point-source response, so the reflections do not have individual radiation directions. A single WAV uses the preview orientation. Dry game banks always return to the standard receiver.

### Listening levels

After rendering, the first mode decay estimate shows the predicted time to lose 60 dB. The square button stops playback. **Match peaks** is optional preview gain for comparing very different levels. Turn it off to judge the predicted loudness differences. Preview gain leaves exported samples unchanged.

### Standalone listening desk

With Studio running, run `node research/listening/bake.mjs` and open `test-artifacts/listening/index.html`. This one file includes the audio, downloads and editable recipes for 32 examples. It works offline. Toggle peak matching off to compare predicted levels. The switch changes preview gain only. The script also leaves numbered WAV and JSON files next to the page. Set STUDIO_URL to point the script at a different local port. Run `node test/listening.mjs` after baking to check offline playback and downloads.

After playing a clip, pick one verdict in the player bar. Click another to revise it, or Clear to remove it. **Export verdicts** saves the reviewed recipes, WAV SHA-256 digests, choices, dates and peak-matching state in JSON. The page keeps verdicts locally where browser storage is available. Export before moving the HTML file or clearing site data. Nothing is sent to a server.

Reload Studio after baking. **Examples** links to the listening desk at `/listen` and to the WAV and Unreal kits if present. The server exposes only the standalone desk and the two named archives from test-artifacts. Only place examples suitable for sharing there.

The desk's **Edit** links open the same Studio when served over HTTP or HTTPS. An offline copy opens the local Studio at port 8371. Each link embeds the recipe in a URL fragment including the source geometry. Keep links to private assets private. To verify the desk against a running service, run `node test/regenerate.mjs`. It checks the WAV bytes, exercises opening the editor and saves both a paired collision and a flow recipe back out.

### My props

Choose **My props** and **Keep a copy** to store a named recipe in this
browser's IndexedDB. Open it again or choose **Pair** to collide the current
object with that saved body at its saved contact point. The other recipe's
room and event are ignored. These copies stay on this browser origin and
can disappear if site data is cleared. Save portable JSON for long-term use.

Select two recipes and click **Compare two**. Both sounds are rendered
before playback and assigned to A and B in random order. Listen to both
and record a preference or tie. **Export verdicts** downloads a JSON file
containing the choices and both complete recipes, including meshes. Removing a
saved prop leaves existing listening records intact. Audio buffers are only
used for the current trial. Run `node test/collection.mjs` with the local
studio running to exercise the collection in a temporary browser profile.

## Bring a mesh

Use a static, flattened USD layer (USDA text or USDC binary), a Wavefront OBJ,
a GLB, an embedded glTF or saved JSON. The local request limit is 16 MiB. Each mesh can contain up
to 150,000 triangles. A multi-mesh scene opens a selector. The CLI can bake
all meshes in a layer. For best results triangulate concave polygons, remove
unused vertices and export one connected part per mesh. Subdivision, animation,
rigs, instancers, references to other files and multiple materials within one
mesh are outside this importer. USD uses the authored stage units, axis and
transforms. OBJ scale is ambiguous, so check the longest side in millimetres.

Names containing a library label suggest construction defaults. A material
name in a mesh label overrides the preset material. Unmatched OBJ files start
with the tile defaults. Inspect and change the suggested values before baking.
A mesh that already encloses the material, including a modelled inner wall,
needs **Wall = 0**. For a sheet or single skin use a positive wall thickness.
This adds half the thickness on each side of the surface. The view shows
the input surface. The solve keeps the largest face-connected volume.

### GLB and glTF

Import a binary GLB or a self-contained glTF 2.0 file in the browser, or pass it to the same CLI commands as USD. Studio reads static triangle nodes from the default scene, falling back to the first scene. It applies parent rotations and scales, assumes metres, and centres each object for a dry solve. Translated copies can share the solve. Recognized material names override hints from the node name. Multi-object files use the existing scene selector and Unreal batch export.

The Rust reader uses [gltf-rs](https://docs.rs/gltf/latest/gltf/struct.Gltf.html) with embedded buffers. It does not load external files or textures. Triangulate meshes, bake skins and morphs, and split mixed acoustic materials into separate nodes first. Unknown labels still need a material check. For an end-to-end example run `node test/gltf.mjs` with the release server running. It generates a two-node GLB with Three.js, imports it and tests the batch command.

### Material labels in assets

For a flattened USD, a mesh's explicit `soundlab:material` wins. Otherwise Studio looks for the nearest direct all-purpose [material binding](https://openusd.org/release/api/class_usd_shade_material_binding_a_p_i.html) on the mesh or its ancestors. Give the target Material a `soundlab:material` string or a recognizable name like BrushedAluminum. The Material can supply all three custom bulk properties. A complete set on the mesh takes precedence. Studio does not resolve collection bindings, binding strength, face subsets or shader graphs. If no label is recognized, check the chosen preset before exporting. OBJ filename defaults are shared between the CLI and browser.

### A level with multiple meshes

Import a flattened USD, GLB or embedded glTF and choose a mesh in the selector. Changes to
each mesh remain in the page while switching between meshes. **Save scene**
downloads one JSON file with the selected mesh, editable recipes, source
geometry, paths and skipped-mesh errors. Open it again with **Import**.
It stores the sound setup for each mesh, without original scene transforms
or audio. Save before replacing the group or closing the tab.

Use **WAV scene** for dry 24-bit banks or **Unreal scene** for the 16-bit
editor bundle. Both CLI commands accept a saved scene as well as a 3D file.

```sh
target/release/studio scene edited-Scene.json level.zip
target/release/studio batch edited-Scene.json banks
```

The scene bundle contains one bank per successful mesh, a `scene.json`
mapping from mesh paths to folders, and a single editor importer. A broken
mesh produces an entry with an error while usable neighbours still bake.
The CLI `batch` command does the same for 24-bit banks in a new directory.
An invalid layer or unresolved composition can still prevent the entire
import. The browser sends recipes back to the local service, so large
groups can exceed the 16 MiB request limit. Use the CLI for large files.

### Check the surface before solving

Use **Check source mesh** to inspect triangle connectivity before spending time on a solve. Pink lines mark open edges, inconsistent winding and edges shared by three or more faces. The overlay shows up to 5,000 edges. Counts use positions rounded to one hundred-millionth of the longest side to join texture seams. Edge counts ignore duplicate and zero-area triangles, which are reported separately.

**Apply cleanup** rewrites the recipe geometry in centred coordinates, keeping size and hit coordinates. It removes duplicate and zero-area triangles and makes neighbouring faces wind consistently. Each connected component keeps the orientation covering the larger surface area, so an inward-facing cavity can stay inward. **Undo cleanup** restores the original geometry until you switch objects. Save a copy first to keep both. The source file on disk stays unchanged.

The check leaves holes and separate parts alone. Open edges can be appropriate for sheets. It declines ambiguous orientation, nonmanifold edges or cleanup that would change the bounding box. It cannot detect all self-intersections or infer whether the object was intended to be hollow.

## Inspect the solve

Click **Inspect solve** to see the retained volume and switch between
resonances. Blue and orange show opposite directions of motion normal to
the surface. The motion toggle exaggerates deformation in slow motion. The
numbers in the menu are actual mode frequencies. Use **Show surface** to
return to point picking. A hard, compact object can have no resonance in
the solved band. The impact model can still produce a rigid-body click.

### Check resolution before a final bake

Select **Compare preview and detailed** to render the same event at both resolutions. Listen to each, check mass and first frequency, and save the JSON report. The reported changes use preview as the baseline. **Use detailed** switches the current object to the higher budget without altering other properties. For a pair, the second object's own resolution stays fixed. Peak matching on the main page does not apply in the comparison dialog.

When a specified wall loses over 10% of sampled volume to disconnected pieces or the fill threshold, Studio tries additional samples within the cell budget. This helps thin walls whose coarse grid loses continuity. It cannot infer missing geometry. Large shifts in mass or resonance still warrant checking wall thickness, construction and the mesh.

### Thin walls

Select **Thin shell** for a single surface with a known positive wall thickness. Try Pipe, or describe a “steel pipe 1 mm wall shell”. The Rust solver models bending, shear and stretching using four-node MITC4 elements. Triangle pairs are combined where possible, with conforming subdivisions across shared edges. A disconnected or nonmanifold surface can fail meshing. A watertight model containing both inner and outer walls counts both as material, so use the solid solver for that case. Inspect mass and modes before trusting an unfamiliar mesh. The pressure estimate uses the same surface radiation model as the solid solver and does not model a resonant air column or cancellation across opposite faces of an open sheet.

Studio keeps up to 16 recently solved bodies in memory with a target budget of 192 MiB. Repeated strikes and changes to listening space can reuse modes. The reported solve time belongs to the original calculation.

### Bonded skins

Try `sealed cardboard box 3 mm wall`, then choose aluminium under **Bonded skins** and set **Each skin** to 0.2 mm. The result is a 2.6 mm cardboard core between identical metal faces. The total wall stays fixed. The diagram shows the proportions and the model takes the outside colour. Remove the skins for a direct comparison. JSON and USD preserve the setup. In USD use `soundlab:skinMaterial` and `soundlab:skinMm` together.

The MITC4 shell integrates core and skin stiffness, mass and rotational inertia about a common mid-surface. The faces contribute the difference between the full and inner thickness integrals. The symmetric layup avoids extension–bending coupling. See [NASA's laminate mechanics reference](https://ntrs.nasa.gov/citations/19950009349). Each vibration gets a loss factor weighted by how much of its strain energy is in each material, following the [modal strain energy approach](https://ntrs.nasa.gov/citations/19930009647). Sharp creases use the core loss. Local contact uses the outer material.

This assumes perfectly bonded isotropic layers. It omits adhesive, slip, delamination and local indentation through the skin. A very soft or thick core may need a better shear model. Fit material properties on an uncoated sample. The free square plate check compares mass, first bending frequency and first modal loss against the symmetric thin-plate prediction.

### Folds and flaps

Select **Carton** or describe a “cardboard box”. The open carton has one extended flap. Use **Inspect** to look for modes concentrated on that flap. Try crease stiffnesses of 4 N and 40 N, then set zero for welded joints. These are illustrative parameters. There is no measurement of this carton.

With a positive crease setting the shell solver shares translation across each joint and connects independent panel rotations using springs. The stiffness is per radian per metre of fold (N·m/rad/m). Adjacent faces whose planes meet at 45° or more count as folds. The same stiffness applies to every fold and all three relative rotations. Smooth sheets and rounded corners remain welded. This small-motion model does not simulate flap collisions, crumpling, corrugation or joint-specific losses. Fit sheet properties on a flat piece before assigning crease stiffness. JSON preserves the setting as `crease_n` and USD as `soundlab:creaseN`.

### Trapped air

Describe a “sealed cardboard box 3 mm wall” or select **Case**, choose **Thin shell** and switch **Air inside** to **Sealed**. Compare with **Vented** on the same geometry. The closed case is separate from Carton, whose lid is open. Sealed mode requires a closed, consistently oriented surface. Its reported capacity uses the volume bounded by the mid-surface.

Air compressibility adds stiffness to motions that change enclosed volume. The solver couples the retained dry modes, solves the resulting eigenproblem and recomputes radiation loss. This ports the uniform-pressure model from `src/impact.js`. It is most useful below the first internal air resonance. It omits standing waves, air inertia, leakage and the sound of a port. Vented turns off the spring. Fit material properties on an unsealed sample.

## Fitting a measured prop

### Record a tap

Open **Material properties → Record a tap**. Place the device on a separate surface, choose **Start microphone** and wait for the recording cue. Tap the object once, leaving time for decay. Studio takes four seconds, releases the microphone and offers a local replay. Close to discard. Starting again discards the previous take. **Measure** sends the mono WAV to the Studio server for peak analysis. The service reads it in memory. No recording goes into a recipe or the listening desk.

Capture needs [microphone permission on HTTPS or localhost](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) and [AudioWorklet](https://developer.mozilla.org/en-US/docs/Web/API/AudioWorkletProcessor/process). Studio requests that the browser disable echo cancellation, gain control and noise suppression. Devices can still process the signal. Use an external WAV if you need a known recording chain. A phone recording does not calibrate absolute sound pressure.

### Choose a resonance

Expand **Material properties**. You can override density, Young's modulus
and loss while retaining the base material's Poisson ratio and contact
parameters. **Save material** creates a small JSON file. Import that file on
a different prop to apply the same properties. USD export also retains these
values as `soundlab:densityKgM3`, `soundlab:youngGPa` and `soundlab:loss`.

Enter a known first resonance or choose **Measure a tap**. Supply one
isolated impact in a WAV (0.1–15 seconds, first channel). The CLI equivalent
is `target/release/studio measure tap.wav`. The analyzer lists strong local
spectral peaks and estimates the 60 dB decay of each from a narrowband
amplitude slope. A missing decay means the envelope did not sustain a
sufficiently clear, approximately exponential fall. A microphone or a hit
near a node can miss the lowest resonance altogether. Check several
recordings before choosing the first mode.

**Compare resonances** checks the current object against the tap, before or after fitting. With no peak selected, all measured pitches are candidates. If you select a peak as the first mode, the comparison reserves mode one for it and excludes that reference and all lower peaks from the score. The comparison pairs each remaining measured peak with at most one predicted mode within 2%. It maximizes the number of matches in pitch order, then minimizes their total relative pitch error. T60 estimates are shown alongside pitches. Peaks missing from the solve remain in the denominator. Room effects, unexcited modes and the mode limit can all affect this check. It does not prove that two peaks come from the same motion. The downloadable JSON report includes the recipe and measured numbers, with no source audio.

**Fit material** estimates stiffness from the ratio of measured to simulated
frequency. If you enter mass it first estimates density. If you enter decay
it subtracts estimated radiation loss before estimating material loss. A fit
is specific to this object, grid and support condition. Verify other modes
and a different object before treating a fitted material as transferable.
The solver models a freely vibrating body. A held prop may decay much faster.

For an unthickened surface with a known material, enter mass and choose
**Fit wall from mass** instead. This searches for a uniform thickness giving
the measured mass within 5%. Check the shape first. Adding a wall to a scan
that already has both inner and outer surfaces can create two layers.

### My materials

Choose **My materials** to keep a named local copy of the current base material and its density, stiffness and loss. Apply it to another prop or export a material JSON file. Import that JSON in Studio and use **Keep a copy** to add it to a different browser. These local copies do not include the mesh, recording or fit measurements.

With an imported scene, **Replace** targets all meshes using the current base material, including those with different custom properties. Review the count and confirm to change the editable scene. The source asset on disk stays untouched. Removing a shelf entry leaves existing recipes intact. Material copies are browser-local and can disappear when you clear site data.

## Contact

Select a striker, drop the prop onto a floor, or pick a second object for a shared collision. Speed sets the initial relative speed. Drop impacts follow flights under gravity. The primary contact point is the orange marker. Pair with a saved prop to use its stored strike location.

### Contact properties

**Footstep · full stance** (`gait`) models one foot plant. [Hear the six-step comparison](/gait). Cadence sets the nominal impulse budget of body weight times the interval between steps. Stance sets the fraction of this interval spent on the ground. The prescribed leg drive moves from two walking load peaks to a single running peak. A vertical spring and damper feed back deviations of the body and ankle from the reference motion. The moving load shifts from a heel patch to a forefoot patch. Effective foot masses arrive at their own speeds and compress nonlinear damped soles. Tread deflection is limited by local friction. Seeded spatial relief, grain spacing and scuff travel vary the slip forces.

Consecutive seeds alternate feet and vary landing speed, foot angle, scuff and the effective floor mass under the shoe. The same seed reproduces the same take. Compression and sliding work drive clusters of short, damped tread contacts. The renderer reports their count in `gait.tread_contacts` and the heel approach speed in `gait.landing_speed_m_s`.

A common spring, damper and effective floor mass respond to the contacts. A sealed gap adds air stiffness. Ground support feeds back into indentation. Local panel modes use the selected geometry and receive normal and shear forces in a one-way approximation. The pressure estimate adds the moving support, displaced tread air and acceleration of sliding patches and rebounding grains. Loose stones use randomized short impacts and a compliant layer. The system does not solve a skeleton, individual tread blocks, a structural joist layout or granular packing. Parameters and pressure levels are illustrative and have not been fitted to recorded footsteps. Use a flat surface large enough to fit both contacts.

**Door stop + latch** (`latch`) starts with an effective mass hitting a rubber bumper. At contact an ideal spring releases a steel slider from rest. Its strike follows a quarter period later, at speed equal to slider travel times the square root of stiffness over mass. Both excite the same point on the selected panel. This simplified model assumes a fully compressed spring on every closure and omits hinges, friction and the frame. [Compare loose and stiff springs](/interactions).

**Wooden piece** (`peg`) strikes the prop with a rounded oak contact. **Footstep** (`step`) sums two independent rubber impacts on the same vibrating surface. The first point is the heel. Spacing and travel angle project the forefoot onto the nearest surface node. A small prop may map both contacts to the same node. Adjust roll time, effective mass, radius and forefoot speed ratio for the gait. The effective impact mass represents a short contact. The model omits body weight, scuffing and coupling to a building. The [listening example](/footsteps) compares free panels with identical geometry.

Expand **Contact properties** to change the physical interaction. Try the same bowl with a 20 g rod and a 100 g rod. Changing the striker reuses the same object modes. The tip radius controls Hertz contact stiffness. Mass is the moving mass of the striker, independent of tip shape. A floor has infinite mass. The paired-event radius is the effective local radius of the two surfaces combined.

For a drop, **Drop height** sets impact speed assuming a fall from rest under gravity with no air resistance. It is an alternative to the speed slider. The clip begins at first contact. The game pack varies impact speed.

For rub and scrape, set normal load, grain spacing, RMS roughness and friction coefficient. For rolling and rattling, changing diameter changes the steel ball's mass as well as contact radius. Seed selects another deterministic surface profile for rolling or sliding. Very quiet loops are easier to hear with **Match peaks**.

Each contact keeps its own values. Reset restores only the selected contact. Overrides travel in the JSON recipe under `contacts` and in USD as double attributes, for example `soundlab:contact:rod:mass_g`. The four-contact hit bank and two-texture sliding bank use the respective overrides for each variation. The server returns parameter definitions with units and ranges in the library response.

### Continuous contact

**Fine rub** and **Coarse scrape** render two seconds of periodic sliding.
The textured counterface moves across a fixed point on the prop. Speed
changes the rate at which surface irregularities pass that point. A normal
load sets the mean of a Hertz contact force, with tangential friction.
Each mode responds in periodic steady state. A room preview wraps the
convolution tail into the same period. Packs contain dry loops for both
textures at three speeds. Loop the whole clip without additional padding.
This approximation omits stick-slip, wear and feedback into the imposed
surface motion.

### Rolling

Pick **Rolling steel ball** on a resonant prop. Press Roll to start a two-second repeating clip and Stop to end it. Try a plate or bar, then compare with **Coarse scrape**. The three-speed pack contains dry loops. By default the model rolls a 20 mm diameter steel ball across a rough track under gravity. The ball can lose contact. It excites the selected point with a normal force, with no sliding friction. The track moves past this point at prescribed speed. The model omits spin dynamics, feedback from the resonator to the ball and movement of the contact across the mesh.

### Rattle

Choose **Loose steel bead** and set the initial speed. The event starts with impact at the selected point. A single steel ball (8 mm by default) in an ideal straight guide crosses to the surface node nearest the opposite point across the centre of mass. Rebound speed sets each travel time and each new impact excites the prop at that end. Rings overlap. The sequence ends after three seconds of travel, 16 hits or a slow rebound, whichever comes first. This assumes a clear, frictionless path between the ends even for a solid or concave prop. It does not detect an actual cavity or carry the previous vibration into the next contact calculation.

## Water

Open [Water](http://127.0.0.1:8371/water) or run `target/release/studio water pour pour.wav`. The CLI accepts drip, splash, pour, flow or a saved water JSON file. Choose Dry for a source at one metre. Flow wraps both bubble tails and room reflections at the loop boundary. For one-shots the duration includes the release, so a short render may truncate the tail.

Radius is the geometric centre of a log-uniform distribution. A spread of 0 gives identical radii and a spread of 1 spans a factor of *e* in each direction. Drip creates one bubble. For other events the expected count comes from water volume, entrained air fraction and mean bubble volume. Individual draws can vary the total air volume. Fall height sets the entry speed. The display samples up to 300 events, before room delay. Bubbles above 18 kHz are omitted from the audio.

This is an experimental bubble component. It uses a linearized [Minnaert oscillator with surface tension](https://www.mdpi.com/2311-5521/3/4/95), viscous and acoustic loss and an assumed thermal loss. The free surface is approximated as a baffled piston driven by bubble volume acceleration, inspired by [dripping tap experiments](https://www.nature.com/articles/s41598-018-27913-0). The extension to clouds of independent bubbles, entry timing, excitation fraction and air coupling are hypotheses. There is no fluid simulation, vessel resonance, jet turbulence or separate sound of the impact on the surface. Levels have not been matched to recordings. Preview scales each clip for listening, while WAV uses the same fixed pressure reference as the prop renderer.

### Water banks

Use **4 dry takes** or **Unreal** on the water page. CLI equivalents are `studio water-pack splash takes.zip` and `studio water-unreal flow flow.zip`. Both accept saved water JSON. Each bank increments the seed for four variations. The JSON retains the listening space for editing, but every WAV in the bank is dry. Unreal's CSV lists entry speed calculated from fall height. Select a random take at that speed. Flow clips repeat. Exporting another seed gives a separate Unreal folder.

## Design a listening space

Click **Design room** in either editor. With Dry selected, the editor starts from the Studio preset. Otherwise it uses the current room. Set the size, source and listener using the three columns X, Y and Z in metres. Drag S and L for horizontal placement. Z controls height. The front wall is Y = 0. Dragging a point preserves its height. Keep both points at least 5 cm inside the room and 25 cm apart.

The six sliders set energy absorption on each face. The table shows arrival times from emission and levels relative to the direct path. Perfectly absorbing surfaces have no entry. The downloaded **Response** includes the direct arrival and higher-order reflections as well. **Room** downloads the room definition without any prop, so you can load the same space for other props or water. **Apply** updates the recipe. **Cancel** discards edits. Use the floor plan instead of the preset distance slider to adjust custom placement. Dry banks always omit the room.

### Spaced stereo pair

Choose **Spaced pair** in the room editor for two omnidirectional microphones. Spacing is the distance between them in centimetres. The listener marker is their midpoint. Facing is clockwise from +Y toward +X. At 0° the right microphone is on the +X side. Rotating 180° exchanges the channels. Both microphones must fit inside the room and stay at least 25 cm from the source.

The server calculates the entire impulse response at each position. Left and right share playback gain and keep their differences in level and arrival time. This is a spaced recording without a simulated head or ear filtering. The arrival table and distance display describe the midpoint. Prop and water previews, single WAVs and IRs use the selected configuration. Dry banks remain mono.

## Audio contract

- 48 kHz, 24-bit PCM. Mono by default, stereo for a spaced pair. A single hit uses 20 Pa full scale. Check the
  clipping indicator. Packs use one common scale across all clips, raising
  full scale as needed to prevent clipping. Read `full_scale_pa` in
  `manifest.json` when comparing separate packs.
- Standard packs vary contact and speed. Drops have three speeds. Paired
  collisions have three mixes with two aligned, separately usable stems each.
  Use the mix or both stems. Combining all three doubles the signal.
  The pack centres the speed range between 0.1 and 2.667 m/s so that the
  half-speed and 1.5× versions stay distinct and within bounds.
- The model samples radiation 1 m away along the local unit vector (0.36, 0.48, 0.8). This is a fixed-direction
  approximation to a dry source. Each paired body has its own local frame
  and uses a nominal 5 mm contact radius. The collision is normal only.
  Bounces reuse the impact point and overlap free rings, ignoring rotation
  and residual modal displacement at recontact.
- Rooms use a point source and specular image paths through order 64 or
  two seconds. Absorption values are illustrative, constant across frequency.
  Room responses are one- or two-channel 32-bit float WAVs with direct sound included.
  Convolve once with the dry signal. No extra distance attenuation is needed.
- The preview caps the solve at 40 modes and 1,700 occupied cells. Detailed
  raises those to 100 and 6,500. Check grid size against wall thickness and
  read the reported frequency ceiling. Thin walls, soft objects and small
  details are especially sensitive to these limits.

## Offline use

After `cargo build --release --bin studio`, run these from the project root.

```sh
target/release/studio list
target/release/studio recipe Bowl bowl.json
target/release/studio hit bowl.json bowl.wav
target/release/studio pack bowl.json bowl.zip
target/release/studio usd bowl.json bowl.usda
target/release/studio batch bowl.usda packs
```

The batch destination must be new. It gets an index and one numbered ZIP per
successful mesh. A failed solve is reported in the index and the command exits
unsuccessfully after attempting the remaining solves. Use
`target/release/studio ir room-recipe.json room.wav` to export a selected room.

A version 1 recipe stores the source OBJ, name, material, size and wall in mm,
resolution flag, contact type, speed in m/s and hit point in centred coordinates
divided by the longest side. An optional partner is another complete recipe.
The partner contributes its body and point. The primary event sets speed.
A room can be specified by size, source and listener coordinates in metres
(Z up) and six energy absorption fractions, in order −X, +X, −Y, +Y, floor,
ceiling. The experimental USD attributes are `soundlab:material`,
`soundlab:wallMm`, `soundlab:point`, `soundlab:striker`, `soundlab:speed`,
`soundlab:shell`, `soundlab:sealed`, `soundlab:creaseN` and `soundlab:detail`. Export flattens geometry into a centred triangle mesh
in millimetres. Use JSON to retain a partner or room.

## Unreal Editor

Choose **Unreal Editor bank** or run
`target/release/studio unreal Bowl Bowl-Unreal.zip`. Extract it and read
[the editor instructions](../clients/unreal/README.txt). The script uses
Epic's [AssetImportTask](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/AssetImportTask?application_version=5.6)
and [AssetTools](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/AssetTools?application_version=5.6)
to import the WAVs and writes a CSV for a Blueprint data table. This is an
editor helper. The game still needs collision wiring. The script has been
tested against a local simulation of the editor API. Live Unreal import
and Blueprint data table loading are unverified.

The Unreal bank uses 16-bit PCM with deterministic triangular dither in
line with [Epic's import guidance](https://dev.epicgames.com/documentation/unreal-engine/importing-audio-files?lang=en-US).
A single bank gain uses the available precision and the table's Gain field
restores the physical level. Apply it once. Run `python3 -B test/unreal.py`
to check the generated files and editor calls without Unreal.

### Bake a selection from Unreal Editor

This is a local editor prototype. The HTTP path and generated files have been exercised with a simulated editor. A real Unreal session is still needed to confirm export, actor access, units and import.

1. Start Studio on the same computer as Unreal Editor at port 8371. Enable Python Editor Script Plugin and Editor Scripting Utilities. Keep [bake_selection.py](../clients/unreal/bake_selection.py) and [import_bank.py](../clients/unreal/import_bank.py) together.
2. Select level actors with ordinary static mesh components. Start with one prop. The script reads [selected actors](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/EditorActorSubsystem?application_version=5.6), exports each distinct mesh and scale using [StaticMeshExporterOBJ](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/StaticMeshExporterOBJ?application_version=5.6), and uses its [asset bounds](https://dev.epicgames.com/documentation/en-us/unreal-engine/python-api/class/StaticMesh?application_version=5.6) in centimetres times component scale. Bake nonuniform transforms first. Check bounds extensions, which can change inferred size.
3. Review the optional OVERRIDES dictionary at the top of the script. Use it to give a mesh a material, wall, resolution or contact. Defaults use asset and material names. Multiple distinct visual materials need an explicit acoustic material or a split mesh. This is a homogeneous-body model. Unknown names can fall back to a ceramic solid. Check the resulting recipe.
4. Use Execute Python Script on bake_selection.py. The script calls the local Rust service synchronously, so large selections can hold the editor busy. It imports native Sound Waves under /Game/Soundlab and writes source meshes, bank data and a component-to-bank selection.json under the project's Saved/Soundlab. It skips occupied destinations. Check skipped entries in the Output Log. The script does not alter level actors. Collision playback still needs project Blueprint wiring as described in the [import guide](../clients/unreal/README.txt).

With a local release build, run `python3 -B test/unreal.py target/release/studio http://127.0.0.1:8371` for the editor simulation against the live service.

## Run the checks

With npm dependencies installed, `npm run studio` starts the release server. `npm run test:studio` builds its own release binary, starts an isolated local server, exercises browser authoring, scenes, saved recipes, water and the Unreal mock, and regenerates the listening desk. Use `npm run test:studio -- --built` to exercise a binary you just compiled. Tests require Python 3 and the Playwright Chromium browser. Run `npx playwright install chromium` if needed. Run `cargo test --release` for native physics checks and `npm test` for the JavaScript reference suite.

### Compare measured resonances

To compare a local RealImpact scan with measured peaks, first generate a modes
file with `target/release/soundlab modes scan.obj --cube 4 --out modes.json`.
Then run `node research/props/validate.mjs measured.json modes.json`. This
fits one stiffness to the two lowest measured peaks and counts one-to-one
matches within 2% on the remaining peaks below 13 kHz. The data stays outside
the repository. This checks pitch on that scan. It does not validate the
default material, absolute level, perceptual identity or other objects.

## Build the game kits

Bake the listening desk, leave Studio running and execute these commands from the project root.

```sh
python3 -B research/listening/game-kit.py
python3 -B research/listening/game-kit.py --unreal
python3 -B test/game-kit.py
```

The WAV and Unreal ZIPs in `test-artifacts` contain 268 dry clips in 28 banks and five room impulses (three mono, two stereo). Each includes an offline listening desk, original recipes and `examples.json` mapping examples to banks. Five room examples share a single dry bank. The Unreal kit also has the importer, scene index and instructions. The check reads every clip and exercises all banks through a simulated editor.
