# Square to 3D

Pick a square on the map, get it back as a 3D scene you can fly over and walk through. Free public data, no keys. It is part of Underfoot but separate from the app: it has its own `package.json`, and shares no code with `src/`.

```bash
npm install && npm install --prefix lab/square-3d
npm run square                        # build, then open http://127.0.0.1:8790 and pick a square
npm run square:check                  # type check, build and unit tests
```

Or without the map: `lab/square-3d/make.sh --at 39.3235,-77.7335 --km 3 --name "Harpers Ferry" --page`. `SKILL.md` is the same routine written for an agent.

## What goes in

| Part | Source | Detail |
|---|---|---|
| Ground | USGS 3DEP | 2049 × 2049 heights over the square, 1.5 m apart at 3 km |
| Photo | USDA NAIP through Microsoft Planetary Computer | 0.6 m, newest flight with leaves on |
| Buildings, bridges and trees, measured | USGS 3DEP lidar from the public archive on AWS | roof shapes, decks, arches, cables and crowns on a 0.5 m grid, wherever a survey has been flown |
| Trees, elsewhere | Meta and WRI canopy height map v2, positions refined on NAIP's near-infrared | one tree per crown |
| Conifer or broadleaf | USGS NLCD 2021, then near-infrared within each class | |
| Building outlines | FEMA USA Structures, OpenStreetMap | with heights where recorded, for places without lidar |
| Roads, trails, rail, rivers, streams | OpenStreetMap through OpenFreeMap | a stream that goes off a cliff becomes a waterfall |
| Just outside the square | 3DEP, NAIP, OpenStreetMap water, canopy heights | a sharp belt out to twice the square's width, with trees for the first 700 m |
| Country to the horizon | 3DEP and USGS imagery tiles, coarser | out to 16 times the square's width |

## How it works

1. `src/sources.ts` reads each source for the square and puts it on one grid in metres (`src/frame.ts`).
2. `src/cloud.ts` picks the lidar surveys that cover the square, newest first, and reads their points in four threads into two height pictures (`src/lidar.ts`): the highest thing the laser touched, and the highest thing it couldn't get through. Without a survey the steps below fall back to the map and the canopy heights.
3. `src/roofs.ts` finds the flat pieces of each roof in the second picture, `src/borders.ts` and `src/outline.ts` trace each piece as a clean polygon, and `src/shell.ts` puts walls between them. `src/spans.ts` finds bridge decks and the steel over them, `src/ruins.ts` finds old piers left in a river when their bridge is gone, `src/steel.ts` fills in what hangs from it, and `src/crossings.ts` reads the paint off the photo.
4. `src/trees.ts` finds crowns, and `src/grove.ts` keeps the ones that are green and stand on ground a tree can hold. The sun's place comes from the shadows. `src/species.ts` splits conifers from broadleaf.
5. `src/relight.ts` takes the morning's shadows out of the photo, and bridges and boats off wide rivers. `src/streams.ts` lays streams in their beds and finds the waterfalls.
6. `src/terrain.ts` fits triangles to the ground, finer beside roads and buildings. Lost relief goes into a normal map.
7. `src/town.ts`, `src/woods.ts`, `src/land.ts` and `src/country.ts` turn it all into geometry, and `src/glb.ts` writes one `.glb`.
8. `view/` draws it: the photo with its own daylight divided out so any hour can light it, cards for near trees, pictures of those trees for far ones, sky, shadows and haze. `view/crowns.ts` holds the five tree shapes, `view/grass.ts` the grass, ferns and stones that follow you around, `view/water.ts` streams, falls and spray. After sunset windows and street lamps come on under a moon.
9. `view/hear.ts` and `view/ears.ts` work out what there is to hear at a spot: how far the water is and how fast it falls, how many trees stand around and of which kind, roads, houses, the hour. `view/sound.ts` makes it from filtered noise and sine waves, so there are no recordings to download. It is off until the Sound button is pressed.

While it builds, `src/steps.ts` turns each layer into something small as soon as it has been read, `serve.mjs` passes it on, and `view/progress.ts` draws it in the square: roads, the photo, the ground, the laser survey filling in as its points arrive, every tree, every building. The clock is the real one. Then the page moves into the scene from straight above.

The sources are read once. After that the `.glb` is all the page needs, and `.cache` can be deleted; it only makes a rebuild quicker.

Some surveys are not in the AWS archive, Yosemite's among them. USGS has those as LAZ tiles: `node lab/square-3d/tile.mjs <file.laz> ...` turns each into a height picture in `.cache/lidar`, which any square touching it will use. The LAZ can go after that.

`shots.mjs`, `clips.mjs` and `try.mjs` take pictures, record sound and click through everything in a real browser. `film.mjs` flies a path you give it and saves a video with the scene's own sound (needs ffmpeg).

## Limits

- US only. NAIP covers the lower 48.
- Up to 5 km a side: without lidar that took 94 seconds from nothing, 1.7 GB of memory and a 77 MB file on an M1. Bigger squares spread the same detail thinner, so 2 to 3 km looks best.
- Downloads are kept in `.cache`, 3 GB at most, the least recently used deleted first (`--cache-mb` changes it).
- Lidar covers most of the lower 48 but not all of it, and surveys are up to 15 years old. A house built since then gets its outline from the map and a guessed height. Walls and windows are always invented.
- Cliffs come from a photo taken from above, so each pixel is stretched down the wall and grain fills it in.
- From the air it looks close to a photo. At eye level it looks like a good game: the photo is 0.6 m a pixel, and grass, ferns, stones, fallen needles and bark are drawn, not measured.
- The birds and owls are invented songs, not the species that live there.
- The laser looks down, so the line of an arch or a cable is measured, and hangers, bracing and piers are filled in by rule. Without lidar a bridge is a plain deck. Tunnels and overhangs are missing.
- Under dense trees the laser reads the branches, so a house there keeps the map's height and a plain roof. In Yosemite Valley that's most of the cabins.
- A bridge that runs under trees, a roof or another road is only measured where the sky can see it. The deck is carried on level through the rest, and a footbridge that's wholly under trees goes straight from bank to bank.
- Old bridge piers and mooring posts are told from boulders by a level top and straight sides, at least 2.8 m high, and have to show in the photo too. Lower or narrower ones are left out. A boat that was in the same place for both can pass for one: there's one like that off Lower Manhattan.
- A bridge's paint is the nearest of four usual colours to what the photo shows, or grey when it shows none. Pittsburgh's Fort Duquesne Bridge is yellow and comes out grey.
- Waterfalls always run, whatever the season. How wide they are is a guess from the size of the stream.
- The river is flat colour and ripples over the photo. Water outside the square is only the photo.
- The NLCD server drops requests at times. The build retries, then guesses species from the photo and says so under Sources.
