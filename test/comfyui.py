"""Run with ComfyUI's Python after building target/release/studio."""

import io
import json
import os
from pathlib import Path
import subprocess
import sys
import wave
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "clients/comfyui"))
import shaker


def pcm(values, channels=1):
    data = io.BytesIO()
    with wave.open(data, "wb") as w:
        w.setparams((channels, 3, 48000, 0, "NONE", ""))
        w.writeframes(b"".join(x.to_bytes(3, "little", signed=True) for x in values))
    return data.getvalue()


audio, gain = shaker._audio(pcm([-8388608, 4194304, 8388607, -1], 2), False)
assert gain == 1 and audio["waveform"].tolist() == [
    [[-1, 8388607 / 8388608], [0.5, -1 / 8388608]]
]
audio, gain = shaker._audio(pcm([0, 0]), True)
assert gain == 1 and not audio["waveform"].any()
assert audio["sample_rate"] == 48000
assert len(shaker.NODE_CLASS_MAPPINGS) == 5


def render(
    material, action, room, normalize=True, controls="{}", props="{}", preset="board"
):
    mat = shaker.Material().run(material, props)[0]
    obj = shaker.Object().run(mat, preset, 380)[0]
    event = shaker.Interaction().run(action, 0.65, controls)[0]
    env = shaker.Environment().run(room, 18, 180)[0]
    audio, recipe, info = shaker.Render().run(obj, event, env, normalize)
    assert audio["sample_rate"] == 48000
    return audio["waveform"], json.loads(recipe), json.loads(info)


with subprocess.Popen(
    [root / "target/release/studio", "agent-worker"],
    stdin=subprocess.PIPE,
    stdout=subprocess.PIPE,
    text=True,
    env=dict(
        os.environ, SHAKER_MATERIALS=str(root / "materials"), RAYON_NUM_THREADS="3"
    ),
) as worker, patch.dict(os.environ, SHAKER_URL=worker.stdout.readline().strip()):
    stereo, recipe, info = render("brass", "rod", "Studio", preset="bar")
    assert stereo.shape[:2] == (1, 2) and abs(stereo.abs().max().item() - 0.8) < 1e-6
    assert recipe["room"]["stereo"]["spacing_cm"] == 18 and info["channels"] == 2
    raw, _, meta = render("brass", "rod", "Studio", False, preset="bar")
    assert meta["comfy_gain"] == 1 and (raw * info["comfy_gain"]).equal(stereo)
    a, r, _ = render("rough-oak", "scrape", "dry", controls='{"load_n":12}')
    b, _, _ = render("polished-oak", "scrape", "dry", controls='{"load_n":12}')
    assert a.shape == (1, 1, 96000) and not a.equal(b)
    assert r["contacts"]["scrape"]["load_n"] == 12
    _, r, _ = render(
        "oak",
        "mallet",
        "Kitchen",
        props='{"young_gpa":10,"density_kg_m3":630,"loss":0.02}',
    )
    assert r["properties"]["density_kg_m3"] == 630
    try:
        render("unknown-material", "rod", "dry")
    except RuntimeError as exc:
        assert "material" in str(exc).lower()
    else:
        raise AssertionError("Bad material accepted")
print("ComfyUI node audio, overrides, installed properties and error handling passed")
