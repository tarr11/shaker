"""Check both demo renders, including timing and stereo motion, without video."""

import json
import math
import struct
import sys
import wave
from pathlib import Path


def check(folder, glass):
    shot = json.loads((folder / "shot.json").read_text())
    expected = {
        "oak": [10, 24, 38],
        "glass": glass,
        "brass": [94, 108, 122, 131, 137, 141, 144],
    }
    for key, frames in expected.items():
        impacts = [e for e in shot["impacts"] if e["panel"] == key]
        assert [round(e["time"] * 30) + 1 for e in impacts] == frames
    with wave.open(str(folder / "shot.wav")) as wav:
        assert (wav.getnchannels(), wav.getframerate(), wav.getsampwidth()) == (
            2,
            48000,
            2,
        )
        assert wav.getnframes() == len(shot["camera"]) * 1600
        samples = list(struct.iter_unpack("<hh", wav.readframes(wav.getnframes())))
    levels = []
    for event in shot["impacts"]:
        t = event["time"]
        mic = shot["camera"][round(t * 30)]["position"]
        onset = round((t + math.dist(mic, event["position"]) / 343) * 48000)
        before = max(abs(x) for pair in samples[onset - 240 : onset] for x in pair)
        level = [
            max(abs(pair[i]) for pair in samples[onset : onset + 480]) for i in (0, 1)
        ]
        assert max(level) > max(50, before), (event, level, before)
        levels.append(level)
    assert levels[0][0] > levels[0][1] and levels[-1][0] < levels[-1][1]
    assert max(levels[-1]) < max(levels[-2])
    return samples


if __name__ == "__main__":
    original = check(Path(sys.argv[1]), [52, 66, 80])
    revised = check(Path(sys.argv[2]), [52, 62, 71, 80])

    # Parallel modal reductions can round to adjacent 16-bit PCM codes.
    def difference(window):
        return max(
            abs(a - b)
            for x, y in zip(original[window], revised[window])
            for a, b in zip(x, y)
        )

    assert difference(slice(0, 96000)) <= 1
    assert difference(slice(96000, 120000)) > 1000
    assert difference(slice(-48000, None)) <= 1
    print("Verified 27 arrivals, stereo movement and the additional glass bounce.")
