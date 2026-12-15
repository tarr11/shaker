"""Blender integration tests. Run with --factory-startup --python-exit-code 1."""

from pathlib import Path
import sys
import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mesh_contacts import MeshContacts, sweep, solid

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.mesh.primitive_cube_add(size=2)
cube = bpy.context.object
shot = dict(camera=[], fps=30, panels={"Cube": {"origin": [-1, -1, -1]}})
detector = MeshContacts(shot, 1.0)
detector.target(cube, shot["panels"]["Cube"], True)
tree = detector.trees["Cube"]
assert len(shot["panels"]["Cube"]["triangles"]) == 12
assert abs(solid(cube, 1.0)[2] - 8) < 1e-6
# Fast crossing of the entire body between frames, in both directions.
for sign in (-1, 1):
    for radius in (0, 0.25):
        u, p, n = sweep(
            tree, Vector((3 * sign, 0, 0)), Vector((-3 * sign, 0, 0)), radius
        )
        assert abs(u - (2 - radius) / 6) < 1e-5
        assert abs(p.x - sign) < 1e-5 and n.x == sign
# Glance past the corner, then graze it with a larger ball.
a, b = Vector((-2, 1.1, 0)), Vector((2, 1.1, 0))
assert sweep(tree, a, b, 0.05) is None
assert sweep(tree, a, b, 0.2)[2].y > 0.45
# Two simultaneous vertices, penetration, rest, release and a second hit.
for x in [2, 1, 0.9, 0.95, 1, 1.4, 1]:
    shot["camera"].append({})
    detector.advance(
        "Box",
        [Vector((x, y, 0)) for y in (-0.5, 0.5)],
        dict(material="oak", volume=0.01, radius=0.005),
        False,
    )
assert len(shot["impacts"]) == 2
assert all(abs(e["time"] * 30 - f) < 0.001 for e, f in zip(shot["impacts"], [1, 6]))
cube.location.x = 0.1
bpy.context.view_layer.update()
try:
    detector.target(cube, shot["panels"]["Cube"], True)
except ValueError as e:
    assert "stationary" in str(e)
else:
    raise AssertionError("Animated target accepted")
print("Mesh sweep, normals, clearance, volume and re-contact passed")
