"""Compare wooden game pieces and a door stop with three latch springs."""
import json
import math
import os
from pathlib import Path
from soundlab import Soundlab

lab = Soundlab(os.environ.get("STUDIO_URL", "http://127.0.0.1:8371"))
pieces = [
    {"label": label, "set": {"striker": "peg", "speed": speed}}
    for label, speed in (("Undo", 0.24), ("Move", 0.48), ("Capture", 0.95))
]
springs = [
    {"label": f"Door · {k} N/m", "set": {"striker": "latch", "speed": 0.8,
     "contacts": {"latch": {"spring_n_m": k, "bolt_g": 40}}}}
    for k in (30, 120, 480)
]
with lab.variations(pieces + springs, {"preset": "board"}) as package:
    peaks = []
    onsets = []
    for take in json.loads(package.read("manifest.json"))["takes"]:
        recipe = json.loads(package.read(take["id"] + ".json"))
        wav, info = lab.render(recipe=recipe)
        assert wav == package.read(take["id"] + ".wav")
        print(take["label"], info["impact_times"], info["peak_pa"], info["warnings"])
        assert info["peak_pa"] > 0 and not info["clipped"]
        if recipe["striker"] == "peg":
            peaks.append(info["peak_pa"])
            assert info["impact_times"] == [0]
        else:
            k = recipe["contacts"]["latch"]["spring_n_m"]
            delay = math.pi / 2 * math.sqrt(0.04 / k)
            assert info["impact_times"] == [0, round(48000 * delay) / 48000]
            onsets.append(wav[44:44 + 480 * 3])
    assert peaks[0] < peaks[1] < peaks[2]
    assert len(set(onsets)) == 1
    page = Path("test-artifacts/interactions.html")
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_bytes(package.read("index.html"))
