"""Blender-side continuous collision estimates for rigid mesh props."""

import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

TOLERANCE = 0.0001


def solid(obj, unit):
    """Extract closed triangulated geometry in metre-scale world coordinates."""
    if obj.type != "MESH":
        raise ValueError(f"{obj.name} must be a mesh")
    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        if not bm.faces or any(not edge.is_manifold for edge in bm.edges):
            raise ValueError(f"{obj.name} needs a closed mesh")
        bm.transform(obj.matrix_world)
        bmesh.ops.scale(bm, vec=(unit, unit, unit), verts=list(bm.verts))
        bmesh.ops.triangulate(bm, faces=list(bm.faces))
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.verts.index_update()
        vertices = [v.co.copy() for v in bm.verts]
        faces = [tuple(v.index for v in f.verts) for f in bm.faces]
        return vertices, faces, bm.calc_volume()
    finally:
        bm.free()


def sweep(tree, start, end, radius):
    """Advance by the clearance, a lower bound on travel to first contact."""
    step = end - start
    length = step.length
    if length < 1e-8:
        return None
    u = 0.0
    for _ in range(64):
        center = start + step * u
        point, normal, _, distance = tree.find_nearest(center)
        gap = distance - radius
        if gap <= TOLERANCE:
            if u == 0:
                return None
            if radius > 0 and distance > 1e-7:
                normal = (center - point).normalized()
            if normal.dot(step) >= 0:
                return None
            return u, point, normal
        if gap > length * (1 - u) + TOLERANCE:
            return None
        u = min(1.0, u + gap / length)
    return None


def touching(tree, points, radius):
    # A vertex below the surface still belongs to the same impact.
    for p in points:
        point, normal, _, distance = tree.find_nearest(p)
        if distance <= radius + 2 * TOLERANCE or (p - point).dot(normal) < 0:
            return True
    return False


class MeshContacts:
    def __init__(self, shot, unit):
        self.shot = shot
        self.unit = unit
        self.trees = {}
        self.geometry = {}
        self.history = {}
        self.active = set()

    def target(self, obj, panel, mesh):
        vertices, faces, _ = solid(obj, self.unit)
        if obj.name in self.trees:
            if (vertices, faces) != self.geometry[obj.name]:
                raise ValueError(f"{obj.name} must have stationary geometry")
            return
        self.geometry[obj.name] = (vertices, faces)
        self.trees[obj.name] = BVHTree.FromPolygons(vertices, faces, all_triangles=True)
        if mesh:
            origin = Vector(panel["origin"])
            panel["triangles"] = [
                [list(vertices[i] - origin) for i in face] for face in faces
            ]

    def striker(self, obj, material):
        name = obj.name
        if obj.type != "MESH":
            raise ValueError(f"{name} must be a mesh")
        points = [(obj.matrix_world @ v.co) * self.unit for v in obj.data.vertices]
        if name not in self.history:
            _, _, volume = solid(obj, self.unit)
            self.geometry[name] = (
                [v.co.copy() for v in obj.data.vertices],
                obj.matrix_world.to_scale(),
            )
            self.shot.setdefault("strikers", {})[name] = dict(
                material=material,
                volume=volume,
                radius=float(obj.get("shaker_radius", 0.005)),
            )
        coords, scale = self.geometry[name]
        if (
            scale != obj.matrix_world.to_scale()
            or len(coords) != len(points)
            or any(v.co != ref for v, ref in zip(obj.data.vertices, coords))
        ):
            raise ValueError(f"{name} must be a rigid mesh with fixed scale")
        spec = self.shot["strikers"][name]
        if material != spec["material"]:
            raise ValueError(f"{name} needs a fixed material")
        self.advance(name, points, spec, False)

    def advance(self, name, points, spec, sphere):
        old = self.history.setdefault(name, [])
        if old and len(old[-1]) != len(points):
            raise ValueError(f"{name} changed topology")
        if old:
            for target, tree in self.trees.items():
                if sphere and "triangles" not in self.shot["panels"][target]:
                    continue
                pair = (name, target)
                radius = spec["radius"] if sphere else 0.0
                if pair in self.active:
                    if not touching(tree, points, radius):
                        self.active.remove(pair)
                    continue
                earliest = None
                for i, (a, b) in enumerate(zip(old[-1], points)):
                    hit = sweep(tree, a, b, radius)
                    if hit is None:
                        continue
                    u, point, normal = hit
                    velocity = b - a
                    if len(old) == 2:
                        velocity += (b - 2 * a + old[0][i]) * (u - 0.5)
                    speed = -velocity.dot(normal) * self.shot["fps"]
                    if speed >= 0.01 and (earliest is None or u < earliest[0]):
                        earliest = (u, point, normal, speed)
                if earliest is not None:
                    u, point, normal, speed = earliest
                    event = dict(
                        time=(len(self.shot["camera"]) - 2 + u) / self.shot["fps"],
                        position=list(point),
                        panel=target,
                        normal=list(normal),
                        speed=speed,
                        material=spec["material"],
                        radius=spec["radius"],
                    )
                    if sphere:
                        event["sphere"] = name
                    else:
                        event.update(striker=name, volume=spec["volume"])
                    self.shot.setdefault("impacts", []).append(event)
                    if touching(tree, points, radius):
                        self.active.add(pair)
        self.history[name] = [old[-1], points] if old else [points]
