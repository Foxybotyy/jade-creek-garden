"""Turns the downloaded scans in assets-src/ into the web files in public/assets/.

Also grows Japanese maple leaves and leaf sprays from the real surface detail of
the ambientCG maple scan (LeafSet027), which is a broader-leaved species.
Usage: python -I scripts/process-assets.py     (needs Pillow and numpy)
"""
import base64
import json
import math
import pathlib
import random
import shutil
import subprocess

import numpy as np
from PIL import Image, ImageDraw

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / 'assets-src'
OUT = ROOT / 'public' / 'assets'
Image.MAX_IMAGE_PIXELS = 64_000_000


def save(img, path, quality):
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, 'WEBP', quality=quality, method=5, exact=True, alpha_quality=100)


def resized(path, size):
    img = Image.open(path)
    img = img.convert('RGB')
    if img.width != size:
        img = img.resize((size, round(img.height * size / img.width)), Image.LANCZOS)
    return img


# --------------------------------------------------------------- tiling textures
TEXTURES = {
    # short name: (asset, width)
    'gravel': ('ganges_river_pebbles', 2048),
    'rocks': ('river_small_rocks', 1024),
    'litter': ('forest_leaves_02', 1024),
    'lichen': ('mossy_rock', 2048),
    'maplebark': ('trident_maple_bark', 1024),
    'cedarbark': ('japanese_cedar_bark', 1024),
    'planks': ('weathered_brown_planks', 2048),
    'darkplanks': ('dark_wooden_planks', 2048),
    'rooftile': ('grey_roof_tiles', 1024),
    'plaster': ('plastered_wall', 1024),
    'tatami': ('tatami_mat', 1024),
}


def textures():
    for name, (asset, width) in TEXTURES.items():
        folder = SRC / asset
        colour = next(p for p in folder.glob('*.jpg') if '_diff' in p.name)
        save(resized(colour, width), OUT / 'tex' / f'{name}_color.webp', 88)
        save(resized(folder / f'{asset}_nor_gl_2k.jpg', width), OUT / 'tex' / f'{name}_normal.webp', 92)
        save(resized(folder / f'{asset}_arm_2k.jpg', width), OUT / 'tex' / f'{name}_arm.webp', 84)
        print('texture', name)


