"""Bake an offline game from the same event plan a coding agent can supply."""
from pathlib import Path
import base64
import json
import os
import sys

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent / "python"))
from soundlab import Soundlab

plan = json.loads((here / "soundlab.json").read_text())
lab = Soundlab(os.environ.get("STUDIO_URL", "http://127.0.0.1:8371"))
with lab.game(**plan) as package:
    events = json.loads(package.read("events.json"))["events"]
    sounds = {}
    for key, event in events.items():
        for clip in event["clips"]:
            path = clip["file"]
            sounds[path] = base64.b64encode(package.read(path)).decode("ascii")
        print(key, event["select"], "loop" if event["loop"] else "one-shot", len(event["clips"]))
data = json.dumps({"events": events, "sounds": sounds}, separators=(",", ":"))
html = (here / "index.html").read_text().replace("/*GAME*/ null", data.replace("<", "\\u003c"))
player = (here / "soundlab-player.mjs").read_text().replace("export function", "function")
html = html.replace("/*PLAYER*/", player)
if player not in html or data[:60] not in html:
    raise ValueError("Missing game data placeholder")
out = here.parents[1] / "test-artifacts" / "game.html"
out.parent.mkdir(exist_ok=True)
out.write_text(html)
print(out.as_uri())
