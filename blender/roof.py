"""The irimoya (hip-and-gable) roof: individually laid kawara tiles, layered
ridges, demon-face end tiles, bargeboards, rafters and soffit."""
import math

from common import V, smooth

CX, CZ = 4.8, -12.05
L, W = 3.1, 2.5          # half length (z) and half width (x) of the eaves
LG, SG, OVER = 1.78, 0.52, 0.22
EAVE, RISE = 2.6, 1.55
TOP = EAVE + RISE


def profile(s):
    return EAVE + RISE * max(s, 0.0) ** 1.38


def lift(c, s):
    return 0.2 * min(1.0, abs(c)) ** 4 * (1 - min(1.0, s / SG)) ** 2


def hip_u(s):
    return L - (L - LG) * (s / SG)


def long_max(s, upper):
    return LG + OVER if upper else hip_u(s)


def long_point(side, u, s, um):
    return V(CX + side * W * (1 - s), profile(s) + lift(u / um, s), CZ + u)


def end_max(s):
    return W * (1 - s)


def end_point(side, v, s):
    return V(CX + v, profile(s) + lift(v / max(end_max(s), 1e-4), s), CZ + side * hip_u(s))


def ceiling(x, z):
    """Height of the underside of the roof above a point."""
    main = profile(1 - abs(x - CX) / W)
    u = abs(z - CZ)
    skirt = profile((L - u) / (L - LG) * SG) if u > LG else 1e9
    return min(main, skirt) - 0.1


