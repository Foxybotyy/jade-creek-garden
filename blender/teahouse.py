"""The weathered tea house: stone footings, mortised timber frame, boarded
veranda, clay plaster, shoji screens and a furnished tatami room.

Footprint and floor heights match TEAHOUSE in src/core/layout.js.
"""
import math

import roof
from common import V, n1, n3

X0, X1 = 3.6, 6.35
Z0, Z1 = -14.4, -10.35
FY = 0.8
TOP = 2.55
VX, VZ = 2.66, -9.42
SILL, HEAD = FY, FY + 1.42
EAVE_X, EAVE_Z = VX + 0.1, VZ - 0.1


def build(b, ground):
    roof.build(b)
    footings(b, ground)
    veranda(b)
    frame(b)
    walls(b)
    interior(b)
    veranda_things(b)


# ------------------------------------------------------------------ foundations
def footings(b, ground):
    xs = (VX + 0.12, X0, (X0 + X1) / 2, X1)
    zs = (VZ - 0.12, Z1, (Z0 + Z1) / 2, Z0)
    for x in xs:
        for z in zs:
            g = ground(x, z)
            b.rock('stone', (x, g + 0.02, z), (b.r(0.13, 0.17), b.r(0.075, 0.095), b.r(0.13, 0.17)), b.r(0, 90), flat_top=0.7)
            # The stub post is scribed to sit on its stone.
            if FY - 0.13 - (g + 0.07) > 0.04:
                b.timber('timber_dark', (x, g + 0.065, z), (x, FY - 0.11, z), 0.1, 0.1, chamfer=0.012, hew=0.004, check=0.012, step=0.07, up=(1, 0, 0))
    # Tie beams threaded through the stub posts, locked with wedges.
    for z in zs:
        y = 0.6
        b.timber('timber_dark', (VX + 0.02, y, z), (X1 + 0.14, y, z), 0.036, 0.075, chamfer=0.005, check=0.006)
        for x in (VX + 0.12, X1):
            b.peg((x + (0.075 if x == X1 else -0.075), y + 0.05, z), (0, 1, 0), 0.02, 0.05)
    for x in (X0, X1):
        y = 0.52
        b.timber('timber_dark', (x, y, Z0 - 0.14), (x, y, VZ - 0.02), 0.036, 0.07, chamfer=0.005)


# ---------------------------------------------------------------------- veranda
def board_run(b, along, lo, hi, a0, a1, y):
    """Floor boards lying along `along` ('x' or 'z'), filling lo..hi across."""
    pos = lo
    while pos < hi - 0.03:
        width = min(b.r(0.13, 0.185), hi - pos)
        if hi - pos - width < 0.07:
            width = hi - pos
        mid = pos + width / 2
        # Long runs are made of two boards butted over a joist.
        cuts = [a0, a1]
        if a1 - a0 > 3.0 and b.rng.random() < 0.7:
            cuts = [a0, a0 + (a1 - a0) * b.r(0.35, 0.65), a1]
        for i in range(len(cuts) - 1):
            s = cuts[i] + (0.0025 if i else b.r(-0.012, 0.012))
            e = cuts[i + 1] - (0.0025 if i < len(cuts) - 2 else b.r(-0.012, 0.012))
            dy = b.r(-0.0025, 0.0018)
            p = (lambda t, yy=y + dy, m=mid: (m, yy, t)) if along == 'z' else (lambda t, yy=y + dy, m=mid: (t, yy, m))
            b.timber('floor', p(s), p(e), width - 0.006, 0.042, chamfer=0.006, hew=0.0012, bow=b.r(-0.0015, 0.0005), check=0.004 if b.rng.random() < 0.3 else 0.0, step=0.12)
            # Pairs of hand-forged nails at the joists.
            t = s + 0.09
            while t < e - 0.05:
                for off in (-width * 0.28, width * 0.28):
                    c = (mid + off, y + dy + 0.0205, t) if along == 'z' else (t, y + dy + 0.0205, mid + off)
                    b.lathe('iron', [(0.0065, 0.0), (0.0055, 0.0022), (0.001, 0.0032)], c, 6)
                t += 0.98
        pos += width


def veranda(b):
    y = FY - 0.021
    board_run(b, 'z', VX, X0 - 0.036, Z0, VZ, y)
    board_run(b, 'x', Z1 + 0.036, VZ, X0 - 0.045, X1 + 0.07, y)
    # Floor framing and the rounded edge beam.
    b.span('timber_dark', X0 - 0.07, X1 + 0.07, FY - 0.115, FY - 0.012, Z0 - 0.07, Z0 + 0.05, chamfer=0.012)
    for z in (Z0 + 0.0, (Z0 + Z1) / 2, Z1):
        b.timber('timber_dark', (VX + 0.03, FY - 0.085, z), (X0, FY - 0.085, z), 0.075, 0.08, chamfer=0.008, nose=0.1)
    for x in (X0, (X0 + X1) / 2, X1):
        b.timber('timber_dark', (x, FY - 0.085, Z0), (x, FY - 0.085, VZ - 0.03), 0.075, 0.08, chamfer=0.008)
    b.timber('timber', (VX + 0.045, FY - 0.092, Z0 - 0.1), (VX + 0.045, FY - 0.092, VZ + 0.02), 0.085, 0.1, chamfer=0.022, check=0.008, hew=0.004)
    b.timber('timber', (VX - 0.04, FY - 0.092, VZ - 0.045), (X1 + 0.16, FY - 0.092, VZ - 0.045), 0.085, 0.098, chamfer=0.022, check=0.008, hew=0.004)
    for z in (Z0 + 0.04, -11.98, VZ - 0.12):
        b.peg((VX, FY - 0.09, z), (-1, 0, 0), 0.024, 0.045)


