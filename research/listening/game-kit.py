"""Turn the baked listening desk into a dry engine starter kit.

Run after research/listening/bake.mjs, with the same local Studio running.
Only built-in Studio recipes are included. No lab data is used.
"""
import argparse
from io import BytesIO
import json
import os
from pathlib import Path
import tempfile
from urllib.request import Request, urlopen
from zipfile import ZipFile, ZIP_DEFLATED
import wave


def request(path, payload):
    root = os.environ.get("STUDIO_URL", "http://127.0.0.1:8371")
    with urlopen(Request(root + "/" + path, payload, {"Content-Type": "application/json"}),
                 timeout=300) as result:
        return result.read()


def pack(source, out, unreal):
    listing = json.loads((source / "manifest.json").read_text())
    groups, scene, index = {}, [], []
    total = 0
    with ZipFile(out, "w", compression=ZIP_DEFLATED, compresslevel=4) as kit:
        kit.write(source / "index.html", "Listen.html")
        for item in listing:
            label = item["title"]
            encoded = (source / (item["id"] + ".json")).read_bytes()
            r = json.loads(encoded)
            water = "kind" in r
            dry = {k: v for k, v in r.items() if k != "room"}
            key = json.dumps(dry, sort_keys=True)
            if key not in groups:
                folder = "prop_%04d" % len(groups)
                groups[key] = folder
                path = ("water-" if water else "") + ("unreal" if unreal else "pack")
                print(folder, label, flush=True)
                with ZipFile(BytesIO(request(path, json.dumps(dry).encode()))) as bank:
                    m = json.loads(bank.read("manifest.json"))
                    if not m["dry"] or m["bits"] != (16 if unreal else 24):
                        raise ValueError("Wrong audio contract")
                    kit.writestr(folder + "/manifest.json", bank.read("manifest.json"))
                    kit.writestr(folder + "/recipe.json", bank.read("recipe.json"))
                    for clip in m["clips"]:
                        data = bank.read(clip["file"])
                        with wave.open(BytesIO(data)) as wav:
                            if (wav.getnframes() == 0 or wav.getframerate() != 48000
                                    or wav.getsampwidth() * 8 != m["bits"]
                                    or wav.getnchannels() != 1):
                                raise ValueError("Bad WAV in " + label)
                        kit.writestr(folder + "/" + clip["file"], data)
                        total += 1
                scene.append({"folder": folder, "path": dry.get("name", dry.get("kind"))})
            record = {"example": label, "folder": groups[key]}
            if r.get("room"):
                ir = "rooms/" + item["id"] + ".wav"
                kit.writestr(ir, request("ir", encoded))
                record["room_impulse"] = ir
            index.append(record)
        if unreal:
            for file in ["import_bank.py", "README.txt"]:
                kit.write(Path("clients/unreal") / file, file)
            kit.writestr("scene.json", json.dumps(scene, indent=2))
        kit.writestr("examples.json", json.dumps(index, ensure_ascii=False, indent=2))
        kit.writestr("Start here.txt", f"""Soundlab · {len(groups)} banks · {total} dry clips

Extract the archive before opening Listen.html. Each example has a WAV
and a JSON download. Edit opens the local Soundlab Studio on port 8371.

Use examples.json to find the dry bank for each listening example.
Rooms share one dry tile. Their mono and stereo float impulse responses
include the direct path. Do not apply that path twice.

Each bank has a recipe and a manifest. Use the manifest for contact,
speed in metres per second, looping and pressure reference. Maintain
the same gain across takes. Levels are model estimates. The experimental
water model is especially uncertain. A paired collision offers one mix
and two stems. Choose the mix or the two stems together.

{"See README.txt for the Unreal Editor importer. Test in a scratch project first." if unreal else "Audio is 48 kHz mono 24-bit PCM. The room impulses are 32-bit float."}
""")
    print(out.name, len(groups), "banks", total, "dry clips")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--unreal", action="store_true")
    args = parser.parse_args()
    root = Path("test-artifacts")
    dest = root / ("Soundlab-Unreal.zip" if args.unreal else "Soundlab-WAV.zip")
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        path = Path(tmp) / dest.name
        pack(root / "listening", path, args.unreal)
        path.replace(dest)
