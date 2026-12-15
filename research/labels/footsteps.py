"""Learn footstep envelopes from weak labels. No waveform or physics inputs at render time."""

import argparse
import hashlib
import itertools
import json
import re
from collections import Counter, defaultdict
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import openpyxl
from scipy.io import wavfile
from scipy.signal import butter, find_peaks, resample_poly, sosfilt

MD5 = "5e71ece8ae674a762e938b5ba017022d"
RATE = 22050
EDGES = [
    43,
    86,
    130,
    175,
    260,
    350,
    520,
    700,
    1030,
    1450,
    2020,
    2900,
    4100,
    5800,
    8200,
    10200,
]
HOP = 220
OFFSETS = np.arange(-8, 38)
TAGS = {
    "run": r"run|running|jogging",
    "walk": r"walk|walking",
    "boots": r"boots?",
    "trainers": r"sneakers?|trainers?|tennis",
    "heels": r"heels?",
    "heavy": r"heavy|stomps?|stomping",
    "fast": r"fast|quick",
    "slow": r"slow|slowly",
    "wet": r"wet|rain",
}
ALIASES = {
    "oak": "wood",
    "wooden": "wood",
    "tiles": "tile",
    "boards": "board",
    "pebbles": "gravel",
    "snowy": "snow",
    "squeak": "squeaky",
}


def tags(text):
    return [
        key
        for key, pattern in TAGS.items()
        if re.search(r"\b(?:" + pattern + r")\b", text.lower().replace("_", " "))
    ]


def request(text, categories):
    words = re.findall("[a-z]+", text.lower())
    matches = sorted({ALIASES.get(w, w) for w in words}.intersection(categories))
    if len(matches) != 1:
        raise ValueError("Specify one category from " + ", ".join(categories))
    return matches[0], tags(text)


def envelopes(data):
    """Align local energy peaks and measure relative energy in auditory bands."""
    rate, x = wavfile.read(BytesIO(data))
    if rate != 44100 or x.ndim != 1:
        raise ValueError("Expected mono 44.1 kHz")
    x = resample_poly(x.astype(float), 1, 2)
    x = sosfilt(butter(2, 42, fs=RATE, btype="highpass", output="sos"), x)
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, 256), 512)[::HOP]
    power = abs(np.fft.rfft(frames * np.hanning(512))) ** 2
    bands = np.add.reduceat(
        power, np.ceil(np.array(EDGES) * 512 / RATE).astype(int), axis=1
    )[:, :-1]
    level = bands.sum(axis=1)
    if level.max() <= 0:
        return
    db = 10 * np.log10(np.maximum(level / level.max(), 1e-8))
    peaks = (
        find_peaks(np.r_[-90, db, -90], distance=24, height=-16, prominence=10)[0] - 1
    )
    for i, peak in enumerate(peaks):
        # Avoid both silence from file boundaries and adjacent footfalls.
        if peak < 3 or peak + 15 >= len(db):
            continue
        idx = peak + OFFSETS
        value = bands[idx.clip(0, len(db) - 1)] / level[peak]
        valid = (idx >= 0) & (idx < len(db))
        if i + 1 < len(peaks):
            valid &= idx < peaks[i + 1] - 6
        value[~valid] = 0
        yield 10 * np.log10(np.maximum(value, 1e-7))


def corpus(path):
    with path.open("rb") as f:
        if hashlib.file_digest(f, "md5").hexdigest() != MD5:
            raise ValueError(
                "Expected the complete Footstep-set.zip from Zenodo 14286414"
            )
    groups = defaultdict(list)
    with ZipFile(path) as z:
        book = openpyxl.load_workbook(
            BytesIO(z.read("Footstep-set/audio_metadata.xlsx")), read_only=True
        )
        rows = list(book.active.values)[1:]
        for index, category, source, author, name, split in rows:
            if f"Footstep-set/{split}/{category}/{index}.wav" not in z.NameToInfo:
                print("Missing audio for", index)
                continue
            key = (str(source), author.lower().strip(), category, tuple(tags(name)))
            groups[key].extend(
                envelopes(z.read(f"Footstep-set/{split}/{category}/{index}.wav"))
            )
    print(
        len(rows),
        "metadata entries,",
        sum(map(len, groups.values())),
        "candidate events",
    )
    # Each original recording contributes one robust target regardless of length.
    counts = Counter(k[0] for k in groups)
    print(sum(c > 1 for c in counts.values()), "sources with ambiguous labels excluded")
    return [
        (key, np.median(events, axis=0).flatten())
        for key, events in groups.items()
        if events and counts[key[0]] == 1
    ]


def design(category, words, categories):
    return (
        [1.0]
        + [float(c == category) for c in categories]
        + [float(t in words) for t in TAGS]
    )