# ------------------------------------------------------------------ the frame
def bracket(b, x, z, axis):
    """A bearing arm that spreads the eave beam's load onto its post."""
    y = 2.445
    d = (0.2, 0) if axis == 'x' else (0, 0.2)
    for sign in (-1, 1):
        b.timber('timber_dark', (x, y, z), (x + d[0] * sign, y, z + d[1] * sign), 0.07, 0.065, chamfer=0.008, nose=0.13, step=0.035)
    b.box('timber_dark', (x, y - 0.048, z), (0.115, 0.04, 0.115), chamfer=0.012)


def frame(b):
    # Veranda posts under the deep eaves.
    for x, z, axis in ((EAVE_X, EAVE_Z, 'z'), (EAVE_X, -11.98, 'z'), (EAVE_X, Z0, 'z'), (4.9, EAVE_Z, 'x'), (X1, EAVE_Z, 'x')):
        b.timber('timber', (x, FY - 0.004, z), (x, 2.41, z), 0.083, 0.083, chamfer=0.014, hew=0.0022, bow=b.r(-0.004, 0.004), check=0.009, step=0.07, up=(1, 0, 0))
        bracket(b, x, z, axis)
    b.timber('timber', (EAVE_X, 2.525, Z0 - 0.42), (EAVE_X, 2.525, EAVE_Z + 0.27), 0.1, 0.105, chamfer=0.014, check=0.012, nose=0.17, hew=0.0035)
    b.timber('timber', (X1 + 0.44, 2.525, EAVE_Z), (EAVE_X - 0.28, 2.525, EAVE_Z), 0.1, 0.105, chamfer=0.014, check=0.012, nose=0.17, hew=0.0035)
    for z in (Z0 + 0.02, -11.98):
        b.timber('timber_dark', (X0 + 0.05, 2.62, z), (EAVE_X - 0.2, 2.545, z), 0.07, 0.08, chamfer=0.009, nose=0.16)

    # Room posts.
    bays = [Z0 + i * (Z1 - Z0) / 4 for i in range(5)]
    x13, x23 = X0 + (X1 - X0) / 3, X0 + (X1 - X0) * 2 / 3
    posts = [(X0, z) for z in bays] + [(x, Z1) for x in (x13, x23, X1)] + [(X1 + 0.012, z) for z in bays[:-1]] + [(x, Z0 - 0.012) for x in (x13, x23, X1)]
    for x, z in posts:
        b.timber('timber', (x, FY - 0.09, z), (x, TOP + 0.04, z), 0.112, 0.112, chamfer=0.013, hew=0.002, check=0.01 if b.rng.random() < 0.6 else 0.0, step=0.08, up=(1, 0, 0))
    # Sill tracks, lintels and the projecting rails above them.
    for x, outward in ((X0, -1), (X1, 1)):
        b.timber('timber_dark', (x, FY + 0.012, Z0 - 0.02), (x, FY + 0.012, Z1 + 0.02), 0.105, 0.032, chamfer=0.004, hew=0.001)
        b.timber('timber', (x, HEAD + 0.036, Z0 - 0.02), (x, HEAD + 0.036, Z1 + 0.02), 0.1, 0.072, chamfer=0.007)
        b.timber('timber', (x + outward * 0.064, HEAD + 0.052, Z0 - 0.19), (x + outward * 0.064, HEAD + 0.052, Z1 + 0.19), 0.036, 0.082, chamfer=0.01, nose=0.1, check=0.006)
        for z in bays:
            b.lathe('bronze', [(0.019, 0.0), (0.016, 0.007), (0.002, 0.011)], (x + outward * 0.083, HEAD + 0.052, z), 10, squash=1.0)
    for z, outward in ((Z0, -1), (Z1, 1)):
        b.timber('timber_dark', (X0 - 0.02, FY + 0.012, z), (X1 + 0.02, FY + 0.012, z), 0.105, 0.032, chamfer=0.004, hew=0.001)
        b.timber('timber', (X0 - 0.02, HEAD + 0.036, z), (X1 + 0.02, HEAD + 0.036, z), 0.1, 0.072, chamfer=0.007)
        b.timber('timber', (X0 - 0.19, HEAD + 0.052, z + outward * 0.064), (X1 + 0.19, HEAD + 0.052, z + outward * 0.064), 0.036, 0.082, chamfer=0.01, nose=0.1)
    # Eave-level plates with their ends crossing at the corners, wedged.
    for x in (X0, X1):
        b.timber('timber', (x, TOP + 0.048, Z0 - 0.24), (x, TOP + 0.048, Z1 + 0.24), 0.125, 0.105, chamfer=0.014, nose=0.12, check=0.01)
    for z in (Z0, Z1):
        b.timber('timber', (X1 + 0.24, TOP + 0.075, z), (X0 - 0.24, TOP + 0.075, z), 0.115, 0.1, chamfer=0.014, nose=0.12, check=0.008)
    # Through-ties pierce the corner posts and are pinned with wedges.
    for x, z, ax in ((X0, Z1, (-1, 0, 0)), (X0, Z0, (-1, 0, 0)), (X1, Z1, (1, 0, 0)), (X0, Z1, (0, 0, 1)), (X1, Z1, (0, 0, 1))):
        y = 2.38
        tip = (x + ax[0] * 0.15, y, z + ax[2] * 0.15)
        b.timber('timber_dark', (x, y, z), tip, 0.032, 0.062, chamfer=0.004, step=0.04)
        b.peg((x + ax[0] * 0.1, y + 0.04, z + ax[2] * 0.1), (0, 1, 0), 0.017, 0.04, 'timber')
    # Pegs where the lintels are housed into the posts.
    for z in bays:
        for y in (HEAD + 0.036, TOP + 0.048):
            b.peg((X0 - 0.056, y, z), (-1, 0, 0), 0.019, 0.016)


