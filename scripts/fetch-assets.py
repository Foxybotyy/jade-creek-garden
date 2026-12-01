"""Downloads the scanned CC0 assets the garden uses into assets-src/<asset>/.

Poly Haven (polyhaven.com) files are checked against the checksums its API publishes.
Usage: python -I scripts/fetch-assets.py
"""
import hashlib
import io
import json
import pathlib
import urllib.request
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent / 'assets-src'
AGENT = {'User-Agent': 'garden-asset-fetch/1.0'}

MODELS = ['rock_moss_set_01', 'rock_moss_set_02', 'boulder_01', 'moss_01', 'fern_02', 'shrub_sorrel_01']
TEXTURES = ['ganges_river_pebbles', 'river_small_rocks', 'mossy_rock', 'forest_leaves_02', 'trident_maple_bark',
            'japanese_cedar_bark', 'weathered_brown_planks', 'dark_wooden_planks', 'grey_roof_tiles',
            'plastered_wall', 'tatami_mat']
HDRIS = ['rainforest_trail']
CUTOUTS = ['moss_01', 'fern_02', 'shrub_sorrel_01']
LEAF_ZIP = ('LeafSet027', 'https://ambientcg.com/get?file=LeafSet027_2K-JPG.zip')


def read(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=180) as r:
        return r.read()


def safe_path(folder, name):
    target = (folder / name).resolve()
    if not target.is_relative_to(folder.resolve()):
        raise ValueError(f'unsafe file name: {name}')
    return target


def fetch(folder, name, info):
    target = safe_path(folder, name)
    if target.exists() and hashlib.md5(target.read_bytes()).hexdigest() == info['md5']:
        return target.stat().st_size
    if not info['url'].startswith('https://dl.polyhaven.org/'):
        raise ValueError(f'unexpected download host: {info["url"]}')
    data = read(info['url'])
    if hashlib.md5(data).hexdigest() != info['md5']:
        raise ValueError(f'checksum mismatch for {name}')
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return len(data)


def files_of(asset):
    return json.loads(read(f'https://api.polyhaven.com/files/{asset}'))


def main():
    total = 0
    for asset in MODELS + TEXTURES + HDRIS:
        folder = ROOT / asset
        folder.mkdir(parents=True, exist_ok=True)
        listing = files_of(asset)
        wanted = []
        if asset in MODELS:
            gltf = listing['gltf']['2k']['gltf']
            wanted.append((gltf['url'].rsplit('/', 1)[1], gltf))
            wanted.extend(gltf.get('include', {}).items())
            if asset in CUTOUTS:
                # The leaf cut-out mask is published beside the glTF, not inside it.
                item = listing['Alpha']['2k']['png']
                wanted.append((f'textures/{asset}_alpha_2k.png', item))
        elif asset in TEXTURES:
            for kind in ('Diffuse', 'nor_gl', 'arm'):
                if kind in listing:
                    item = listing[kind]['2k']['jpg']
                    wanted.append((item['url'].rsplit('/', 1)[1], item))
        else:
            item = listing['hdri']['2k']['hdr']
            wanted.append((item['url'].rsplit('/', 1)[1], item))
        size = sum(fetch(folder, name, info) for name, info in wanted)
        total += size
        print(f'{asset:26s} {len(wanted)} files  {size / 1048576:6.1f} MB', flush=True)

    name, url = LEAF_ZIP
    folder = ROOT / name
    folder.mkdir(parents=True, exist_ok=True)
    data = read(url)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        for member in archive.infolist():
            if member.is_dir() or not member.filename.lower().endswith(('.jpg', '.png')):
                print(f'  skipped {member.filename}')
                continue
            safe_path(folder, member.filename).write_bytes(archive.read(member))
    total += len(data)
    print(f'{name:26s} zip      {len(data) / 1048576:6.1f} MB')
    print(f'downloaded {total / 1048576:.1f} MB into {ROOT.name}/')


main()
