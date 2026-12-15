"""Run from the extracted bank using Unreal Editor's Execute Python Script.

Only the editor uses Python. The imported assets are ordinary Sound Waves.
The companion CSV is for a Blueprint data table. Review README.txt first.
"""
import csv
import json
import re
import wave
from pathlib import Path


def plan(directory):
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    if (manifest["version"], manifest["sample_rate"], manifest["bits"], manifest["dry"]) != (1, 48000, 16, True):
        raise ValueError("Expected a Soundlab Unreal bank")
    recipe = json.loads((directory / "recipe.json").read_text(encoding="utf-8"))
    if "kind" in recipe:
        title = "Water_{}_{}".format(recipe["kind"], recipe["seed"])
    else:
        title = recipe["name"] + "_" + recipe["material"]
    label = re.sub("[^A-Za-z0-9_]", "_", title)[:64]
    destination = "/Game/Soundlab/SL_" + label
    rows = []
    seen = set()
    for clip in manifest["clips"]:
        filename = clip["file"]
        if not re.fullmatch(r"[a-z0-9_]+[.]wav", filename) or filename in seen:
            raise ValueError("Invalid clip name " + filename)
        seen.add(filename)
        source = directory / filename
        with wave.open(str(source), "rb") as audio:
            if (audio.getnchannels(), audio.getsampwidth(), audio.getframerate()) != (1, 2, 48000):
                raise ValueError("Invalid format in " + filename)
            if not audio.getnframes() or len(audio.readframes(audio.getnframes())) != 2 * audio.getnframes():
                raise ValueError("Empty or incomplete clip " + filename)
        rows.append((source, clip))
    if not rows:
        raise ValueError("Bank contains no Sound Waves")
    return destination, rows, manifest["full_scale_pa"] / 20.0


def import_bank(directory, unreal, group=""):
    destination, rows, gain = plan(directory)
    if group:
        destination += "_" + group
    tasks = []
    for source, _ in rows:
        path = destination + "/" + source.stem
        if unreal.EditorAssetLibrary.does_asset_exist(path):
            raise FileExistsError("Already imported. Choose a new bank name before baking: " + path)
        task = unreal.AssetImportTask()
        for key, value in {
            "filename": str(source), "destination_path": destination, "automated": True,
            "replace_existing": False, "save": True, "async_": False
        }.items():
            task.set_editor_property(key, value)
        tasks.append(task)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)
    records = []
    for task, (source, clip) in zip(tasks, rows):
        paths = task.get_editor_property("imported_object_paths")
        if len(paths) != 1:
            raise RuntimeError("Check Unreal's Output Log for " + source.name)
        stem = source.stem
        part = stem[-1] if stem.endswith(("_a", "_b")) else "mix"
        records.append([stem, str(paths[0]), clip["contact"], clip["speed_m_s"] * 100,
                        part, gain, bool(clip["loop"])])
    with (directory / "Soundlab.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["Name", "Sound", "Contact", "SpeedCmS", "Part", "Gain", "Loop"])
        writer.writerows(records)
    unreal.log("Soundlab imported %d Sound Waves into %s" % (len(records), destination))
    return records


def import_game(directory, unreal):
    bindings = json.loads((directory / "events.json").read_text(encoding="utf-8"))
    jobs = []
    seen = set()
    if bindings["version"] != 1 or not bindings["events"]:
        raise ValueError("Expected a Soundlab game event map")
    for event, cue in bindings["events"].items():
        folder = cue["folder"]
        if not re.fullmatch(r"sfx_[a-z0-9_]+", folder) or folder in seen:
            raise ValueError("Invalid or repeated game event folder")
        seen.add(folder)
        destination, rows, _ = plan(directory / folder)
        if [folder + "/" + file.name for file, _ in rows] != [clip["file"] for clip in cue["clips"]]:
            raise ValueError("Mismatched event files for " + event)
        for file, _ in rows:
            target = destination + "_" + folder + "/" + file.stem
            if unreal.EditorAssetLibrary.does_asset_exist(target):
                raise FileExistsError("Already imported " + target)
        jobs.append((event, folder, cue["select"]))
    output = []
    for event, folder, selection in jobs:
        records = import_bank(directory / folder, unreal, folder)
        for name, sound, _, speed, _, gain, loop in records:
            output.append([folder + "_" + name, event, sound, selection, speed, gain, loop,
                           bindings["events"][event].get("mix_gain", gain)])
    with (directory / "SoundlabEvents.csv").open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["Name", "Event", "Sound", "Selection", "SpeedCmS", "Gain", "Loop", "MixGain"])
        writer.writerows(output)
    unreal.log("Soundlab wrote %d game event rows" % len(output))



def run(directory, unreal):
    if (directory / "events.json").is_file():
        return import_game(directory, unreal)
    scene = directory / "scene.json"
    if not scene.is_file():
        return import_bank(directory, unreal)
    entries = json.loads(scene.read_text(encoding="utf-8"))
    failed = []
    for item in entries:
        folder = item.get("folder")
        if not folder:
            failed.append(item["path"] + ": " + item["error"])
            continue
        if not re.fullmatch(r"prop_[0-9]+", folder):
            raise ValueError("Unknown scene bank folder")
        try:
            import_bank(directory / folder, unreal, folder)
        except Exception as error:
            failed.append(item["path"] + ": " + str(error))
    if failed:
        raise RuntimeError("Some props were skipped.\n" + "\n".join(failed))


if __name__ == "__main__":
    import unreal
    run(Path(__file__).resolve().parent, unreal)
