"""Bakes soft contact shadow and weather exposure into the vertices.

Each vertex gets (shade, exposure, moss, tone):
  shade     how open the spot is to light from nearby surfaces (ambient occlusion)
  exposure  how much sun and rain reach it, which greys timber
  moss      how readily moss would take hold there
  tone      the per-board or per-tile colour variation set by the modeller
"""
import math
import random

from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

SHADE_RAYS = 40
REACH = 0.75


def hemisphere(n):
    """Cosine-weighted directions about +z."""
    out = []
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(n):
        r = math.sqrt((i + 0.5) / n)
        a = i * golden
        out.append((r * math.cos(a), r * math.sin(a), math.sqrt(max(0.0, 1 - r * r))))
    return out


def ground_triangles(ground, x0, x1, z0, z1, step=0.2):
    nx, nz = int((x1 - x0) / step) + 1, int((z1 - z0) / step) + 1
    verts = []
    for j in range(nz):
        for i in range(nx):
            x, z = x0 + i * step, z0 + j * step
            h = max(ground(x, z), 0.0)
            verts.append(Vector((x, -z, h)))
    faces = []
    for j in range(nz - 1):
        for i in range(nx - 1):
            a = j * nx + i
            faces.append((a, a + 1, a + nx + 1))
            faces.append((a, a + nx + 1, a + nx))
    return verts, faces


def bake(objects, ground, region):
    verts, faces = [], []
    for obj in objects:
        base = len(verts)
        verts.extend(v.co.copy() for v in obj.data.vertices)
        faces.extend(tuple(base + i for i in p.vertices) for p in obj.data.polygons)
    gv, gf = ground_triangles(ground, *region)
    base = len(verts)
    verts.extend(gv)
    faces.extend(tuple(base + i for i in f) for f in gf)
    tree = BVHTree.FromPolygons(verts, faces)
    cast = tree.ray_cast

    dirs = hemisphere(SHADE_RAYS)
    sky = [Vector((0, 0, 1))]
    for k in range(8):
        a = k / 8 * math.tau
        tilt = 0.62 if k % 2 else 0.34
        sky.append(Vector((math.sin(tilt) * math.cos(a), math.sin(tilt) * math.sin(a), math.cos(tilt))))
    rnd = random.Random(7)

    for obj in objects:
        mesh = obj.data
        normals = [v.vector.copy() for v in mesh.vertex_normals]
        tones = [0.5] * len(mesh.vertices)
        mesh.attributes['tone'].data.foreach_get('value', tones)
        values = [0.0] * (len(mesh.vertices) * 4)
        for i, vert in enumerate(mesh.vertices):
            n = normals[i]
            p = vert.co + n * 0.004
            helper = Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))
            t = helper.cross(n).normalized()
            s = n.cross(t)
            spin = rnd.random() * math.tau
            c, sn = math.cos(spin), math.sin(spin)
            t, s = t * c + s * sn, s * c - t * sn
            blocked = 0.0
            for x, y, z in dirs:
                d = t * x + s * y + n * z
                hit = cast(p, d, REACH)
                if hit[0] is not None:
                    blocked += 1.0 - (hit[3] / REACH) ** 1.5 * 0.75
            shade = max(0.0, 1.0 - blocked / SHADE_RAYS)

            open_sky = 0.0
            start = vert.co + n * 0.012
            for d in sky:
                if cast(start, d, 9.0)[0] is None:
                    open_sky += 1.0
            open_sky /= len(sky)

            up = max(0.0, n.z)
            exposure = open_sky * (0.45 + 0.55 * up) + 0.12 * open_sky
            damp = max(0.0, 1.0 - max(0.0, vert.co.z - 0.35) / 0.55)
            patch = noise.noise(vert.co * 2.3) * 0.5 + noise.noise(vert.co * 7.1) * 0.3
            moss = open_sky ** 0.6 * up ** 1.5 * (0.62 + 0.5 * (1.0 - shade)) + damp * 0.45 + patch * 0.3

            values[i * 4:i * 4 + 4] = (shade, min(1.0, exposure), min(1.0, max(0.0, moss)), tones[i])
        attr = mesh.attributes.new('weather', 'FLOAT_COLOR', 'POINT')
        attr.data.foreach_set('color', values)
