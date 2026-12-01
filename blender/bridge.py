"""An old cedar footbridge: hewn deck planks pinned with iron nails, two curved
stringers, mortised posts with bronze onion finials and continuous rails.

The deck line matches BRIDGE in src/core/layout.js.
"""
import math

from common import V, n1

CZ = -5.0
HALF_SPAN = 2.3
POST_Z = 0.592
POSTS_X = (-2.14, -0.74, 0.74, 2.14)


def deck(x):
    return 0.52 + 0.2 * max(0.0, 1 - (x / HALF_SPAN) ** 2)


def slope(x):
    return math.atan(-0.4 * x / HALF_SPAN ** 2) if abs(x) < HALF_SPAN else 0.0


def curve(x0, x1, dy, z, n=48):
    return [V(x0 + (x1 - x0) * i / n, deck(x0 + (x1 - x0) * i / n) + dy, z) for i in range(n + 1)]


def curved_beam(b, material, points, w, h, chamfer, hew=0.0025, end='endgrain', nose=0.0, check=0.0, tone=None):
    """A single bent timber following the arc of the deck."""
    stations = b.path_stations(points)
    seed = b.r(0, 80)
    length = sum((points[i + 1] - points[i]).length for i in range(len(points) - 1))
    c = chamfer

    def profile(i, t):
        hw, hh = w / 2, h / 2
        low = hh
        edge = min(t, 1 - t) * length
        if nose and edge < nose:
            k = 1 - edge / nose
            low = hh * (1 - 0.6 * k * k)
        base = [(hw - c, -low), (hw, -low + c), (hw, 0.0), (hw, hh - c), (hw - c, hh), (0.0, hh),
                (-hw + c, hh), (-hw, hh - c), (-hw, 0.0), (-hw, -low + c), (-hw + c, -low), (0.0, -low)]
        out = []
        facet = math.floor(t * length / 0.17)
        for k, (x, y) in enumerate(base):
            r = math.hypot(x, y) or 1.0
            wob = n1(facet * 0.61 + k * 2.7, seed) * hew + n1(t * length * 17 + k, seed + 9) * hew * 0.4
            if check and k == 5 and 0.15 < t < 0.8:
                y -= check * math.sin((t - 0.15) / 0.65 * math.pi) * (0.6 + 0.4 * n1(t * 40, seed))
            out.append((x + x / r * wob, y + y / r * wob))
        return out

    b.sweep(material, stations, profile, end_material=end, tone=tone)


def planks(b):
    x = -HALF_SPAN - 0.015
    while x < HALF_SPAN - 0.04:
        width = min(b.r(0.128, 0.182), HALF_SPAN + 0.02 - x)
        mid = x + width / 2
        a = slope(mid)
        up = (-math.sin(a), math.cos(a), 0)
        thick = b.r(0.046, 0.058)
        dy = b.r(-0.0045, 0.0025)
        y = deck(mid) - thick / 2 + dy
        z0, z1 = CZ - 0.56 + b.r(-0.035, 0.028), CZ + 0.56 + b.r(-0.028, 0.035)
        b.timber('deck', (mid + b.r(-0.003, 0.003), y + b.r(-0.002, 0.002), z0), (mid + b.r(-0.003, 0.003), y + b.r(-0.002, 0.002), z1),
                 width - 0.008, thick, chamfer=b.r(0.006, 0.011), hew=0.0028, bow=b.r(-0.003, 0.0015),
                 check=0.01 if b.rng.random() < 0.35 else 0.0, step=0.075, up=up)
        # Square-headed iron nails driven into each stringer.
        for z in (-0.42, 0.42):
            for off in (-0.26, 0.26):
                px = mid + off * width + b.r(-0.006, 0.006)
                py = deck(mid) + dy + math.tan(a) * (px - mid) - 0.0012
                b.lathe('iron', [(0.0105, 0.0), (0.009, 0.0035), (0.003, 0.006), (0.0006, 0.0062)], (px, py, CZ + z + b.r(-0.012, 0.012)), 4)
        x += width + b.r(0.0, 0.005)


def finial(b, x, y, z):
    """The giboshi: a bronze onion cap over a banded collar."""
    b.lathe('bronze', [(0.066, -0.03), (0.07, -0.024), (0.07, 0.004), (0.062, 0.01), (0.05, 0.013), (0.043, 0.028),
                       (0.052, 0.036), (0.043, 0.044), (0.047, 0.052), (0.064, 0.072), (0.067, 0.092), (0.056, 0.112),
                       (0.032, 0.128), (0.015, 0.14), (0.006, 0.156), (0.001, 0.166)], (x, y, z), 28, wobble=0.012)
    for k in range(4):
        a = k * math.tau / 4 + math.tau / 8
        b.lathe('iron', [(0.006, 0.0), (0.004, 0.003), (0.0005, 0.004)], (x + math.cos(a) * 0.069, y - 0.012, z + math.sin(a) * 0.069), 5)