# ---------------------------------------------------------------------- walls
def placed(axis, plane, out):
    """Maps (distance along the wall, height, distance outward) to a point."""
    if axis == 'x':
        return lambda a, y, d=0.0: (plane + out * d, y, a)
    return lambda a, y, d=0.0: (a, y, plane + out * d)


def face_axes(axis, out):
    """In-plane axis that makes a panel face outward, and whether it runs forward."""
    if axis == 'x':
        return (V(0, 0, 1), 1) if out < 0 else (V(0, 0, -1), -1)
    return (V(1, 0, 0), 1) if out > 0 else (V(-1, 0, 0), -1)


def sheet(b, material, axis, plane, out, a0, a1, y0, y1, ripple=0.0, d=0.0, uv=None, nu=10, nv=10):
    P = placed(axis, plane, out)
    u, sign = face_axes(axis, out)
    start = a0 if sign > 0 else a1
    seed = b.r(0, 60)
    b.panel(material, P(start, y0, d), tuple(u * (a1 - a0)), (0, y1 - y0, 0), nu, nv,
            displace=(lambda s, t, p: n3(p, 7.0, seed) * ripple * math.sin(s * math.pi) ** 0.3 * math.sin(t * math.pi) ** 0.3) if ripple else None,
            uv=uv or (lambda s, t: (s, t)))


def stick(b, material, axis, plane, out, a0, y0, a1, y1, width, depth, d=0.0, **kw):
    """A slender member lying in a wall plane from (a0, y0) to (a1, y1)."""
    P = placed(axis, plane, out)
    vertical = abs(y1 - y0) > abs(a1 - a0)
    kw.setdefault('hew', 0.0004)
    kw.setdefault('chamfer', 0.0025)
    kw.setdefault('step', 0.2)
    normal = (1, 0, 0) if axis == 'x' else (0, 0, 1)
    if vertical:
        b.timber(material, P(a0, y0, d), P(a1, y1, d), width, depth, up=normal, **kw)
    else:
        b.timber(material, P(a0, y0, d), P(a1, y1, d), depth, width, **kw)


def shoji(b, axis, plane, out, a0, a1, paper):
    mid, w = (a0 + a1) / 2, a1 - a0
    koshi = SILL + 0.3
    sheet(b, paper, axis, plane, out, a0 + 0.02, a1 - 0.02, koshi, HEAD - 0.02, ripple=0.0035,
          uv=lambda s, t: (s, (koshi - SILL + t * (HEAD - koshi)) / (HEAD - SILL)))
    # Lower boards, grooved into the frame.
    for k in range(3):
        l = a0 + 0.02 + (w - 0.04) * k / 3
        r = a0 + 0.02 + (w - 0.04) * (k + 1) / 3
        stick(b, 'floor', axis, plane, out, (l + r) / 2, SILL + 0.045, (l + r) / 2, koshi - 0.012, r - l - 0.005, 0.014, chamfer=0.004, hew=0.0008, end='floor')
    for y, thick in ((SILL + 0.043, 0.05), (koshi, 0.034), (HEAD - 0.018, 0.036)):
        stick(b, 'timber_dark', axis, plane, out, a0, y, a1, y, thick, 0.036, d=0.004)
    for a in (a0 + 0.018, a1 - 0.018):
        stick(b, 'timber_dark', axis, plane, out, a, SILL + 0.02, a, HEAD, 0.036, 0.038, d=0.004)
    for i in range(1, 4):
        a = a0 + w * i / 4 + b.r(-0.003, 0.003)
        stick(b, 'timber_dark', axis, plane, out, a, koshi, a, HEAD - 0.03, 0.0095, 0.014, d=0.012, step=0.15)
    for i in range(1, 6):
        y = koshi + (HEAD - koshi) * i / 6 + b.r(-0.003, 0.003)
        stick(b, 'timber_dark', axis, plane, out, a0 + 0.03, y, a1 - 0.03, y, 0.009, 0.01, d=0.013, step=0.15)
    # The recessed bronze finger pull.
    P = placed(axis, plane, out)
    ring = [P(a0 + 0.018 + math.cos(i / 14 * math.tau) * 0.012, SILL + 0.72 + math.sin(i / 14 * math.tau) * 0.03, 0.025) for i in range(15)]
    b.tube('bronze', ring, 0.0038, 6, caps=False)


