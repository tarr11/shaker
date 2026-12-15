"""Demo edit. Replace two high arcs on glass with three short ones."""

from pathlib import Path
import sys
import bpy

s = bpy.context.scene
ball = bpy.data.objects["Ball"]
curve = ball.animation_data.action.fcurves.find("location", index=2)
floor = curve.evaluate(52)
for a, b in [(52, 62), (62, 71), (71, 80)]:
    for frame in range(a + 1, b + 1):
        curve.keyframe_points.insert(
            frame, floor + 4.905 * (frame - a) * (b - frame) / 900, options={"REPLACE"}
        )
curve.update()
bpy.ops.wm.save_as_mainfile(
    filepath=str(Path(sys.argv[sys.argv.index("--") + 1]).resolve())
)
