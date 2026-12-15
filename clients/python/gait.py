"""Bake a standalone A/B walk from the same dry banks supplied to games."""
from array import array
import base64
import io
import json
import math
import os
from pathlib import Path
import sys
import struct
import shutil
import subprocess
import wave
from soundlab import Soundlab

ROOT = Path(__file__).resolve().parents[2]
RATE = 48000
LAB = Soundlab(os.environ.get("STUDIO_URL", "http://127.0.0.1:8371"))
SLAB = dict(support_kg=95, support_mn_m=150, support_loss=0.60, cavity_mm=0, roughness_um=130)
FLOORS = {"oak": {}, "concrete": SLAB, "gravel": dict(SLAB, gravel=0.95, stone_mm=8)}
SHOES = {"trainer": {}, "boot": dict(sole_mpa=6, sole_mm=10, loss_ratio=0.2, tread_mm=10)}
PACES = {"walk": (0.8, 110, 1.14, 100), "run": (1.6, 172, 0.70, 55)}
# Identical small deviations from metronomic timing for both models.
TIMING = (0, 1.035, 2.02, 3.005, 3.94, 4.97)


def plans():
    for pace, (speed, cadence, stance, roll_ms) in PACES.items():
        for floor, support in FLOORS.items():
            material = "oak" if floor == "oak" else "concrete"
            base = dict(speed=speed, material=material)
            if floor != "gravel":
                settings = dict(base, striker="step", contacts={"step": {"delay_ms": roll_ms}})
                yield dict(event=f"{pace}.{floor}.before", design=dict(preset="board", set=settings))
            for shoe, sole in SHOES.items():
                gait = dict(cadence=cadence, stance=stance, roll=roll_ms/1000/(stance*60/cadence),
                            body_kg=74, seed=42, **support, **sole)
                settings = dict(base, striker="gait", contacts={"gait": gait})
                yield dict(event=f"{pace}.{floor}.{shoe}", takes=6,
                           design=dict(preset="board", set=settings))


