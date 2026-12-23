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
| Just outside the square | 3DEP, NAIP, OpenStreetMap water, canopy heights | a sharp belt out to twice the square's width, with trees for the first 700 m |
| Country to the horizon | 3DEP and NAIP, coarser | out to 16 times the square's width |

## How it works

1. `src/sources.ts` reads each source for the square and puts it on one grid in metres (`src/frame.ts`).
2. `src/trees.ts` finds crowns in the height map, shifts it to fit the photo, and works out where the sun stood from the shadows. `src/species.ts` splits conifers from broadleaf.
3. `src/terrain.ts` fits triangles to the ground, finer beside roads and buildings. Lost relief goes into a normal map.
4. `src/town.ts`, `src/woods.ts` and `src/land.ts` turn it all into geometry, and `src/glb.ts` writes one `.glb`.
5. `view/` draws it: the photo with its own daylight divided out so any hour can light it, cards for near trees, pictures of those trees for far ones, sky, shadows and haze. `view/crowns.ts` holds the five tree shapes, and `view/grass.ts` the grass, ferns and stones that follow you around.
6. `view/hear.ts` and `view/ears.ts` work out what there is to hear at a spot: how far the water is and how fast it falls, how many trees stand around and of which kind, roads, houses, the hour. `view/sound.ts` makes it from filtered noise and sine waves, so there are no recordings to download. It is off until the Sound button is pressed.

`shots.mjs`, `clips.mjs` and `try.mjs` take pictures, record sound and click through everything in a real browser.

## Limits

- US only. NAIP covers the lower 48.
- Up to 5 km a side: that took 94 seconds from nothing, 1.7 GB of memory and a 77 MB file on an M1. Bigger squares spread the same detail thinner, so 2 to 3 km looks best.
- Downloads are kept in `.cache`, 3 GB at most, the least recently used deleted first (`--cache-mb` changes it).
- Building heights are guessed from the footprint when nobody recorded one. Walls and windows are always invented.
- Cliffs come from a photo taken from above, so each pixel is stretched down the wall and grain fills it in.
- From the air it looks close to a photo. At eye level it looks like a good game: the photo is 0.6 m a pixel, and grass, ferns, stones, fallen needles and bark are drawn, not measured.
- The birds and owls are invented songs, not the species that live there.
- Bridges are plain decks. Overhangs, tunnels and arches don't exist in a height map.
- The river is flat colour and ripples over the photo. Water outside the square is only the photo.
- The NLCD server drops requests at times. The build retries, then guesses species from the photo and says so under Sources.
