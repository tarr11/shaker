"""Compare the reusable profile with the first and next six reference steps."""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.signal import find_peaks

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from fit import MS, analyse, compare, read


def main(folder):
    rows = []
    with tempfile.TemporaryDirectory() as temp:

        def synth(**kw):
            stem = Path(temp) / "walk"
            subprocess.run(
                ["node", HERE / "render.mjs", stem, json.dumps(kw)], check=True
            )
            return read(stem.with_suffix(".wav"))

        for section in ("fit", "transfer"):
            ref = read(folder / f"{section}-real.wav")
            peaks = find_peaks(
                gaussian_filter1d(np.mean(ref.reshape(-1, MS) ** 2, axis=1), 6),
                distance=550,
            )[0]
            loudest = sorted(
                peaks, key=lambda p: -np.mean(ref[(p - 10) * MS : (p + 10) * MS] ** 2)
            )[:6]
            starts = [int(p - 14) / 1000 for p in sorted(loudest)]
            for seed in range(42, 48):
                y = synth(starts=starts, seed=seed)[: len(ref)]
                rows.append(compare(ref, y)["active_mae_db"])
            print(
                section,
                starts,
                "mean error dB",
                round(np.mean(rows[-6:]), 2),
                rows[-6:],
            )
        for key in ["weight", "gravel"]:
            values = []
            for seed in range(42, 46):
                pair = []
                for amount in [0, 100]:
                    x = synth(**{key: amount}, seed=seed)
                    bands = analyse(x).sum(axis=1)
                    pair.append(10 * np.log10(bands[:3].sum() / bands[5:].sum()))
                values.append(pair[1] - pair[0])
            print(key, "change in bass / treble dB", np.round(values, 1))
            assert all(d > 0 if key == "weight" else d < 0 for d in values)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
