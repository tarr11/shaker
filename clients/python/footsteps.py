"""Build a listening comparison using one shoe and three free vibrating panels."""
import json
import os
from pathlib import Path
from soundlab import Soundlab

lab = Soundlab(os.environ.get("STUDIO_URL", "http://127.0.0.1:8371"))
takes = [
    {"label": f"{material.title()} · {label}",
     "set": {"material": material, "speed": speed,
             "contacts": {"step": {"delay_ms": delay}}}}
    for material in ("oak", "concrete", "steel")
    for label, speed, delay in (("walk", 0.8, 100), ("run", 1.6, 55))
]
with lab.variations(takes, {"preset": "board", "set": {"striker": "step"}}) as package:
    for take in json.loads(package.read("manifest.json"))["takes"]:
        wav, info = lab.render(recipe=json.loads(package.read(take["id"] + ".json")))
        assert wav == package.read(take["id"] + ".wav")
        print(take["label"], info["impact_times"], info["peak_pa"], info["warnings"])
        assert info["peak_pa"] > 0 and not info["clipped"]
        assert info["impact_times"] == [0, 0.1 if "walk" in take["label"] else 0.055]
    page = Path("test-artifacts/footsteps.html")
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_bytes(package.read("index.html"))
