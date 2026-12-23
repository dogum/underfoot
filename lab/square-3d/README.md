# Square to 3D

An experiment: pick a square on the map, get it back as a 3D scene you can fly over and walk through. Free public data, no keys. It is separate from the app: its own `package.json`, and nothing in `src/` changed.

```bash
npm install && npm install --prefix lab/square-3d
lab/square-3d/make.sh                 # type check and build
node lab/square-3d/serve.mjs          # then open http://127.0.0.1:8790 and pick a square
```

Or without the map: `lab/square-3d/make.sh --at 39.3235,-77.7335 --km 3 --name "Harpers Ferry" --page`. `SKILL.md` is the same routine written for an agent.

## What goes in

| Part | Source | Detail |
|---|---|---|
| Ground | USGS 3DEP | 2049 × 2049 heights over the square, 1.5 m apart at 3 km |
| Photo | USDA NAIP through Microsoft Planetary Computer | 0.6 m, newest flight with leaves on |
| Trees | Meta and WRI canopy height map v2, positions refined on NAIP's near-infrared | one tree per crown |
| Conifer or broadleaf | USGS NLCD 2021, then near-infrared within each class | |
| Buildings | FEMA USA Structures, OpenStreetMap | outlines; heights where recorded |
| Roads, trails, bridges, water | OpenStreetMap through OpenFreeMap | |
| Country to the horizon | 3DEP and NAIP, coarser | 8 times the square each way from the centre |

## How it works

1. `src/sources.ts` reads each source for the square and puts it on one grid in metres (`src/frame.ts`).
2. `src/trees.ts` finds crowns in the height map, shifts it to fit the photo, and works out where the sun stood from the shadows. `src/species.ts` splits conifers from broadleaf.
3. `src/terrain.ts` fits triangles to the ground, finer beside roads and buildings. Lost relief goes into a normal map.
4. `src/town.ts`, `src/woods.ts` and `src/land.ts` turn it all into geometry, and `src/glb.ts` writes one `.glb`.
5. `view/` draws it: the photo with its own daylight divided out so any hour can light it, cards for near trees, pictures of those trees for far ones, sky, shadows and haze.

## Limits

- US only. NAIP covers the lower 48.
- Building heights are guessed from the footprint when nobody recorded one. Walls and windows are always invented.
- Cliffs come from a photo taken from above, so each pixel is stretched down the wall and grain fills it in.
- From the air it looks close to a photo. At eye level it looks like a good game: the photo is 0.6 m a pixel, and grass and bark are drawn.
- Bridges are plain decks. Overhangs, tunnels and arches don't exist in a height map.
- The river is flat colour and ripples over the photo. Water outside the square is only the photo.
- The NLCD server drops requests at times. The build retries, then guesses species from the photo and says so under Sources.
