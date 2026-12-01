"""Writes the meshes in a compact form the web page reads directly.

One JSON file per model; each material's vertex data is quantised and stored as
base64, so any static host (and any strict content policy) can serve it.
Layout per vertex: position 3x uint16, normal 4x int8, uv 2x uint16,
weather 4x uint8; indices are uint16, so large materials come in chunks. Positions and uvs are relative to their bounds.
"""
import array
import base64
import json


def b64(a):
    return base64.b64encode(a.tobytes()).decode('ascii')


def write(objects, path):
    parts = []
    total_v = total_t = 0
    for obj in objects:
        mesh = obj.data
        mesh.calc_loop_triangles()
        weather = [0.0] * (len(mesh.vertices) * 4)
        mesh.attributes['weather'].data.foreach_get('color', weather)
        uv_layer = mesh.uv_layers.active
        uvs = [uv_layer.data[i].uv.copy() for i in range(len(mesh.loops))]
        normals = [n.vector.copy() for n in mesh.corner_normals]
        # Blender (x, y, z) becomes the page's (x, z, -y).
        co = [(v.co.x, v.co.z, -v.co.y) for v in mesh.vertices]
        lo = [min(c[k] for c in co) for k in range(3)]
        hi = [max(c[k] for c in co) for k in range(3)]
        span = [max(hi[k] - lo[k], 1e-6) for k in range(3)]
        ulo = [min(u[k] for u in uvs) for k in range(2)]
        uspan = [max(max(u[k] for u in uvs) - ulo[k], 1e-6) for k in range(2)]

        # Chunks small enough for 16-bit indices.
        def fresh():
            return {}, array.array('H'), array.array('b'), array.array('H'), array.array('B'), array.array('H')

        def flush():
            nonlocal total_v, total_t
            if not index:
                return
            parts.append({
                'material': obj['garden_material'], 'vertices': len(seen),
                'min': lo, 'span': span, 'uvMin': ulo, 'uvSpan': uspan,
                'position': b64(pos), 'normal': b64(nor), 'uv': b64(tex), 'weather': b64(wea), 'index': b64(index),
            })
            total_v += len(seen)
            total_t += len(index) // 3

        seen, pos, nor, tex, wea, index = fresh()
        for tri in mesh.loop_triangles:
            if len(seen) > 65530:
                flush()
                seen, pos, nor, tex, wea, index = fresh()
            for corner, vi in zip(tri.loops, tri.vertices):
                n = normals[corner]
                qn = (round(n.x * 127), round(n.z * 127), round(-n.y * 127))
                u = uvs[corner]
                qu = (round((u[0] - ulo[0]) / uspan[0] * 65535), round((u[1] - ulo[1]) / uspan[1] * 65535))
                key = (vi, qn, qu)
                at = seen.get(key)
                if at is None:
                    at = seen[key] = len(seen)
                    pos.extend(round((co[vi][k] - lo[k]) / span[k] * 65535) for k in range(3))
                    nor.extend((qn[0], qn[1], qn[2], 0))
                    tex.extend(qu)
                    wea.extend(max(0, min(255, round(weather[vi * 4 + k] * 255))) for k in range(4))
                index.append(at)
        flush()
    with open(path, 'w', encoding='utf-8') as f:
        json.dump({'parts': parts}, f, separators=(',', ':'))
    return total_v, total_t