def fit(x, y):
    # Regularize sparse filename cues more heavily than curated categories.
    penalty = np.full(x.shape[1], 3.0)
    penalty[0] = 0
    if len(penalty) > len(TAGS):
        penalty[-len(TAGS) :] = 12.0
    return np.linalg.solve(x.T @ x + np.diag(penalty), x.T @ y)


def train(rows, dest):
    keys, targets = zip(*rows)
    categories = sorted({k[2] for k in keys})
    authors = np.array([k[1] for k in keys])
    assert len({k[0] for k in keys}) == len(keys), "check source grouping"
    x = np.array([design(k[2], k[3], categories) for k in keys])
    y = np.stack(targets)
    folds = np.array(
        [int(hashlib.sha256(a.encode()).hexdigest(), 16) % 5 for a in authors]
    )
    # Test the first 200 ms around the landing. Report errors per creator.
    mask = np.repeat((OFFSETS >= -3) & (OFFSETS < 17), len(EDGES) - 1)
    errors = np.empty((len(y), 3))
    for fold in range(5):
        test = folds == fold
        for j, width in enumerate([1, 1 + len(categories), x.shape[1]]):
            inputs = x[:, :width]
            prediction = inputs[test] @ fit(inputs[~test], y[~test])
            errors[test, j] = np.mean(
                abs(prediction[:, mask] - y[test][:, mask]), axis=1
            )
    means = np.stack([errors[authors == a].mean(axis=0) for a in sorted(set(authors))])
    # Paired descriptive interval, conditional on the five fitted folds.
    rng = np.random.default_rng(71)
    draws = rng.integers(len(means), size=(5000, len(means)))
    improvement = means[:, :1] - means[:, 1:]
    interval = np.percentile(improvement[draws].mean(axis=1), [2.5, 97.5], axis=0).T
    report = {
        "reduction_db_95pct": dict(
            zip(["category", "category_and_title"], interval.tolist())
        ),
        "recordings": len(keys),
        "creators": len(means),
        "categories": categories,
        "filename_counts": dict(
            zip(TAGS, x[:, -len(TAGS) :].sum(axis=0).astype(int).tolist())
        ),
        "creator_mae_db": dict(
            zip(
                ["unlabeled", "category", "category_and_title"],
                means.mean(axis=0).tolist(),
            )
        ),
    }
    print(json.dumps(report, indent=2))
    weights = fit(x, y)
    # Compact low-rank variation model across sources, never store source audio.
    _, scales, basis = np.linalg.svd(y - x @ weights, full_matrices=False)
    modes = basis[:12] * scales[:12, None] / np.sqrt(len(keys) - 1)
    dest.parent.mkdir(parents=True, exist_ok=True)
    np.savez(dest, categories=categories, weights=weights, modes=modes)
    dest.with_suffix(".json").write_text(json.dumps(report, indent=2) + "\n")


def render(model, prompt, seed):
    rng = np.random.default_rng(seed)
    categories = list(model["categories"])
    category, words = request(prompt, categories)
    center = np.array(design(category, words, categories)) @ model["weights"]
    modes = model["modes"]
    interval = (
        0.35
        if "run" in words
        else 0.66
        if "slow" in words
        else 0.46
        if "fast" in words
        else 0.545
    )
    starts = np.cumsum([0.10] + list(interval * rng.uniform(0.95, 1.05, 5)))
    output = np.zeros(round(RATE * (starts[-1] + 0.48)))
    n = len(OFFSETS) * HOP
    for start in starts:
        env = (center + 0.32 * rng.normal(size=len(modes)) @ modes).reshape(
            len(OFFSETS), -1
        )
        step = np.zeros(n)
        for j, (a, b) in enumerate(itertools.pairwise(EDGES)):
            noise = sosfilt(
                butter(2, [a, b], fs=RATE, btype="band", output="sos"),
                rng.normal(size=n),
            )
            gain = np.interp(np.arange(n) / HOP, np.arange(len(env)), env[:, j])
            step += noise / noise.std() * 10 ** (gain / 20)
        step[: HOP * 3] *= np.linspace(0, 1, HOP * 3)
        step[-HOP * 8 :] *= np.linspace(1, 0, HOP * 8)
        i = round(RATE * start) + OFFSETS[0] * HOP
        output[i : i + n] += step * rng.uniform(0.86, 1.12)
    return np.int16(output * (28500 / np.max(abs(output))))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, default=Path("data/footsteps/model.npz"))
    parser.add_argument("--train", type=Path)
    parser.add_argument("--prompt")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--out", default="test-artifacts/learned.wav", type=Path)
    args = parser.parse_args()
    if args.train:
        train(corpus(args.train), args.model)
    if args.prompt:
        with np.load(args.model) as model:
            samples = render(model, args.prompt, args.seed)
        args.out.parent.mkdir(exist_ok=True, parents=True)
        wavfile.write(args.out, RATE, samples)
    if not args.train and not args.prompt:
        parser.error("provide --train or --prompt")
