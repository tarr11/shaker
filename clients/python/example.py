"""Build a portable three-take listening page and check replay of take B."""
import json
import os
from pathlib import Path
from soundlab import Soundlab

lab = Soundlab(os.environ.get("STUDIO_URL", "http://127.0.0.1:8371"))
base = {"preset": "bar", "set": {"material": "brass", "striker": "rod"}}
takes = [
    {"label": "Original · 380 mm"},
    {"label": "Short · 250 mm", "set": {"size_mm": 250}},
    {"label": "Long · 500 mm", "set": {"size_mm": 500}},
]
with lab.variations(takes, base) as package:
    for take in json.loads(package.read("manifest.json"))["takes"]:
        print(take["id"], take["label"], round(take["diagnostics"]["first_hz"]), "Hz")
    chosen = json.loads(package.read("B.json"))
    wav, info = lab.render(recipe=chosen)
    assert wav == package.read("B.wav")
    page = Path("test-artifacts/takes.html")
    page.parent.mkdir(parents=True, exist_ok=True)
    page.write_bytes(package.read("index.html"))
    print(page.resolve().as_uri())