# ----------------------------------------------------------------- cut-out colour
def bleed(rgb, alpha):
    """Spreads edge colour into transparent pixels so mipmaps never show fringes."""
    h, w = alpha.shape
    solid = (alpha > 0.5).astype(np.float32)[..., None]
    levels = [(rgb * solid, solid)]
    while min(levels[-1][1].shape[:2]) > 1:
        c, a = levels[-1]
        ch, cw = c.shape[0] // 2 * 2, c.shape[1] // 2 * 2
        c, a = c[:ch, :cw], a[:ch, :cw]
        levels.append((c.reshape(ch // 2, 2, cw // 2, 2, 3).sum((1, 3)), a.reshape(ch // 2, 2, cw // 2, 2, 1).sum((1, 3))))
    fill = levels[-1][0] / np.maximum(levels[-1][1], 1e-6)
    for c, a in reversed(levels[:-1]):
        up = np.repeat(np.repeat(fill, 2, 0), 2, 1)
        up = np.pad(up, ((0, max(0, c.shape[0] - up.shape[0])), (0, max(0, c.shape[1] - up.shape[1])), (0, 0)), 'edge')[:c.shape[0], :c.shape[1]]
        fill = np.where(a > 0, c / np.maximum(a, 1e-6), up)
    return np.where(solid > 0, rgb, fill)


# ------------------------------------------------------------------------ models
MODELS = {
    # name: texture width
    'rock_moss_set_01': 2048, 'rock_moss_set_02': 2048, 'fern_02': 2048, 'moss_01': 1024, 'shrub_sorrel_01': 1024,
}


def models():
    for name, width in MODELS.items():
        folder = SRC / name
        gltf = json.loads((folder / f'{name}_2k.gltf').read_text())
        for key in ('images', 'textures', 'samplers', 'extensionsUsed', 'extensionsRequired'):
            gltf.pop(key, None)
        gltf['materials'] = [{'name': m.get('name', name), 'doubleSided': m.get('doubleSided', False)} for m in gltf['materials']]
        gltf['buffers'][0]['uri'] = f'{name}.bin'
        out = OUT / 'models' / name
        out.mkdir(parents=True, exist_ok=True)
        # One JSON file holds the model and its geometry, so any web host serves it.
        gltf['buffers'][0].pop('uri', None)
        packed_model = {'gltf': gltf, 'bin': base64.b64encode((folder / f'{name}.bin').read_bytes()).decode('ascii')}
        (out / 'model.json').write_text(json.dumps(packed_model, separators=(',', ':')))

        maps = folder / 'textures'
        colour = resized(maps / f'{name}_diff_2k.jpg', width)
        mask = maps / f'{name}_alpha_2k.png'
        if mask.exists():
            a = np.asarray(Image.open(mask), dtype=np.float32)
            a = Image.fromarray((a / max(1.0, a.max()) * 255).astype(np.uint8)).resize(colour.size, Image.LANCZOS)
            rgb = bleed(np.asarray(colour, np.float32), np.asarray(a, np.float32) / 255)
            colour = Image.fromarray(rgb.clip(0, 255).astype(np.uint8)).convert('RGBA')
            colour.putalpha(a)
        save(colour, out / 'color.webp', 90)
        save(resized(maps / f'{name}_nor_gl_2k.jpg', width), out / 'normal.webp', 92)
        packed = maps / f'{name}_arm_2k.jpg'
        if packed.exists():
            save(resized(packed, width), out / 'arm.webp', 84)
        else:
            rough = resized(maps / f'{name}_rough_2k.jpg', width).convert('L')
            white = Image.new('L', rough.size, 255)
            save(Image.merge('RGB', (white, rough, Image.new('L', rough.size, 0))), out / 'arm.webp', 84)
        print('model', name)


# ------------------------------------------------------------------ maple leaves
LOBE_ANGLES = [-2.42, -1.62, -0.82, 0.0, 0.82, 1.62, 2.42]
LOBE_LENGTHS = [0.42, 0.68, 0.9, 1.0, 0.9, 0.68, 0.42]
# Leaf space to texture: u = 0.5 + K * x, v = V0 + K * y (shared with scene/leaf geometry).
K, V0 = 0.5, 0.32

# Midrib of the greenest scanned leaf, in pixels of the 2048 scan, stalk to tip.
MIDRIB = np.array([[1013, 1138], [1016, 1033], [1027, 933], [1044, 813], [1058, 738]], np.float32)


def bilinear(img, x, y):
    h, w = img.shape[:2]
    x = np.clip(x, 0, w - 1.001)
    y = np.clip(y, 0, h - 1.001)
    x0, y0 = x.astype(np.int32), y.astype(np.int32)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]
    return ((img[y0, x0] * (1 - fx) + img[y0, x0 + 1] * fx) * (1 - fy)
            + (img[y0 + 1, x0] * (1 - fx) + img[y0 + 1, x0 + 1] * fx) * fy)


def maple_leaf(colour, normal, opacity, size, seed):
    rnd = random.Random(seed)
    big = size * 2
    px = (np.arange(big) + 0.5) / big
    u, v = np.meshgrid(px, 1 - px)
    x, y = (u - 0.5) / K, (v - V0) / K

    arc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(MIDRIB, axis=0), axis=1))])
    length = arc[-1]
    inside = (np.hypot(x, y * 1.15) < 0.2)
    total_w = np.zeros_like(x)
    rgb = np.zeros(x.shape + (3,), np.float32)
    nrm = np.zeros(x.shape + (3,), np.float32)

    for i, (angle, reach) in enumerate(zip(LOBE_ANGLES, LOBE_LENGTHS)):
        a = angle + rnd.uniform(-0.05, 0.05)
        reach *= rnd.uniform(0.95, 1.04)
        along = x * math.sin(a) + y * math.cos(a)
        lateral = x * math.cos(a) - y * math.sin(a)
        s = along / reach
        # A lanceolate lobe: waisted at the base, widest a third out, drawn to a point.
        widen = np.where(s < 0.4, 0.5 + 1.25 * np.clip(s, 0, 0.4), 1.0)
        taper = np.clip(1 - np.maximum(s - 0.4, 0) / 0.6, 0, 1) ** 0.82
        half = reach * 0.17 * widen * taper
        # Forward-pointing teeth along the margin.
        teeth = (s * (7 + reach * 4) + (lateral > 0) * 0.37) % 1.0
        half = half * np.where((s > 0.28) & (s < 0.94), 1.06 - 0.24 * teeth, 1.0)
        mask = (s >= 0) & (s <= 1) & (np.abs(lateral) <= half)
        inside |= mask

        score = 1 - np.abs(lateral) / np.maximum(half + 0.03, 0.03)
        weight = np.where((s > -0.05) & (s < 1.08), np.exp(np.clip(score, -1.5, 1) * 7), 1e-4)

        t = np.clip(s, 0, 1) * 0.96 * length
        cx = np.interp(t, arc, MIDRIB[:, 0])
        cy = np.interp(t, arc, MIDRIB[:, 1])
        dx = np.interp(t + 12, arc, MIDRIB[:, 0]) - np.interp(t - 12, arc, MIDRIB[:, 0])
        dy = np.interp(t + 12, arc, MIDRIB[:, 1]) - np.interp(t - 12, arc, MIDRIB[:, 1])
        norm = np.maximum(np.hypot(dx, dy), 1e-3)
        side_x, side_y = -dy / norm, dx / norm
        offset = lateral / reach * length * 0.82
        for _ in range(4):
            probe = bilinear(opacity, cx + side_x * offset, cy + side_y * offset)[..., 0]
            offset = np.where(probe < 0.92, offset * 0.65, offset)
        sx, sy = cx + side_x * offset, cy + side_y * offset
        c = bilinear(colour, sx, sy)
        n = bilinear(normal, sx, sy) * 2 - 1
        turn = a - 0.112
        nx = n[..., 0] * math.cos(turn) + n[..., 1] * math.sin(turn)
        ny = -n[..., 0] * math.sin(turn) + n[..., 1] * math.cos(turn)
        rgb += c * weight[..., None]
        nrm += np.stack([nx, ny, n[..., 2]], -1) * weight[..., None]
        total_w += weight

    rgb /= total_w[..., None]
    nrm /= np.maximum(np.linalg.norm(nrm, axis=-1, keepdims=True), 1e-5)

    alpha = Image.fromarray((inside * 255).astype(np.uint8))
    draw = ImageDraw.Draw(alpha)
    stalk = [(0.0, 0.02), (0.012, -0.16), (0.05, -0.34), (0.11, -0.5)]
    pts = [((0.5 + K * px_) * big, (1 - (V0 + K * py_)) * big) for px_, py_ in stalk]
    draw.line(pts, fill=255, width=max(2, big // 110), joint='curve')
    colour_img = rgb * 255
    stalk_mask = Image.new('L', alpha.size, 0)
    ImageDraw.Draw(stalk_mask).line(pts, fill=255, width=max(2, big // 110), joint='curve')
    sm = (np.asarray(stalk_mask, np.float32) / 255)[..., None] * (y < 0.0)[..., None]
    colour_img = colour_img * (1 - sm) + np.array([150, 96, 52], np.float32) * sm

    down = lambda arr: np.asarray(Image.fromarray(arr.clip(0, 255).astype(np.uint8)).resize((size, size), Image.LANCZOS), np.float32)
    colour_small = down(colour_img)
    normal_small = down((nrm * 0.5 + 0.5) * 255)
    alpha_small = np.asarray(alpha.resize((size, size), Image.LANCZOS), np.float32) / 255
    return colour_small, normal_small, alpha_small


def rgba(colour, alpha):
    img = Image.fromarray(bleed(colour, alpha).clip(0, 255).astype(np.uint8)).convert('RGBA')
    img.putalpha(Image.fromarray((alpha * 255).clip(0, 255).astype(np.uint8)))
    return img


def paste_leaf(canvas, normals, leaf, normal, centre, scale, angle, gain):
    """Stamps a turned, tinted leaf (and its normals) onto a spray."""
    w = max(8, int(leaf.width * scale))
    stamp = leaf.resize((w, w), Image.LANCZOS)
    arr = np.asarray(stamp, np.float32).copy()
    arr[..., :3] = np.clip(arr[..., :3] * gain, 0, 255)
    stamp = Image.fromarray(arr.astype(np.uint8), 'RGBA').rotate(angle, Image.BICUBIC, expand=True)
    n = np.asarray(normal.resize((w, w), Image.LANCZOS), np.float32) / 127.5 - 1
    rad = math.radians(angle)  # counter-clockwise
    nx = n[..., 0] * math.cos(rad) - n[..., 1] * math.sin(rad)
    ny = n[..., 0] * math.sin(rad) + n[..., 1] * math.cos(rad)
    turned = Image.fromarray(((np.stack([nx, ny, n[..., 2]], -1) + 1) * 127.5).clip(0, 255).astype(np.uint8))
    turned = turned.rotate(angle, Image.BICUBIC, expand=True, fillcolor=(128, 128, 255))
    pos = (int(centre[0] - stamp.width / 2), int(centre[1] - stamp.height / 2))
    canvas.alpha_composite(stamp, pos) if min(pos) >= 0 else canvas.paste(stamp, pos, stamp)
    normals.paste(turned, pos, stamp.getchannel('A').point(lambda a: 255 if a > 110 else 0))


def spray(leaves, size, seed, count, scale_range, twig, reach):
    rnd = random.Random(seed)
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    normals = Image.new('RGB', (size, size), (128, 128, 255))
    draw = ImageDraw.Draw(canvas)
    mid = size / 2
    anchors = []
    for i in range(count):
        a = rnd.uniform(0, math.tau)
        d = math.sqrt(rnd.random()) * size * reach
        anchors.append((mid + math.cos(a) * d, mid + math.sin(a) * d, a))
    if twig:
        for x, y, _ in anchors[::2]:
            bend = (mid + (x - mid) * 0.45 + rnd.uniform(-60, 60), mid + (y - mid) * 0.55 + rnd.uniform(-60, 60))
            draw.line([(mid, mid), bend, (x, y)], fill=(92, 70, 40, 255), width=max(2, size // 300), joint='curve')
    for i, (x, y, a) in enumerate(anchors):
        leaf, normal = rnd.choice(leaves)
        shade = 0.62 + 0.38 * (i / count)
        tint = np.array([shade * rnd.uniform(0.92, 1.1), shade, shade * rnd.uniform(0.85, 1.05)], np.float32)
        # Leaf tips point away from the twig.
        paste_leaf(canvas, normals, leaf, normal, (x, y), rnd.uniform(*scale_range), -math.degrees(a) - 90 + rnd.uniform(-35, 35), tint)
    arr = np.asarray(canvas, np.float32)
    return arr[..., :3], arr[..., 3] / 255, np.asarray(normals, np.float32)


def leaves():
    folder = SRC / 'LeafSet027'
    load = lambda kind, mode: np.asarray(Image.open(folder / f'LeafSet027_2K-JPG_{kind}.jpg').convert(mode), np.float32) / 255
    colour = load('Color', 'RGB')
    normal = load('NormalGL', 'RGB')
    opacity = load('Opacity', 'L')[..., None]

    # Early-summer greens, graded from the scan's yellow-green.
    grades = [(0.72, 0.98, 0.62), (0.55, 0.82, 0.55), (0.95, 1.1, 0.62), (0.66, 0.9, 0.66)]
    size = 1024
    atlas = Image.new('RGBA', (size * 2, size * 2))
    atlas_n = Image.new('RGB', (size * 2, size * 2), (128, 128, 255))
    singles = []
    for i, grade in enumerate(grades):
        c, n, a = maple_leaf(colour, normal, opacity, size, 40 + i)
        c = np.clip(c * np.array(grade, np.float32), 0, 255)
        img = rgba(c, a)
        nimg = Image.fromarray(n.clip(0, 255).astype(np.uint8))
        spot = ((i % 2) * size, (i // 2) * size)
        atlas.paste(img, spot)
        atlas_n.paste(nimg, spot)
        singles.append((img.resize((384, 384), Image.LANCZOS), nimg.resize((384, 384), Image.LANCZOS)))
        print('maple leaf', i)
    save(atlas, OUT / 'leaves' / 'maple_color.webp', 92)
    save(atlas_n, OUT / 'leaves' / 'maple_normal.webp', 90)

    def sheet(name, stamps, count, scale_range, twig, reach):
        out_c = Image.new('RGBA', (2048, 2048))
        out_n = Image.new('RGB', (2048, 2048), (128, 128, 255))
        for i in range(4):
            c, a, n = spray(stamps, 1024, 700 + i * 13 + count, count, scale_range, twig, reach)
            spot = ((i % 2) * 1024, (i // 2) * 1024)
            out_c.paste(rgba(c, a), spot)
            out_n.paste(Image.fromarray(n.astype(np.uint8)), spot)
        save(out_c, OUT / 'leaves' / f'{name}_color.webp', 90)
        save(out_n, OUT / 'leaves' / f'{name}_normal.webp', 88)
        print('spray', name)

    sheet('spray', singles, 46, (0.42, 0.66), True, 0.36)

    # Small oval leaves for clipped shrubs, cut from the heart of the same scan.
    oval = []
    for i, (cx, cy) in enumerate([(1030, 930), (985, 985), (1075, 880)]):
        crop = colour[cy - 110:cy + 110, cx - 70:cx + 70] * 255 * np.array(grades[(i + 1) % 4], np.float32)
        ncrop = normal[cy - 110:cy + 110, cx - 70:cx + 70] * 255
        c = np.asarray(Image.fromarray(crop.clip(0, 255).astype(np.uint8)).resize((160, 252), Image.LANCZOS), np.float32)
        n = Image.fromarray(ncrop.clip(0, 255).astype(np.uint8)).resize((160, 252), Image.LANCZOS)
        gx, gy = np.meshgrid(np.linspace(-1, 1, 160), np.linspace(-1, 1, 252))
        a = np.clip((1 - (np.abs(gx) / (0.97 * (1 - np.abs(gy) ** 1.7) ** 0.8 + 1e-3))) * 12, 0, 1)
        a[:, 78:82] = a[:, 78:82]
        img = Image.new('RGBA', (384, 384), (0, 0, 0, 0))
        img.paste(rgba(c, a.astype(np.float32)), (112, 66))
        nimg = Image.new('RGB', (384, 384), (128, 128, 255))
        nimg.paste(n, (112, 66))
        oval.append((img, nimg))
    sheet('shrub', oval, 120, (0.2, 0.34), False, 0.4)


def read_hdr(path):
    """Radiance .hdr (new-style run-length encoding) to an RGBE byte array."""
    data = path.read_bytes()
    head = data.index(b'\n\n') + 2
    end = data.index(b'\n', head)
    dims = data[head:end].split()
    h, w = int(dims[1]), int(dims[3])
    p = end + 1
    out = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        if data[p] != 2 or data[p + 1] != 2:
            raise ValueError('unsupported HDR encoding')
        p += 4
        for c in range(4):
            x = 0
            while x < w:
                n = data[p]
                p += 1
                if n > 128:
                    n -= 128
                    out[y, x:x + n, c] = data[p]
                    p += 1
                else:
                    out[y, x:x + n, c] = np.frombuffer(data, np.uint8, n, p)
                    p += n
                x += n
    return out


def environment():
    # Stored as an opaque PNG: colour in the top half, the shared exponent below.
    rgbe = read_hdr(SRC / 'rainforest_trail' / 'rainforest_trail_2k.hdr')
    exponent = np.repeat(rgbe[..., 3:4], 3, axis=2)
    sheet = Image.fromarray(np.concatenate([rgbe[..., :3], exponent], axis=0))
    (OUT / 'hdr').mkdir(parents=True, exist_ok=True)
    sheet.save(OUT / 'hdr' / 'forest.png', optimize=True)
    print('environment')


def main():
    # Rebuild only what this script owns; the Blender models live in assets/built.
    for folder in ('tex', 'models', 'leaves', 'hdr'):
        if (OUT / folder).exists():
            shutil.rmtree(OUT / folder)
    textures()
    models()
    subprocess.run(['node', str(ROOT / 'scripts' / 'simplify-rocks.mjs')], check=True)
    leaves()
    environment()
    total = sum(p.stat().st_size for p in OUT.rglob('*') if p.is_file())
    print(f'public/assets: {total / 1048576:.1f} MB')


main()
