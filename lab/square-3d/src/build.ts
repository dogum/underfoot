/** A square of the map to one .glb: reads every source, turns each into geometry, and says what it found. */
import { nlcdAt } from '../../../src/data/nlcdgrid';
import { belt, past } from './belt';
import { addCountry, country } from './country';
import { features, fill } from './features';
import { frame, sample } from './frame';
import { Glb } from './glb';
import { grove, shaded } from './grove';
import { addGround } from './land';
import { addTown } from './town';
import { addWoods } from './woods';
import { ruins, spanned, stand as masonry } from './ruins';
import { soup } from './solids';
import { lidar } from './cloud';
import { at } from './lidar';
import { credits } from './meta';
import type { Meta } from './meta';
import { crop, reader, surface } from './pictures';
import { addSoup, matte } from './parts';
import { clear, lift as brighten, shadeMap } from './relight';
import { lop, overgrown } from './leaves';
import { survey } from './roofs';
import { landCover, leafy, mix, species, stand } from './species';
import { canopy, ground, photo } from './sources';
import { water } from './streams';
import { errors, fit, normals } from './terrain';
import { photoSun } from './trees';
import { stats } from './net';
import { Steps } from './steps';
import type { Step } from './steps';

export interface Ask {
  lat: number;
  lon: number;
  /** side of the square, metres */
  size: number;
  name?: string;
  /** the country around it, out to the horizon */
  far?: boolean;
  log?: (s: string) => void;
  /** each layer as it's read, for a page to show */
  step?: (s: Step) => void;
  /** where laser heights fetched by hand are kept */
  tiles?: string | null;
  jpeg: (rgb: Uint8Array, w: number, h: number, quality: number) => Promise<Uint8Array>;
}
export interface Built {
  glb: Uint8Array;
  meta: Meta;
}
export async function build(a: Ask): Promise<Built> {
  const t0 = Date.now(),
    say = (s: string) => a.log?.(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`),
    f = frame(a.lat, a.lon, a.size),
    half = a.size / 2,
    N = 2049,
    P = Math.min(6144, Math.ceil(a.size / 0.6 / 16) * 16);
  const show = new Steps(a.size, a.step, a.jpeg, t0);
  const timed = async <T>(what: string, p: Promise<T>, then?: (v: T) => void) => {
    const v = await p;
    say(`${what} read`);
    then?.(v);
    return v;
  };
  const far = a.far === false ? Promise.resolve([]) : country(f, say);
  /* a slow server: asked now, for the square and the trees past its edge at once */
  const covered = landCover(a.lat, a.lon, half + 750);
  const [G, pic, chm, map] = await Promise.all([
    timed('ground', ground(f, half, N), g => show.ground(g)),
    timed('photo', photo(f, P, say), p => show.photo(p)),
    timed('tree heights', canopy(f)),
    timed('map', features(f, say), m => show.map(m)),
  ]);
  let lo = Infinity,
    hi = -Infinity;
  for (const z of G.v) {
    lo = Math.min(lo, z);
    hi = Math.max(hi, z);
  }
  const base = Math.floor(lo),
    up = (x: number, y: number) => sample(G, x, y) - base,
    look = reader(pic, a.size);

  /* --- laser heights, where someone has flown them: real roofs, real crowns --- */
  let hidden = 0,
    crowns = 0,
    failed = false;
  const laser = await lidar(f, half, G, a.tiles ?? null, say, (H, n) => show.scan(H, n)).catch(
      e => ((failed = true), say(`lidar: none this time (${(e as Error).message})`), null),
    ),
    plans = map.buildings.map(b => {
      if (!laser) return null;
      let low = Infinity;
      for (let i = 0; i < b.ring.length; i += 2) low = Math.min(low, sample(G, b.ring[i], b.ring[i + 1]));
      const p = survey(b.ring, (x, y) => at(laser.H, laser.H.hard, x, y), low);
      if (!p) return null;
      const green = (x: number, y: number) => look.green(x, y, 0.8);
      if (overgrown(p, green)) {
        hidden++;
        return null;
      }
      crowns += lop(p, green, low);
      b.height = p.tall;
      for (const q of p.planes) q[2] -= base;
      return p;
    });
  if (laser) show.scan(laser.H, laser.points, laser.from);
  else show.unscanned(failed);
  if (laser)
    say(
      `lidar: ${plans.filter(p => p).length} of ${map.buildings.length} buildings in their real shape, ${plans.reduce((m, p) => m + (p?.planes.length ?? 0), 0).toLocaleString('en')} pieces of roof; ${hidden} hidden under trees, left as the map has them, and ${crowns} crowns taken off roofs`,
    );

  /* --- trees: every crown that's green and standing on ground a tree can hold --- */
  const built = fill(
      map.buildings.map(b => [b.ring]),
      2048,
      a.size,
    ),
    wet = fill(map.water, 2048, a.size),
    on = (m: Uint8Array, x: number, y: number) =>
      !!m[
        Math.min(2047, Math.max(0, (((half - y) / a.size) * 2048) | 0)) * 2048 +
          Math.min(2047, Math.max(0, (((x + half) / a.size) * 2048) | 0))
      ];
  const cover = await covered,
    crossed = spanned(map.roads),
    old = laser
      ? ruins(
          half,
          up,
          (x, y) => at(laser.H, laser.H.hard, x, y) - base,
          (x, y) => on(wet, x, y),
          (x, y) => on(built, x, y) || crossed(x, y),
          (x, y, r) => look.rgb(x, y, r),
        )
      : [],
    stone = (x: number, y: number) =>
      old.some(({ o }) => Math.abs(x - o.cx) < o.l + 3 && Math.abs(y - o.cy) < o.l + 3);
  if (old.length) say(`water: ${old.length} old piers standing in it`);
  const {
    kept,
    found,
    off,
    chm: tall,
  } = grove(
    half,
    map,
    chm,
    pic,
    look,
    up,
    { built: (x, y) => on(built, x, y) || stone(x, y), wet: (x, y) => on(wet, x, y) },
    laser && { H: laser.H, at, ground: (x, y) => sample(G, x, y) },
    leafy(cover),
  );
  say(`trees: height map moved ${off.dx.toFixed(1)} m east, ${off.dy.toFixed(1)} m north to fit the photo`);
  say(
    `trees: ${found} found${laser ? ' by laser' : ''}, ${found - kept.length} dropped (bare rock, cliff, roof or water)`,
  );
  const day = pic.date
      ? Math.round((Date.parse(pic.date) - Date.parse(pic.date.slice(0, 4) + '-01-01')) / 864e5) + 1
      : 200,
    open = (x: number, y: number) => sample(tall, x, y) < 1.5 && !on(built, x, y) && !on(wet, x, y),
    sun = photoSun(kept, (x, y) => (open(x, y) ? look.light(x, y) : NaN), a.lat, day);
  say(
    sun
      ? `sun in the photo: ${sun.azimuth.toFixed(0)}° azimuth, ${sun.elevation.toFixed(0)}° high, ${sun.hour.toFixed(1)} h solar time (shadows ${(sun.contrast * 100).toFixed(0)}% darker)`
      : 'sun in the photo: too few lone trees to tell',
  );
  /* broadleaf trees shine in near-infrared, and the land-cover map says what share of them to expect */
  const nir = kept.map(t => look.nir(t.x, t.y, Math.min(2.5, t.r * 0.6))),
    votes = stand(kept, nir, 12),
    codes = kept.map(t => nlcdAt(cover, ...f.toLatLon(t.x, t.y)).code),
    kind = species(kept, votes, codes);
  say(
    `trees: ${kind.filter(k => k === 'conifer').length.toLocaleString('en')} conifers, ${kind.filter(k => k === 'broadleaf').length.toLocaleString('en')} broadleaf (${cover.code ? mix(codes) : 'no land-cover map today: photo alone'})`,
  );

  show.trees(kept, i => kind[i] === 'broadleaf');

  /* --- the photo, rid of what only its own morning put there --- */
  clear(pic.rgb, P, wet, 2048, a.size);
  if (sun && sun.contrast > 0.05) {
    const n = Math.round(a.size),
      top = new Float32Array(n * n);
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++) {
        const x = c + 0.5 - half,
          y = half - r - 0.5,
          g = sample(G, x, y),
          h = laser ? at(laser.H, laser.H.top, x, y) : NaN;
        top[r * n + c] = h === h ? h : g + sample(tall, x, y);
      }
    const part = brighten(pic.rgb, P, shadeMap(top, n, 1, sun.azimuth, sun.elevation), n);
    say(`photo: old shadows lifted from ${(part * 100).toFixed(0)}% of it`);
  }

  /* --- ground: finer beside roads and buildings, where things sit on it --- */
  const weight = new Float32Array(N * N).fill(1),
    near = (x: number, y: number, r: number, w: number) => {
      const c = Math.round((x + half) / G.d),
        q = Math.round((half - y) / G.d),
        k = Math.ceil(r / G.d);
      for (let i = Math.max(0, q - k); i <= Math.min(N - 1, q + k); i++)
        for (let j = Math.max(0, c - k); j <= Math.min(N - 1, c + k); j++)
          weight[i * N + j] = Math.max(weight[i * N + j], w);
    };
  for (const r of map.roads)
    for (let i = 0; i < r.line.length; i += 2)
      near(r.line[i], r.line[i + 1], r.width / 2 + 2, r.cls === 'path' ? 5 : 9);
  for (const r of map.streams)
    for (let i = 0; i < r.line.length; i += 2) near(r.line[i], r.line[i + 1], 5, 6);
  const land = fit(N, errors(G, weight), 900_000, 0.3);
  say(
    `ground: ${(land.tri.length / 3).toLocaleString('en')} triangles, within ${land.error.toFixed(2)} m of the survey`,
  );

  const glb = new Glb();
  glb.extension('KHR_mesh_quantization');
  let triangles = 0;
  const [photoJpg, normJpg, wetJpg] = [
    await a.jpeg(pic.rgb, P, P, 86),
    await a.jpeg(crop(normals(G), N, N - 1), N - 1, N - 1, 93),
    await a.jpeg(surface(wet, shaded(tall, 2048, a.size)), 2048, 2048, 85),
  ];
  const photoTex = glb.texture(photoJpg, 'photo');
  addGround(
    glb,
    'ground',
    G,
    land,
    base,
    half,
    glb.material({
      name: 'ground',
      pbrMetallicRoughness: {
        baseColorTexture: { index: photoTex },
        metallicRoughnessTexture: { index: glb.texture(wetJpg, 'surface') },
        metallicFactor: 0,
      },
      normalTexture: { index: glb.texture(normJpg, 'relief') },
    }),
    80,
    (await far).length ? Math.round((await far)[0].g.d / G.d) : 0,
  );
  triangles += land.tri.length / 3;

  /* --- the country around it, with a hole where the square goes --- */
  const rings = await far;
  triangles += await addCountry(glb, rings, { G, rgb: pic.rgb, n: P, half, base }, a.jpeg);

  /* --- buildings, roads and trees --- */
  triangles += addTown(
    glb,
    map,
    look,
    up,
    a.size,
    photoTex,
    plans,
    laser && ((x, y) => at(laser.H, laser.H.hard, x, y) - base),
    (x, y) => on(wet, x, y),
    say,
  );
  show.buildings(map.buildings, plans.filter(p => p).length);
  if (old.length) {
    const s = soup();
    for (const r of old) masonry(s, r, up);
    triangles += addSoup(glb, 'ruins', s, matte(0.95));
  }
  const running = water(map.streams, up, (x, y) => on(wet, x, y));
  triangles += addSoup(glb, 'streams', running.bed, matte(0.2));
  triangles += addSoup(glb, 'falls', running.air, { ...matte(1), alphaMode: 'BLEND' });
  if (running.falls.length)
    say(
      `falls: ${running.falls.length}, the highest ${Math.round(Math.max(...running.falls.map(w => w.top - w.foot)))} m`,
    );
  const near1 = rings[0]?.half === a.size ? rings[0] : null,
    wide = near1 && reader(near1.p, near1.half * 2),
    more = near1
      ? await belt(f, near1, wide!, off).catch(
          e => (say(`trees past the edge missing: ${(e as Error).message}`), []),
        )
      : [];
  if (more.length) {
    kind.push(
      ...species(
        more,
        stand(
          more,
          more.map(t => wide!.nir(t.x, t.y, 2)),
          12,
        ),
        more.map(t => nlcdAt(cover, ...f.toLatLon(t.x, t.y)).code),
      ),
    );
    say(`trees: ${more.length.toLocaleString('en')} more past the edge`);
  }
  const inside = (x: number, y: number) => past(half, { x, y }) < -1;
  triangles += addWoods(
    glb,
    [...kept, ...more],
    kind,
    (x, y, r) => (inside(x, y) ? look : wide!).rgb(x, y, r),
    /* ground out there is coarser, so a trunk goes deeper */
    (x, y) => (inside(x, y) ? up(x, y) : sample(near1!.g, x, y) - base - 0.6),
  );
  const meta: Meta = {
    name: a.name ?? `${a.lat.toFixed(4)}, ${a.lon.toFixed(4)}`,
    lat: a.lat,
    lon: a.lon,
    size: a.size,
    base,
    relief: hi - lo,
    photo: { date: pic.date, metresPerPixel: +(a.size / P).toFixed(2), from: pic.from },
    sun:
      sun && sun.contrast > 0.05
        ? { azimuth: Math.round(sun.azimuth), elevation: Math.round(sun.elevation), measured: true }
        : { azimuth: 125, elevation: 42, measured: false },
    counts: {
      trees: kept.length,
      outside: more.length,
      conifers: kind.slice(0, kept.length).filter(k => k === 'conifer').length,
      buildings: map.buildings.length,
      guessed: map.buildings.filter(b => b.height == null).length,
      roads: map.roads.filter(r => r.cls !== 'path').length,
      bridges: map.roads.filter(r => r.bridge).length,
      triangles: Math.round(triangles),
    },
    tallest: kept.reduce((m, t) => Math.max(m, t.h), 0),
    rings: rings.map(r => ({ half: r.half })),
    falls: running.falls.map(w => ({
      x: +w.x.toFixed(1),
      z: +(-w.y).toFixed(1),
      drop: Math.round(w.top - w.foot),
    })),
    credits: credits({ landCover: !!cover.code, lidar: laser?.from ?? [] }),
    seconds: 0,
  };
  meta.seconds = +((Date.now() - t0) / 1000).toFixed(1);
  const out = glb.bytes(meta);
  say(
    `scene: ${(out.length / 1e6).toFixed(1)} MB, ${kept.length.toLocaleString('en')} trees, ${meta.counts.triangles.toLocaleString('en')} triangles, ${stats.requests} requests (${(stats.bytes / 1e6).toFixed(0)} MB), ${stats.cached} from cache`,
  );
  await show.sent;
  return { glb: out, meta };
}