def transom(b, axis, plane, out, a0, a1):
    y0, y1 = HEAD + 0.082, TOP - 0.008
    sheet(b, 'paper_dim', axis, plane, out, a0, a1, y0, y1, ripple=0.002, uv=lambda s, t: (s, 0.55 + t * 0.35))
    count = max(5, int((a1 - a0) / 0.085))
    for i in range(1, count):
        a = a0 + (a1 - a0) * i / count
        stick(b, 'timber_dark', axis, plane, out, a, y0, a, y1, 0.013, 0.022, d=0.012)
    stick(b, 'timber_dark', axis, plane, out, a0, (y0 + y1) / 2, a1, (y0 + y1) / 2, 0.009, 0.01, d=0.02)


def plaster(b, axis, plane, out, a0, a1, y0, y1, material='plaster'):
    """A hand-trowelled panel: never quite flat."""
    nu = max(4, int((a1 - a0) / 0.06))
    nv = max(4, int((y1 - y0) / 0.06))
    sheet(b, material, axis, plane, out, a0, a1, y0, y1, ripple=0.006, d=0.012, uv=lambda s, t: (s, t), nu=nu, nv=nv)


def to_roof(b, axis, plane, out, a0, a1):
    """Plaster from the head beams up to the underside of the roof."""
    P = placed(axis, plane, out)
    u, sign = face_axes(axis, out)
    base = TOP + 0.09
    nu = int((a1 - a0) / 0.07)
    verts, faces, uvs = [], [], []
    rows = 6
    for j in range(rows + 1):
        for i in range(nu + 1):
            s = i / nu
            a = a0 + (a1 - a0) * (s if sign > 0 else 1 - s)
            x, _, z = P(a, 0, 0.006)
            top = max(base + 0.01, roof.ceiling(x, z) + 0.012)
            y = base + (top - base) * j / rows
            q = V(*P(a, y, 0.006 + n3(V(x, y, z), 6.0, 3.0) * 0.004))
            verts.append(q)
    for j in range(rows):
        for i in range(nu):
            k = j * (nu + 1) + i
            faces.append((k, k + 1, k + nu + 2, k + nu + 1))
            uvs.append([(i / nu, j / rows), ((i + 1) / nu, j / rows), ((i + 1) / nu, (j + 1) / rows), (i / nu, (j + 1) / rows)])
    b.add('plaster', verts, faces, uvs, 0.5)


def skirt(b, axis, plane, out, a0, a1):
    """Charred boards with battens protecting the foot of a plaster wall."""
    a = a0
    while a < a1 - 0.03:
        w = min(b.r(0.15, 0.2), a1 - a)
        stick(b, 'soffit', axis, plane, out, a + w / 2, FY + 0.02, a + w / 2, FY + 0.5, w - 0.004, 0.02, d=0.026, hew=0.0015)
        stick(b, 'timber_dark', axis, plane, out, a, FY + 0.02, a, FY + 0.5, 0.022, 0.018, d=0.045)
        a += w
    stick(b, 'timber', axis, plane, out, a0 - 0.03, FY + 0.52, a1 + 0.03, FY + 0.52, 0.04, 0.05, d=0.04, chamfer=0.01)


