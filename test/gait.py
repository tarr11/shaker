"""Physics and export invariants for the full-stance footstep model."""
import io
import json
import math
import os
from pathlib import Path
import sys
import wave

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "clients/python"))
from soundlab import Soundlab, SoundlabError

lab = Soundlab(os.environ["STUDIO_URL"])


def design(speed=0.8, **controls):
    return {"preset": "board", "set": {
        "striker": "gait", "speed": speed, "contacts": {"gait": controls}}}


def render(speed=0.8, **controls):
    wav, info = lab.render(**design(speed, **controls))
    assert not info["clipped"] and info["peak_pa"] > 0 and not info["loop"]
    m = info["gait"]
    body = controls.get("body_kg", 74)
    period = 60 / controls.get("cadence", 110)
    assert abs(m["impulse_ns"] / (period * body * 9.81) - 1) < 0.03, m
    assert abs(m["stance_s"] - period * controls.get("stance", 1.14)) < 1e-6
    assert len(info["impact_times"]) == 2 and 0 < info["impact_times"][1] < m["stance_s"]
    assert m["body_shift_mm"] > 0 and min(m["compression_mm"]) > 0
    assert info["seconds"] > m["stance_s"]
    return wav, m


walk, normal = render()
assert walk == render(seed=42)[0]
assert normal["tread_contacts"] > 0
assert walk != render(seed=43)[0]


# Distinct bytes can still mean six identical landings with different tails.
# Compare the first 65 ms independently of gain, before the forefoot lands.
def attack(wav):
    with wave.open(io.BytesIO(wav)) as source:
        assert source.getnchannels() == 1 and source.getsampwidth() == 3
        n = round(source.getframerate() * 0.065)
        def energy_window():
            raw = source.readframes(n)
            return [int.from_bytes(raw[i:i+3], "little", signed=True) for i in range(0, len(raw), 3)]

        pcm = energy_window()
        source.setpos(round(source.getframerate() * 0.28))
        planted = energy_window()
    energy = sum(v*v for v in pcm)
    # A planted shoe should stay at least 15 dB below the landing.
    assert sum(v*v for v in planted) < 0.0316 * energy
    norm = math.sqrt(energy)
    return [v/norm for v in pcm]


hits = [attack(render(seed=s)[0]) for s in range(42, 48)]
similarity = [sum(x*y for x, y in zip(a, b))
              for i, a in enumerate(hits) for b in hits[:i]]
assert sum(similarity)/len(similarity) < 0.85, similarity

assert normal["stone_impacts"] == 0
assert normal["shear_work_j"] > 0
assert render(scuff_mm=0)[1]["shear_work_j"] == 0
assert render(friction=0)[1]["shear_work_j"] == 0
assert render(gravel=1)[1]["stone_impacts"] > 0
assert render(leg_kn_m=30)[0] != walk
assert render(sole_mpa=6, sole_mm=10)[1]["compression_mm"][0] < normal["compression_mm"][0]
assert render(support_mn_m=150, support_kg=95, support_loss=0.6, cavity_mm=0)[1]["floor_travel_mm"] < normal["floor_travel_mm"]/5
assert render(cavity_mm=0)[1]["support_hz"] < normal["support_hz"]
assert render(body_kg=100)[1]["impulse_ns"] > normal["impulse_ns"]
assert render(1.6, cadence=172, stance=0.7)[1]["peak_load_n"] > normal["peak_load_n"]
for controls in ({"body_kg": 0}, {"seed": -1}, {"cadence": 1000}, {"stance": 0}, {"gravel": 2}):
    try:
        lab.recipe(**design(**controls))
    except SoundlabError:
        continue
    raise AssertionError(controls)

for fmt in ("wav", "unreal"):
    event = {"event": "foot.walk", "takes": 3, "design": design(seed=4294967295)}
    with lab.game([event], fmt) as package:
        cue = json.loads(package.read("events.json"))["events"]["foot.walk"]
        assert cue["select"] == "cycle" and not cue["loop"]
        assert [clip["seed"] for clip in cue["clips"]] == [4294967295, 0, 1]
        assert len({package.read(clip["file"]) for clip in cue["clips"]}) == 3
print("Gait load, sole compliance, support, friction, particles and seeded game banks passed")
