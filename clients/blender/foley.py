"""From a tagged Blender file to an editable contact list, WAV and optional film."""

import argparse
import json
from pathlib import Path
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def run(*args):
    subprocess.run(args, check=True, cwd=ROOT)


def mux(data, frames, wav, film):
    run(
        "ffmpeg",
        "-loglevel",
        "error",
        "-y",
        "-framerate",
        str(data["fps"]),
        "-start_number",
        str(data["first_frame"]),
        "-i",
        frames / "%04d.png",
        "-i",
        wav,
        "-vf",
        "hqdn3d=8:6:2:2,format=yuv420p",
        "-c:v",
        "libx264",
        "-crf",
        "16",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        film,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scene", type=Path, help="input .blend or exported .json")
    parser.add_argument(
        "output",
        type=Path,
        help="directory for shot.json, shot.wav and optional shot.mp4",
    )
    parser.add_argument(
        "--film", action="store_true", help="also render the Blender frames"
    )
    args = parser.parse_args()
    scene, out = args.scene.resolve(), args.output.resolve()
    out.mkdir(parents=True, exist_ok=True)
    if scene.suffix == ".blend":
        blender = [
            "blender",
            "-b",
            "--disable-autoexec",
            scene,
            "--python-exit-code",
            "1",
        ]
        shot = out / "shot.json"
        run(*blender, "-P", HERE / "export.py", "--", shot)
    elif scene.suffix == ".json" and not args.film:
        shot = scene
    else:
        parser.error("Expected a .blend file, or a .json file for audio only")
    wav = out / "shot.wav"
    run("cargo", "run", "--release", "--locked", "--example", "foley", "--", shot, wav)
    if args.film:
        with tempfile.TemporaryDirectory() as folder:
            frames = Path(folder)
            run(*blender, "-F", "PNG", "-o", frames / "####", "-a")
            mux(json.loads(shot.read_text()), frames, wav, out / "shot.mp4")


if __name__ == "__main__":
    main()