def walls(b):
    bays = 4
    bw = (Z1 - Z0) / bays
    for i in range(bays):
        a0, a1 = Z0 + i * bw + 0.058, Z0 + (i + 1) * bw - 0.058
        if i == 2:
            # Slid half open, so the lamp-lit room shows through.
            shoji(b, 'x', X0 + 0.045, -1, a0, a0 + (a1 - a0) * 0.47, 'paper_dim')
        else:
            shoji(b, 'x', X0, -1, a0, a1, 'paper' if i % 2 else 'paper_dim')
        transom(b, 'x', X0, -1, a0, a1)
    x13, x23 = X0 + (X1 - X0) / 3, X0 + (X1 - X0) * 2 / 3
    shoji(b, 'z', Z1, 1, X0 + 0.058, x13 - 0.058, 'paper')
    shoji(b, 'z', Z1, 1, x13 + 0.058, x23 - 0.058, 'paper_dim')
    transom(b, 'z', Z1, 1, X0 + 0.058, x13 - 0.058)
    transom(b, 'z', Z1, 1, x13 + 0.058, x23 - 0.058)

    # The round window in its clay wall, latticed with bamboo.
    plaster(b, 'z', Z1, 1, x23 + 0.05, X1 - 0.05, FY + 0.02, HEAD)
    plaster(b, 'z', Z1, 1, x23 + 0.05, X1 - 0.05, HEAD + 0.08, TOP)
    mx, my, rad = (x23 + X1) / 2, FY + 0.86, 0.31
    disc = [(math.cos(i / 48 * math.tau) * rad, math.sin(i / 48 * math.tau) * rad) for i in range(48)]
    verts = [V(mx, my, Z1 + 0.026)] + [V(mx + x, my + y, Z1 + 0.026) for x, y in disc]
    faces = [(0, 1 + i, 1 + (i + 1) % 48) for i in range(48)]
    uvs = [[(0.5, 0.5), (0.5 + disc[i][0] / rad * 0.45, 0.5 + disc[i][1] / rad * 0.45),
            (0.5 + disc[(i + 1) % 48][0] / rad * 0.45, 0.5 + disc[(i + 1) % 48][1] / rad * 0.45)] for i in range(48)]
    b.add('paper', verts, faces, uvs, 0.5)
    rim = [(mx + math.cos(i / 60 * math.tau) * (rad + 0.012), my + math.sin(i / 60 * math.tau) * (rad + 0.012), Z1 + 0.034) for i in range(61)]
    b.tube('timber_dark', rim, 0.014, 8, 0.4, caps=False)
    for o, vertical in ((-0.16, True), (-0.115, True), (0.075, True), (0.19, True), (-0.095, False), (0.125, False), (0.165, False)):
        half = math.sqrt(rad ** 2 - o ** 2)
        z = Z1 + (0.036 if vertical else 0.044)
        ends = [(mx + o, my - half, z), (mx + o, my + half, z)] if vertical else [(mx - half, my + o, z), (mx + half, my + o, z)]
        path = [tuple(V(*ends[0]).lerp(V(*ends[1]), t / 20)) for t in range(21)]
        b.tube('bamboo', path, lambda t: 0.0068 + (0.0024 if abs((t * 4.3) % 1 - 0.5) < 0.06 else 0.0), 7)

    # Plaster back and upstream walls above their boarded skirts.
    for i in range(bays):
        a0, a1 = Z0 + i * bw + 0.05, Z0 + (i + 1) * bw - 0.05
        plaster(b, 'x', X1, 1, a0, a1, FY + 0.5, HEAD)
        plaster(b, 'x', X1, 1, a0, a1, HEAD + 0.08, TOP)
    skirt(b, 'x', X1, 1, Z0, Z1)
    for l, r in ((X0, x13), (x13, x23), (x23, X1)):
        plaster(b, 'z', Z0, -1, l + 0.05, r - 0.05, FY + 0.5, HEAD)
        plaster(b, 'z', Z0, -1, l + 0.05, r - 0.05, HEAD + 0.08, TOP)
    skirt(b, 'z', Z0, -1, X0, X1)
    # A small latticed window upstream.
    sheet(b, 'paper_dim', 'z', Z0, -1, 4.38, 5.12, 1.52, 1.94, ripple=0.002, d=0.03)
    for y in (1.5, 1.96):
        stick(b, 'timber', 'z', Z0, -1, 4.32, y, 5.18, y, 0.04, 0.05, d=0.042)
    x = 4.38
    while x <= 5.13:
        stick(b, 'timber_dark', 'z', Z0, -1, x, 1.52, x, 1.94, 0.017, 0.025, d=0.048)
        x += 0.092

    for x, out in ((X0, -1), (X1, 1)):
        to_roof(b, 'x', x, out, Z0, Z1)
    for z, out in ((Z0, -1), (Z1, 1)):
        to_roof(b, 'z', z, out, X0, X1)

    # A reed blind half lowered over the upstream bay.
    a0, a1 = Z0 + 0.09, Z0 + bw - 0.09
    y = HEAD - 0.012
    while y > HEAD - 0.36:
        b.tube('bamboo', [(X0 - 0.075, y, a0), (X0 - 0.075 + b.r(-0.001, 0.001), y - 0.001, (a0 + a1) / 2), (X0 - 0.075, y, a1)], 0.0042, 5)
        y -= 0.0105
    b.tube('bamboo', [(X0 - 0.078, y - 0.025, a0 - 0.01), (X0 - 0.078, y - 0.03, (a0 + a1) / 2), (X0 - 0.078, y - 0.025, a1 + 0.01)], 0.03, 10)
    for z in (a0 + 0.12, a1 - 0.12):
        b.tube('cushion', [(X0 - 0.083, HEAD + 0.02, z), (X0 - 0.087, HEAD - 0.18, z), (X0 - 0.112, y - 0.03, z)], 0.0036, 5)


