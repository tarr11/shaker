"""Reduce the first six fitted footfalls to one shared envelope per voice."""

import itertools
import json
import sys
from pathlib import Path

import numpy as np

# Milliseconds relative to contact. Closely spaced samples at impact.
TIMES = np.array(
    [-46, -21, -8, -2, 1, 5, 12, 20, 31, 45, 62, 88, 115, 150, 190, 236, 310, 393]
)


def summarize(step):
    ms = np.arange(round(step["length"] * 1000))
    values = np.array(
        [np.interp(ms / 1000, *np.array(voice["env"]).T) for voice in step["layers"]]
    )
    # Ignore low-frequency energy preceding the first sharp contact.
    highs = 10 * np.log10(np.sum(10 ** (values[2:] / 10), axis=0))
    onset = np.flatnonzero(highs > highs.max() - 17)[0]
    edges = np.r_[-55, (TIMES[:-1] + TIMES[1:]) // 2, 405] + onset
    if edges[0] < 0 or edges[-2] >= len(ms):
        raise ValueError("Incomplete contact window")
    powers = 10 ** (values / 10)
    levels = np.stack(
        [
            10 * np.log10(powers[:, a:b].mean(axis=1))
            for a, b in itertools.pairwise(edges)
        ],
        axis=1,
    )
    return levels, round(step["at"][0] * 1000) + int(onset)


def reduce(scene):
    steps = scene["layers"]
    levels, onsets = zip(*(summarize(step) for step in steps))
    center = np.median(levels, axis=0)
    # Measure strike-to-strike level spread over just the initial contact.
    spread = np.std(
        10 * np.log10((10 ** (np.array(levels)[:, :, 4:10] / 10)).sum(axis=2)), axis=0
    )
    bands = []
    for voice, median, sd in zip(steps[0]["layers"], center, spread):
        bands.append(
            {
                "hz": voice["hz"],
                "q": voice.get("q"),
                "spread": round(float(sd), 1),
                "levels": median.round().astype(int).tolist(),
            }
        )
    return {"ms": TIMES.tolist(), "bands": bands, "onsets": onsets}


if __name__ == "__main__":
    profile = reduce(json.loads(Path(sys.argv[1]).read_text()))
    Path(__file__).with_name("profile.json").write_text(
        json.dumps(profile, separators=(",", ":")) + "\n"
    )
