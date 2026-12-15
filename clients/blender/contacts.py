"""Estimate top-face contacts in a sampled, metre-scale Blender shot."""


def detect(shot, tolerance=0.001):
    impacts = []
    fps = shot["fps"]
    for name, sphere in shot["spheres"].items():
        positions = sphere["positions"]
        radius = sphere["radius"]
        for key, panel in shot["panels"].items():
            if "triangles" in panel:
                continue
            x, y, z = panel["origin"]
            w, d, h = panel["size"]
            top = z + h
            gaps = [p[2] - radius - top for p in positions]
            for i in range(1, len(gaps)):
                previous, gap = gaps[i - 1 : i + 1]
                if previous <= tolerance or gap > tolerance:
                    continue
                # Interpolate penetration back to first contact. Snap small
                # roundoff to the keyed frame, including the first resting frame.
                u = previous / (previous - gap) if gap < -tolerance else 1.0
                px, py = (
                    positions[i - 1][k] * (1 - u) + positions[i][k] * u for k in (0, 1)
                )
                if not (x <= px <= x + w and y <= py <= y + d):
                    continue
                speed = (previous - gap) * fps
                if i >= 2:
                    # Backward quadratic derivative for a ballistic arrival.
                    change = gaps[i - 2] - 2 * previous + gap
                    speed -= change * (u - 0.5) * fps
                if speed < 0.01:
                    continue
                impacts.append(
                    dict(
                        time=(i - 1 + u) / fps,
                        position=[px, py, top],
                        panel=key,
                        speed=speed,
                        radius=radius,
                        material=sphere["material"],
                        sphere=name,
                    )
                )
    return sorted(impacts, key=lambda e: e["time"])