# --------------------------------------------------------------------- inside
def mat_floor(b, x0, x1, z0, z1):
    """One tatami mat with its cloth borders along the long edges."""
    y = FY + 0.012
    b.panel('tatami', (x0, y, z1), (x1 - x0, 0, 0), (0, 0, z0 - z1), 8, 12,
            displace=lambda s, t, p: -0.0035 * (1 - min(1, min(s, 1 - s) * 14)) ,
            uv=lambda s, t: ((x0 + (x1 - x0) * s) * 1.1, (z1 + (z0 - z1) * t) * 1.1))
    long_z = (z1 - z0) > (x1 - x0)
    for edge in (0, 1):
        if long_z:
            x = x0 + 0.017 if edge == 0 else x1 - 0.017
            b.timber('heri', (x, y + 0.0015, z0), (x, y + 0.0015, z1), 0.032, 0.004, chamfer=0.001, hew=0.0003, step=0.25, end='heri')
        else:
            z = z0 + 0.017 if edge == 0 else z1 - 0.017
            b.timber('heri', (x0, y + 0.0015, z), (x1, y + 0.0015, z), 0.032, 0.004, chamfer=0.001, hew=0.0003, step=0.25, end='heri')


def interior(b):
    left, right, back, front = X0 + 0.05, X1 - 0.05, Z0 + 0.05, Z1 - 0.05
    b.panel('inner', (left, FY - 0.004, front), (right - left, 0, 0), (0, 0, back - front), 4, 4)
    third = (right - left) / 3
    for i, split in enumerate((-12.2, -12.95, -11.75)):
        xa, xb = left + third * i + 0.003, left + third * (i + 1) - 0.003
        mat_floor(b, xa, xb, back, split - 0.002)
        mat_floor(b, xa, xb, split + 0.002, front)
    # Interior wall faces.
    plaster(b, 'x', X1 - 0.075, -1, back, front, FY, TOP, 'inner')
    plaster(b, 'z', Z0 + 0.065, 1, left, right, FY, TOP, 'inner')
    plaster(b, 'z', Z1 - 0.095, -1, X0 + 1.9, right, FY, TOP, 'inner')
    # Boarded ceiling on slender battens.
    x = left
    while x < right - 0.02:
        w = min(0.27, right - x)
        b.panel('floor', (x + 0.002, TOP - 0.035, back), (w - 0.004, 0, 0), (0, 0, front - back), 2, 20,
                uv=lambda s, t, x=x, w=w: ((back + (front - back) * t) * 0.62, 0.62 + s * 0.06))
        x += w
    z = back + 0.35
    while z < front:
        b.timber('timber_dark', (left, TOP - 0.05, z), (right, TOP - 0.05, z), 0.026, 0.026, chamfer=0.004)
        z += 0.46

    # The display alcove: raised board, natural post, scroll and flowers.
    ax = X1 - 0.56
    b.timber('floor', (ax + 0.26, FY + 0.052, -12.42), (ax + 0.26, FY + 0.052, -11.02), 0.49, 0.075, chamfer=0.01, hew=0.001)
    b.timber('timber_dark', (ax + 0.005, FY + 0.047, -12.44), (ax + 0.005, FY + 0.047, -11.0), 0.07, 0.088, chamfer=0.026, hew=0.004)
    for z in (-12.46, -10.98):
        path = [(ax + n1(t * 3.1, z) * 0.016, FY + (TOP - FY) * t / 14, z + n1(t * 2.7, z + 4) * 0.016) for t in range(15)]
        b.tube('floor', path, lambda t: 0.052 - 0.01 * t + 0.004 * math.sin(t * 17), 12)
    plaster(b, 'x', X1 - 0.085, -1, -12.42, -11.02, FY + 0.09, TOP - 0.05, 'inner')
    sheet(b, 'scroll', 'x', X1 - 0.11, -1, -11.9, -11.5, FY + 0.36, FY + 1.36, ripple=0.004)
    for y in (FY + 0.355, FY + 1.365):
        b.tube('timber_dark', [(X1 - 0.113, y, -11.93), (X1 - 0.113, y, -11.7), (X1 - 0.113, y, -11.47)], 0.011, 8)
    vx, vz = X1 - 0.3, -11.28
    b.lathe('celadon', [(0.001, 0), (0.042, 0.0), (0.05, 0.012), (0.082, 0.07), (0.07, 0.125), (0.032, 0.165), (0.024, 0.2), (0.033, 0.222), (0.027, 0.218), (0.001, 0.19)],
            (vx, FY + 0.09, vz), 28, 0.6, wobble=0.04)
    for k in range(3):
        a, reach = b.r(2.0, 4.4), b.r(0.1, 0.2)
        tip = (vx + math.cos(a) * reach, FY + 0.31 + b.r(0.1, 0.24), vz - math.sin(a) * reach)
        mid = (vx + math.cos(a) * reach * 0.25, FY + 0.38, vz - math.sin(a) * reach * 0.25)
        b.tube('timber_dark', [(vx, FY + 0.24, vz), mid, tip], lambda t: 0.0045 * (1 - 0.7 * t), 6)
        for j in range(7):
            t = 0.35 + 0.65 * j / 6
            px = V(*mid).lerp(V(*tip), t)
            leaf(b, px + V(b.r(-0.03, 0.03), b.r(-0.02, 0.03), b.r(-0.03, 0.03)), b.r(0.022, 0.036))

    # Sunken hearth with its iron kettle.
    hx, hz, h = 4.55, -13.05, 0.24
    for dx, dz, ax_ in ((0, -h, 'x'), (0, h, 'x'), (-h, 0, 'z'), (h, 0, 'z')):
        if ax_ == 'x':
            b.timber('timber_dark', (hx - h - 0.025, FY + 0.026, hz + dz), (hx + h + 0.025, FY + 0.026, hz + dz), 0.05, 0.034, chamfer=0.006)
        else:
            b.timber('timber_dark', (hx + dx, FY + 0.0262, hz - h + 0.025), (hx + dx, FY + 0.0262, hz + h - 0.025), 0.05, 0.034, chamfer=0.006)
    b.panel('ash', (hx - h, FY + 0.021, hz + h), (h * 2, 0, 0), (0, 0, -h * 2), 14, 14, displace=lambda s, t, p: n3(p, 21.0) * 0.006)
    b.lathe('iron', [(0.001, 0.03), (0.075, 0.032), (0.13, 0.07), (0.142, 0.115), (0.118, 0.17), (0.07, 0.2), (0.062, 0.215), (0.001, 0.216)], (hx, FY + 0.02, hz), 28, 0.4)
    b.lathe('iron', [(0.052, 0.0), (0.05, 0.012), (0.012, 0.022), (0.013, 0.034), (0.001, 0.038)], (hx, FY + 0.233, hz), 20, 0.5)
    for side in (-1, 1):
        ring = [(hx + side * (0.145 + math.sin(i / 12 * math.tau) * 0.022), FY + 0.17 + math.cos(i / 12 * math.tau) * 0.028, hz) for i in range(13)]
        b.tube('iron', ring, 0.005, 6, caps=False)
    tea_bowl(b, (hx - 0.4, FY + 0.016, hz + 0.28), 0.052)
    b.lathe('timber_dark', [(0.001, 0), (0.032, 0.0), (0.036, 0.04), (0.033, 0.062), (0.001, 0.066)], (hx - 0.31, FY + 0.016, hz + 0.37), 20)
    b.tube('bamboo', [(hx - 0.5, FY + 0.022, hz + 0.2), (hx - 0.34, FY + 0.021, hz + 0.19), (hx - 0.31, FY + 0.033, hz + 0.19)], 0.0045, 6)

    # Paper floor lamp and a low table.
    lx, lz = 4.5, -11.3
    for dx in (-0.105, 0.105):
        for dz in (-0.105, 0.105):
            b.timber('timber_dark', (lx + dx, FY + 0.012, lz + dz), (lx + dx, FY + 0.43, lz + dz), 0.016, 0.016, chamfer=0.003, step=0.1, up=(1, 0, 0))
    for axis, plane, out in (('x', lx - 0.098, -1), ('x', lx + 0.098, 1), ('z', lz - 0.098, -1), ('z', lz + 0.098, 1)):
        c = lz if axis == 'x' else lx
        sheet(b, 'lamp', axis, plane, out, c - 0.097, c + 0.097, FY + 0.07, FY + 0.37, ripple=0.002, nu=4, nv=6)
        for y in (FY + 0.065, FY + 0.375):
            stick(b, 'timber_dark', axis, plane, out, c - 0.11, y, c + 0.11, y, 0.014, 0.012, d=0.004)
    tx, tz = 4.75, -12.15
    b.timber('floor', (tx, FY + 0.22, tz - 0.34), (tx, FY + 0.22, tz + 0.34), 0.46, 0.034, chamfer=0.01, hew=0.001)
    for dx in (-0.17, 0.17):
        for dz in (-0.27, 0.27):
            b.timber('timber_dark', (tx + dx, FY + 0.012, tz + dz), (tx + dx * 0.96, FY + 0.205, tz + dz), 0.036, 0.036, chamfer=0.008, taper=-0.12, step=0.07, up=(1, 0, 0))


