"""Side impacts on curved meshes. Pass an output .blend path and optionally --edit."""

import bpy
import math
from pathlib import Path
import sys
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
args = sys.argv[sys.argv.index("--") + 1 :]
edit = "--edit" in args
s = bpy.context.scene
s.render.engine = "CYCLES"
s.cycles.samples = 5
s.cycles.max_bounces = 3
s.cycles.use_denoising = False
s.cycles.sample_clamp_indirect = 2
s.render.resolution_x, s.render.resolution_y = 800, 600
s.render.resolution_percentage = 100
s.render.fps = 30
s.frame_end = 132
s.view_settings.look = "AgX - Medium High Contrast"
s.world = bpy.data.worlds.new("Studio")
s.world.color = (0.28, 0.36, 0.42)


def finish(name, rgb, metal=0, rough=0.3):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    m.diffuse_color = (*rgb, 1)
    return m


def rod(x, z, r, h, mat):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=64, radius=r, depth=h, location=(x, 0, z)
    )
    obj = bpy.context.object
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = len(p.vertices) == 4
    return obj


bg = finish("Backdrop", (0.012, 0.042, 0.049), 0, 0.89)
bpy.ops.mesh.primitive_cube_add(location=(0, 0.36, 0.4), scale=(5, 0.03, 5))
bpy.context.object.data.materials.append(bg)
brass = finish("brass", (0.93, 0.51, 0.11), 0.87, 0.27)
silver = finish("aluminium", (0.68, 0.78, 0.87), 0.84, 0.28)
cord = finish("Cord", (0.095, 0.12, 0.12))
oak = finish("oak", (0.91, 0.17, 0.025))
# The outer lower corner of the rotating block reaches the cylinder.
arm = 0.38
half = 0.038
angle = 0.48
radius = 0.032
offset = (arm + half) * math.sin(angle) + half * math.cos(angle) + radius
for side, mat, length in [(-1, brass, 0.62), (1, silver, 0.52 if edit else 0.39)]:
    x = side * offset
    obj = rod(x, 0.31, radius, length, mat)
    obj.name = mat.name
    obj["shaker_role"] = "mesh"
    rod(x, 0.31 + length / 2 + 0.25, 0.0025, 0.5, cord)
    rod(x, 0.31 + length / 2 + 0.007, 0.012, 0.014, mat)

pivot = bpy.data.objects.new("Pivot", None)
s.collection.objects.link(pivot)
pivot.location = (0, 0, 0.575)
stem = rod(0, -arm / 2, 0.006, arm, brass)
stem.parent = pivot
bpy.ops.mesh.primitive_cube_add(size=2 * half, location=(0, 0, -arm))
block = bpy.context.object
block.name = "Oak block"
block.parent = pivot
block.data.materials.append(oak)
block["shaker_role"] = "striker"
block["shaker_radius"] = 0.004
# Include mid-edge vertices at the tangent point on the cylinder.
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.subdivide(number_cuts=1)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.026, location=pivot.location)
bpy.context.object.data.materials.append(brass)
bpy.ops.object.shade_smooth()
# A driven motion with reversals. No audio events are stored.
keys = [
    (1, 0),
    (13, angle),
    (34, -angle),
    (55, angle),
    (76, -angle),
    (97, angle),
    (115, 0),
]
if edit:
    keys[2:4] = [(29, -angle), (46, angle)]
for f, a in keys:
    pivot.rotation_euler.y = a
    pivot.keyframe_insert("rotation_euler", frame=f)
for curve in pivot.animation_data.action.fcurves:
    for k in curve.keyframe_points:
        k.interpolation = "LINEAR"
bpy.ops.object.camera_add(location=(0.16, -1.45, 0.49))
cam = s.camera = bpy.context.object
cam.rotation_euler = (
    (Vector((0, 0, 0.31)) - cam.location).to_track_quat("-Z", "Y").to_euler()
)
cam.data.type = "ORTHO"
cam.data.ortho_scale = 0.99
for pos, w, h, power in [
    ((-0.65, -0.45, 0.85), 0.25, 1, 14),
    ((0.6, -0.5, 0.6), 0.2, 0.8, 10),
    ((0, -0.4, 1.45), 0.9, 0.2, 8),
]:
    bpy.ops.object.light_add(type="AREA", location=pos)
    l = bpy.context.object
    l.data.shape = "RECTANGLE"
    l.data.size, l.data.size_y, l.data.energy = w, h, power
    l.rotation_euler = (
        (Vector((0, 0, 0.3)) - l.location).to_track_quat("-Z", "Y").to_euler()
    )
s.frame_set(1)
bpy.ops.wm.save_as_mainfile(filepath=str(Path(args[0]).resolve()))
