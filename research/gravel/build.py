"""Prepare A/B previews. Only a constant gain changes between each WAV and its preview."""

import base64
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from fit import RATE, read
from scipy.io import wavfile


def lufs(file):
    process = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-i",
            file,
            "-af",
            "ebur128=peak=true",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        check=True,
        text=True,
    )
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", process.stderr)[-1])


def encode(src, dest):
    subprocess.run(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-y",
            "-i",
            src,
            "-codec:a",
            "libmp3lame",
            "-b:a",
            "128k",
            dest,
        ],
        check=True,
    )


def preview(src):
    # Mono 32 kHz companded PCM. The browser expands each byte with a
    # direct conversion, independent of streaming and media codecs.
    data = subprocess.check_output(
        [
            "ffmpeg",
            "-loglevel",
            "error",
            "-i",
            src,
            "-ar",
            "32000",
            "-f",
            "mulaw",
            "pipe:1",
        ]
    )
    return base64.b64encode(data).decode("ascii")


def build(folder, out):
    out.mkdir(parents=True, exist_ok=True)
    info = {}
    previews = {}
    for phase in ["fit", "transfer"]:
        pair = []
        info[phase] = {}
        for key in ["real", "match", "compact", "original"]:
            name = phase + "-" + key
            src = folder / (name + ".wav")
            y = read(src) * 10 ** ((-30 - lufs(src)) / 20)
            assert max(abs(y)) < 0.99
            pcm = np.int16(np.round(y * 32767))
            dest = out / (name + ".wav")
            wavfile.write(dest, RATE, pcm)
            previews[name] = preview(dest)
            assert abs(lufs(dest) + 30) < 0.2
            info[phase][key] = np.round(
                [float(max(abs(block))) for block in np.array_split(y, 150)], 4
            ).tolist()
            if key in ["real", "match"]:
                pair.append(pcm)
            if key != "real":
                shutil.copyfile(folder / (name + ".json"), out / (name + ".json"))
                shutil.copyfile(src, out / (name + "-raw.wav"))
        joined = np.concatenate([pair[0], np.zeros(RATE // 2, dtype=np.int16), pair[1]])
        wavfile.write(folder / (phase + "-ab.wav"), RATE, joined)
        encode(folder / (phase + "-ab.wav"), out / (phase + "-ab.mp3"))
    scores = (folder / "scores.json").read_text()
    template = Path(__file__).with_name("index.html").read_text()
    (out / "index.html").write_text(
        template.replace("/*SHAPES*/ null", json.dumps(info, separators=(",", ":")))
        .replace("/*SCORES*/ null", scores)
        .replace("/*AUDIO*/ null", json.dumps(previews))
    )
    shutil.copyfile(folder / "scores.json", out / "scores.json")
    # Two steps per side, fully self-contained and small enough for slow links.
    quick = Path(__file__).with_name("quick.html").read_text()
    for key in ("real", "match"):
        clip = base64.b64decode(previews["fit-" + key])[: 32000 * 3 // 2]
        quick = quick.replace("/*" + key + "*/", base64.b64encode(clip).decode("ascii"))
    (out / "quick.html").write_text(quick)


if __name__ == "__main__":
    build(Path(sys.argv[1]), Path(sys.argv[2]))
