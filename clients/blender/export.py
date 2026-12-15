"""Run inside Blender with --disable-autoexec. Only read evaluated scene data."""

import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from contacts import detect
from mesh_contacts import MeshContacts

scene = bpy.context.scene
unit = scene.unit_settings.scale_length
shot = dict(
    fps=scene.render.fps / scene.render.fps_base,
    first_frame=scene.frame_start,
    camera=[],
    panels={},
    spheres={},
)
objects = [
    o
    for o in scene.objects
    if o.get("shaker_role") in ("sphere", "panel", "mesh", "striker")
]
objects.sort(key=lambda o: o["shaker_role"] in ("sphere", "striker"))
use_strikers = any(o["shaker_role"] == "striker" for o in objects)
contacts = MeshContacts(shot, unit)
for frame in range(scene.frame_start, scene.frame_end + 1):
    scene.frame_set(frame)
    graph = bpy.context.evaluated_depsgraph_get()
    camera = scene.camera.evaluated_get(graph).matrix_world
    shot["camera"].append(
        dict(
            position=list(camera.translation * unit),
            right=list(camera.col[0].xyz.normalized()),
        )
    )
    for source in objects:
        obj = source.evaluated_get(graph)
        name = source.name
        material = obj.get("shaker_material") or (
            obj.active_material and obj.active_material.name.lower()
        )
        if not material:
            raise ValueError(f"Set an active material or shaker_material for {name}")
        role = source["shaker_role"]
        if role == "striker":
            contacts.striker(obj, material)
            continue
        corners = [(obj.matrix_world @ Vector(p)) * unit for p in obj.bound_box]
        lo = [min(axis) for axis in zip(*corners)]
        hi = [max(axis) for axis in zip(*corners)]
        size = [b - a for a, b in zip(lo, hi)]
        if role in ("panel", "mesh"):
            if role == "panel" and any(
                min(abs(p[i] - lo[i]), abs(p[i] - hi[i])) > 1e-5
                for p in corners
                for i in range(3)
            ):
                raise ValueError(f"{name} must be axis aligned")
            panel = dict(material=material, origin=lo, size=size)
            saved = shot["panels"].setdefault(name, panel)
            if any(saved[k] != v for k, v in panel.items()):
                raise ValueError(f"{name} must be stationary")
            if role == "mesh" or use_strikers:
                contacts.target(obj, saved, role == "mesh")
        else:
            # Measure in local space so spinning the ball doesn't inflate its bounds.
            dims = list(obj.dimensions * unit)
            ball = shot["spheres"].setdefault(
                name, dict(material=material, radius=dims[0] / 2, positions=[])
            )
            if (
                any(abs(d - 2 * ball["radius"]) > 1e-5 for d in dims)
                or material != ball["material"]
            ):
                raise ValueError(f"{name} needs a fixed radius and material")
            ball["positions"].append([(a + b) / 2 for a, b in zip(lo, hi)])
            contacts.advance(name, [Vector(ball["positions"][-1])], ball, True)
shot["impacts"] = sorted(
    shot.get("impacts", []) + detect(shot), key=lambda e: e["time"]
)
if not shot["impacts"]:
    raise ValueError(
        "No supported contacts detected. Check shaker_role tags and frame range."
    )
Path(sys.argv[sys.argv.index("--") + 1]).write_text(
    json.dumps(shot, indent=2, allow_nan=False)
)
print(f'Exported {len(shot["impacts"])} contacts from {len(shot["camera"])} frames')
