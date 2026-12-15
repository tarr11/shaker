"""Build the editable example. Blender -b --factory-startup -P demo.py -- shot.blend"""

import sys
from pathlib import Path
import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene
s.render.engine = "CYCLES"
s.cycles.samples = 8
s.cycles.max_bounces = 5
s.cycles.diffuse_bounces = 1
s.cycles.sample_clamp_indirect = 2
s.cycles.use_animated_seed = False
s.cycles.use_denoising = False
s.render.resolution_x, s.render.resolution_y = 960, 720
s.render.resolution_percentage = 100
s.render.fps = 30
s.render.image_settings.file_format = "PNG"
s.render.image_settings.color_mode = "RGB"
s.view_settings.look = "AgX - Medium High Contrast"
s.world = bpy.data.worlds.new("Softbox")
s.world.color = (0.34, 0.40, 0.46)


def finish(name, rgb, metal=0, rough=0.3):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*rgb, 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    m.diffuse_color = (*rgb, 1)
    return m


def box(name, pos, dims, mat, bevel=0.006):
    bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
    o = bpy.context.object
    o.name = name
    o.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    mod = o.modifiers.new("Edge", "BEVEL")
    mod.width, mod.segments = bevel, 4
    return o


oak = finish("oak", (0.51, 0.23, 0.07))
nodes = oak.node_tree.nodes
link = oak.node_tree.links.new
tex = nodes.new("ShaderNodeTexCoord")
scale = nodes.new("ShaderNodeVectorMath")
scale.operation = "MULTIPLY"
scale.inputs[1].default_value = (1, 22, 6)
noise = nodes.new("ShaderNodeTexNoise")
noise.inputs["Scale"].default_value = 4
ramp = nodes.new("ShaderNodeValToRGB")
ramp.color_ramp.elements[0].color = (0.18, 0.048, 0.01, 1)
ramp.color_ramp.elements[1].color = (0.94, 0.58, 0.22, 1)
link(tex.outputs["Generated"], scale.inputs[0])
link(scale.outputs[0], noise.inputs[0])
link(noise.outputs["Fac"], ramp.inputs[0])
link(ramp.outputs[0], nodes.get("Principled BSDF").inputs["Base Color"])
glass = finish("glass", (0.35, 0.88, 0.95), 0, 0.08)
glass.node_tree.nodes.get("Principled BSDF").inputs[
    "Transmission Weight"
].default_value = 0.86
metal = finish("brass", (0.93, 0.55, 0.14), 0.78, 0.34)
base = finish("Slate", (0.016, 0.044, 0.052), 0, 0.85)
pad = finish("Felt", (0.015, 0.021, 0.021), 0, 0.8)
box("Floor", (0, 0, -0.16), (60, 60, 0.08), base)
for i, mat in enumerate([oak, glass, metal]):
    x = (i - 1) * 0.63
    panel = box(mat.name, (x, 0, -0.02), (0.60, 0.40, 0.04), mat)
    panel["shaker_role"] = "panel"
    for y in [-0.14, 0.14]:
        box("Rest", (x, y, -0.08), (0.52, 0.035, 0.08), pad)
    bpy.ops.object.text_add(location=(x, -0.305, -0.119))
    label = bpy.context.object
    label.data.body = mat.name.upper()
    label.data.align_x = "CENTER"
    label.data.space_character = 1.3
    label.data.size = 0.064
    label.data.materials.append(finish("Ink", (0.80, 0.86, 0.8)))

r = 0.049
bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=r)
ball = bpy.context.object
ball.name = "Ball"
ball["shaker_role"] = "sphere"
ball.data.materials.append(finish("plastic", (1, 0.055, 0.007), 0.1, 0.21))
bpy.ops.object.shade_smooth()
# A hand-animated, driven bounce loop followed by a diminishing runout.
# Only transform keys go into the file. No sound cues or contact markers.
first = 10
times = [first + 14 * i for i in range(9)]
times.extend([times[-1] + n for n in (9, 15, 19, 22)])
s.frame_end = times[-1] + 34
bpy.ops.object.camera_add()
cam = s.camera = bpy.context.object
cam.data.type = "ORTHO"
cam.data.ortho_scale = 1.72
for f in range(1, s.frame_end + 1):
    t = (f - first) / 14
    x = -0.84 + 0.21 * min(t, 8) + 0.045 * max(t - 8, 0) / (0.4 + max(t - 8, 0))
    a = max([k for k in times if k <= f], default=first - 14)
    b = min([k for k in times if k > f], default=f)
    z = r + 4.905 * (f - a) * (b - f) / 900
    ball.location = (x, 0.032, z)
    ball.keyframe_insert("location", frame=f)
    target = Vector((0.52 * max(-1, min(1, x / 0.85)), 0, 0.095))
    cam.location = target + Vector((0.28, -1.75, 1.21))
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.keyframe_insert("location", frame=f)
for o in (ball, cam):
    for curve in o.animation_data.action.fcurves:
        for key in curve.keyframe_points:
            key.interpolation = "LINEAR"
for pos, w, h, power in [
    ((-0.7, -1, 1.9), 1.5, 0.75, 53),
    ((-1.6, 0.3, 0.75), 1, 0.28, 24),
    ((1.7, -0.3, 0.65), 0.32, 1.2, 32),
]:
    bpy.ops.object.light_add(type="AREA", location=pos)
    l = bpy.context.object
    l.data.shape = "RECTANGLE"
    l.data.size, l.data.size_y, l.data.energy = w, h, power
    l.rotation_euler = (-l.location).to_track_quat("-Z", "Y").to_euler()
s.frame_set(1)
bpy.ops.wm.save_as_mainfile(
    filepath=str(Path(sys.argv[sys.argv.index("--") + 1]).resolve())
)
