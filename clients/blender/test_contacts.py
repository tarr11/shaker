import unittest
from contacts import detect


def shot(points):
    return dict(
        fps=25,
        panels={"surface": dict(origin=[0, 0, -0.1], size=[1, 1, 0.1])},
        spheres={
            "ball": dict(
                radius=0.05,
                material="plastic",
                positions=[[x, 0.5, 0.05 + z] for x, z in points],
            )
        },
    )


class Contacts(unittest.TestCase):
    def test_rest_and_lift(self):
        hits = detect(shot([(0.5, z) for z in [0.1, 0, 0, 0, 0.1, 0.1, 0]]))
        self.assertEqual([h["time"] for h in hits], [0.04, 0.24])

    def test_crossing(self):
        (hit,) = detect(shot([(0.2, 0.03), (0.6, -0.01)]))
        self.assertAlmostEqual(hit["time"], 0.03)
        self.assertAlmostEqual(hit["position"][0], 0.5)
        self.assertAlmostEqual(hit["speed"], 1)

    def test_ballistic_arrival(self):
        (hit,) = detect(shot([(0.1, 0.064), (0.2, 0.04), (0.3, 0)]))
        self.assertAlmostEqual(hit["speed"], 1.2)
        self.assertEqual(hit["position"], [0.3, 0.5, 0])

    def test_miss(self):
        self.assertFalse(detect(shot([(1.1, 0.1), (1.1, 0), (0.9, 0), (0.9, 0.2)])))


if __name__ == "__main__":
    unittest.main()