def leaf(b, c, size):
    """A small pointed leaf for the flower arrangement."""
    a, tilt = b.r(0, math.tau), b.r(-0.5, 0.5)
    along = V(math.cos(a) * math.cos(tilt), math.sin(tilt), math.sin(a) * math.cos(tilt))
    side = along.cross(V(0, 1, 0)).normalized()
    pts = [c, c + along * size * 0.5 + side * size * 0.32, c + along * size * 1.4, c + along * size * 0.5 - side * size * 0.32]
    b.add('leaf', pts, [(0, 1, 2, 3)], [[(0, 0.5), (0.4, 1), (1, 0.5), (0.4, 0)]])


def tea_bowl(b, at, r, material='celadon'):
    x, y, z = at
    b.lathe(material, [(0.001, 0.0), (r * 0.55, 0.0), (r * 0.62, 0.008), (r, 0.03), (r * 1.04, 0.062), (r * 0.98, 0.064), (r * 0.9, 0.035), (r * 0.5, 0.016), (0.001, 0.014)],
            (x, y, z), 28, wobble=0.07)


def cushion(b, x, y, z, turn):
    """A square floor cushion, plump with a tuft at its middle."""
    n = 18
    c, s = math.cos(turn), math.sin(turn)
    for top in (1, -1):
        verts, faces, uvs = [], [], []
        for j in range(n + 1):
            for i in range(n + 1):
                u, v = i / n * 2 - 1, j / n * 2 - 1
                # Pinch the outline so the corners stay pointed and the sides draw in.
                px = u * (0.2 - 0.018 * (1 - v * v))
                pz = v * (0.2 - 0.018 * (1 - u * u))
                puff = max(0.0, (1 - u ** 4) * (1 - v ** 4)) ** 0.5
                tuft = math.exp(-((u * u + v * v) / 0.025))
                h = (0.062 if top > 0 else 0.012) * puff * (1 - 0.6 * tuft) + n3(V(x + px * 3, top, z + pz * 3), 9.0) * 0.0035 * puff
                verts.append(V(x + px * c + pz * s, y + 0.012 + top * h, z - px * s + pz * c))
        for j in range(n):
            for i in range(n):
                k = j * (n + 1) + i
                quad = (k, k + n + 1, k + n + 2, k + 1) if top > 0 else (k, k + 1, k + n + 2, k + n + 1)
                faces.append(quad)
                corners = [(i / n, j / n), (i / n, (j + 1) / n), ((i + 1) / n, (j + 1) / n), ((i + 1) / n, j / n)]
                uvs.append(corners if top > 0 else [corners[0], corners[3], corners[2], corners[1]])
        b.add('cushion', verts, faces, uvs, 0.5)
    for k in range(3):
        a = k * 2.1
        b.tube('heri', [(x, y + 0.036, z), (x + math.cos(a) * 0.014, y + 0.052, z + math.sin(a) * 0.014), (x + math.cos(a) * 0.032, y + 0.042, z + math.sin(a) * 0.032)], 0.0025, 5)