def sequence(bank, cue, cadence):
    clips = cue["clips"]
    starts = [round(t * RATE * 60 / cadence) for t in TIMING]
    pcm = array("i")
    for n, start in enumerate(starts):
        data = bank.read(clips[n % len(clips)]["file"])
        with wave.open(io.BytesIO(data)) as src:
            assert (src.getframerate(), src.getsampwidth(), src.getnchannels()) == (RATE, 3, 1)
            raw = src.readframes(src.getnframes())
        pcm.extend([0] * (start + len(raw)//3 - len(pcm)))
        for i in range(0, len(raw), 3):
            pcm[start+i//3] += int.from_bytes(raw[i:i+3], "little", signed=True)
    # Keep the whole last decay, trimming digital silence after the last foot.
    while len(pcm) > starts[-1]+RATE//3 and abs(pcm[-1]) <= 1:
        pcm.pop()
    pcm.extend([0] * (RATE//15))
    peak = max(map(abs, pcm))
    assert peak > 0
    # One constant playback gain for the whole six-step phrase.
    samples = array("h", (round(x * 26500 / peak) for x in pcm))
    peaks = [max(map(abs, samples[a:b])) for a, b in zip(starts, starts[1:]+[len(samples)])]
    assert min(peaks) > 1000
    shape = [max(map(abs, samples[i*len(samples)//144:(i+1)*len(samples)//144])) for i in range(144)]
    if sys.byteorder != "little":
        samples.byteswap()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as out:
        out.setparams((1, 2, RATE, 0, "NONE", "PCM"))
        out.writeframes(samples.tobytes())
    return dict(wav=base64.b64encode(buf.getvalue()).decode(), starts=[s/RATE for s in starts],
                shape=[round(100*math.sqrt(p/26500)) for p in shape], seconds=len(samples)/RATE)


def speaker(data):
    """Mirror the offline player's optional high pass and soft saturation."""
    audio = bytearray(data)
    low = 0.0
    k = 1 - math.exp(-2 * math.pi * 145 / RATE)
    for i in range(44, len(data), 2):
        x = struct.unpack_from("<h", data, i)[0] / 32768
        low += k * (x - low)
        struct.pack_into("<h", audio, i, round(27500 * math.tanh(3.4 * (x - low))))
    return audio


def hosted(result, project, template, root):
    # Keep the network page small. Serve individual recordings and a single
    # continuous A/B stream so mobile playback needs just one gesture.
    folder = root / "gait-audio"
    folder.mkdir(exist_ok=True)
    def save(path, data):
        temp = path.with_suffix(".tmp")
        temp.write_bytes(data)
        temp.replace(path)
    tracks = {name: {k: v for k, v in item.items() if k != "wav"}
              for name, item in result.items()}
    for mode in ("", ".boost"):
        sounds = {}
        for name, item in result.items():
            raw = base64.b64decode(item["wav"])
            sounds[name] = speaker(raw) if mode else raw
            save(folder / (name + mode + ".wav"), sounds[name])
        for name, sound in sounds.items():
            pace, floor, shoe = name.split(".")
            if shoe == "before":
                continue
            old = "concrete" if floor == "gravel" else floor
            combined = bytearray(sounds[f"{pace}.{old}.before"])
            combined.extend(bytes(round(RATE * 0.45) * 2))
            combined.extend(sound[44:])
            struct.pack_into("<I", combined, 4, len(combined) - 8)
            struct.pack_into("<I", combined, 40, len(combined) - 44)
            save(folder / (name + ".both" + mode + ".wav"), combined)
    # Compress previews only. A seekable file preserves gapless metadata.
    initial = ("walk.oak.before", "walk.oak.trainer")
    if shutil.which("ffmpeg"):
        def encode(src, dest):
            temp = folder / (dest + ".tmp.mp3")
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(folder / src),
                            "-codec:a", "libmp3lame", "-ar", "32000", "-b:a", "64k",
                            str(temp)], check=True)
            temp.replace(folder / dest)
        for name, track in tracks.items():
            encode(name + ".wav", name + ".mp3")
            track["preview"] = "/gait-audio/" + name + ".mp3"
            if name in initial:
                track["mp3"] = base64.b64encode((folder / (name + ".mp3")).read_bytes()).decode()
        encode("walk.oak.trainer.both.boost.wav", "comparison.mp3")
        template = template.replace("<!--MP3-->", '<a id="quick" href="/gait-audio/walk.oak.trainer.mp3">New steps MP3</a> · ')
    else:
        for name in initial:
            tracks[name]["wav"] = result[name]["wav"]
    payload = json.dumps(dict(tracks=tracks, plan=project), separators=(",", ":"))
    html = template.replace("/*DATA*/ null", payload)
    save(root / "gait-web.html", html.encode())


def main():
    project = list(plans())
    result = {}
    with LAB.game(project) as bank:
        cues = json.loads(bank.read("events.json"))["events"]
        for key, cue in cues.items():
            pace = key.split(".")[0]
            item = sequence(bank, cue, PACES[pace][1])
            if not key.endswith(".before"):
                assert cue["select"] == "cycle" and len(cue["clips"]) == 6
                manifest = json.loads(bank.read(cue["folder"] + "/manifest.json"))
                steps = [c["gait"] for c in manifest["clips"]]
                assert [x["seed"] for x in steps] == list(range(42,48))
                item["stance"] = round(steps[0]["stance_s"]*1000)
                item["depth"] = round(max(steps[0]["compression_mm"]),2)
                item["floor"] = round(steps[0]["floor_travel_mm"],3)
                item["stones"] = round(sum(x["stone_impacts"] for x in steps)/6)
            result[key] = item
            print(key, round(item["seconds"],2), item.get("depth"), item.get("stones"))
    payload = json.dumps(dict(tracks=result, plan=project), separators=(",", ":"))
    template = (ROOT / "clients/game/gait.html").read_text()
    page = ROOT / "test-artifacts/gait.html"
    page.parent.mkdir(exist_ok=True)
    page.with_suffix(".tmp").write_text(template.replace("/*DATA*/ null", payload))
    page.with_suffix(".tmp").replace(page)
    hosted(result, project, template, page.parent)
    print(page.as_uri())


if __name__ == "__main__":
    main()
