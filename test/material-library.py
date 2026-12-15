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
    materials = root / "materials"
    definition = materials / "properties/surface-roughness.json"
    schema = json.loads(definition.read_text())
    polished = materials / "polished-oak.json"
    rough = materials / "rough-oak.json"
    cli("install", polished, ok=False)
    for change in [
        {"id": "../outside"},
        {"bindings": {"rub": "unknown"}},
        {"bindings": {"unregistered": "roughness_um"}},
        {"unit": "mm"},
        {"max": 101},
        {"min": 100},
        {"script": "invalid"},
    ]:
        trial.write_text(json.dumps({**schema, **change}))
        cli("check", trial, ok=False)
    cli("install", definition)
    cli("install", definition, ok=False)
    cli("install", polished)
    cli("install", rough)
    trial.write_text(json.dumps({**schema, "id": "second"}))
    cli("install", trial)
    trial.write_text(json.dumps({**schema, "id": "future", "bindings": {}}))
    cli("install", trial)
    for values in [
        {"surface-roughness": 0},
        {"surface-roughness": 101},
        {"surface-roughness": 4, "second": 7},
        {"unknown": 3},
    ]:
        trial.write_text(
            json.dumps({**preset, "id": "test-wood", "properties": values})
        )
        cli("check", trial, ok=False)
    trial.write_text(
        json.dumps({**preset, "id": "test-wood", "properties": {"future": 3}})
    )
    cli("install", trial)
    assert json.loads(cli("show", "test-wood"))["properties"] == {"future": 3}
    props = json.loads(cli("properties"))
    assert props["definitions"]["surface-roughness"] == schema
    assert props["values"]["rough-oak"] == {"surface-roughness": 60}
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

        assert client.catalog()["material_properties"] == props

        def scrape(material, override=None):
            settings = {"material": material, "striker": "scrape", "speed": 0.35}
            if override is not None:
                settings["contacts"] = {"scrape": {"roughness_um": override}}
            return client.render(preset="board", set=settings)[0]

        a1 = scrape("polished-oak")
        a2 = scrape("rough-oak")
        assert a1 != a2
        assert a1 == scrape("polished-oak", 1)
        assert a2 == scrape("rough-oak", 60)
        assert a2 != scrape("rough-oak", 1)
        # With the same override, both finishes give the same contact response.
        assert a1 == scrape("rough-oak", 1)
        print("Shared property, catalog and explicit overrides passed")

        def render(name):
            return client.render(preset="bar", set={"material": name, "striker": "rod"})

        # Neither finish binds a rod strike.
        assert render("rough-oak")[0] == render("polished-oak")[0]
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

    # Startup cannot silently discard a missing property dependency.
    (directory / "properties" / "surface-roughness.json").unlink()
    cli("list", ok=False)
