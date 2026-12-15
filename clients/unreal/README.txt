Soundlab for Unreal Editor

1. Extract the Unreal ZIP to a writable folder. Keep this folder for reimport.
2. Enable Python Editor Script Plugin and Editor Scripting Utilities in your
   editor project. Restart if requested. Execute import_bank.py using the
   editor's Execute Python Script command. Only run scripts you trust.
3. The script creates native Sound Waves under /Game/Soundlab and writes
   Soundlab.csv alongside this file. It stops before import if a destination
   asset already exists. Rename the object in the JSON recipe and bake again
   if you want to keep two versions. An editor error can leave a partial bank.
4. Optional Blueprint data table. Create a structure with these fields.
   Sound       Sound Wave soft object reference
   Contact     String
   SpeedCmS    Float
   Part        String
   Gain        Float
   Loop        Boolean
   Import Soundlab.csv as a Data Table using the structure. Name is the row
   key. Resolve soft references during loading, before playing collisions.

To audition a collision, choose a contact and the row nearest the incoming
normal speed (cm/s). Play the mix at the hit location with the row's gain.
For paired collisions, use either the mix or the two stems together. For
sliding sounds, loop the entire clip and stop it when contact ends. Use
the engine's own attenuation and room effects. The editor script imports
sounds only. Event binding and loop playback are up to your project.

The source files are 48 kHz mono 16-bit with triangular dither. A common
scale preserves relative level in this bank. Gain restores the reference
of 20 Pa at full scale. Leave mixer headroom for gains above one.

For scene bundles run the top-level import_bank.py once. The scene.json
file maps each USD prim path to its numbered folder or its bake error.
The script writes one CSV in each successful folder and appends the
folder ID to the Unreal destination so duplicate prop names stay distinct.
Review skipped entries in the Output Log after import.

Water banks contain four dry takes at one fall height. Pick any row,
varying the selection on repeated events. SpeedCmS is the water entry
speed. Loop Flow clips for continuous playback. The water model's
absolute level is experimental. Change the seed for a new destination.
