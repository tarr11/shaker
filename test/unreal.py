"""Exercise an exported bank and the importer contract without an editor."""
import csv
import json
import subprocess
import tempfile
from pathlib import Path
from types import SimpleNamespace
from zipfile import ZipFile
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "clients/unreal"))
from import_bank import import_bank


class Task:
    def set_editor_property(self, k, v):
        setattr(self, k, v)

    def get_editor_property(self, k):
        return getattr(self, k)


class Editor:
    AssetImportTask = Task
    AssetToolsHelpers = None

    def __init__(self):
        self.assets = set()
        self.AssetToolsHelpers = SimpleNamespace(get_asset_tools=lambda: self)
        self.EditorAssetLibrary = SimpleNamespace(does_asset_exist=self.assets.__contains__)

    def import_asset_tasks(self, tasks):
        for task in tasks:
            assert task.automated and task.save and not task.replace_existing
            asset = task.destination_path + "/" + Path(task.filename).stem
            self.assets.add(asset)
            task.imported_object_paths = [asset + "." + Path(task.filename).stem]

    def log(self, message):
        print(message)


with tempfile.TemporaryDirectory() as tmp:
    d = Path(tmp)
    studio = sys.argv[1] if len(sys.argv) > 1 else "target/release/studio"
    subprocess.run([studio, "unreal", "Bar", str(d / "bank.zip")], check=True)
    with ZipFile(d / "bank.zip") as archive:
        assert len(archive.namelist()) == 16
        assert archive.read("import_bank.py") == Path("clients/unreal/import_bank.py").read_bytes()
        archive.extractall(d)
    editor = Editor()
    import_bank(d, editor)
    assert len(editor.assets) == 12
    manifest = json.loads((d / "manifest.json").read_text())
    with (d / "Soundlab.csv").open() as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 12
    for row, clip in zip(rows, manifest["clips"]):
        assert row["Name"] + ".wav" == clip["file"]
        assert abs(float(row["Gain"]) * 20 - manifest["full_scale_pa"]) < 1e-8
        assert float(row["SpeedCmS"]) == clip["speed_m_s"] * 100
        assert row["Loop"] == "False"
    try:
        import_bank(d, editor)
        raise AssertionError("Duplicate import accepted")
    except FileExistsError:
        pass

    # Two usable prims and one malformed mesh. Verify that paths survive,
    # valid banks still import, and the bad mesh is reported.
    subprocess.run([studio, "usd", "Bar", str(d / "bar.usda")], check=True)
    mesh = (d / "bar.usda").read_text()
    mesh = mesh[mesh.index("def Mesh"):]
    scene = '#usda 1.0\n(\n    metersPerUnit = 0.001\n)\n'
    scene += 'def Xform "A" {\n' + mesh + '}\n'
    scene += 'def Xform "B" {\n' + mesh + '}\n'
    scene += 'def Mesh "Broken" {}\n'
    (d / "level.usda").write_text(scene)
    subprocess.run([studio, "scene", str(d / "level.usda"), str(d / "level.zip")], check=True)
    with ZipFile(d / "level.zip") as archive:
        archive.extractall(d / "level")
    rows = json.loads((d / "level/scene.json").read_text())
    assert {r["path"] for r in rows if "folder" in r} == {"/A/Bar", "/B/Bar"}
    assert [r["path"] for r in rows if "error" in r] == ["/Broken"]
    from import_bank import run
    try:
        run(d / "level", editor)
        raise AssertionError("Missing mesh warning")
    except RuntimeError as e:
        assert "/Broken" in str(e)
    assert len(editor.assets) == 36
    assert len(list((d / "level").glob("*/Soundlab.csv"))) == 2

    subprocess.run([studio, "water-unreal", "flow", str(d / "water.zip")], check=True)
    with ZipFile(d / "water.zip") as archive:
        archive.extractall(d / "water")
    import_bank(d / "water", editor)
    assert len(editor.assets) == 40
    with (d / "water/Soundlab.csv").open() as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 4 and all(row["Loop"] == "True" for row in rows)

