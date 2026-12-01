"""Shared modelling tools for the Blender-built tea house and bridge.

Everything is authored in the web scene's coordinates (metres, +y up, water at
y = 0) and converted to Blender's z-up space when the mesh objects are made.
"""
import math
import random

import bpy
from mathutils import Vector, noise

# Rows between the individual boards in the scanned plank textures (pixels of
# 2048), expressed as texture v ranges. Matches BOARDS in src/scene/builder.js.
_SEAMS_WEATHERED = [81, 237, 394, 552, 710, 868, 1025, 1180, 1338, 1495, 1653, 1813, 1972]
_SEAMS_DARK = [113, 329, 548, 775, 1022, 1256, 1483, 1701, 1932]


def _strips(seams):
    return [(1 - (seams[i + 1] - 6) / 2048, 1 - (seams[i] + 6) / 2048) for i in range(len(seams) - 1)]


BOARDS = {
    'weathered': (_strips(_SEAMS_WEATHERED), 0.52),
    'dark': (_strips(_SEAMS_DARK), 0.62),
}

# Which scanned board set each timber material is mapped for.
TIMBER_SETS = {
    'timber': 'dark', 'timber_dark': 'dark', 'floor': 'dark', 'soffit': 'dark',
    'deck': 'weathered', 'frame': 'weathered', 'rail': 'weathered',
}


def V(x, y, z):
    return Vector((x, y, z))


def to_blender(p):
    return (p[0], -p[2], p[1])


def n1(x, seed=0.0):
    return noise.noise(Vector((x, seed * 3.17, seed * 1.31)))


def n3(p, scale=1.0, seed=0.0):
    return noise.noise(Vector((p[0] * scale + seed, p[1] * scale - seed * 0.7, p[2] * scale + seed * 1.9)))


