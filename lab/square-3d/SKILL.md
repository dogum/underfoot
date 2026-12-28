---
name: square-to-3d
description: Turn a square of the United States (0.3 to 5 km a side) into a realistic 3D scene from free public data - terrain, aerial photo, every tree, buildings, roads, rivers - as a .glb plus a page to fly and walk through. Use when someone asks for a place, map area or set of coordinates "in 3D", a 3D model of real terrain, or a scene of a named US location.
---

# A square of the map in 3D

Everything lives in `lab/square-3d/` of the underfoot repo. No keys or accounts. Run from the repo root.

## Steps

1. **First time only:** `npm install` at the root, then `npm install --prefix lab/square-3d`.
2. **Find the centre.** Use the coordinates given. For a place name, look it up and say which place you took. Aim the centre at what matters (the valley floor, the confluence), since the square is centred on it.
3. **Pick the size.** 2 to 3 km suits most places, 1 to 2 km a city, 4 to 5 km open mountains.
4. **Build:**

   ```bash
   lab/square-3d/make.sh --at 37.747,-119.592 --km 3 --name "Yosemite Valley" --page
   ```

   About 45 seconds the first time, or two minutes where there is lidar to read, and 15 to 60 after that. It writes `out/<name>.glb` (any 3D program), `out/<name>.json` (what is in it) and, with `--page`, `out/<name>.html` (one file, opens with a double click).
5. **Read the log.** Lines that change what you should tell the person:
   - `no land-cover map today`: conifer or broadleaf is a guess. Run it again later.
   - `country out to ... missing`: a ring of the surroundings failed to load, so it is coarser there. Run it again.
   - `lidar: ...`: which surveys were read, and how many buildings have their real shape. With no such line every roof is a guess from the outline.
   - `no NAIP photo covers the whole square`: outside the lower 48, or on the coast. Move or shrink the square.
6. **Look at it before saying it worked.** Start `node lab/square-3d/serve.mjs` and run `node lab/square-3d/shots.mjs <name> <folder>`, then open the pictures. Check for black patches, trees in water, and buildings floating or buried.
7. **For someone on a phone**, who can't open the page: `node lab/square-3d/film.mjs <name> out.mp4 "<stops>"` makes a video with sound. The header of the file explains the stops. Draft it at `SIZE=640x360` first and check that the camera never goes through a hill or a building.
8. **Hand over** the pictures and the file, with the counts from the `.json` and the limits below that apply.

To let a person choose the square themselves, start `serve.mjs` and give them http://127.0.0.1:8790. The page shows each source as it's read, and says so when one is missing.

## Say these plainly

- Measured: ground shape, tree positions and heights, building outlines, road routes, where a waterfall is and how far it drops, the photo's colours, the sun's place in the photo. With lidar also roof shapes, building heights, bridge decks, arches and cables.
- Guessed: building heights where `counts.guessed` says so, every wall's colour and windows, the exact species of a tree, anything under a tree or a bridge, how much water a stream carries.
- Cliffs are stretched from a photo taken from above, with grain added.

## When changing the code

`make.sh` with no arguments type checks and builds. `npx vitest run --config lab/square-3d/vitest.config.ts` runs the unit tests. `node lab/square-3d/try.mjs` drives the picker and every control in a real browser (needs `serve.mjs` running). `README.md` says where each part lives.
