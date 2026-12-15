"""Optional reproducible product stills. Run with blender -b -t 4 -P web/illustrate.py."""
import bpy as b
from math import cos, sin, tau
from pathlib import Path
import json
from mathutils import Vector

root = Path(__file__).resolve().parent
b.ops.wm.read_factory_settings(use_empty=True)
scene = b.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.max_bounces = 8
scene.cycles.use_denoising = False
scene.render.resolution_x = scene.render.resolution_y = 640
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.quality = 94
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.world = b.data.worlds.new('Studio')
scene.world.color = (.38,.42,.45)
b.ops.object.camera_add(location=(0,-7,2.6))
camera = scene.camera = b.context.object
camera.data.type='ORTHO'
camera.data.ortho_scale=2.7
camera.rotation_euler=(-camera.location).to_track_quat('-Z','Y').to_euler()
for x,y,z,w,h,energy in [(-3,-3,3,2.5,5,350),(3,1,2,.6,5,210),(-2,2,2,3,2,350),(1,-2,4,4,1,90),(-2,-2,0,.22,3,25)]:
    b.ops.object.light_add(type='AREA',location=(x,y,z))
    light=b.context.object
    light.data.shape='RECTANGLE'
    light.data.size=w
    light.data.size_y=h
    light.data.energy=energy
    light.rotation_euler=(-light.location).to_track_quat('-Z','Y').to_euler()
for name,model in json.loads((root/'objects.json').read_text()).items():
    profile=model['profile']
    if model['closed']:
        profile=[[.01,0],*profile,[.01,profile[-1][1]]]
    k=2/max(model['height'],model['width'])
    n=128
    points=[(k*r*cos(i*tau/n),k*r*sin(i*tau/n),k*(h-model['height']/2)) for r,h in profile for i in range(n)]
    faces=[]
    for j in range(len(profile)):
        for i in range(n):
            a=j*n
            c=(j+1)%len(profile)*n
            u=(i+1)%n
            faces.append((a+i,a+u,c+u,c+i))
    mesh=b.data.meshes.new(name)
    mesh.from_pydata(points,[],faces)
    obj=b.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    for f in mesh.polygons: f.use_smooth=True
    edge=obj.modifiers.new('Edge','BEVEL')
    edge.width=.025
    edge.segments=5
    edge.angle_limit=.06
    edge.harden_normals=True
    obj.modifiers.new('Normals','WEIGHTED_NORMAL')
    mat=b.data.materials.new('Glaze')
    mesh.materials.append(mat)
    mat.use_nodes=True
    bsdf=mat.node_tree.nodes.get('Principled BSDF').inputs
    for m,color,metal,transmission,roughness,ior in [
        ('ceramic',(.77,.73,.62),0,0,.19,1.52),
        ('brass',(.83,.48,.14),1,0,.25,1.5),
        ('glass',(.52,.92,.89),0,.96,.065,1.48),
        ('diamond',(.82,.91,1),.2,.92,.03,2.42)]:
        path=root/'site'/'images'/f'{name}-{m}.webp'
        if path.exists(): continue
        bsdf['Base Color'].default_value=(*color,1)
        bsdf['Metallic'].default_value=metal
        bsdf['Transmission Weight'].default_value=transmission
        bsdf['Roughness'].default_value=roughness
        bsdf['IOR'].default_value=ior
        scene.render.filepath=str(path)
        b.ops.render.render(write_still=True)
    b.data.objects.remove(obj,do_unlink=True)