def build(b, ground):
    planks(b)
    for side in (-1, 1):
        # Stringers carrying the deck.
        curved_beam(b, 'frame', curve(-2.44, 2.44, -0.124, CZ + side * 0.42), 0.12, 0.145, 0.016, 0.0035, nose=0.22, check=0.014)
        z = CZ + side * POST_Z
        # Kick rail, middle rail and the rounded hand rail, each one long piece.
        curved_beam(b, 'frame', curve(-2.19, 2.19, 0.028, z), 0.05, 0.042, 0.008, 0.0016, nose=0.0)
        curved_beam(b, 'frame', curve(-2.2, 2.2, 0.205, z), 0.034, 0.05, 0.008, 0.0014)
        top = []
        for i in range(61):
            x = -2.37 + 4.74 * i / 60
            tail = max(0.0, (abs(x) - 2.16) / 0.21)
            top.append(V(x, deck(x) + 0.405 + 0.05 * tail ** 2, z))
        curved_beam(b, 'rail', top, 0.078, 0.062, 0.022, 0.0016, nose=0.0)
        for end in (0, -1):
            p, q = top[end], top[1 if end == 0 else -2]
            d = (p - q).normalized()
            b.tube('bronze', [tuple(p - d * 0.022), tuple(p - d * 0.006), tuple(p + d * 0.006)], lambda t: 0.0425 - 0.005 * t, 14, squash=0.8)
        # Slim struts between the main posts.
        for i in range(len(POSTS_X) - 1):
            for k in (1, 2):
                x = POSTS_X[i] + (POSTS_X[i + 1] - POSTS_X[i]) * k / 3
                b.timber('frame', (x, deck(x) + 0.045, z), (x + b.r(-0.004, 0.004), deck(x) + 0.19, z), 0.03, 0.03, chamfer=0.006, step=0.05, up=(1, 0, 0))
        for x in POSTS_X:
            y = deck(x)
            b.timber('frame', (x, y - 0.3, z), (x + b.r(-0.004, 0.004), y + 0.465, z + b.r(-0.003, 0.003)), 0.1, 0.1, chamfer=0.017,
                     hew=0.0035, check=0.013, step=0.055, up=(1, 0, 0))
            finial(b, x, y + 0.487, z)
            # Wedges locking the rails through each post.
            for h in (0.405, 0.205):
                b.peg((x, y + h, z + side * 0.052), (0, 0, side), 0.016, 0.022, 'frame')
    # Cross ties passing under the deck and through the posts.
    for x in POSTS_X:
        y = deck(x) - 0.232
        b.timber('frame', (x, y, CZ - 0.74), (x, y, CZ + 0.74), 0.075, 0.072, chamfer=0.01, hew=0.003, check=0.008)
        for side in (-1, 1):
            b.peg((x, y + 0.05, CZ + side * 0.685), (0, 1, 0), 0.022, 0.055, 'timber_dark')
    # Iron straps binding the stringers beside the inner ties.
    for x in (-0.86, 0.86):
        for side in (-1, 1):
            z = CZ + side * 0.42
            y = deck(x) - 0.124
            loop = [(x, y + 0.078, z - 0.067), (x, y - 0.078, z - 0.067), (x, y - 0.078, z + 0.067), (x, y + 0.078, z + 0.067)]
            for i in range(3):
                b.timber('iron', loop[i], loop[i + 1], 0.034, 0.006, chamfer=0.0015, hew=0.0004, step=0.05, up=(1, 0, 0), end='iron')
    # Squat piles near each bank, cross-braced, standing on stones.
    for x in (-1.5, 1.5):
        tops = deck(x) - 0.19
        feet = []
        for side in (-1, 1):
            z = CZ + side * 0.42
            g = ground(x, z)
            b.rock('stone', (x, g + 0.015, z), (0.15, 0.07, 0.15), b.r(0, 90), flat_top=0.65)
            b.timber('frame', (x + b.r(-0.006, 0.006), g + 0.06, z), (x, tops, z), 0.115, 0.115, chamfer=0.03, hew=0.0065, check=0.02, step=0.05, up=(1, 0, 0))
            b.box('frame', (x, tops - 0.022, z), (0.17, 0.045, 0.17), chamfer=0.012, hew=0.002)
            feet.append(g)
        low = max(feet) + 0.1
        if tops - low > 0.12:
            b.timber('timber_dark', (x + 0.07, low, CZ - 0.42), (x + 0.07, tops - 0.06, CZ + 0.42), 0.032, 0.05, chamfer=0.006)
            b.timber('timber_dark', (x - 0.07, tops - 0.06, CZ - 0.42), (x - 0.07, low, CZ + 0.42), 0.032, 0.05, chamfer=0.006)