def veranda_things(b):
    # Tea set on a lacquered tray.
    x, z = 3.02, -9.78
    y = FY + 0.002
    b.timber('timber_dark', (x, y + 0.008, z - 0.21), (x, y + 0.008, z + 0.21), 0.3, 0.012, chamfer=0.003, hew=0.0004)
    for dx in (-0.152, 0.152):
        b.timber('timber_dark', (x + dx, y + 0.022, z - 0.215), (x + dx, y + 0.022, z + 0.215), 0.012, 0.02, chamfer=0.004)
    pz = z - 0.08
    b.lathe('clay', [(0.001, 0), (0.042, 0.0), (0.07, 0.025), (0.076, 0.06), (0.058, 0.092), (0.036, 0.102), (0.001, 0.103)], (x, y + 0.015, pz), 30, 0.5, wobble=0.025)
    b.lathe('clay', [(0.034, 0.0), (0.03, 0.007), (0.008, 0.012), (0.012, 0.024), (0.001, 0.028)], (x, y + 0.117, pz), 20, 0.5)
    b.tube('clay', [(x + 0.062, y + 0.062, pz), (x + 0.098, y + 0.08, pz), (x + 0.12, y + 0.108, pz)], lambda t: 0.015 - 0.008 * t, 10)
    b.tube('bamboo', [(x - 0.04, y + 0.105, pz), (x - 0.045, y + 0.158, pz), (x, y + 0.178, pz), (x + 0.045, y + 0.158, pz), (x + 0.04, y + 0.105, pz)], 0.0055, 7)
    tea_bowl(b, (x - 0.05, y + 0.015, z + 0.07), 0.033)
    tea_bowl(b, (x + 0.065, y + 0.015, z + 0.13), 0.033)
    cushion(b, 3.38, FY + 0.012, -9.8, 0.2)
    cushion(b, 3.07, FY + 0.012, -12.85, -0.1)

    # A rain chain of little bronze cups, hung at the far corner, into a stone catch.
    cx, cz = 7.16, -9.1
    y = 2.64
    while y > 0.55:
        b.lathe('bronze', [(0.006, 0.0), (0.015, 0.022), (0.019, 0.032), (0.016, 0.031), (0.005, 0.006)], (cx + b.r(-0.002, 0.002), y - 0.04, cz + b.r(-0.002, 0.002)), 10)
        ring = [(cx + math.cos(i / 8 * math.tau) * 0.006, y + math.sin(i / 8 * math.tau) * 0.009 - 0.001, cz) for i in range(9)]
        b.tube('bronze', ring, 0.0016, 4, caps=False)
        b.tube('bronze', [(cx, y - 0.01, cz), (cx, y - 0.038, cz)], 0.0016, 4)
        y -= 0.062
    b.rock('stone', (cx, 0.47, cz), (0.19, 0.08, 0.19), 14.0, flat_top=0.35)