def smooth(a, b, v):
    t = max(0.0, min(1.0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)


class Part:
    def __init__(self):
        self.verts = []
        self.faces = []
        self.uvs = []    # one list of (u, v) per face
        self.tones = []  # one value per vertex


class Builder:
    def __init__(self, seed):
        self.parts = {}
        self.rng = random.Random(seed)

    def r(self, lo, hi):
        return self.rng.uniform(lo, hi)

    def part(self, material):
        if material not in self.parts:
            self.parts[material] = Part()
        return self.parts[material]

    def add(self, material, verts, faces, uvs, tone=None):
        p = self.part(material)
        base = len(p.verts)
        p.verts.extend(tuple(v) for v in verts)
        if tone is None:
            tone = self.rng.random()
        if isinstance(tone, list):
            p.tones.extend(tone)
        else:
            p.tones.extend([tone] * len(verts))
        p.faces.extend(tuple(base + i for i in f) for f in faces)
        p.uvs.extend(uvs)

    # ------------------------------------------------------------ swept solids
    def sweep(self, material, stations, profile, end_material=None, caps=(True, True),
              tone=None, uv_scale=None, strip=None):
        """A solid swept along `stations`, a list of (centre, side, up, direction).

        `profile(i, t)` returns the cross-section at station i as (a, b) pairs,
        counter-clockwise seen from the far end; a runs along side, b along up.
        """
        count = len(stations)
        sections = []
        along = [0.0]
        for i in range(1, count):
            along.append(along[-1] + (stations[i][0] - stations[i - 1][0]).length)
        total = along[-1] or 1.0
        for i, (c, side, up, _) in enumerate(stations):
            prof = profile(i, along[i] / total)
            sections.append(([c + side * a + up * b for a, b in prof], prof))
        n = len(sections[0][0])

        board = None
        if material in TIMBER_SETS:
            strips, scale = BOARDS[TIMBER_SETS[material]]
            board = (strip or self.rng.choice(strips), scale)
        u0 = self.rng.random()

        verts = [v for pts, _ in sections for v in pts]
        faces, uvs = [], []
        for i in range(count - 1):
            prof = sections[i][1]
            perimeter = [0.0]
            for k in range(n):
                a, b = prof[k], prof[(k + 1) % n]
                perimeter.append(perimeter[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
            for k in range(n):
                j = (k + 1) % n
                faces.append((i * n + k, i * n + j, (i + 1) * n + j, (i + 1) * n + k))
                corners = []
                for s, p in ((i, k), (i, k + 1), (i + 1, k + 1), (i + 1, k)):
                    dist = perimeter[p]
                    if board:
                        (v0, v1), scale = board
                        width = (v1 - v0) / scale
                        f = (dist / width) % 2.0
                        corners.append((u0 + along[s] * scale, v0 + (f if f <= 1 else 2 - f) * (v1 - v0)))
                    else:
                        k_uv = uv_scale or (1.0, 1.0)
                        corners.append((u0 + along[s] * k_uv[0], dist * k_uv[1]))
                uvs.append(corners)
        t = self.rng.random() if tone is None else tone
        self.add(material, verts, faces, uvs, t)

        # End grain (or a plain cap) on the two cut faces.
        for end, want in ((0, caps[0]), (count - 1, caps[1])):
            if not want:
                continue
            pts, prof = sections[end]
            order = list(range(n)) if end else list(range(n - 1, -1, -1))
            cap_uv = [(prof[k][0], prof[k][1]) for k in order]
            self.add(end_material or material, [pts[k] for k in order], [tuple(range(n))], [cap_uv], t)

    def path_stations(self, points, up_hint=None):
        """Stations with a stable frame along a polyline."""
        up_hint = up_hint or V(0, 1, 0)
        out = []
        for i, c in enumerate(points):
            d = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
            side = up_hint.cross(d)
            if side.length < 1e-5:
                side = V(1, 0, 0).cross(d)
            side.normalize()
            up = d.cross(side).normalized()
            out.append((c, side, up, d))
        return out

    # ----------------------------------------------------------------- timbers
    def timber(self, material, a, b, w, h, chamfer=0.008, hew=0.0025, bow=0.0, check=0.0,
               step=0.105, up=None, end='endgrain', caps=(True, True), nose=0.0, taper=0.0):
        """A hand-hewn, slightly irregular beam from a to b.

        w and h are the section; `check` opens a drying crack along one face and
        `nose` rounds the underside of the far end, as on a projecting beam.
        """
        a, b = V(*a), V(*b)
        length = (b - a).length
        segments = max(2, int(length / step) + 1)
        seed = self.rng.random() * 90
        up_hint = V(*up) if up else (V(0, 1, 0) if abs((b - a).normalized().y) < 0.95 else V(1, 0, 0))
        side0 = up_hint.cross((b - a).normalized()).normalized()
        points = []
        for i in range(segments):
            t = i / (segments - 1)
            sag = math.sin(t * math.pi) * bow
            points.append(a.lerp(b, t) + side0 * (n1(t * 2.3, seed) * hew * 0.9) + up_hint * (sag + n1(t * 1.7, seed + 5) * hew * 0.6))
        stations = self.path_stations(points, up_hint)
        crack_face = self.rng.randrange(4)
        crack_from, crack_to = self.r(0.02, 0.45), self.r(0.55, 0.98)
        c = min(chamfer, w * 0.3, h * 0.3)

        def profile(i, t):
            hw, hh = w / 2, h / 2
            if nose and t > 1 - nose / max(length, 1e-3):
                k = (t - (1 - nose / length)) / (nose / length)
                hh_low = hh * (1 - 0.55 * k * k)
            else:
                hh_low = hh
            shrink = 1 - taper * t
            hw, hh, hh_low = hw * shrink, hh * shrink, hh_low * shrink
            # Eight chamfer points, plus the middle of each face for adze marks.
            base = [
                (hw - c, -hh_low), (hw, -hh_low + c), (hw, 0.0), (hw, hh - c),
                (hw - c, hh), (0.0, hh), (-hw + c, hh), (-hw, hh - c),
                (-hw, 0.0), (-hw, -hh_low + c), (-hw + c, -hh_low), (0.0, -hh_low),
            ]
            mids = {2: 0, 5: 1, 8: 2, 11: 3}
            out = []
            facet = math.floor(t * length / 0.14)
            for k, (x, y) in enumerate(base):
                wob = n1(facet * 0.73 + k * 3.1, seed) * hew + n1(t * length * 21 + k, seed + 11) * hew * 0.35
                r = math.hypot(x, y) or 1.0
                x2, y2 = x + x / r * wob, y + y / r * wob
                if check and k in mids and mids[k] == crack_face and crack_from < t < crack_to:
                    depth = check * math.sin((t - crack_from) / (crack_to - crack_from) * math.pi)
                    if k in (2, 8):
                        x2 *= max(0.2, 1 - depth / hw)
                    else:
                        y2 *= max(0.2, 1 - depth / max(hh, 1e-4))
                out.append((x2, y2))
            return out

        self.sweep(material, stations, profile, end_material=end, caps=caps)

    def box(self, material, centre, size, rot_y=0.0, chamfer=0.004, hew=0.0008, end='endgrain'):
        """A short timber block given by its centre and (x, y, z) size."""
        cx, cy, cz = centre
        sx, sy, sz = size
        axis = max(range(3), key=lambda k: size[k])
        cos, sin = math.cos(rot_y), math.sin(rot_y)
        if axis == 1:
            self.timber(material, (cx, cy - sy / 2, cz), (cx, cy + sy / 2, cz), sz, sx, chamfer, hew, step=0.25, up=(cos, 0, -sin), end=end)
        elif axis == 0:
            d = (cos * sx / 2, 0, -sin * sx / 2)
            self.timber(material, (cx - d[0], cy, cz - d[2]), (cx + d[0], cy, cz + d[2]), sz, sy, chamfer, hew, step=0.25, end=end)
        else:
            d = (sin * sz / 2, 0, cos * sz / 2)
            self.timber(material, (cx - d[0], cy, cz - d[2]), (cx + d[0], cy, cz + d[2]), sx, sy, chamfer, hew, step=0.25, end=end)

    def span(self, material, x0, x1, y0, y1, z0, z1, **kw):
        self.box(material, ((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)), **kw)

    def peg(self, centre, axis, size=0.022, length=0.05, material='timber_dark'):
        """A square wooden peg standing proud of a joint."""
        c = V(*centre)
        d = V(*axis).normalized()
        self.timber(material, tuple(c - d * length * 0.3), tuple(c + d * length * 0.7), size, size, chamfer=0.005, hew=0.0012, step=0.04)

    # ------------------------------------------------------------ other shapes
    def lathe(self, material, profile, centre, segments=24, tone=None, wobble=0.0, squash=1.0):
        """Turns (radius, height) points about the vertical axis through centre."""
        cx, cy, cz = centre
        seed = self.rng.random() * 50
        verts, faces, uvs = [], [], []
        rows = len(profile)
        for j, (r, y) in enumerate(profile):
            for i in range(segments):
                a = i / segments * math.tau
                k = 1 + (n3((math.cos(a), y * 9, math.sin(a)), 1.7, seed) * wobble)
                verts.append(V(cx + math.cos(a) * r * k, cy + y, cz - math.sin(a) * r * k * squash))
        for j in range(rows - 1):
            for i in range(segments):
                i2 = (i + 1) % segments
                faces.append((j * segments + i, j * segments + i2, (j + 1) * segments + i2, (j + 1) * segments + i))
                uvs.append([(i / segments, j / rows), ((i + 1) / segments, j / rows), ((i + 1) / segments, (j + 1) / rows), (i / segments, (j + 1) / rows)])
        self.add(material, verts, faces, uvs, tone)

    def tube(self, material, points, radius, sides=8, tone=None, caps=True, uv_scale=(1.0, 4.0), squash=1.0):
        pts = [V(*p) for p in points]
        stations = self.path_stations(pts)
        rad = radius if callable(radius) else (lambda t: radius)

        def profile(i, t):
            r = rad(t)
            return [(math.cos(k / sides * math.tau) * r, math.sin(k / sides * math.tau) * r * squash) for k in range(sides)]

        self.sweep(material, stations, profile, caps=(caps, caps), tone=tone, uv_scale=uv_scale)

    def panel(self, material, origin, u_axis, v_axis, nu, nv, displace=None, uv=None, tone=0.5):
        """A subdivided rectangle. The face points along u_axis x v_axis."""
        o, u, w = V(*origin), V(*u_axis), V(*v_axis)
        normal = u.cross(w).normalized()
        verts, faces, uvs = [], [], []
        uv = uv or (lambda s, t: (s * u.length, t * w.length))
        for j in range(nv + 1):
            for i in range(nu + 1):
                s, t = i / nu, j / nv
                p = o + u * s + w * t
                if displace:
                    p = p + normal * displace(s, t, p)
                verts.append(p)
        for j in range(nv):
            for i in range(nu):
                a = j * (nu + 1) + i
                faces.append((a, a + 1, a + nu + 2, a + nu + 1))
                uvs.append([uv(i / nu, j / nv), uv((i + 1) / nu, j / nv), uv((i + 1) / nu, (j + 1) / nv), uv(i / nu, (j + 1) / nv)])
        self.add(material, verts, faces, uvs, tone)

    def prism(self, material, outline, origin, u_axis, v_axis, depth, bevel=0.008, tone=None):
        """Extrudes a 2D outline (counter-clockwise in the u, v plane) with a soft rim."""
        o, u, w = V(*origin), V(*u_axis).normalized(), V(*v_axis).normalized()
        nrm = u.cross(w)
        n = len(outline)
        cx = sum(p[0] for p in outline) / n
        cy = sum(p[1] for p in outline) / n

        def ring(shrink, offset):
            out = []
            for x, y in outline:
                dx, dy = x - cx, y - cy
                d = math.hypot(dx, dy) or 1.0
                k = max(0.0, 1 - shrink / d)
                out.append(o + u * (cx + dx * k) + w * (cy + dy * k) + nrm * offset)
            return out

        rings = [ring(bevel, 0.0), ring(0.0, bevel), ring(0.0, depth - bevel), ring(bevel, depth)]
        verts = [v for r in rings for v in r]
        faces, uvs = [], []
        for j in range(3):
            for i in range(n):
                i2 = (i + 1) % n
                faces.append((j * n + i, j * n + i2, (j + 1) * n + i2, (j + 1) * n + i))
                uvs.append([(i / n, j / 3), ((i + 1) / n, j / 3), ((i + 1) / n, (j + 1) / 3), (i / n, (j + 1) / 3)])
        faces.append(tuple(3 * n + i for i in range(n)))
        uvs.append([(outline[i][0] * 2, outline[i][1] * 2) for i in range(n)])
        faces.append(tuple(i for i in range(n - 1, -1, -1)))
        uvs.append([(outline[i][0] * 2, outline[i][1] * 2) for i in range(n - 1, -1, -1)])
        self.add(material, verts, faces, uvs, tone)

    def rock(self, material, centre, size, seed, flat_top=None, rings=14, segments=22):
        """A water-worn footing or garden stone."""
        cx, cy, cz = centre
        verts, faces, uvs = [], [], []
        for j in range(rings + 1):
            phi = -math.pi / 2 + math.pi * j / rings
            for i in range(segments):
                th = i / segments * math.tau
                d = V(math.cos(phi) * math.cos(th), math.sin(phi), -math.cos(phi) * math.sin(th))
                k = 1 + n3(d, 1.4, seed) * 0.28 + n3(d, 4.0, seed) * 0.08 + n3(d, 11.0, seed) * 0.025
                y = d.y * k
                if flat_top is not None and y > flat_top:
                    y = flat_top + (y - flat_top) * 0.12
                verts.append(V(cx + d.x * k * size[0], cy + y * size[1], cz + d.z * k * size[2]))
        for j in range(rings):
            for i in range(segments):
                i2 = (i + 1) % segments
                faces.append((j * segments + i, j * segments + i2, (j + 1) * segments + i2, (j + 1) * segments + i))
                uvs.append([(i / segments, j / rings), ((i + 1) / segments, j / rings), ((i + 1) / segments, (j + 1) / rings), (i / segments, (j + 1) / rings)])
        self.add(material, verts, faces, uvs)


# ---------------------------------------------------------------- Blender side
def make_objects(builder, prefix, collection):
    """Creates one Blender mesh object per material."""
    objects = []
    for material, part in builder.parts.items():
        name = f'{prefix}_{material}'
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([to_blender(v) for v in part.verts], [], part.faces)
        layer = mesh.uv_layers.new(name='uv')
        loop = 0
        for corners in part.uvs:
            for u, v in corners:
                layer.data[loop].uv = (u, v)
                loop += 1
        mesh.update()
        mesh.shade_smooth()
        angle = 65 if material.startswith(('tile', 'ridge', 'stone', 'ceramic', 'bronze', 'iron', 'cushion', 'bamboo')) else 50
        mesh.set_sharp_from_angle(angle=math.radians(angle))
        tone = mesh.attributes.new('tone', 'FLOAT', 'POINT')
        tone.data.foreach_set('value', part.tones)
        obj = bpy.data.objects.new(name, mesh)
        obj['garden_material'] = material
        collection.objects.link(obj)
        objects.append(obj)
    return objects
