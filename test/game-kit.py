"""Check every generated example, bank and room in both starter kits."""
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import csv
import json
import math
import sys
import wave

sys.path.insert(0, 'clients/unreal')
from import_bank import run


class Task:
    def set_editor_property(self, key, value):
        setattr(self, key, value)

    def get_editor_property(self, key):
        return getattr(self, key)


class MockEditor:
    AssetImportTask = Task

    def __init__(self):
        self.assets = set()
        self.AssetToolsHelpers = self.EditorAssetLibrary = self

    def get_asset_tools(self):
        return self

    def does_asset_exist(self, name):
        return name in self.assets

    def import_asset_tasks(self, tasks):
        for task in tasks:
            name = task.destination_path + '/' + Path(task.filename).stem
            assert name not in self.assets
            self.assets.add(name)
            task.imported_object_paths = [name + '.' + Path(task.filename).stem]

    def log(self, _):
        pass


root = Path('test-artifacts')
for kind, width in [('WAV', 3), ('Unreal', 2)]:
    with ZipFile(root / f'Soundlab-{kind}.zip') as kit:
        assert kit.testzip() is None
        assert kit.read('Listen.html') == (root / 'listening/index.html').read_bytes()
        examples = json.loads(kit.read('examples.json'))
        folders = {entry['folder'] for entry in examples}
        assert len(examples) == 32 and len(folders) == 28
        rooms = [entry['room_impulse'] for entry in examples if 'room_impulse' in entry]
        assert len(rooms) == 5
        assert sorted(int.from_bytes(kit.read(name)[22:24], 'little') for name in rooms) == [1, 1, 1, 2, 2]
        for name in rooms:
            data = kit.read(name)
            assert data[:4] == b'RIFF' and int.from_bytes(data[20:22], 'little') == 3
        count = 0
        for folder in folders:
            recipe = json.loads(kit.read(folder + '/recipe.json'))
            assert not recipe.get('room')
            manifest = json.loads(kit.read(folder + '/manifest.json'))
            assert manifest['dry'] and manifest['bits'] == 8 * width
            assert manifest['full_scale_pa'] > 0
            for clip in manifest['clips']:
                assert math.isfinite(clip['peak_pa']) and not clip['clipped']
                with wave.open(BytesIO(kit.read(folder + '/' + clip['file']))) as wav:
                    assert wav.getsampwidth() == width and wav.getframerate() == 48000
                    assert wav.getnchannels() == 1 and wav.getnframes() > 0
                    frames = wav.readframes(wav.getnframes())
                    assert len(frames) == width * wav.getnframes() and any(frames)
                count += 1
        assert count == 268
        if kind == 'Unreal':
            with TemporaryDirectory() as tmp:
                assert kit.read('import_bank.py') == Path('clients/unreal/import_bank.py').read_bytes()
                kit.extractall(tmp)
                editor = MockEditor()
                run(Path(tmp), editor)
                assert len(editor.assets) == count
                csv_rows = []
                for table in Path(tmp).glob('*/Soundlab.csv'):
                    with table.open() as f:
                        csv_rows.extend(csv.DictReader(f))
                assert len(csv_rows) == count
                assert sum(row['Loop'] == 'True' for row in csv_rows) == 13
        print(kind, count, 'dry clips checked')
