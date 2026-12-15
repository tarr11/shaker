# Acoustic modeling experiments

Run commands from the repository root. Return to the [Shaker quick start](../README.md#quick-start).

## Earlier WebGPU experiments

The original bench works toward a simulated acoustic guitar. Current experiments cover air propagation, a stiff string, and reciprocal string–bridge–soundboard motion. Audio comes from recorded simulation states, with no corrective EQ, normalization, samples, or post-applied decay envelope.

## Run the WebGPU bench

Requires Node.js 20.19+ (or 22.12+) and a WebGPU-capable browser:

```sh
npm ci
npm run dev
```

Open http://localhost:5173. There is no CPU fallback for the interactive solvers. WebGPU requires a secure context: localhost or HTTPS.

Build the static site in `dist/` with `npm run build`.

## Interaction and recordings

The app opens as a single full-height 3D workbench. Instrument, pickup, cable and reel recorder use one world-space projection and camera; the recorder's geometry, tape and waveform are drawn directly into that scene. Setup switches between string + board, isolated string, and air + microphones. Click the recorder or bridge to inspect it, or use the camera bookmarks. Home returns to the whole bench. Each view uses a preset angle above the bench. Picking reverses the translated camera into each object's interaction plane. Recorder Play/Stop and Rewind controls attach to its front face. The persistent transport also offers keyboard-accessible recording and saved-reel actions.

The bench fits desktop and phone landscape without page scrolling; portrait remains usable and suggests rotating. Fill screen requests browser fullscreen and, when supported on touch devices, landscape orientation. Measurements opens an optional drawer containing pickup traces, energy plots, exports, model limitations, numerical checks and the diagnostic bridge detail. Switching setups stops playback without discarding saved takes.

Grab the string, move the grip along it, pull sideways and release. Release computes the offline simulation, then plays the recording and recorded 3D motion together. On the string + board bench the recorder has two tracks: track 1 is the bridge piezo (PICKUP INPUT), track 2 the air mic (MIC INPUT). Both are written to one stereo 16-bit WAV (left = piezo, right = mic) and drawn as two lanes on the tape. Playback is a unity-gain mono sum of the tracks switched on with the **T1 / T2** buttons (both on by default); there is no limiter. The isolated-string bench keeps a single magnetic-pickup track. Audio is unlocked in the release gesture; blocked audio does not block the simulation. Manual Record/Play buttons remain available. Escape or a cancelled pointer grab restores the starting setup without releasing it.

Turn the tuning key in a circle. An 18:1 gear ratio and 2 mm post radius determine string take-up. With key turns θ:

    take-up = 2πrθ / 18
    natural span length L₀ = L − take-up
    tension T = EA(L/L₀ − 1)

The axial model uses E = 200 GPa, steel density 7850 kg/m³, and area A = μ/ρ from the benchmark's μ = 0.398 g/m. Tension is derived from stretch, bounded to 20–120 N. This is quasi-static tuning; the transverse solvers hold that equilibrium tension and linear mass density constant. Nut friction, backlash, winding-radius changes and dynamic tension modulation remain unmodeled. The visible mechanism is enlarged; the numerical post radius determines take-up. [Background on guitar-string strain, winding and pitch](https://pmc.ncbi.nlm.nih.gov/articles/PMC5608284/).

Keyboard access: arrows rotate the focused key by 10°, Page Up/Down by a full turn, Home/End to its bounds. Focus the grip and press Space/Enter to hold; arrows move or pull it, Space/Enter releases, Escape cancels. Pointer picking reverses the camera projection into the vibration plane; nearly edge-on views require rotating the camera first. Signed plucks produce opposite signal polarity. Releases smaller than 0.05 mm do not initiate a pluck.

Tap empty space to return to the whole bench. The audio output clock drives the 3D replay, including lead-in, repeats and playback speed. Slowing replay slows both motion and sound, lowering pitch. Normal guitar-string frequencies exceed display refresh; the air pulse lasts only 4.4 ms. Scrubbing examines recorded states. String snapshots are stored every four audio samples (12 kHz); very high-frequency motion remains limited by snapshot/display rates.

Visual motion is magnified approximately 79× in the isolated-string view and 87× in the coupled view. The bridge close-up magnifies both endpoints together. **Close-up display motion** in Measurements adjusts that shared visual gain within a range that keeps the assembly readable. The main view always uses one common motion scale. Colors highlight actual small plate deflections. Viewing controls never change physics or exported data.

Instrument audio now follows an explicit **pickup → voltage → recorder → recorded take** chain. The bridge experiment uses a piezo force pickup; the isolated string uses a magnetic velocity pickup. Their cables and a recorder are visible in 3D. Signal panels show mechanical input, pickup volts, and stored PCM with a shared playback cursor. Takes are computed offline. The 3D reel-to-reel then writes a real mono WAV into browser storage in chunks; its head draws the actual PCM waveform only after each chunk commits. During writing, the same world-space recorder shows its red write head and RECORDING label, while the transport reports committed samples and progress. No separate recorder window covers the bench. Actual writes are paced over four seconds for inspection, with corresponding saved mechanical states shown at the write head’s time. This is an offline writing pass, not real-time capture. The signal graphs reveal only the written portion until the file completes. The tape illustration adds no magnetic coloration or other audio processing. Completed WAV files, pickup signals, original mechanical snapshots and, on the string + board bench, the recorded mic track are retained in IndexedDB. Saved reels play both tracks through the same T1/T2 switches; the open/covered comparison restores the most recent matching pair of saved takes after a reload. Select a saved reel, rewind, play or download it. Playback reads the saved WAV bytes and animates that take’s original motion, then returns to your current setup. Changing the instrument or reloading does not erase saved reels. Storage is local to this browser and site address, can be evicted or cleared, and is not a server backup; download WAV for an independent copy. A failed save remains downloadable in the tab and is labeled unsaved. Mechanical motion and energy exports remain available separately.

Each recorder uses an ideal fixed ×4 preamp, ±1 V full-scale ADC range, 48 kHz, mono signed 16-bit PCM. Playback reads the quantized PCM values (code / 32768), and WAV writes the same codes. There is no per-take normalization or hidden limiter; ADC saturation is reported as clipped samples. The separate air experiment remains a raw pressure monitor using float WAV. Browser speakers are not calibrated physical sound reproduction.

### Piezo pickup

Illustrative parameters: charge sensitivity d = 300 pC/N, capacitance C = 2 nF, input R = 10 MΩ. Force changes generate charge, with the voltage circuit obeying C dV/dt + V/R = d dF/dt. The held force is assumed static long enough for V(0) = 0. The exact circuit response to piecewise-linear force samples is evaluated causally, including charge leakage. This electrical response is part of the declared pickup model, not corrective EQ. [Piezo charge, voltage and equivalent circuits](https://www.fujicera.co.jp/wpkanri/wp-content/uploads/2025/09/Guide-for-Using-a-Piezoelectric-Elements_2025.09E.pdf), [RC loading of piezo sensors](https://www.pcb.com/contentstore/docs/PCB_Corporate/Pressure/Products/Manuals/112a.pdf).

### Magnetic pickup

The string solver records velocity at 37% of its length using its centered time stencil, including internal substeps. Faraday's law gives induced EMF e = −N(dΦ/dx)v, with 1,000 turns and an illustrative flux gradient of 50 µWb/m. Coil resistance is 6 kΩ, inductance 2 H, and recorder input resistance 1 MΩ. The circuit solves L di/dt + (Rcoil + Rinput)i = e; its output is Rinput i. The field gradient is a small-signal parameter, not a solved magnetic field. Cable capacitance and magnetic geometry are not modeled yet.

Both pickups use the **weak-loading approximation**: their mechanical back-action is omitted, and an estimate of passive electrical dissipation plus stored circuit energy is reported against initial mechanical energy. Default pickup loading is negligible compared with mechanical energy. The existing mechanical energy ledger is unchanged and does not claim to include the powered preamp. Full reciprocal electromechanical coupling and analog anti-alias circuitry remain future work; this stage reads the existing 48 kHz mechanical samples. Signal/charge/EMF, ADC input volts and PCM codes are exported with the model parameters.

## Held shape: finite grip and bending stiffness

The held string is a mechanical equilibrium, not a drawn triangle or smoothed curve. The wire's circular section gives

    A = μ / ρ
    I = A² / (4π)
    bending rigidity = EI

For the default steel wire EI ≈ 4.0912 × 10⁻⁵ N·m². A 12 mm grip applies a normalized raised-cosine force distribution around the chosen position p:

    w(s) = [1 + cos(2πs/width)] / width, |s| ≤ width/2
    −T u_xx + EI u_xxxx = F w(x − p)

The force F is chosen so displacement at the grip centre equals the held displacement. The released velocity is zero; contact force is removed on release. The finite distributed grip is an explicit approximation; fingertip deformation, friction and unilateral contact are not yet simulated. Most of a tensioned held string remains nearly straight: the rounding is localized near the finite contact.

Preview and playback use the same mechanical state. In the coupled experiment the bridge and plate also reach equilibrium under the held load; the board does not artificially start flat. The zero-stiffness, point-contact, fixed-end limit recovers the former triangle exactly.

## Experiment 001: air propagation

A 3.84 m cube of homogeneous, lossless air solves p_tt = c²∇²p, c = 343 m/s. Initial pressure is exp(−r²/(2σ²)) Pa, σ = 0.16 m, with zero initial velocity. Fixed microphone positions are (0.48, 0, 0) m and (0.96, 0, 0) m relative to the source. Trilinear sampling preserves those positions under refinement.

The explicit seven-point finite-difference solver rotates three GPU buffers with globally synchronized compute passes. Its step stays below the 3D CFL bound, rounded to an integer recording rate. Pressure-release outer faces are used; the approximately 4.4 ms observation window excludes significant wall returns. The Gaussian has infinite tails, so this is a negligible-tail approximation, not an absorbing boundary implementation.

The independent unbounded radial reference, with f(s) = s exp(−s²/(2σ²)), is

    p(r,t) = [f(r−ct) + f(r+ct)] / (2r)
    p(0,t) = [1 − (ct/σ)²] exp[−(ct)²/(2σ²)]

The dashboard compares full-waveform relative L2 error and positive-crest times. The crest precedes nominal r/c. **Check convergence** repeats 64³, 96³ and 128³; this validates the selected source and microphones, not general broadband/directional accuracy or instruments.

The 3D pressure cloud uses actual GPU snapshots on a 32³ display lattice. Colors saturate at ±0.15 Pa; pressures below 0.003 Pa are hidden for display only. Listen repeats three unmodified recordings with silent lead-in and gaps. Export is a single raw recording.

## Experiment 002: isolated stiff string

The 0.65 m wire has pinned supports (u = u_xx = 0) and obeys

    u_tt + 2γu_t = (T/μ)u_xx − (EI/μ)u_xxxx

The default is 240 segments, a 48 kHz recording and stable internal substeps. The explicit stability condition is λ² + 4η² ≤ 1, with λ² = (T/μ)dt²/dx² and η² = (EI/μ)dt²/dx⁴. Odd ghost extensions enforce the pinned bending moment. A 256-lane workgroup updates the string with barriers and bounded dispatches; displacement increments reduce float32 cancellation.

The static operator factors into two tridiagonal systems:

    (−D2)(T I + EI(−D2))u = Fw

Contact forces are integrated over grid cells. The same spatial operator evolves the released shape, initialized by a zero-velocity Taylor step. Recorded bridge force includes tension and bending shear. A displacement sensor lies at 37% of the length.

The independent continuum reference uses pinned modes sin(nπx/L), with ω_n² = [(T k_n²) + EI k_n⁴]/μ and modal mass μL/2. Their initial coefficients come from the finite-contact equilibrium, not the former triangle. Bending therefore changes both the held shape and overtone frequencies. The analytic raised-cosine projection supplies the forcing coefficients. Uniform drag acts in the equation.

Convergence compares 60, 120 and 240 segments against that reference. Tests check local bend curvature as well as global shape and waveform error; resolving the overall silhouette alone does not prove the contact bend is accurate.

## Experiment 003: string, bridge and soundboard

The soundboard is a guitar-shaped, ladder-braced, orthotropic spruce top inside a 48 × 36 cm bounding plate. The outline is the union of an upper-bout ellipse (78% of full width) and a lower-bout ellipse (full width), with the neck side toward the nut; the bridge sits on the body centreline just past the waist. Material: E_L = 10 GPa along the grain (string direction), E_T = E_L/12, G = E_L/16, ν_LT = 0.3, density 450 kg/m³, thickness 3 mm. Thin-plate rigidities:

    D11 = E_L h³ / [12(1−ν_LT ν_TL)],  D22 = E_T h³ / [12(1−ν_LT ν_TL)]
    D12 = ν_LT D22,  D66 = G h³ / 12

The top is a classical one: 2.5 mm cedar (ρ = 390, E_L = 8.5 GPa) with these parts, all Euler–Bernoulli beams glued on the plate, with bending inertia taken about the plate mid-plane:
- two transverse bars (6 × 12 mm) above and below the hole, at 8% and 36% of the body length;
- seven fan struts (5 × 3.5 mm) along the grain from 40% to 92%;
- the bridge at 64% of the body length, a 180 mm rosewood strip of 22 g with EI = 50 N·m².

The string couples to the top at the bridge (`BRIDGE_U`), not the body centre. These dimensions are typical classical values, not measured. The bridge mass brings the driving-point mobility to about 0.01 m/s per N across 100 Hz–2 kHz, in the range published for classical guitars; without it the top was 4–10× too mobile. The low body resonances are now ≈97, 186 and 253 Hz. Calibration against a recording of a classical guitar (open high E, phone at ≈25 cm) set the nylon internal loss δ to 2·10⁻⁴. T60 per harmonic, recording vs model:

| Harmonic | 1 | 2 | 3 | 4 | 6 | 7 | 8 |
|---|---|---|---|---|---|---|---|
| Recording (s) | 6.4 | 7.9 | 3.8 | 2.6 | 2.0 | 1.3 | 1.0 |
| Model (s) | 6.4 | 2.8 | 3.0 | 2.2 | 1.6 | 1.7 | 1.7 |

The 2nd harmonic is the outlier: the model's body absorbs too much near 654 Hz. Modes come from Rayleigh–Ritz over 24 × 32 sine functions on the bounding rectangle. Integrals across the width are exact over each station's inside/outside/hole intervals; 240 stations run along the length. The basis splits into left–right symmetric and antisymmetric blocks, each solved by Cholesky reduction and a Householder/QL eigensolve. The rim outside the outline is a stiff penalty foundation (25 kHz), not an exact clamped edge, and is treated as rigid for radiation, cavity volume and display. Every mode up to 5 kHz is retained (about 128, first ≈190 Hz). Against a finer 30 × 40 basis, most modes agree within 0.5% and the worst low modes within about 3.5%. Tests check mass orthonormality against an independent, finer quadrature. With a cavity, the guitar also has a back: 2.5 mm mahogany (E = 10 GPa, ρ = 550) with the same outline, four ladder braces and no hole. Its modes up to 1.5 kHz (about 33, first ≈245 Hz) come from the same Ritz solver on a 16 × 20 basis. The back is coupled only through the lumped cavity pressure, and its outward motion enlarges the cavity. Top, back and air plug then give the usual low trio of body resonances, ≈104, 206 and 264 Hz; without the back there are two, ≈111 and 215 Hz. The back's sound reaches the front mic through a baffle-step model, as used for loudspeakers. Above f ≈ 115/W ≈ 320 Hz (W = body width) the body acts as a baffle: the mic hears the full Rayleigh pressure of the top and hole and none of the back. Well below it, the front pressure halves and the back's volume acceleration arrives as a monopole around the rim. A first-order crossover blends the two. On the open E this lowers the mic by about 5 dB at 104 Hz, 3 dB at 206–330 Hz and under 1 dB above 600 Hz. The rim path is approximate, and the GPU engine leaves this out. Above the uniform pressure, the air inside has standing waves (`src/air-modes.js`). The body is shallow, so below ≈1.7 kHz they are the 2D modes of the outline with rigid walls, from Rayleigh–Ritz over 14 × 10 cosines (the wall condition is natural for this basis). There are 10 up to 1.5 kHz, the first lengthwise at 388 Hz. Each is a spring between the wall motion it sees (∫ψφ dA over top and back) and its own air coordinate, with K = ρc²/V, the same form as the lumped cavity spring. Couplings holding the last 0.01% of Σc² are dropped for speed. Wall losses use Q = 60 (an estimate). The hole is treated as rigid wall for these modes, and their pressure is not radiated through it. They shift the body's resonances: the one at 349 Hz moves to 338 Hz, next to the open E's fundamental, which then drains into the body much faster: T60 of the fundamental drops from about 3 s to under 1 s. That is the kind of coincidence that makes real dead spots. Whether this guitar has one depends on details that need calibration. The "Inner air waves" control switches them off; off runs about twice as fast. The GPU engine never includes them. `board:'rectangle'` restores the analytic simply supported isotropic plate, ω_mn = π²√[D/(ρh)] [(m/a)² + (n/b)²], used for exact scaling checks. [Classical plate equation](https://www.efunda.com/formulae/solid_mechanics/plates/theory.cfm).

An 86 mm sound hole is cut from the upper bout, centred at 22% of the body length: the top has no material there (a free edge), so it adds no mass or stiffness and does not radiate. The body has 10 cm sides following the outline, enclosing 13.2 L. The waist is a smooth 8-norm union of the two bout ellipses. This is still not a finished guitar: the outline is schematic, and there is no X-bracing, bridge plate, arching, rosette reinforcement or edge rotational stiffness.

The stiff string uses a Rayleigh–Ritz space comprising x/L and sin(nπx/L). Only nut displacement is essential: bridge displacement and rotation remain free, and zero bending moment is natural at both ends. A generalized mass/stiffness eigensolve supplies mass-normalized modes. Board modes are damped by a viscous drag rate plus a wood loss factor η = 0.02 (γ = ηω/2, Q = 50), so higher modes decay faster, as in real spruce; a single uniform rate made every resonance ring equally long and sounded like a plate reverb. Unlike half-integer sine trial functions, this space does not impose a zero endpoint slope on a bending-stiff string. String modes lose energy through intrinsic losses that rise with frequency (Valette & Cuesta; Paté, Le Carrou & Fabre 2014): viscous air drag, internal friction in bending (δ_ve = 4.5·10⁻³) and thermoelastic loss (δ_th = 2·10⁻⁴). The string is nylon by default, as on a classical guitar (the "String" control switches to steel). Nylon has E ≈ 5 GPa and a frequency-independent internal loss δ = 7·10⁻⁴; that δ is an estimate. Steel uses typical δ values. All of these await calibration against recordings. Nylon rings about half as long as steel: T60 is about 4 s at 330 Hz and 0.5 s at 5 kHz, against 10 s and 1.5 s for steel. The fundamental alone would ring for about 15 s and harmonics above 5 kHz for under 2 s, so a note darkens as it decays. Energy drained through the bridge into the body adds to this. The "Extra string drag" slider adds a uniform rate on top, default 0. Notes last 4 s by default (up to 6 s on the CPU engine). Mic signals are computed from the top's full motion right after solving; only the first second of that motion is kept, for the pressure-slice animation. The string moves in two polarizations: vertical, toward the top, and horizontal, parallel to it. Each uses 48 Ritz modes; modes above 48 hold under 0.3% of the pluck energy. The vertical motion drives the top through the bridge spring. The horizontal motion pulls the 12 mm saddle sideways, which rocks the bridge and couples to the top's slope across the bridge (−H ∂w/∂y). Symmetric top modes are driven only vertically and antisymmetric modes only horizontally, so the two polarizations decay at different rates. A pluck angle (default 45° from the top normal) sets the held shape in both polarizations via a 2 × 2 static solve. The finger does not let go instantly: its hold force fades out over a release time (default 0.2 ms, raised cosine), slider 0–2 ms. Compared with an instant release, 0.2 ms leaves the fundamental unchanged, lowers the 8th harmonic by about 2 dB and the 16th by about 11 dB; 1 ms takes the 4th down 20 dB. The finger/pick width slider sets the contact width (default 12 mm, a fingertip; a pick is 1–2 mm), which shapes the held string and so the starting spectrum. Both are estimates awaiting measurement. The GPU engine releases instantly. The piezo reads only the vertical motion. The coupled model runs on the CPU by default (`src/coupled-cpu.js`, double precision): 1 s of audio takes about 1 s. Each audio sample needs about 7 sequential substeps, each needing sums over all modes, so a single GPU workgroup spends most of its time waiting at barriers; on the test machine the CPU was about 60× faster. The GPU kernel stays available with `engine:'gpu'`, and handles up to 512 modes on 256 threads, with a rank-3 Woodbury implicit-midpoint step. Mode truncation is a spatial approximation, not a fitted resonance bank.

For mass-normalized coordinates z, diagonal Ω², modal damping Γ, and bridge stiffness K (initially 20 kN/m), the endpoint vector g uses positive string-end values and negative plate-bridge values:

    jump = gᵀz = string_end − plate_bridge
    z̈ + 2Γż + [Ω² + Kggᵀ]z = 0
    force_on_board = K jump; force_on_string = −K jump
    E = ½Σ(ż_i² + ω_i²z_i²) + ½K jump²
    dE/dt = −2Σγ_i ż_i²

The held equilibrium solves [Ω² + Kggᵀ]z = Fh for the finite grip load h, including plate deformation. A diagonal inverse and rank-one solve handle the coupled spring. WGSL advances both components together with implicit midpoint in increment form to reduce small-step cancellation. No energy correction is applied. The ledger includes midpoint-integrated damping loss; E + accumulated loss should remain constant up to floating-point error. **Check lossless energy** visibly sets both drag rates, the wood loss factor and hole radiation to zero and records again.

The neck, fretboard (frets at equal-temperament positions on the 0.65 m scale), nut and headstock are drawn for orientation only; the nut is a fixed support and the neck is not simulated. The visible bridge is an enlarged mechanical schematic: the string terminates in a saddle, elastic links connect to a base, and the base sits on the soundboard. The separate 3D detail shares the main camera and playback time. Its arrows indicate the sign of the equal/opposite spring forces, with a live reading in newtons. Display clearance and solid parts illustrate the point-spring connection; they do not add simulated mass or a finite contact footprint.

The soundboard view starts with a rigid guitar body under the top and the sound hole open. **Cover hole** seals the opening with a rigid lid (the rectangular `board:'rectangle'` bench keeps its 23 L box with the hole in a fixed rim strip). Pluck once in each state using the same string settings to compare the two microphone captures in Measurements. The model uses one uniform interior pressure. For cavity volume V and total expansion ΔV from the board and outgoing flow, the pressure perturbation is −ρc²ΔV/V. Pressure acts back on the board through the integral of each mode shape. The open hole has acoustic inertance ρL_eff/A with L_eff = plate thickness + 1.7 × hole radius. The air plug loses energy by radiation from the hole, using the baffled-piston resistance ρω²/(2πc) evaluated at the box's Helmholtz frequency (≈131 Hz, Q ≈ 34); viscous neck losses are omitted. The simulation advances the volume displacement of that air plug alongside the mechanical modes. Internal compression and neck kinetic energy are included in the energy balance. [Helmholtz resonator and flanged aperture model](https://euphonics.org/4-2-1-the-helmholtz-resonator/).

The board's air microphone uses the time-domain Rayleigh integral for a planar plate in an infinite rigid baffle. WebGPU records each plate mode's signed normal acceleration at 48 kHz, directly from the coupled equations. Midpoint quadrature over a 25 × 25 grid combines those accelerations with the delay and inverse distance for each patch, using air density 1.2 kg/m³ and speed 343 m/s. The microphone can sit 0.25 m or 0.50 m above the bridge, or 0.05 m above the sound hole for close comparison. The hole contribution uses a disk integral with a center patch and four subdivided annuli. The Measurements drawer plots the first 8 ms and compares the first nonzero pressure sample with distance / sound speed. Each pluck also records a mic track through an explicit chain: an ideal flat omnidirectional pressure condenser (10 mV/Pa), a cable to the recorder's **MIC INPUT**, a fixed ×12.5 preamp and the same ±1 V, 16-bit, 48 kHz converter as the pickup, so 8 Pa is full scale and louder peaks are reported as clipped samples. The track is recorded at the mic position chosen at pluck time; mic playback, the open/covered comparison and **Mic WAV** all use those recorded PCM samples. Capsule self-noise, size and proximity effects are not modeled. The mic track is track 2 of the reel's WAV. [Time-domain Rayleigh integral for a baffled plate](https://pure.tue.nl/ws/files/18145726/20160404_Moers.pdf#page=143).

The air above the guitar is shown as a vertical pressure slice through the body centreline (1.2 m wide, 1 m tall), which contains the bridge, the sound hole and every mic position: orange is compression, blue rarefaction, scaled per take to the loudest mic pressure. A white curve graphs the pressure along the straight path from the top up to the selected mic; above the capsule the same curve continues in purple as the mic's recorded signal for the previous 3 ms, placed at height = mic height + c·(time ago), so a wave travelling up the path runs straight on into what was recorded. Both use the same retarded Rayleigh integral as the mic; at the capsule the path value equals the mic sample. Low frequencies have wavelengths comparable to the slice (≈1.1 m at 300 Hz), so whole regions often change sign together; use slow playback or scrub to watch the wave move. The plate and open aperture both contribute to the exterior pressure. Exterior radiation is one way and excludes air loading, edge diffraction and room reflections. The lumped box omits internal standing waves, viscous neck losses and the shape and materials of a guitar body. Other limitations include finite bridge compliance without bridge mass or a contact footprint, approximate material losses, spatial and time discretization, and no X-bracing, or dynamic finger contact. Broader spatial refinement and real-instrument comparisons are required before claiming realistic guitar sound.

## Verification

```sh
npm test
npm run build
npx playwright install --with-deps chromium
# Start the dev server in another terminal:
npm run test:gpu
npm run test:string-gpu
npm run test:coupled-gpu
npm run test:scenes
npm run test:controls
npm run test:handling
npm run test:bridge
npm run test:recorder
npm run test:workbench
```

Browser tests run the actual WGSL through Chromium WebGPU/SwiftShader; timings do not predict hardware performance. Run at most two browser suites concurrently to avoid software-adapter contention. Set SOUNDLAB_URL to another running dev server. The coupled reference and handling tests import source modules, so they require the dev server rather than the static production build. The focused bridge-view test also runs against the hosted production URL.

Checks cover wave propagation, stiff-string equilibrium and local curvature, pinned-reference convergence, Ritz orthogonality and limiting spectrum, reciprocal coupling, damped/undamped energy balance, independent double-precision RK4 temporal refinement, physical tuning, signed/zero excitations, 3D picking, synchronized audio/visual replay, exports, cancellation, keyboard access and mobile layout. Recorder checks validate circuit response, voltage-to-PCM scaling, exact WAV/playback samples, velocity readout and cursor synchronization, incremental WAV commits, retained takes across setup changes/reloads, exact saved-file replay, rewind and mobile recorder layout. Workbench checks additionally cover shared world geometry, camera inspection and translated picking, landscape recording, portrait fit, setup switching, physical tuning, and saved-reel replay. Measurements and screenshots are written to ignored `test-artifacts/`.

### Other strings and the double decay

The high E sits 28 mm off the centre line, where it is on a classical bridge, so its two polarizations mix. The "Other 5 strings" control adds B, G, D, A and low E as unplucked strings tuned to standard pitch. Each hangs on the bridge through its own springs, at its own place across the bridge (`SYMPATHETIC` in `src/coupled-physics.js`). They are off by default: on the open E they add only about ±0.3 dB of beating and double the solve time.

A recording of a classical guitar shows the classic double decay. The fundamental drops about 20 dB/s for 0.6 s (vertical polarization feeding the top), then almost holds (horizontal). The 3rd harmonic dips and recovers, which is beating between the two. The model decays in a single slope. At 327 Hz its top sits in a deep trough between resonances: Re Y ≈ 2·10⁻⁴ s/kg, against about 0.02 implied by the recording's first stage. Fixing this needs the real body's resonances (a bridge tap recording).

### Impossible bodies

The "Body" control swaps the material of the top, and with "All diamond" also the back:
- **Glass:** isotropic, E = 70 GPa, ρ = 2500, loss factor 10⁻³.
- **Diamond top:** 1 mm, unbraced, E = 1050 GPa, ρ = 3510, loss factor 10⁻⁴.
- **All diamond:** the same diamond for the back too.

With a single material the back is mahogany. The "Gas inside" control fills the body with sulfur hexafluoride: 6.17 kg/m³, sound speed 136 m/s. That moves the Helmholtz resonance from ≈132 Hz to ≈53 Hz (rigid walls) and the inner standing waves down by 2.5×. The 2D inner-air model is kept below 90% of the first depth mode, c/2d, which is ≈680 Hz in SF6. On the open high E the gas changes little, because its effect is below the string's 327 Hz fundamental. Glass sounds close to cedar because their stiffness-to-density ratios are similar. The diamond top emphasizes the 7th harmonic (+8 dB over the fundamental), which is what makes it sound eerie.

### Knock

"Knock on body" strikes the top at the bridge with a knuckle, the strings at rest. The force is a half-sine pulse of 30 N over 1 ms, an impulse of ≈0.02 N·s; both values are estimates. It is a general external drive (`excitationDrive` and `excitationProfile`), the same mechanism as the finger's release, and its work is booked in the energy balance. Against a recording of a bridge tap, the model's cedar knock peaks at 168 Hz where the guitar peaks at 185 Hz. Its air resonance (88 Hz) is much weaker than the recording (98 Hz), and one resonance dominates where the recording spreads across 350–400 Hz. That is a calibration target.

### Voice (prototype, `src/voice.js`)

A physically simulated voice, not yet in the web app.
- **Folds:** body-cover model (Story & Titze 1995), with two cover masses on a body mass, and a triangular glottis (Birkholz et al. 2011) so the folds close like a zip and can vibrate without closing. Flow is quasi-steady Bernoulli, solved with the tract's input impedance.
- **Tract:** a Kelly–Lochbaum tube with frequency-dependent losses and a piston radiation load at the lips. Five textbook vowels are fitted to Peterson & Barney formants within 3%.
- **Breath:** turbulence noise at the glottis above a critical Reynolds number, with level and spectrum fitted to a recording.
- **Performance:** the singer tracks a pitch contour by fold tension, cycle by cycle, and lung pressure follows a loudness contour.
- **Bodies:** `foldSize` and `tractWidth` scale folds and throat geometrically (child, woman, giant); the gas can be air, helium or SF6.
