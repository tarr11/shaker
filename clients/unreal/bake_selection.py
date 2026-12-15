"""Select level actors and run this file from Unreal Editor with Studio running.

All geometry goes to the local Studio process. The editor keeps source OBJ,
recipe, dry Sound Waves and a DataTable CSV per bake in Saved/Soundlab.
"""
import hashlib
import io
import json
import math
from pathlib import Path
import re
import runpy
import tempfile
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from zipfile import ZipFile

STUDIO = 'http://127.0.0.1:8371'
# Optional overrides keyed by the static mesh asset name. For example
# {"SM_Vase": {"material": "ceramic", "wall_mm": 4, "shell": True}}
OVERRIDES = {}


def post(path, value):
    request = Request(STUDIO + path, json.dumps(value).encode(),
                      {'Content-Type': 'application/json'})
    try:
        with urlopen(request, timeout=300) as response:
            return response.read()
    except HTTPError as error:
        raise RuntimeError(error.read().decode(errors='replace')) from error


def export_mesh(editor, mesh, filename):
    task = editor.AssetExportTask()
    for name, value in {
        'object': mesh, 'filename': str(filename),
        'exporter': editor.StaticMeshExporterOBJ(),
        'automated': True, 'prompt': False, 'replace_identical': False,
    }.items():
        task.set_editor_property(name, value)
    if not editor.Exporter.run_asset_export_task(task) or not filename.is_file():
        raise RuntimeError('Static mesh OBJ export failed')
    if filename.stat().st_size > 16 * 1024 * 1024:
        raise ValueError('OBJ exceeds 16 MiB. Use a lower detail mesh.')
    return filename.read_text(encoding='utf-8-sig')


def unpack_bank(data, directory):
    # Use the importer next to this script. Only extract the bank data.
    with ZipFile(io.BytesIO(data)) as archive:
        for item in archive.infolist():
            name = item.filename
            if name in ('recipe.json', 'manifest.json') or re.fullmatch(r'[a-z0-9_]+\.wav', name):
                (directory / name).write_bytes(archive.read(item))


def dimensions(component, mesh):
    scale = component.get_world_scale()
    factors = [abs(getattr(scale, axis)) for axis in 'xyz']
    if not all(math.isfinite(v) and v > 0 for v in factors):
        raise ValueError('Invalid scale')
    if max(factors) > min(factors) * 1.00001:
        raise ValueError('Bake nonuniform scale into a static mesh first')
    box = mesh.get_bounding_box()
    length_cm = max(getattr(box.max, a) - getattr(box.min, a) for a in 'xyz')
    return length_cm * factors[0] * 10


def run(editor, root, import_bank):
    actors = editor.get_editor_subsystem(editor.EditorActorSubsystem).get_selected_level_actors()
    if not actors:
        raise RuntimeError('Select level actors containing static meshes')
    root.mkdir(parents=True, exist_ok=True)
    output = Path(tempfile.mkdtemp(prefix='selection_', dir=root))
    report, baked = [], {}
    for actor in actors:
        for component in actor.get_components_by_class(editor.StaticMeshComponent):
            row = {'component': component.get_path_name()}
            report.append(row)
            try:
                if isinstance(component, editor.InstancedStaticMeshComponent):
                    raise ValueError('Use a regular static mesh component')
                mesh = component.get_editor_property('static_mesh')
                if mesh is None:
                    raise ValueError('No static mesh')
                size_mm = dimensions(component, mesh)
                materials = sorted({m.get_name() for m in component.get_materials() if m})
                settings = OVERRIDES.get(mesh.get_name(), {})
                if len(materials) > 1 and 'material' not in settings:
                    raise ValueError('Split by material or specify an acoustic material override')
                key = json.dumps([mesh.get_path_name(), round(size_mm, 5), materials,
                                  settings], sort_keys=True)
                if key in baked:
                    row.update(baked[key])
                    continue
                tag = hashlib.sha256(key.encode()).hexdigest()[:12]
                directory = output / tag
                directory.mkdir(exist_ok=True)
                obj = export_mesh(editor, mesh, directory / 'source.obj')
                label = '_'.join([mesh.get_name()] + materials)
                recipe = json.loads(post('/import-obj', [label[:160], obj]))
                recipe.update(name=mesh.get_name()[:50], size_mm=size_mm)
                recipe.update(settings)
                if 'shell' in settings and not settings['shell']:
                    recipe['crease_n'] = 0
                unpack_bank(post('/unreal', recipe), directory)
                import_bank(directory, editor, tag)
                baked[key] = {'bank': tag, 'material': recipe['material'],
                              'size_mm': recipe['size_mm'], 'wall_mm': recipe['wall_mm']}
                row.update(baked[key])
            except Exception as error:
                row['error'] = str(error)
                editor.log_warning('Soundlab skipped ' + row['component'] + ' — ' + str(error))
    (output / 'selection.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    editor.log('Soundlab baked %d distinct banks. Review %s' % (len(baked), output))
    if not baked:
        raise RuntimeError('No meshes baked. Check selected components and Output Log.')
    return output


if __name__ == '__main__':
    import unreal
    importer = runpy.run_path(str(Path(__file__).with_name('import_bank.py')))['import_bank']
    saved = unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir())
    run(unreal, Path(saved) / 'Soundlab', importer)
