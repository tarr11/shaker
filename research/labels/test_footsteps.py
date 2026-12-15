import unittest
from io import BytesIO

import footsteps as f
import numpy as np
from scipy.io import wavfile


class Tests(unittest.TestCase):
    def test_text(self):
        self.assertEqual(
            f.request("Running on oak in boots", ["wood"]), ("wood", ["run", "boots"])
        )
        with self.assertRaises(ValueError):
            f.request("wood or gravel", ["wood", "gravel"])

    def test_extract(self):
        audio = BytesIO()
        x = np.zeros(44100, dtype=np.int16)
        for i in (8000, 25000):
            x[i : i + 500] = np.random.default_rng(i).integers(-10000, 10000, 500)
        wavfile.write(audio, 44100, x)
        env = list(f.envelopes(audio.getvalue()))
        self.assertEqual(len(env), 2)
        self.assertTrue(np.isfinite(env).all())

    def test_repeatable(self):
        n = len(f.OFFSETS) * (len(f.EDGES) - 1)
        model = {
            "categories": ["wood"],
            "weights": np.zeros((2 + len(f.TAGS), n)),
            "modes": np.zeros((1, n)),
        }
        a = f.render(model, "wood", 1)
        np.testing.assert_array_equal(a, f.render(model, "wood", 1))
        self.assertFalse(np.array_equal(a, f.render(model, "wood", 2)))
        self.assertLessEqual(np.abs(a).max(), 28500)
