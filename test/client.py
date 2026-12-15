"""Run the standard library Python client against an isolated Studio process."""
from io import BytesIO
from zipfile import ZipFile
import json
import os
from pathlib import Path
import sys
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "clients/python"))
from soundlab import Soundlab, SoundlabError

client = Soundlab(os.environ["STUDIO_URL"])
assert len(client.catalog()["objects"]) == 14
assert len(client.examples()) == 32
assert client.recipe(example="14")["partner"]["name"] == "Bar"
source = {"preset": "bar", "set": {"material": "brass", "striker": "rod"}}
recipe = client.recipe(**source)
report = client.inspect(recipe=recipe)
wav, metadata = client.render(**source)
assert report["modes"][0]["hz"] == metadata["first_hz"]
assert client.resize(source, first_hz=880)["within_one_percent"]
peaks = client.measure(wav)
comparison = client.compare(source, peaks)
assert comparison["scored"] == len(peaks)
adjusted = client.fit(source, "material", first_hz=1300)
assert abs(client.inspect(recipe=adjusted["recipe"])["modes"][0]["hz"] - 1300) < 1
with TemporaryDirectory() as folder:
    path = Path(folder) / "bar.usda"
    path.write_bytes(client.export("usd", **source))
    assert client.import_scene(path)[0]["recipe"]["material"] == "brass"
with client.variations([{"label": "A"}, {"label": "B", "set": {"size_mm": 250}}], source) as batch:
    assert batch.read("A.wav") == wav
    assert json.loads(batch.read("B.json"))["size_mm"] == 250
try:
    client.render(preset="unknown")
except SoundlabError as e:
    assert e.status == 400 and not e.retryable and e.code == "invalid_request"
else:
    raise AssertionError("Expected a correction")
rows = [{"path": "/Room/Bar", "design": source},
        {"path": "/Room/Other", "design": {"preset": "missing"}}]
with client.scene(rows) as archive:
    index = json.loads(archive.read("scene.json"))
    assert index[0]["folder"] == "prop_0000"
    assert "error" in index[1]
    assert any(p.startswith("prop_0000/") and p.endswith(".wav") for p in archive.namelist())
    assert "import_bank.py" not in archive.namelist()
print("Python client import, render, inspect, measure, fit, variations and errors passed")
game = json.loads(Path("clients/game/soundlab.json").read_text())
with client.game(**game) as archive:
    assert json.loads(archive.read("soundlab.json")) == game
    events = json.loads(archive.read("events.json"))["events"]
    assert events["cart.move"]["loop"]
    assert events["chime.miss"]["select"] == "cycle"
    assert events["chime.catch"]["select"] == "nearest_speed"
    for event, binding in events.items():
        assert all(archive.read(c["file"])[:4] == b"RIFF" for c in binding["clips"])
        assert binding["gain"] >= 1
        assert len(set(archive.read(c["file"]) for c in binding["clips"])) == len(binding["clips"])
print("Gameplay audio paths, tiers, alternates and loop settings passed")

# Related events share a peak reference even in independently scaled Unreal banks.
pieces = [
    {"event": name, "mix_group": "pieces",
     "design": {"preset": "board", "set": {"striker": "peg", "speed": speed}}}
    for name, speed in (("move", 0.48), ("capture", 0.95), ("undo", 0.24))
]
for fmt in ("wav", "unreal"):
    with client.game(pieces, fmt) as archive:
        events = json.loads(archive.read("events.json"))["events"]
        def output(key):
            event = events[key]
            return event["mix_gain"] * event["peak_pa"] / (20 * event["gain"])
        assert abs(output("capture") - 0.25) < 1e-8
        assert 0 < output("undo") < output("move") < output("capture")
        assert len({round(e["mix_gain"] / e["gain"], 8) for e in events.values()}) == 1
print("Shared game mix preserves move, capture and undo dynamics")

def foot(delay, bearing=0):
    return client.render(preset="board", set={"striker": "step", "speed": 1,
        "contacts": {"step": {"delay_ms": delay, "bearing_deg": bearing}}})

a, first = foot(80)
b, second = foot(120)
c, third = foot(80, -90)
assert first["impact_times"] == [0, 0.08] and second["impact_times"] == [0, 0.12]
assert first["peak_pa"] > 0 and not first["clipped"]
assert len(b) - len(a) == 1920 * 3
assert a[44:44+10000] == b[44:44+10000] == c[44:44+10000]
assert a != c and a == foot(80)[0]
with ZipFile(BytesIO(client.export("bank", preset="board", set={"striker": "step"}))) as bank:
    assert len(json.loads(bank.read("manifest.json"))["clips"]) == 3
print("Heel, forefoot, direction, repeatability and footstep bank passed")
