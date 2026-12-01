"""Builds the tea house and bridge, bakes them and exports them for the page.

    npm run models

Run inside Blender 5.x. In an open Blender session the models are placed in a
new scene called "Jade Garden", leaving existing scenes untouched.
"""
import importlib
import json
import math
import os
import sys
import time

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import bake  # noqa: E402
import bridge  # noqa: E402
import common  # noqa: E402
import export  # noqa: E402
import roof  # noqa: E402
import teahouse  # noqa: E402

for module in (common, roof, teahouse, bridge, bake, export):
    importlib.reload(module)


def load_ground():
    with open(os.path.join(HERE, 'site.json'), encoding='utf-8') as f:
        site = json.load(f)
    x0, z0, step, nx, nz, h = (site[k] for k in ('x0', 'z0', 'step', 'nx', 'nz', 'heights'))

    def ground(x, z):
        fx = min(max((x - x0) / step, 0), nx - 1.001)
        fz = min(max((z - z0) / step, 0), nz - 1.001)
        i, j = int(fx), int(fz)
        a, b = fx - i, fz - j
        at = lambda jj, ii: h[jj * nx + ii]
        return (at(j, i) * (1 - a) + at(j, i + 1) * a) * (1 - b) + (at(j + 1, i) * (1 - a) + at(j + 1, i + 1) * a) * b

    return ground


# Colours used only to make the models readable inside Blender.
PREVIEW = {
    'timber': ((0.13, 0.085, 0.055), 'darkplanks'), 'timber_dark': ((0.08, 0.055, 0.04), 'darkplanks'),
    'floor': ((0.22, 0.14, 0.085), 'darkplanks'), 'soffit': ((0.07, 0.048, 0.035), 'darkplanks'),
    'deck': ((0.27, 0.19, 0.13), 'planks'), 'frame': ((0.17, 0.11, 0.075), 'planks'), 'rail': ((0.2, 0.13, 0.08), 'planks'),
    'endgrain': ((0.14, 0.095, 0.06), None), 'plaster': ((0.55, 0.45, 0.31), None), 'inner': ((0.38, 0.28, 0.16), None),
    'paper': ((0.82, 0.77, 0.63), None), 'paper_dim': ((0.72, 0.66, 0.53), None), 'lamp': ((0.9, 0.72, 0.45), None),
    'tile': ((0.11, 0.125, 0.14), None), 'tile_end': ((0.085, 0.095, 0.105), None), 'ridge': ((0.095, 0.105, 0.115), None),
    'roof_base': ((0.04, 0.045, 0.05), None), 'mortar': ((0.52, 0.5, 0.44), None), 'stone': ((0.28, 0.27, 0.23), None),
    'tatami': ((0.35, 0.34, 0.15), None), 'heri': ((0.025, 0.035, 0.025), None), 'iron': ((0.025, 0.022, 0.02), None),
    'bronze': ((0.12, 0.2, 0.14), None), 'bamboo': ((0.32, 0.24, 0.09), None), 'cushion': ((0.015, 0.03, 0.1), None),
    'clay': ((0.09, 0.04, 0.025), None), 'celadon': ((0.3, 0.45, 0.34), None), 'ash': ((0.2, 0.19, 0.17), None),
    'scroll': ((0.6, 0.53, 0.4), None), 'leaf': ((0.05, 0.16, 0.015), None),
}


def preview_material(name):
    key = f'jade_{name}'
    mat = bpy.data.materials.get(key)
    if mat:
        return mat
    colour, texture = PREVIEW.get(name, ((0.5, 0.5, 0.5), None))
    mat = bpy.data.materials.new(key)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = 0.35 if name in ('bronze', 'iron', 'celadon', 'clay') else 0.8
    bsdf.inputs['Metallic'].default_value = 0.6 if name in ('bronze', 'iron') else 0.0
    weather = nodes.new('ShaderNodeAttribute')
    weather.attribute_name = 'weather'
    split = nodes.new('ShaderNodeSeparateColor')
    links.new(weather.outputs['Color'], split.inputs['Color'])
    mix = nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs['Factor'].default_value = 0.85
    path = os.path.join(ROOT, 'public', 'assets', 'tex', f'{texture}_color.webp') if texture else None
    if path and os.path.exists(path):
        image = nodes.new('ShaderNodeTexImage')
        image.image = bpy.data.images.load(path, check_existing=True)
        links.new(image.outputs['Color'], mix.inputs[6])
    else:
        mix.inputs[6].default_value = (*colour, 1)
    links.new(split.outputs['Red'], mix.inputs[7])
    links.new(mix.outputs[2], bsdf.inputs['Base Color'])
    if name in ('paper', 'paper_dim', 'lamp'):
        bsdf.inputs['Emission Color'].default_value = (1.0, 0.55, 0.22, 1)
        bsdf.inputs['Emission Strength'].default_value = 0.4
    return mat


def fresh_scene():
    name = 'Jade Garden'
    old = bpy.data.scenes.get(name)
    if old:
        for obj in list(old.collection.all_objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        for child in list(old.collection.children):
            bpy.data.collections.remove(child)
        return old
    return bpy.data.scenes.new(name)


def main(export_files=True, save=True):
    ground = load_ground()
    scene = fresh_scene()
    out = os.path.join(ROOT, 'public', 'assets', 'built')
    os.makedirs(out, exist_ok=True)
    for stale in [m for m in bpy.data.meshes if m.name.startswith(('house_', 'bridge_')) and m.users == 0]:
        bpy.data.meshes.remove(stale)

    jobs = (
        ('teahouse', 'house', teahouse, 11, (1.2, 8.6, -16.4, -7.8)),
        ('bridge', 'bridge', bridge, 23, (-3.4, 3.4, -6.8, -3.2)),
    )
    report = {}
    for name, prefix, module, seed, region in jobs:
        start = time.time()
        builder = common.Builder(seed)
        module.build(builder, ground)
        collection = bpy.data.collections.new(name)
        scene.collection.children.link(collection)
        objects = common.make_objects(builder, prefix, collection)
        for obj in objects:
            obj.data.materials.append(preview_material(obj['garden_material']))
        modelled = time.time() - start
        bake.bake(objects, ground, region)
        stats = None
        if export_files:
            stats = export.write(objects, os.path.join(out, f'{name}.json'))
        report[name] = {'materials': len(objects), 'model_s': round(modelled, 1), 'total_s': round(time.time() - start, 1)}
        if stats:
            report[name].update(vertices=stats[0], triangles=stats[1], size_mb=round(os.path.getsize(os.path.join(out, f'{name}.json')) / 1048576, 2))

    if save and bpy.app.background:
        sun = bpy.data.lights.new('jade_sun', 'SUN')
        sun.energy = 3.0
        light = bpy.data.objects.new('jade_sun', sun)
        light.rotation_euler = (math.radians(40), math.radians(-28), 0)
        scene.collection.objects.link(light)
        for other in [s for s in bpy.data.scenes if s != scene]:
            bpy.data.scenes.remove(other)
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'jade-garden.blend'), compress=True)
    print('REPORT ' + json.dumps(report))
    return report


if __name__ == '__main__':
    main()