def surface(b, material, fn, s0, s1, drop=0.0, down=False, nc=40, ns=16, boards=None, tone=0.5):
    verts = []
    for j in range(ns + 1):
        s = s0 + (s1 - s0) * j / ns
        for i in range(nc + 1):
            p = fn(i / nc * 2 - 1, s)
            verts.append(V(p.x, p.y - drop, p.z))
    faces, uvs = [], []
    ku, kv = boards or (1.0, 1.0)
    for j in range(ns):
        for i in range(nc):
            a = j * (nc + 1) + i
            faces.append((a, a + 1, a + nc + 2, a + nc + 1))
            uvs.append([(i / nc * ku, j / ns * kv), ((i + 1) / nc * ku, j / ns * kv),
                        ((i + 1) / nc * ku, (j + 1) / ns * kv), (i / nc * ku, (j + 1) / ns * kv)])
    # Make the faces look up (or down for the soffit).
    mid = faces[len(faces) // 2]
    n = (verts[mid[1]] - verts[mid[0]]).cross(verts[mid[3]] - verts[mid[0]])
    if (n.y < 0) != down:
        faces = [tuple(reversed(f)) for f in faces]
        uvs = [list(reversed(u)) for u in uvs]
    b.add(material, verts, faces, uvs, tone)


def frame(p0, p1, roll=0.0):
    z = (p1 - p0).normalized()
    x = V(0, 1, 0).cross(z).normalized()
    y = z.cross(x).normalized()
    if roll:
        c, s = math.cos(roll), math.sin(roll)
        x, y = x * c + y * s, y * c - x * s
    return x, y, z


def resample(fn, s0, s1, spacing):
    """Points along fn(s) spaced evenly by length, from the eave upward."""
    fine = [fn(s0 + (s1 - s0) * i / 60) for i in range(61)]
    length = [0.0]
    for i in range(1, 61):
        length.append(length[-1] + (fine[i] - fine[i - 1]).length)
    total = length[-1]
    count = max(1, round(total / spacing))
    out, j = [], 0
    for k in range(count + 1):
        d = total * k / count
        while j < 59 and length[j + 1] < d:
            j += 1
        t = (d - length[j]) / max(length[j + 1] - length[j], 1e-6)
        out.append(fine[j].lerp(fine[j + 1], min(1.0, t)))
    return out


def round_tile(b, p0, p1, radius=0.05, material='tile', jitter=1.0, tone=None):
    """A barrel tile with its raised collar at the lower end, laid slightly askew."""
    x, y, z = frame(p0, p1, b.r(-0.05, 0.05) * jitter)
    side = x * (b.r(-0.004, 0.004) * jitter)
    rise = b.r(-0.002, 0.004) * jitter
    length = (p1 - p0).length
    stations = []
    radii = [radius * 1.17, radius * 1.17, radius * 1.01, radius * 0.9]
    for k, t in enumerate((-0.04, 0.09, 0.13, 1.03)):
        c = p0 + z * (length * t) + y * (0.012 + rise - 0.01 * max(t, 0)) + side
        stations.append((c, x, y, z))
    steps = 7

    def prof(i, t):
        r = radii[i]
        outer = [(math.cos(k / (steps - 1) * math.pi) * r, math.sin(k / (steps - 1) * math.pi) * r) for k in range(steps)]
        inner = [(math.cos(k / 2 * math.pi) * (r - 0.012), math.sin(k / 2 * math.pi) * (r - 0.012)) for k in range(2, -1, -1)]
        return outer + inner

    t = tone if tone is not None else (b.r(0.0, 0.16) if b.rng.random() < 0.07 else b.r(0.3, 1.0))
    b.sweep(material, stations, prof, tone=t, uv_scale=(1.0, 1.0), caps=(True, False))


def pan_tile(b, p0, p1, width, material='tile'):
    """The shallow trough tile between two barrel rows, lifted at its lower edge."""
    x, y, z = frame(p0, p1, b.r(-0.035, 0.035))
    length = (p1 - p0).length
    shift = x * b.r(-0.003, 0.003) + z * b.r(-0.008, 0.008)
    stations = [
        (p0 - z * (length * 0.12) + y * (0.012 + b.r(-0.002, 0.003)) + shift, x, y, z),
        (p0 + z * (length * 1.05) + y * -0.006 + shift, x, y, z),
    ]
    hw = width / 2

    def prof(i, t):
        top = [(-hw + width * k / 4, -0.02 * (1 - (k / 2 - 1) ** 2)) for k in range(4, -1, -1)]
        bottom = [(-hw + width * k / 2, -0.02 * (1 - (k - 1) ** 2) - 0.013) for k in range(3)]
        return bottom + top

    tone = b.r(0.0, 0.2) if b.rng.random() < 0.08 else b.r(0.25, 0.95)
    b.sweep(material, stations, prof, tone=tone, uv_scale=(1.0, 1.0), caps=(True, False))


def circle(r, n=24):
    return [(math.cos(i / n * math.tau) * r, math.sin(i / n * math.tau) * r) for i in range(n)]


def medallion(b, centre, facing, radius, material='tile_end'):
    """A round eave tile bearing the three-comma crest."""
    f = facing.normalized()
    u = V(0, 1, 0).cross(f).normalized()
    v = f.cross(u).normalized()
    tone = b.r(0.25, 0.9)
    base = centre - f * 0.024
    b.prism(material, circle(radius, 16), base, u, v, 0.024, 0.005, tone)
    ring = [tuple(centre + u * (math.cos(i / 14 * math.tau) * radius * 0.78) + v * (math.sin(i / 14 * math.tau) * radius * 0.78) + f * 0.001) for i in range(15)]
    b.tube(material, ring, radius * 0.075, 4, tone, caps=False)
    spin = b.r(0, 6.3)
    for k in range(3):
        start = spin + k * math.tau / 3
        path = []
        for i in range(6):
            t = i / 5
            a = start + t * 2.5
            rr = radius * (0.24 + 0.34 * t)
            path.append(tuple(centre + u * math.cos(a) * rr + v * math.sin(a) * rr + f * 0.002))
        b.tube(material, path, lambda t: radius * (0.17 * (1 - t) + 0.015), 4, tone, caps=False)


def eave_lip(b, centre, facing, width):
    """The hanging front edge of the lowest trough tile, with its scroll border."""
    f = facing.normalized()
    u = V(0, 1, 0).cross(f).normalized()
    v = f.cross(u).normalized()
    hw = width / 2
    top = [(hw - width * i / 4, -0.02 * (1 - (1 - i / 2) ** 2)) for i in range(5)]
    bottom = [(-hw + width * i / 5, -0.058 - 0.014 * math.sin(i / 5 * math.pi)) for i in range(6)]
    tone = b.r(0.2, 0.85)
    b.prism('tile_end', bottom + top, centre - f * 0.016, u, v, 0.018, 0.004, tone)
    wave = [tuple(centre + u * (-hw * 0.75 + width * 0.75 * i / 9) + v * (-0.043 - 0.009 * math.sin(i / 9 * math.pi) + 0.008 * math.sin(i / 9 * math.pi * 3)) + f * 0.003) for i in range(10)]
    b.tube('tile_end', wave, 0.0035, 4, tone, caps=False)


def ridge_stack(b, points, layers, base_width, cap_radius, mortar=True, up_lift=0.0):
    """Courses of thin flat tiles bedded in mortar under a row of cap tiles."""
    def offset(points, dy):
        return [V(p.x, p.y + dy, p.z) for p in points]

    curve = lambda t: _along(points, t)
    height = up_lift
    if mortar:
        _slab_run(b, 'mortar', offset(points, height + 0.008), base_width * 0.94, 0.03, 99.0)
        height += 0.03
    for k in range(layers):
        w = base_width * (1 - 0.34 * k / max(layers, 1))
        _slab_run(b, 'ridge', offset(points, height + 0.015), w, 0.024, 0.27, stagger=k * 0.13)
        height += 0.029
    cap = resample(lambda s: V(0, 0, 0) + curve(s) + V(0, height - 0.004, 0), 0.0, 1.0, 0.24)
    for i in range(len(cap) - 1):
        round_tile(b, cap[i], cap[i + 1], cap_radius, 'ridge', jitter=0.5)
    return height


def _along(points, t):
    if t >= 1:
        return points[-1].copy()
    x = t * (len(points) - 1)
    i = int(x)
    return points[i].lerp(points[i + 1], x - i)


def _slab_run(b, material, points, width, thick, piece, stagger=0.0):
    length = sum((points[i + 1] - points[i]).length for i in range(len(points) - 1))
    cuts = [0.0]
    d = piece * (1 - stagger % 1) if piece < length else length
    while d < length - 0.04:
        cuts.append(d / length)
        d += piece
    cuts.append(1.0)
    for i in range(len(cuts) - 1):
        a, c = cuts[i] + 0.004 / length, cuts[i + 1] - 0.004 / length
        n = max(2, int((c - a) * length / 0.12) + 2)
        dy = b.r(-0.002, 0.002)
        path = [_along(points, a + (c - a) * k / (n - 1)) + V(0, dy, 0) for k in range(n)]
        hw, ht = width / 2, thick / 2

        def prof(j, t):
            return [(-hw, -ht), (hw, -ht), (hw + 0.006, 0), (hw * 0.82, ht), (0, ht * 1.25), (-hw * 0.82, ht), (-hw - 0.006, 0)]

        b.sweep(material, b.path_stations(path), prof, tone=b.r(0.2, 0.9), uv_scale=(1.0, 1.0))


def onigawara(b, base, facing, scale=1.0):
    """The guardian end tile: a flared shield with brow, eyes, horns and scrolls."""
    f = facing.normalized()
    u = V(0, 1, 0).cross(f).normalized()
    v = V(0, 1, 0)
    s = scale
    P = lambda x, y, d=0.0: base + u * (x * s) + v * (y * s) + f * (d * s)
    shield = [(-0.2, -0.14), (-0.09, -0.11), (0.0, -0.14), (0.09, -0.11), (0.2, -0.14), (0.17, 0.02), (0.22, 0.14),
              (0.30, 0.20), (0.19, 0.20), (0.13, 0.25), (0.08, 0.33), (0.0, 0.36), (-0.08, 0.33), (-0.13, 0.25),
              (-0.19, 0.20), (-0.30, 0.20), (-0.22, 0.14), (-0.17, 0.02)]
    tone = b.r(0.35, 0.8)
    b.prism('ridge', [(x * s, y * s) for x, y in shield], base - f * 0.05 * s, u, v, 0.07 * s, 0.012 * s, tone)
    # Raised border.
    rim = [tuple(P(x * 0.86, (y - 0.08) * 0.84 + 0.08, 0.024)) for x, y in shield + shield[:1]]
    b.tube('ridge', rim, 0.011 * s, 6, tone, caps=False)
    for side in (-1, 1):
        brow = [tuple(P(side * x, y, d)) for x, y, d in ((0.015, 0.13, 0.04), (0.06, 0.17, 0.062), (0.115, 0.165, 0.045), (0.15, 0.12, 0.028))]
        b.tube('ridge', brow, lambda t: (0.026 - 0.016 * t) * s, 7, tone)
        b.lathe('ridge', [(0.001, -0.026 * s), (0.024 * s, -0.018 * s), (0.032 * s, 0.0), (0.022 * s, 0.02 * s), (0.001, 0.027 * s)],
                tuple(P(side * 0.068, 0.108, 0.038)), 10, tone)
        horn = [tuple(P(side * x, y, d)) for x, y, d in ((0.055, 0.2, 0.025), (0.1, 0.27, 0.05), (0.095, 0.34, 0.048), (0.06, 0.385, 0.028))]
        b.tube('ridge', horn, lambda t: (0.028 * (1 - t) + 0.004) * s, 7, tone)
        scroll = []
        for i in range(17):
            t = i / 16
            a = -1.1 + t * 4.7
            rr = 0.085 * (1 - 0.78 * t)
            scroll.append(tuple(P(side * (0.215 + math.cos(a) * rr), -0.03 + math.sin(a) * rr, 0.02)))
        b.tube('ridge', scroll, lambda t: (0.02 - 0.013 * t) * s, 6, tone)
    # Nose, fanged mouth and the crest on the forehead.
    b.tube('ridge', [tuple(P(0, 0.13, 0.04)), tuple(P(0, 0.075, 0.085)), tuple(P(0, 0.05, 0.05))], lambda t: (0.022 + 0.012 * math.sin(t * math.pi)) * s, 8, tone)
    lip = [tuple(P(x, y, 0.045)) for x, y in ((-0.105, 0.02), (-0.05, -0.015), (0, 0.0), (0.05, -0.015), (0.105, 0.02))]
    b.tube('ridge', lip, 0.016 * s, 7, tone)
    for side in (-1, 1):
        b.tube('mortar', [tuple(P(side * 0.055, -0.012, 0.052)), tuple(P(side * 0.063, -0.055, 0.058))], lambda t: (0.011 - 0.009 * t) * s, 5, 0.3)
    medallion(b, P(0, 0.255, 0.05), f, 0.05 * s, 'ridge')


def eave_curves():
    """The three kinds of roof face as (point function, upper flag, s range)."""
    for side in (-1, 1):
        yield ('long', side, False, 0.0, SG)
        yield ('long', side, True, SG, 1.0)
        yield ('end', side, False, 0.0, SG)


def face_function(kind, side, upper):
    if kind == 'long':
        return lambda c, s: long_point(side, c * long_max(s, upper), s, long_max(s, upper))
    return lambda c, s: end_point(side, c * end_max(s), s)


def build(b):
    # Waterproof bed under the tiles, and the boarded underside seen from below.
    for kind, side, upper, s0, s1 in eave_curves():
        fn = face_function(kind, side, upper)
        surface(b, 'roof_base', fn, s0, s1, drop=0.012)
        surface(b, 'soffit', fn, s0, s1, drop=0.092, down=True, boards=(3.4, 1.6 * (s1 - s0) / 0.5))

    spacing = 0.178
    for side in (-1, 1):
        # Long faces.
        u = -L + 0.1
        while u <= L - 0.09:
            au = abs(u)
            for upper, s0, s1 in ((False, 0.0, SG), (True, SG, 1.0)):
                limit = lambda s, upper=upper: long_max(s, upper)
                inside = [s0 + (s1 - s0) * i / 40 for i in range(41) if au <= limit(s0 + (s1 - s0) * i / 40) - 0.035]
                if len(inside) < 3:
                    continue
                path = lambda s, uu=u, upper=upper: long_point(side, uu, s, long_max(s, upper))
                pts = resample(path, s0, inside[-1], 0.19)
                for i in range(len(pts) - 1):
                    round_tile(b, pts[i], pts[i + 1])
                if not upper:
                    outward = pts[0] - pts[1]
                    medallion(b, pts[0] + V(0, 0.016, 0) + outward.normalized() * 0.016, outward, 0.062)
            u += spacing
        u = -L + 0.1 + spacing / 2
        while u <= L - 0.09 - spacing / 2:
            au = abs(u)
            for upper, s0, s1 in ((False, 0.0, SG), (True, SG, 1.0)):
                inside = [s0 + (s1 - s0) * i / 40 for i in range(41) if au <= long_max(s0 + (s1 - s0) * i / 40, upper) - 0.06]
                if len(inside) < 3:
                    continue
                path = lambda s, uu=u, upper=upper: long_point(side, uu, s, long_max(s, upper))
                pts = resample(path, s0, inside[-1], 0.17)
                for i in range(len(pts) - 1):
                    pan_tile(b, pts[i], pts[i + 1], spacing - 0.045)
                if not upper:
                    outward = pts[0] - pts[1]
                    eave_lip(b, pts[0] + V(0, 0.012, 0) + outward.normalized() * 0.03, V(outward.x, 0, outward.z), spacing - 0.04)
            u += spacing

        # Hip skirts beneath the gables.
        for pan in (False, True):
            v = -W + 0.1 + (spacing / 2 if pan else 0)
            while v <= W - 0.09:
                margin = 0.06 if pan else 0.035
                inside = [SG * i / 40 for i in range(41) if abs(v) <= end_max(SG * i / 40) - margin]
                if len(inside) >= 3:
                    path = lambda s, vv=v: end_point(side, vv, s)
                    pts = resample(path, 0.0, inside[-1], 0.17 if pan else 0.19)
                    for i in range(len(pts) - 1):
                        if pan:
                            pan_tile(b, pts[i], pts[i + 1], spacing - 0.045)
                        else:
                            round_tile(b, pts[i], pts[i + 1])
                    outward = pts[0] - pts[1]
                    if pan:
                        eave_lip(b, pts[0] + V(0, 0.012, 0) + outward.normalized() * 0.03, V(outward.x, 0, outward.z), spacing - 0.04)
                    else:
                        medallion(b, pts[0] + V(0, 0.016, 0) + outward.normalized() * 0.016, outward, 0.062)
                v += spacing

    # ---------------------------------------------------------------- ridges
    half = LG + OVER
    main = [V(CX, TOP - 0.015 + 0.03 * (abs(i / 6 - 1)) ** 3, CZ - half + half * 2 * i / 12) for i in range(13)]
    height = ridge_stack(b, main, 5, 0.34, 0.072)
    for side in (-1, 1):
        onigawara(b, V(CX, TOP + 0.14, CZ + side * (half + 0.07)), V(0, 0, side), 1.12)
        # The round tile that juts skyward above each guardian.
        a = V(CX, TOP + height + 0.02, CZ + side * (half - 0.1))
        c = V(CX, TOP + height + 0.17, CZ + side * (half + 0.2))
        b.tube('ridge', [tuple(a), tuple(a.lerp(c, 0.55) + V(0, -0.015, 0)), tuple(c)], lambda t: 0.052 + 0.008 * t, 12)
        medallion(b, c + (c - a).normalized() * 0.014, c - a, 0.064)

        for sx in (-1, 1):
            hip = [end_point(side, sx * end_max(SG * i / 10), SG * i / 10) for i in range(11)]
            ridge_stack(b, hip, 2, 0.2, 0.052, up_lift=0.012)
            out = hip[0] - hip[1]
            onigawara(b, hip[0] + out.normalized() * 0.04 + V(0, 0.075, 0), V(out.x, 0, out.z), 0.5)
            edge = []
            for i in range(11):
                s = SG + (1 - SG) * i / 10
                edge.append(long_point(sx, side * (LG + OVER - 0.06), s, long_max(s, True)))
            ridge_stack(b, edge, 2, 0.19, 0.05, up_lift=0.012)
            down = edge[0] - edge[1]
            onigawara(b, edge[0] + V(0, 0.095, 0) + down.normalized() * 0.03, V(down.x, 0, down.z), 0.46)

            # Wide curved bargeboards under the gable's tiled edge.
            board = []
            for i in range(13):
                s = SG - 0.015 + (1.0 - SG + 0.015) * i / 12
                p = long_point(sx, side * (LG + OVER - 0.035), s, 9)
                board.append(V(p.x, p.y - 0.155, p.z))
            stations = b.path_stations(board, V(0, 1, 0))
            b.sweep('timber_dark', stations, lambda i, t: [(-0.022, -0.095 + 0.03 * t), (0.022, -0.095 + 0.03 * t), (0.024, 0.09), (-0.024, 0.09)],
                    end_material='endgrain')
            for k in (2, 6, 10):
                p = board[k]
                b.lathe('bronze', [(0.001, -0.012), (0.019, -0.007), (0.016, 0.006), (0.001, 0.011)], (p.x, p.y, p.z + side * 0.027), 10)

        # Pendant ornament hanging where the bargeboards meet.
        pendant = [(0.0, -0.2), (0.05, -0.14), (0.12, -0.15), (0.085, -0.08), (0.1, -0.02), (0.055, 0.03), (0.0, 0.06),
                   (-0.055, 0.03), (-0.1, -0.02), (-0.085, -0.08), (-0.12, -0.15), (-0.05, -0.14)]
        z = CZ + side * (LG + OVER + 0.0)
        b.prism('timber_dark', pendant, V(CX, TOP - 0.27, z), V(side, 0, 0), V(0, 1, 0), 0.04, 0.008)
        b.lathe('bronze', [(0.001, -0.02), (0.03, -0.012), (0.024, 0.01), (0.001, 0.018)], (CX, TOP - 0.29, z + side * 0.048), 12)

        # Gable face: upright boards behind an open lattice.
        gz = CZ + side * (LG - 0.04)
        halfw = end_max(SG)
        base_y = profile(SG) - 0.08
        v = -halfw + 0.06
        while v < halfw:
            w = b.r(0.1, 0.14)
            top = profile(max(SG, 1 - (abs(v) + w / 2) / W)) - 0.07
            if top - base_y > 0.05:
                b.timber('soffit', (CX + v, base_y, gz - side * 0.012), (CX + v, top, gz - side * 0.012), w - 0.006, 0.018, chamfer=0.003,
                         up=(0, 0, 1), end='soffit')
            v += w
        v = -halfw + 0.1
        while v < halfw:
            top = profile(max(SG, 1 - abs(v) / W)) - 0.09
            if top - base_y > 0.07:
                b.timber('timber_dark', (CX + v, base_y, gz + side * 0.02), (CX + v, top, gz + side * 0.02), 0.024, 0.028, chamfer=0.004, up=(0, 0, 1))
            v += 0.115
        for k in range(1, 5):
            y = base_y + k * 0.14
            reach = W * (1 - ((y + 0.09 - EAVE) / RISE) ** (1 / 1.38)) if y < TOP - 0.1 else 0
            reach = min(reach, halfw)
            if reach > 0.08:
                b.timber('timber_dark', (CX - reach, y, gz + side * 0.036), (CX + reach, y, gz + side * 0.036), 0.016, 0.022, chamfer=0.003)
        b.timber('timber', (CX - halfw - 0.1, base_y + 0.03, gz + side * 0.05), (CX + halfw + 0.1, base_y + 0.03, gz + side * 0.05), 0.075, 0.1, nose=0.0)

    # ------------------------------------------------- fascias, rafters, hips
    for side in (-1, 1):
        for kind in ('long', 'end'):
            if kind == 'long':
                edge = lambda c, d, y: long_point(side, c * (L - d * 0.4), d / W, L - d * 0.4) + V(0, -y, 0)
            else:
                edge = lambda c, d, y: end_point(side, c * end_max(d / W * 0.9), d / W * 0.9) + V(0, -y, 0)
            for depth, drop, w, h in ((0.015, 0.048, 0.05, 0.05), (0.075, 0.095, 0.06, 0.055)):
                for half_ in (-1, 1):
                    path = [edge(half_ * i / 12, depth, drop) for i in range(13)]
                    if half_ < 0:
                        path.reverse()
                    b.sweep('timber_dark', b.path_stations(path), lambda i, t: [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)], end_material='endgrain')
        u = -L + 0.16
        while u < L - 0.1:
            s = min(0.36, (L - abs(u)) / (L - LG) * SG)
            if s > 0.07:
                a = long_point(side, u, 0.02, long_max(0.02, False))
                c = long_point(side, u, s, long_max(s, False))
                b.timber('timber', tuple(a + V(0, -0.148, 0)), tuple(c + V(0, -0.128, 0)), 0.045, 0.06, chamfer=0.006, step=0.18)
            u += 0.205
        v = -W + 0.16
        while v < W - 0.1:
            s = min(0.36, 1 - abs(v) / W)
            if s > 0.07:
                a, c = end_point(side, v, 0.02), end_point(side, v, s)
                b.timber('timber', tuple(a + V(0, -0.148, 0)), tuple(c + V(0, -0.128, 0)), 0.045, 0.06, chamfer=0.006, step=0.18)
            v += 0.205
        for sx in (-1, 1):
            tip = end_point(side, sx * end_max(0.012), 0.012) + V(0, -0.14, 0)
            root = end_point(side, sx * end_max(0.4), 0.4) + V(0, -0.16, 0)
            b.timber('timber', tuple(root), tuple(tip), 0.085, 0.11, chamfer=0.012, step=0.14, caps=(True, True))
            d = (tip - root).normalized()
            b.timber('bronze', tuple(tip - d * 0.01), tuple(tip + d * 0.025), 0.098, 0.124, chamfer=0.016, hew=0.0005, end='bronze', step=0.02)