if len(sys.argv) > 2:
    # Real HTTP service and bank bytes. The fake editor supplies the level
    # selection, OBJ export, component bounds and Sound Wave import calls.
    import bake_selection
    bake_selection.STUDIO = sys.argv[2]

    def vec(x, y, z):
        return SimpleNamespace(x=x, y=y, z=z)

    mesh = SimpleNamespace(
        get_name=lambda: "SM_Bar",
        get_path_name=lambda: "/Game/Bar",
        get_bounding_box=lambda: SimpleNamespace(min=vec(0, 0, 0), max=vec(38, 3.8, 4.7)),
    )

    def part(name, scale):
        return SimpleNamespace(
            get_path_name=lambda: name,
            get_editor_property=lambda field: mesh,
            get_world_scale=lambda: scale,
            get_materials=lambda: [SimpleNamespace(get_name=lambda: "M_Oak")],
        )

    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        subprocess.run([studio, "recipe", "Bar", str(d / "recipe.json")], check=True)
        source = json.loads((d / "recipe.json").read_text())["obj"]

        def export(task):
            assert task.automated and not task.prompt and task.object is mesh
            Path(task.filename).write_text(source)
            return True

        editor = Editor()
        editor.get_editor_subsystem = lambda cls: editor
        editor.get_selected_level_actors = lambda: [editor]
        editor.get_components_by_class = lambda cls: [
            part("A", vec(1, 1, 1)), part("B", vec(1, 1, 1)),
            part("C", vec(1.5, 1.5, 1.5)), part("D", vec(1, 2, 3)),
        ]
        editor.EditorActorSubsystem = editor.StaticMeshComponent = object
        editor.InstancedStaticMeshComponent = type("Instance", (), {})
        editor.log_warning = print
        editor.AssetExportTask = Task
        editor.StaticMeshExporterOBJ = object
        editor.Exporter = SimpleNamespace(run_asset_export_task=export)
        folder = bake_selection.run(editor, d, import_bank)
        a, b, c, bad = json.loads((folder / "selection.json").read_text())
        assert a["bank"] == b["bank"] != c["bank"]
        assert a["material"] == "oak"
        assert a["size_mm"] == 380 and c["size_mm"] == 570
        assert "nonuniform" in bad["error"]
        assert len(editor.assets) == 24
        assert len(list(folder.glob("*/Soundlab.csv"))) == 2
        assert not list(folder.glob("*/import_bank.py"))
        print("Selected actors through local Studio passed")

if len(sys.argv) > 2:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "clients/python"))
    from soundlab import Soundlab
    from import_bank import run
    game = json.loads(Path("clients/game/soundlab.json").read_text())
    game["format"] = "unreal"
    with tempfile.TemporaryDirectory() as folder, Soundlab(sys.argv[2]).game(**game) as package:
        package.extractall(folder)
        root = Path(folder)
        editor = Editor()
        run(root, editor)
        with (root / "SoundlabEvents.csv").open() as f:
            records = list(csv.DictReader(f))
        assert len(editor.assets) == len(records) == 9
        bindings = json.loads((root / "events.json").read_text())["events"]
        assert all(float(r["MixGain"]) == bindings[r["Event"]]["mix_gain"] for r in records)
        assert len({r["Name"] for r in records}) == 9
        assert [float(r["SpeedCmS"]) for r in records if r["Event"] == "chime.catch"] == [140, 170, 200]
        assert [r["Event"] for r in records if r["Loop"] == "True"] == ["cart.move"]
        assert all(r["Sound"].split(".")[0] in editor.assets for r in records)
        try:
            run(root, editor)
        except FileExistsError:
            pass
        else:
            raise AssertionError("Existing audio should not be replaced")
        print("Unreal game event manifest, selection, gains and native sound paths passed")
