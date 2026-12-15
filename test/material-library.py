"""Run after building the release Studio binary. No writes to the user library."""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "clients/python"))
from soundlab import Soundlab, SoundlabError

studio = root / "target/release/studio"
sample = root / "materials/japanese-hinoki.json"
with tempfile.TemporaryDirectory() as folder:
    directory = Path(folder) / "installed"
    env = dict(os.environ, SHAKER_MATERIALS=str(directory), RAYON_NUM_THREADS="3")

    def cli(*args, ok=True):
        result = subprocess.run(
            [studio, "materials", *args],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        assert (result.returncode == 0) == ok, (args, result.stderr)
        return result.stdout

    preset = json.loads(sample.read_text())
    assert json.loads(cli("check", sample)) == preset
    assert not directory.exists()
    trial = Path(folder) / "test.json"
    for override in [
        {"id": "../escape"},
        {"id": "oak"},
        {"id": "knuckle"},
        {"type": "unknown"},
        {"code": "anything"},
        {"loss": 0},
        {"poisson": 0.5},
        {"restitution": 1.2},
        {"density_kg_m3": -50},
        {"contact_young_gpa": 0},
        {"young_gpa": 1e9},
    ]:
        trial.write_text(json.dumps({**preset, **override}))
        cli("install", trial, ok=False)
    trial.write_text(" " * 16385)
    cli("install", trial, ok=False)
    assert not directory.exists()
    cli("install", sample)
    cli("install", sample, ok=False)
    assert json.loads(cli("show", preset["id"])) == preset
    trial.write_text(
        json.dumps(
            dict(
                type="soundlab-material-1",
                label="Cabinet oak",
                material="oak",
                properties=dict(density_kg_m3=623, young_gpa=11, loss=0.035),
            )
        )
    )
    cli("install", trial)
    cabinet = json.loads(cli("show", "cabinet-oak"))
    assert cabinet["density_kg_m3"] == 623 and cabinet["contact_young_gpa"] == 1.2
    assert "cabinet-oak" in cli("list").splitlines()
    server = subprocess.Popen(
        [studio, "agent-worker"],
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        client = Soundlab(server.stdout.readline().strip())
        assert preset["id"] in client.catalog()["materials"]
        assert (
            client.recipe(description="japanese-hinoki bar")["material"] == preset["id"]
        )

        def render(name):
            return client.render(preset="bar", set={"material": name, "striker": "rod"})

        oak, a = render("oak")
        wood, b = render(preset["id"])
        assert wood != oak and b["peak_pa"] > 0 and b["first_hz"] != a["first_hz"]
        try:
            render("missing-wood")
        except SoundlabError as exc:
            assert "material" in str(exc).lower()
        else:
            raise AssertionError("Missing material silently accepted")
        print("Oak and custom bar first modes", a["first_hz"], b["first_hz"])
    finally:
        server.stdin.close()
        server.wait(timeout=10)
