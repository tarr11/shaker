"""Fit editable noise and resonance envelopes to boots on gravel."""

import hashlib
import itertools
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.ndimage import gaussian_filter1d
from scipy.signal import butter, find_peaks, sosfiltfilt

ENGINE = Path(__file__).resolve().parents[1] / "primitives"
RATE = 48000
MS = 48
BANDS = [29, 48, 96, 210, 440, 850, 1650, 3400, 6900, 14000, 19800]
SMOOTH = [14, 8, 6, 3, 2, 2, 1.6, 1.3, 1.3, 1.6]
# Oscillating support, body, crunch, then the finest granular clicks.
VOICES = [
    (39, 2),
    (67, None),
    (146, 2.7),
    (318, 2.8),
    (626, 2.4),
    (1160, 2.3),
    (2380, 2.3),
    (4970, 2.6),
    (9950, 2.3),
    (16100, 3.5),
]


def read(file):
    rate, y = wavfile.read(file)
    assert rate == RATE and y.ndim == 1 and y.dtype == np.int16
    return y.astype(float) / 32768


def analyse(x):
    x = x[: len(x) // MS * MS]
    levels = []
    for a, b, sigma in zip(BANDS, BANDS[1:], SMOOTH):
        z = sosfiltfilt(butter(3, [a, b], fs=RATE, btype="band", output="sos"), x)
        energy = (z.reshape(-1, MS) ** 2).mean(axis=1)
        levels.append(gaussian_filter1d(energy, sigma))
    return np.stack(levels)


def level(x):
    return 10 * np.log10(np.maximum(x, 1e-12))


def simplify(t, v, tolerance):
    # Keep the endpoints and the most audible departures from linear segments.
    keep = {0, len(t) - 1}
    todo = [(0, len(t) - 1)]
    while todo:
        a, b = todo.pop()
        if b <= a + 1:
            continue
        delta = abs(v[a : b + 1] - np.interp(t[a : b + 1], t[[a, b]], v[[a, b]]))
        k = a + delta.argmax()
        if delta[k - a] > tolerance:
            keep.add(k)
            todo.extend([(a, k), (k, b)])
    return [[int(t[k]) / 1000, round(float(v[k]), 1)] for k in sorted(keep)]


def scene(curves, boundaries, seed=89):
    layers = []
    for step, (a, b) in enumerate(itertools.pairwise(boundaries)):
        sources = []
        for j, (freq, q) in enumerate(VOICES):
            hop = max(2, round(SMOOTH[j] * 1.35))
            t = np.unique(np.r_[np.arange(0, b - a, hop), b - a])
            v = curves[j, np.minimum(a + t, b - 1)].copy()
            v[[0, -1]] = -89
            env = simplify(t, v, 2.6)
            voice = {"source": "noise" if q else "sine", "hz": freq, "env": env}
            if q:
                voice["q"] = q
            sources.append(voice)
        layers.append(
            {
                "name": f"Footfall {step + 1}",
                "at": [int(a) / 1000],
                "length": int(b - a) / 1000,
                "layers": sources,
            }
        )
    return {
        "name": "Boots on heavy gravel",
        "seconds": int(boundaries[-1]) / 1000,
        "seed": seed,
        "drive": 0.33,
        "layers": layers,
    }


def synth(folder, name, s):
    path = folder / (name + ".json")
    path.write_text(json.dumps(s, separators=(",", ":")) + "\n")
    wav = folder / (name + ".wav")
    subprocess.run(["node", ENGINE / "render.mjs", path, wav], check=True)
    return read(wav)


def error(target, actual):
    # Match broadband energy once per excerpt. Limit the influence of near silence.
    t = level(target / target.sum(axis=0).max())
    y = level((actual / actual.sum()) * (target.sum() / target.sum(axis=0).max()))
    return np.abs(np.maximum(t, -50) - np.maximum(y, -50)).mean(), t - y


def fit(folder, x, peaks):
    n = len(x) // MS
    boundaries = np.r_[0, (peaks[1:] + peaks[:-1]) // 2, n]
    target = analyse(x)
    curves = level(target) + 9
    curves[1] -= 6
    best = np.inf
    for k in range(7):
        s = scene(curves, boundaries)
        y = synth(folder, "trial", s)
        score, diff = error(target, analyse(y))
        print(k, score, flush=True)
        if score < best:
            best, chosen = score, s
        curves = np.clip(curves + 0.75 * np.clip(diff, -9, 9), -91, 0)
    return chosen


def compact(match):
    """Shorten the automation curves and keep individual ticks above the floor."""
    s = json.loads(json.dumps(match))
    for step in s["layers"]:
        n = round(step["length"] * 1000)
        for j, voice in enumerate(step["layers"]):
            t, v = np.array(voice["env"]).T
            ms = np.arange(n + 1)
            v = np.interp(ms, t * 1000, v)
            # Merge quiet flutter, retain large excursions of the crunch.
            floor = -50 if j < 2 else -56
            v = np.maximum(floor, v)
            v = gaussian_filter1d(v, 2.5 if j > 2 else 4)
            v[[0, -1]] = -87
            voice["env"] = simplify(ms, v, 6.5)
    return s


def retime(s, original, new, length):
    # Move whole gestures. Retime just the quieter edges to fill the gaps.
    shifted = json.loads(json.dumps(s))
    shifted["seconds"] = length / 1000
    edges = np.r_[0, (new[:-1] + new[1:]) // 2, length]
    for i, (layer, p, q) in enumerate(zip(shifted["layers"], original, new)):
        old = p / 1000 - layer["at"][0]
        start = edges[i] / 1000
        duration = (edges[i + 1] - edges[i]) / 1000
        center = q / 1000 - start
        for v in layer["layers"]:
            for point in v["env"]:
                point[0] = round(
                    float(
                        np.interp(
                            point[0],
                            [0, old - 0.1, old + 0.21, layer["length"]],
                            [0, center - 0.1, center + 0.21, duration],
                        )
                    ),
                    6,
                )
        layer["at"] = [start]
        layer["length"] = duration
    return shifted


def baseline(peaks, length):
    s = json.loads((ENGINE / "scenes/01.json").read_text())
    s["seconds"] = length / 1000
    layer = s["layers"][0]
    layer["at"] = [
        [float(round((int(t) - 93) / 1000, 3)), *old[1:]]
        if isinstance(old, list)
        else (int(t) - 93) / 1000
        for t, old in zip(peaks, layer["at"])
    ]
    layer["vary"][2] = 0
    return s


def compare(ref, x):
    target = analyse(ref)
    y = analyse(x)
    peak = target.sum(axis=0).max()
    y *= target.sum() / y.sum()
    active = target.sum(axis=0) > peak * 1e-3
    t = level(target / peak)
    z = level(y / peak)
    diff = np.abs(np.maximum(t, -50) - np.maximum(z, -50))
    return {
        "active_mae_db": round(float(diff[:, active].mean()), 3),
        "all_mae_db": round(float(diff.mean()), 3),
    }


def run(folder, x, peaks, cuts, match):
    short = compact(match)
    report = {}
    for i, label in enumerate(["fit", "transfer"]):
        a, b = cuts[i : i + 2]
        ref = x[a * MS : b * MS]
        times = peaks[i * 6 : i * 6 + 6] - a
        wavfile.write(folder / (label + "-real.wav"), RATE, np.int16(ref * 32768))
        report[label] = {}
        for name, s in [
            ("original", baseline(times, b - a)),
            ("match", match),
            ("compact", short),
        ]:
            if i and name != "original":
                s = retime(s, peaks[:6], times, b - a)
            y = synth(folder, label + "-" + name, s)
            report[label][name] = compare(ref, y)
    print(report)
    (folder / "scores.json").write_text(json.dumps(report, indent=2) + "\n")


def main(folder):
    assert (
        hashlib.sha256((ENGINE / "engine.mjs").read_bytes()).hexdigest()
        == (ENGINE / "engine.sha256").read_text().split()[0]
    )
    x = read(folder / "full.wav")
    ms = x[: len(x) // MS * MS].reshape(-1, MS)
    env = gaussian_filter1d((ms**2).mean(axis=1), 6)
    peaks = find_peaks(env, distance=550, height=0.014 * env.max())[0][:13]
    print(peaks)
    cuts = [0, int((peaks[5] + peaks[6]) // 2), int((peaks[11] + peaks[12]) // 2)]
    ref = x[: cuts[1] * MS]

    match = fit(folder, ref, peaks[:6])
    run(folder, x, peaks, cuts, match)
    synth(folder, "variation", dict(match, seed=673))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
