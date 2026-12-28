# Roadmap

Underfoot answers one question well today: *what is on the ground here?* The roadmap widens that in five directions, delivered as six milestones. A seventh, M7, takes the same answers to AI agents and scripts. Each milestone ends with something you can open and use, and each item ships as its own pull request.

![Five tracks: Learn, Pocket, Now, Read the ground, History and scale](assets/roadmap-tracks.png)

| Track | What it adds |
|---|---|
| **Learn** | The app shows where it's unsure, people mark calls right or wrong, and the weights improve from those marks |
| **Pocket** | A public site that works on a phone in the field: live GPS, route reports, share cards |
| **Now** | Answers that know today's date: snow on the ground, recent rain, the newest satellite pass |
| **Read the ground** | Better coverage outside the US, trafficability for foot and vehicles, whole areas instead of points |
| **History + scale** | How a spot changed over the years, and hundreds of points at once |

---

## M0 · Foundation ✅

The single-file app became this repository: Vite + TypeScript modules, unit and browser tests, CI, GitHub Pages, and an offline single-file build. Behaviour is identical to the last single-file version.

---

## M1 · Go public ✅

A live site you can send to someone, useful on a phone in the field. Released as 1.1.0.

- **Publish.** The site at [dogum.github.io/underfoot](https://dogum.github.io/underfoot/), CI on every push, Pages from `main`, 1.0.0 with `underfoot.html` attached. Long lines keep their shape in links ([#18](https://github.com/dogum/underfoot/pull/18)).
- **Follow the trail** ([#12](https://github.com/dogum/underfoot/pull/12)). A line that runs along a mapped path or road is matched to it. Path along ten Park Service trails went from 8% to 99.8% of stations (the target was 90%); along three hikers' GPS tracks, from 2–7% to 87–94% (target 75%). The demo line is unchanged. Rivers crossed on a bridge are crossed on the deck ([#15](https://github.com/dogum/underfoot/pull/15)).
- **Here** ([#19](https://github.com/dogum/underfoot/pull/19)). Live GPS: the newest fix is read with the last 200 m of fixes behind it, so on a trail it names the trail. It re-reads when the fix moves farther than its accuracy. Rec keeps the walk; location turned off gets a plain message. Tested with emulated geolocation.
- **Route surface report** ([#20](https://github.com/dogum/underfoot/pull/20)). A card above the transect and `route_report` in the GeoJSON. Lengths add up to the line and crossings match the transect, both checked in the browser suite. Crossings count their mapped width.
- **Share card** ([#21](https://github.com/dogum/underfoot/pull/21)). A 1200 × 630 JPEG of about 150 KB (the target was under 400 KB), with the link that reopens the sounding. The share sheet on a phone; download and copy the link on a desktop.

---

## M2 · Learning loop ✅

Underfoot shows where it's unsure, takes your right and wrong marks, and fits its weights to them. Released as 1.2.0.

- **Doubt map** ([#24](https://github.com/dogum/underfoot/pull/24)). Each station scores how close its call is and how many of the sources with an opinion lean another way. Stations at 0.5 or more get a halo on the map, a mark on the transect's doubt band, and the reason in words. The quay and snow-on-rock fixtures light up (0.57 and 0.50) while the reservoir and rooftop stay at 0.00. The real Aletsch spot lights at exactly 0.50. Lines that follow three trails have none of 156 stations lit.
- **Walk check list** ([#25](https://github.com/dogum/underfoot/pull/25)). The five most doubtful spots, 40 m or more apart, in walking order, opened from the route card. Each one links back to its station, in the app and in the GPX waypoints it exports (`at=`). The GPX keeps GPX 1.1's schema order and reads back into Underfoot; it hasn't yet been tried in Gaia, OsmAnd or on a Garmin.
- **Right / wrong marks** ([#26](https://github.com/dogum/underfoot/pull/26)). Right, wrong (what's really there) or not sure, and how you know, kept in IndexedDB with all eight sources' readings. Marks survive reloads, and the Marks menu lists, edits, deletes and exports them. The browser suite checks that no request carries one.
- **Local refit** ([#27](https://github.com/dogum/underfoot/pull/27)). Weights and N_eff fitted to your marks, pulled toward the defaults and kept inside the sliders' range. In a synthetic world where the photo is right 90% of the time and land cover 50%, the fit recovers it: photo 1.00 → 1.78, land cover 0.75 → 0.53. The dialog shows before and after on held-out marks, and Reset restores the defaults exactly (max |Δp| = 0 in the browser).

---

## M3 · Community weights · built, switched off

Everyone's marks can improve everyone's weights, without anyone sharing where they walk. Every piece is built and tested. The store waits to be switched on until there are walkers to fill it ([community.md](community.md)). Released as 1.3.0.

- **The fit** ([#32](https://github.com/dogum/underfoot/pull/32)). One set of weights from many people's marks. Each browser counts as 10 marks at most; no weight moves more than 15% a round, and only with more people's held-out marks for the move than against; a round needs 5 people, and is published only if it does better on held-out marks and no worse on the engine's 18 fixtures. One person with 1,000 rigged marks among 30 honest people can't move the weight they push. The limit: the same marks posing as five people got two rounds before the gate stopped them.
- **Share** ([#33](https://github.com/dogum/underfoot/pull/33)). *Marks ▸ Share* lists every field that leaves the browser; the exact points go only if ticked. With the store off it saves the batch as a file.
- **The store** ([#34](https://github.com/dogum/underfoot/pull/34)). A Supabase table the public can only insert into, with checks and a daily limit per browser. It hasn't run against a live database yet; a test holds its columns and values to the app's.
- **The refit** ([#35](https://github.com/dogum/underfoot/pull/35)). `npm run community` runs one round and writes the next `model/weights.json` and a changelog entry. A monthly workflow (weekly once marks grow) opens a pull request when a round passes.
- **In the app** ([#36](https://github.com/dogum/underfoot/pull/36)). The newest published weights, your own refit first, with the version named in the ledger.

**Done when**, so far:

- *A contribution round-trips end to end.* In code, yes: marks → the rows Share sends → the refit job → new weights → the fusion that uses them. Over HTTP, against stand-ins: sharing to a stand-in store, and loading a newer `weights.json` from the site. The live store is the one leg left, for the switch-on.
- *A poisoned batch from one contributor can't move any weight past its cap.* Yes, in the unit tests: no weight moves past the 15% step in any round, and the weight the poisoner pushed doesn't move at all.
- *The README's privacy statement matches what's stored, field for field.* Yes, and a test keeps it that way. It caught that right/wrong wasn't named.

---

## M4 · Now ✅

Answers that know what day it is. Released as 1.4.0.

- **Today layer** ([#38](https://github.com/dogum/underfoot/pull/38)). Open-Meteo's model at each station: snow depth, soil moisture, rain over three days, snowfall over a week. Fresh snow (3 cm or more, some fallen in the last week) lies on top of the ground: the answer is snow with a probability from the depth (61% at 3 cm, 85% at 30 cm), and what's underneath comes second. Snow with none fallen only leans, wet soil leans to wetland, and rain is shown but not counted. With nothing to say, Today stays out of the fusion; the trail benchmark is identical.
- **Newest satellite pass** ([#39](https://github.com/dogum/underfoot/pull/39)). The Sentinel-2 scene class at each station's 20 m pixel, from the newest pass with a clear view, found through Earth Search and read from the cloud-optimised GeoTIFF with two range requests. Cloud, shadow and dark pixels abstain and the station tries an older pass, up to four. Full weight to 10 days old, none at 60. After a clear pass that saw no snow, the model's snow counts only if more has fallen since. The Park Service trail lines are unchanged; one hiker track's top-two share drops from 100% to 96%.

**Done when:**

- *A lawn under fresh snow is called snow with the map's grass as runner-up, and the chips show source and time.* Yes, as an engine fixture, and in the browser over Cook's Meadow with Open-Meteo stood in by 12 cm of snow (snow, then grass). A line under the chips names Open-Meteo, the local time and how far the model's grid cell is.
- *The imagery panel shows the pass date and class, reads take under two seconds, and a cloudy pixel abstains.* Yes. About a second for a point in my runs. The Merced River had no clear view on four passes back to 27 September, and the source said nothing.
- Not tested: soil moisture as evidence against real wetlands. The 0.3 threshold is a judgement, and no validation spot sits on a wetland that was wet on the day.

---

## M5 · Read the ground ✅

Better outside the US, how passable the ground is, and whole areas instead of points. Released as 1.5.0.

- **Places abroad** ([#42](https://github.com/dogum/underfoot/pull/42)). A yardstick that can be rerun: 36 places outside the lower 48, six per continent, labelled from imagery before the engine ran (`npm run spots`). It replaced the 1.0.0 "3 of 6 abroad", whose coordinates weren't kept.
- **World cover** ([#43](https://github.com/dogum/underfoot/pull/43)). Impact Observatory's 10 m land cover wherever NLCD has no class, read as a mixture. On the 36 places: 24 → 26 right, 19 → 23 on the best label, 30 → 33 in the top two. It fixed four and broke two (the Kalahari and Kakadu, where it says rangeland).
- **Overhead** ([#44](https://github.com/dogum/underfoot/pull/44)). A line under the answer for what's above the surface it names: a roof, tree canopy or open sky. Option A of the surface-or-cover question; two answers per station wait until marks ask for it.
- **Go / slow / no-go** ([#45](https://github.com/dogum/underfoot/pull/45)). Foot, ATV and truck at every station: a band each under the transect, a *Getting across* panel with every factor, the line summed on the route card. Walking times fall inside four of five Park Service posted ranges ([mobility.md](mobility.md)).
- **Field maps read the ground where each cell is** ([#46](https://github.com/dogum/underfoot/pull/46)). Each 2 m cell takes the NLCD, World cover and satellite pixels under it, not the station's. Cells agree with soundings at 181 of 200 spots, up from 175.
- **Area mode** ([#47](https://github.com/dogum/underfoot/pull/47)). Outline a lot: tiles of field maps cover it, and it reads as acres per class, a mosaic on the map, GeoJSON and CSV.

**Done when:**

- *The places abroad improve without any US answer changing, and the source is credited on the map.* Yes: 24 → 26 of 36, the trail benchmark identical, and the map credits World cover while it's in the answer.
- *The mobility model is documented with its assumptions, each preset gives sensible results on the demo line, and every factor in a station's rating is visible.* Yes. On the demo line, on foot is blocked where the line wades the Merced, an ATV also inside the gallery it starts in, and a truck by forest and footpaths. The panel lists every factor.
- *The class areas sum to the polygon's area within 1%, and a 5-acre lot finishes in under a minute.* Yes: exactly, by construction (the cells alone within 0.06%), and 5.2 s from cold on the live network.
- Added in the plan: *field cells agree with soundings at 90% or more of 200 spots.* 91%.
- Not done: vehicle speeds have nothing to check them against; the climb out of the Grand Canyon on Bright Angel runs short of the Park Service's time; and acres weighted by probability give doubt a little area (3% cropland in Yosemite Valley).

---

## M6 · History + scale ✅

How a spot changed over the years, and hundreds of points at once. Released as 1.6.0.

- **Imagery classifier v4** ([#49](https://github.com/dogum/underfoot/pull/49)). Added to the plan: the prototype time machine read a factory's white roof as bare ground until 2024. Refitted with flat roofs, construction ground, 18 regions abroad and older captures of the same points, and three shape features.
- **Doubt counts a split source** ([#51](https://github.com/dogum/underfoot/pull/51)). A source torn between two classes that both lead the call now counts against it. The quay fixture the refit left unlit rises to 0.40, still under the bar.
- **Time machine** ([#52](https://github.com/dogum/underfoot/pull/52)). A panel under the answer with every distinct picture Esri's Wayback archive holds of the spot, each read by the classifier, smoothed across the years, with a change flagged between the two captures either side of it. Any picture can be shown on the map.
- **Terrain abroad from Terrain Tiles** ([#54](https://github.com/dogum/underfoot/pull/54)). Added to the plan: Open-Meteo's free tier counts every elevation sample, and the first 500-point batch met 121 refusals. AWS's Terrain Tiles (30 m, keyless) replace it outside the US, with Open-Meteo kept as the fallback. The 36 places abroad give the same calls.
- **Batch points** ([#55](https://github.com/dogum/underfoot/pull/55)). Up to 1,000 points from a CSV, GPX waypoints or GeoJSON, read in groups of neighbours, listed least sure first, exported as CSV and GeoJSON with the file's own columns, and kept across a closed tab.

**Done when:**

- *Flat roofs read as building more often without the US regions getting worse.* Yes. Scored on metros the fit never saw, flat roofs read building 57% of the time (v3: 21%), and v3's own regions, each held out in turn, went from 0.490 to 0.535 balanced accuracy (log-loss 1.54 → 1.41). Roofs over 60,000 sq ft are the hard part: 47%, with 27 of 72 still reading bare.
- *A known cleared-then-built site shows the change in the right year, and the chart only uses releases whose imagery actually differs.* Yes at Giga Texas: bare ground → building between November 2020 and January 2022. Of 10 changes labelled at six places, 5 are flagged, 4 of them between the right two captures, and nothing is flagged at five places that didn't change ([validation.md](validation.md#time-machine-scriptsvalidate-yearsmjs)). Only the releases that changed the tile are asked about (11 to 20 of 197), and each bar is a distinct capture date.
- *500 points complete without errors or rate-limit failures, and resuming after a closed tab picks up where it left off.* Yes: 500 points in 25 places, half abroad, in 43 s on the live network, with no request refused or failed and every source answering. In the browser suite a tab closed after 20 of 60 points offers the batch back, and *Resume* reads the other 40 and keeps the first 20 as they were.
- Not done: half the labelled changes go unflagged (SoFi's roof isn't certain enough to flag, and Amazon HQ2's parking lot already read building before the dig), and 24 of 421 unchanged calibration points (5.7%) get a false flag. The quay 3 m inside a mapped river has been a miss since the refit (water 71%, unlit). Open-Meteo's pacing is counted in one tab, so two tabs reading batches at once can still meet its limits.

---

## After M6 · The phone ✅

Not on the plan. On the first look at the live site on an iPhone, the answer had about 100 points of clear screen out of 932. Released as 1.7.0.

- **The map and a sheet** ([#57](https://github.com/dogum/underfoot/pull/57)). On a phone the map fills the screen and the answer sits in a sheet over it at three heights, headed by the line's strip, with tabs for Answer, Route, Going, Years and Evidence. Desktop stays pixel-identical.
- **After a walk** ([#58](https://github.com/dogum/underfoot/pull/58)). From the first walk with it: right, wrong and not sure under the call, Here waiting while a mark is made, the sheet dragged by its content, dialogs with Done that the phone's Back closes, and Export to the share sheet.

**Checked:**

- At 390 × 844 the answer has 247 px at half and 478 at full, and 169 px at half at 375 × 667.
- On walks with an iPhone: a mark in one tap while Here runs, and Here holds until it's kept.
- Not done: dragging has been checked on that one phone. Emulated touch in the browser suites drops drags partway, so they drive the sheet with pointer events. The 52 points kept clear for Safari's toolbar come from screenshots, not a measurement.

---

## M7 · Underfoot for agents

The same answers, with their doubt and their ledger, for an AI agent or a script instead of a person. Anything the app can answer, an agent can ask: a point, a line or a GPX track, many separate points, an area, how a spot changed over the years, and whether you can get across. What stays in the app is a person working the map: drawing, the lock and Here. It runs on the user's own machine from one `npx` command, keyless like the site.

- **A headless sounding** ([#64](https://github.com/dogum/underfoot/pull/64)). `src/headless/` reads a point and a line in Node, with the app's own readers and fusion, moved into `src/sounding/` so the page and Node share them. Where a browser and Node differ (decoding pictures, the response cache, the User-Agent that Nominatim asks for), the host fills in `data/platform.ts`.
- **The MCP server: point and path** ([#65](https://github.com/dogum/underfoot/pull/65)). `underfoot_point` and `underfoot_path` over stdio. Every answer comes in one envelope: the call with its runners-up and its doubt in words, which sources spoke and which didn't, a link that reopens the sounding in the web app, and the attribution. Brief by default, with the full ledger on request.
- **Many points, an area, the years** ([#65](https://github.com/dogum/underfoot/pull/65)). `underfoot_points`, `underfoot_area` and `underfoot_history`, with progress while they run and a way to cancel.
- **Release.** An npm package with a command-line tool beside the server, a README section on using it from an agent, and a listing in the MCP Registry.

**Done when:**

- *Node gives the browser's answers.* `npm run spots` and `npm run trails` run without a browser and match it: 27 of 36 places abroad, 479 of 480 trail stations. The classifier was fitted on pictures decoded by Python, the browser decodes them with canvas, and Node will use a third decoder; all three are compared on the calibration patches.
- *An agent gets the doubt, not only a label.* Claude Desktop and Claude Code call every tool, and every answer carries its probability, runners-up, doubt, sources, link and attribution. A brief answer fits in a few hundred tokens.
- *Long jobs report and stop.* 500 points finish with progress shown, and cancelling stops the requests.
- *It installs anywhere.* `npx` answers a point on a clean macOS, Linux and Windows machine with nothing installed but Node 20, and Esri's terms are checked for access outside a browser before it's published.

Not in M7: a hosted server, and marks sent in by agents. Both wait for traffic. After M7, M8 is a second opinion from a fast decision model, opt-in; it's being planned.

---

## Square to 3D

Added beside the milestones: a square of the lower 48 states as a 3D scene, built on your own computer from free public data ([lab/square-3d](../lab/square-3d/README.md)). It has been built and checked by eye at Yosemite Valley, Harpers Ferry, Pittsburgh and Lower Manhattan. What comes next is being planned.

---

## Data sources for the roadmap

Each was checked on 2026-10-07: free, no key, and readable from a browser page.

| Source | Milestone | Notes |
|---|---|---|
| Open-Meteo forecast API | M4 | `current=snow_depth,soil_moisture_0_to_1cm,precipitation&past_days=3` |
| Element84 Earth Search STAC + `sentinel-cogs` on AWS | M4 | range requests allowed |
| Esri / Impact Observatory 10 m land cover ImageServer | M5 | `identify` answers pages opened from disk |
| USDA Soil Data Access | M5 | `POST /Tabular/post.rest` with SQL |
| Esri World Imagery Wayback | M6 | 197 releases, Feb 2014 → Sep 2026 |
| AWS Terrain Tiles (terrarium PNGs) | M6 | checked 2026-10-11: `Access-Control-Allow-Origin: *` on S3 |

ESA WorldCover was considered for M5; its storage doesn't send the headers a browser needs, so the Esri / Impact Observatory product takes its place.
