# The Jade Creek

An interactive Three.js scene: a shallow creek in a Japanese woodland garden in early summer.

**[Visit the garden](https://jade-creek-garden.vercel.app)** (desktop browser with a good graphics
card; about 45 MB of assets before compression).

![The tea house beside the creek](previews/2-tea-house.jpg)

![The weathered veranda in late afternoon](previews/4-tea-house-close.jpg)

![The old cedar footbridge](previews/5-bridge-close.jpg)

![Blue dusk from the bridge](previews/3-blue-dusk.jpg)

Glide up the creek under a cedar bridge to a tea house, look around from the creek, the bridge or the
veranda, and move the slider from dappled afternoon to blue dusk.

## Open it on your own computer

On Windows, double-click `open-garden.cmd`. It starts a small local server and opens the garden in
your browser. Keep its window open while you visit. It needs Node.js and a browser with WebGPU or
WebGL 2. On other systems, run `npm install` and then `npm run dev`.

The scanned textures and models are separate files, so the realistic version cannot be opened by
double-clicking an HTML file. `jade-creek.html` is the earlier, lighter version (everything drawn in
code), which does open that way.

## Graphics

The garden is drawn with three.js's WebGPU renderer. Browsers without WebGPU get the same picture
through WebGL 2 automatically, with a longer wait while it loads.

On top of the garden it adds ambient occlusion (the soft shadows where things touch), shafts of
sunlight between the leaves, temporal anti-aliasing, bloom, and bounced light: green light under the
maples, warm light off the ground and the lamplit screens spilling onto the veranda.

The ripples are simulated: leaves drop from the maples every few seconds, and each splash, nodding
leaf and turn of the first maple leaf sends rings across the water that drift with the current,
bounce off the boulders and gather the light on the gravel below. Only the stretch of creek around
what you are looking at is simulated.

In the creek's reflections, things close to the water stay joined to their own image while the
treetops and sky swim in the ripples. Fireflies show in the water at dusk, and sunlight thrown up
off the surface plays in a moving net under the bridge and along the veranda.

To compare, add any of these to the address: `?webgl` (use WebGL 2), `?noao`, `?noshafts`, `?notaa`,
`?nobounce`, `?noripples`, `?noglints` (no light thrown up off the water).

## Controls

| Action | Mouse / keyboard | Touch |
| --- | --- | --- |
| Look around | Drag | Drag |
| Move along the current spot | Scroll, or W / S | Pinch |
| Turn | A / D or arrow keys | Drag |
| Change viewpoint | Creek, Bridge, Veranda buttons | Same |
| Time of day | Slider | Slider |
| Hide the controls | H | |

## Work on it

```powershell
npm install
```

```powershell
npm run dev
```

```powershell
npm run build
```

`npm run build` writes the site to `dist/` (serve that whole folder). `node scripts/make-artifact.mjs`
then writes `publish/the-jade-creek.html` and `publish/files.json`, used to publish the claude.ai page.
Adding `?debug` to the address exposes `window.__garden` for jumping to a view or a moment in the glide.

### The Blender models

The tea house and bridge are modelled in code for Blender 5.x (`blender/`). Soft shadow, weather
exposure and moss growth are baked into their vertices, and the result is exported to
`public/assets/built/`. To change them, edit the Python files and run:

```powershell
npm run models
```

This runs Blender in the background and also saves `blender/jade-garden.blend` for viewing. Set the
`BLENDER` environment variable if Blender is installed somewhere unusual. The web materials that
weather these models are in `src/scene/weathered.js`.

### Bounced light

The bounced light is measured ahead of time at 3,120 points around the garden, for each of the four
times of day the slider is built from, and stored in `public/assets/gi/probes.json`. After moving or
recolouring anything, or changing the light in `src/atmosphere.js`, measure it again (needs Chrome or
Edge with WebGPU; takes a few minutes at most):

```powershell
npm run light
```

Set the `CHROME` environment variable if the browser is somewhere unusual. Where the points stand is
set in `src/core/probes.js`.

### Assets

`public/assets/` holds the web-ready files. To rebuild them from scratch (downloads about 145 MB into
`assets-src/`, then needs Python with Pillow and numpy):

```powershell
npm run assets
```

## Where things live

| Path | Contents |
| --- | --- |
| `src/core/layout.js` | Creek outline, depth, boulders, current, bridge, tea house and path positions |
| `src/core/tsl.js` | Shared shader values, noise, dappled sunlight, caustics, light off the water, floating-leaf shadows |
| `src/core/shading.js` | Materials: scanned stone, wet stone, moss, weathering, wind, leaf glow |
| `src/core/probes.js` | Bounced light: where it is measured and how surfaces read it |
| `src/tools/bake.js` | The measuring itself, run by `npm run light` |
| `src/core/assets.js` | Loading of textures, models, leaves and the forest panorama |
| `src/scene/water.js` | Water surface, reflections, current around rocks, drifting bubbles |
| `src/scene/ripples.js` | The simulated rings on the water |
| `src/scene/leaf.js` | The maple leaf, its companions and the falling leaves |
| `src/scene/` | Stones, ground, bridge, tea house, lantern, plants, sky and fireflies |
| `blender/` | Tea house, roof and bridge models, vertex baking and export |
| `src/render/pipeline.js` | Caustics, reflection, ambient occlusion, sun shafts, anti-aliasing, bloom, colour grade |
| `src/atmosphere.js` | Time-of-day keyframes |
| `src/camera.js` | Opening glide and viewpoints |
| `src/audio.js` | Synthesised water, leaves and cicadas |
| `scripts/` | Asset download and processing, rock mesh lightening, light measurement, publishing step |

## Where the scans come from

All are released as CC0 (public domain).

- [Poly Haven](https://polyhaven.com): `rock_moss_set_01`, `rock_moss_set_02`, `boulder_01`, `moss_01`,
  `fern_02`, `shrub_sorrel_01`, `ganges_river_pebbles`, `river_small_rocks`, `mossy_rock`,
  `forest_leaves_02`, `trident_maple_bark`, `japanese_cedar_bark`, `weathered_brown_planks`,
  `dark_wooden_planks`, `grey_roof_tiles`, `plastered_wall`, `tatami_mat`, `rainforest_trail`.
- [ambientCG](https://ambientcg.com): `LeafSet027`. Its leaf surface is reshaped into Japanese maple
  leaves by `scripts/process-assets.py`.

`boulder_01` was downloaded but is not used: the creek boulders keep their own shapes (the current
is calculated around them) and wear the `mossy_rock` surface instead.

Shoji paper, the hanging scroll, ripples and all sound are generated in code.
