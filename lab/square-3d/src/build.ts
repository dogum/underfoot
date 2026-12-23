/** A square of the map to one .glb: reads every source, turns each into geometry, and says what it found. */
import { nlcdAt } from '../../../src/data/nlcdgrid';
import { belt, past } from './belt';
import { features, fill, waters } from './features';
import { frame, sample } from './frame';
import type { Grid } from './frame';
import { Glb } from './glb';
import { addGround, lift } from './land';
import { addTown } from './town';
import { addWoods } from './woods';
import { crop, reader, surface, tone } from './pictures';
import { landCover, mix, species, stand } from './species';
import { canopy, farPhoto, ground, photo } from './sources';
import type { Photo } from './sources';
import { errors, fit, normals } from './terrain';
import { crownLight, crowns, photoSun, plant, register } from './trees';
import { stats } from './net';

export interface Ask {
  lat: number;
  lon: number;
  /** side of the square, metres */
  size: number;
  name?: string;
  /** the country around it, out to the horizon */
  far?: boolean;
  log?: (s: string) => void;
  jpeg: (rgb: Uint8Array, w: number, h: number, quality: number) => Promise<Uint8Array>;
}
export interface Built {
  glb: Uint8Array;
  meta: Meta;
}
export interface Meta {
  name: string;
  lat: number;
  lon: number;
  size: number;
  /** elevation of y = 0, metres above sea level */
  base: number;
  relief: number;
  photo: { date: string; metresPerPixel: number; from: string };
  sun: { azimuth: number; elevation: number; measured: boolean };
  counts: {
    trees: number;
    /** and past its edge, where they carry the woods on */
    outside: number;
    conifers: number;
    buildings: number;
    /** buildings whose height nobody recorded */
    guessed: number;
    roads: number;
    bridges: number;
    triangles: number;
  };
  tallest: number;
  rings: { half: number }[];
  credits: string[];
  seconds: number;
}
export async function build(a: Ask): Promise<Built> {
  const t0 = Date.now(),
    say = (s: string) => a.log?.(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s  ${s}`),
    f = frame(a.lat, a.lon, a.size),
    half = a.size / 2,
    N = 2049,
    P = Math.min(6144, Math.ceil(a.size / 0.6 / 16) * 16);
  const RINGS =
    a.far === false
      ? []
      : [
          { half: a.size, n: 2049, px: 4096 },
          { half: a.size * 2, n: 1025, px: 3072 },
          { half: a.size * 8, n: 1025, px: 3072 },
        ];
  const timed = async <T>(what: string, p: Promise<T>) => {
    const v = await p;
    say(`${what} read`);
    return v;
  };
  interface Ring {
    half: number;
    n: number;
    px: number;
    g: Grid<Float32Array>;
    p: Photo;
    /** mapped water, on every ring but the farthest */
    wet: Uint8Array | null;
  }
  const far: Promise<Ring[]> = Promise.all(
    RINGS.map(async (r): Promise<Ring | null> => {
      const wide = () => farPhoto(f, r.half, r.px),
        km = `${((r.half * 2) / 1000).toFixed(0)} km`;
      try {
        const [g, p, wet] = await Promise.all([
          ground(f, r.half, r.n),
          /* near country from the same choice of flights as the square; the far country from USGS's mosaic */
          r.half <= 6000
            ? photo(
                frame(a.lat, a.lon, r.half * 2),
                r.px,
                s => say(s.replace('photo:', `out to ${km}:`)),
                1.35,
              ).catch(e => (say(`out to ${km}: ${(e as Error).message}, using USGS's mosaic`), wide()))
            : wide(),
          r.half <= a.size * 2
            ? waters(frame(a.lat, a.lon, r.half * 2))
                .then(w => fill(w, 2048, r.half * 2))
                .catch(e => (say(`water out to ${km} missing: ${(e as Error).message}`), null))
            : null,
        ]);
        say(`country out to ${km} read`);
        return { ...r, g, p, wet } as Ring;
      } catch (e) {
        /* the next ring out reaches in to cover for it */
        say(`country out to ${km} missing: ${(e as Error).message}`);
        return null;
      }
    }),
  ).then(all => all.filter(r => r !== null));
  const [G, pic, chm, map] = await Promise.all([
    timed('ground', ground(f, half, N)),
    timed('photo', photo(f, P, say)),
    timed('tree heights', canopy(f)),
    timed('map', features(f, say)),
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

  /* --- trees: every crown that's green and standing on ground a tree can hold --- */
  const slope = (x: number, y: number) =>
    Math.hypot(up(x + 2, y) - up(x - 2, y), up(x, y + 2) - up(x, y - 2)) / 4;
  const built = fill(
      map.buildings.map(b => [b.ring]),
      2048,
      a.size,
    ),
    wet = fill(map.water, 2048, a.size),
    on = (m: Uint8Array, x: number, y: number) =>
      m[
        Math.min(2047, Math.max(0, (((half - y) / a.size) * 2048) | 0)) * 2048 +
          Math.min(2047, Math.max(0, (((x + half) / a.size) * 2048) | 0))
      ];
  const own = crowns(chm),
    px = a.size / P,
    shine = pic.nir
      ? crownLight({ w: P, h: P, d: px, x0: -half + px / 2, y0: half - px / 2, v: pic.nir })
      : null,
    off = shine ? register(own, shine) : { dx: 0, dy: 0 };
  chm.x0 += off.dx;
  chm.y0 += off.dy;
  for (const t of own) {
    t.x += off.dx;
    t.y += off.dy;
  }
  const raw = (shine ? plant(shine, chm, own) : own).filter(
      t => Math.abs(t.x) < half - 1 && Math.abs(t.y) < half - 1,
    ),
    kept = raw.filter(t => {
      const g = look.green(t.x, t.y, 1.2);
      /* a crown may lean out over the bank; one with water all round it is a rock or a riffle */
      const afloat = [
        [0, 0],
        [4, 0],
        [-4, 0],
        [0, 4],
        [0, -4],
      ].every(([p, q]) => on(wet, t.x + p, t.y + q));
      return (
        !afloat && g > 0.02 && slope(t.x, t.y) < (g > 0.15 ? 2.2 : 1.2) && !(on(built, t.x, t.y) && t.h < 12)
      );
    });
  say(`trees: height map moved ${off.dx.toFixed(1)} m east, ${off.dy.toFixed(1)} m north to fit the photo`);
  say(`trees: ${raw.length} found, ${raw.length - kept.length} dropped (bare rock, cliff, roof or water)`);
  const day = pic.date
      ? Math.round((Date.parse(pic.date) - Date.parse(pic.date.slice(0, 4) + '-01-01')) / 864e5) + 1
      : 200,
    open = (x: number, y: number) => sample(chm, x, y) < 1.5 && !on(built, x, y) && !on(wet, x, y),
    sun = photoSun(kept, (x, y) => (open(x, y) ? look.light(x, y) : NaN), a.lat, day);
  say(
    sun
      ? `sun in the photo: ${sun.azimuth.toFixed(0)}° azimuth, ${sun.elevation.toFixed(0)}° high, ${sun.hour.toFixed(1)} h solar time (shadows ${(sun.contrast * 100).toFixed(0)}% darker)`
      : 'sun in the photo: too few lone trees to tell',
  );
  /* broadleaf trees shine in near-infrared, and the land-cover map says what share of them to expect */
  const nir = kept.map(t => look.nir(t.x, t.y, Math.min(2.5, t.r * 0.6))),
    votes = stand(kept, nir, 12),
    cover = await landCover(a.lat, a.lon, half * 1.05),
    codes = kept.map(t => nlcdAt(cover, ...f.toLatLon(t.x, t.y)).code),
    kind = species(kept, votes, codes);
  say(
    `trees: ${kind.filter(k => k === 'conifer').length.toLocaleString('en')} conifers, ${kind.filter(k => k === 'broadleaf').length.toLocaleString('en')} broadleaf (${cover.code ? mix(codes) : 'no land-cover map today: photo alone'})`,
  );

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
    await a.jpeg(surface(wet), 2048, 2048, 85),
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
  let inner = half,
    from = G;
  let last = { rgb: pic.rgb, n: P, half };
  for (const r of rings) {
    tone(r.p, r.half, inner, last);
    const hole = inner,
      T = (r.n - 1) / 2,
      e = errors(r.g);
    /* triangles must end on the hole's edge, so the edge is kept at full detail */
    const c0 = T - hole / r.g.d,
      c1 = T + hole / r.g.d;
    for (let y = 0; y < r.n; y++)
      for (let x = 0; x < r.n; x++) {
        const dx = Math.min(Math.abs(x - c0), Math.abs(x - c1)),
          dy = Math.min(Math.abs(y - c0), Math.abs(y - c1));
        if ((dx < 1.5 && y > c0 - 2 && y < c1 + 2) || (dy < 1.5 && x > c0 - 2 && x < c1 + 2))
          e[y * r.n + x] = 1e9;
      }
    lift(e, r.n);
    /* its inner edge takes the heights of the finer ground it meets */
    for (let y = 0; y < r.n; y++)
      for (let x = 0; x < r.n; x++)
        if (((x === c0 || x === c1) && y >= c0 && y <= c1) || ((y === c0 || y === c1) && x >= c0 && x <= c1))
          r.g.v[y * r.n + x] = sample(from, -r.half + x * r.g.d, r.half - y * r.g.d);
    const m = fit(r.n, e, 220_000, 2, (x, y) => x > c0 && x < c1 && y > c0 && y < c1);
    const id = rings.indexOf(r) + 1;
    addGround(
      glb,
      `far${id}`,
      r.g,
      m,
      base,
      r.half,
      glb.material({
        name: `far${id}`,
        pbrMetallicRoughness: {
          baseColorTexture: {
            index: glb.texture(await a.jpeg(r.p.rgb, r.p.n, r.p.n, 82), `far photo ${id}`),
          },
          ...(r.wet
            ? {
                metallicRoughnessTexture: {
                  index: glb.texture(await a.jpeg(surface(r.wet), 2048, 2048, 85), `far surface ${id}`),
                },
              }
            : {}),
          metallicFactor: 0,
          roughnessFactor: 1,
        },
        normalTexture: {
          index: glb.texture(
            await a.jpeg(crop(normals(r.g), r.n, r.n - 1), r.n - 1, r.n - 1, 90),
            `far relief ${id}`,
          ),
        },
      }),
      0,
      rings[id] ? Math.round(rings[id].g.d / r.g.d) : 0,
    );
    triangles += m.tri.length / 3;
    inner = r.half;
    from = r.g;
    last = { rgb: r.p.rgb, n: r.p.n, half: r.half };
  }

  /* --- buildings, roads and trees --- */
  triangles += addTown(glb, map, look, up, a.size, photoTex);
  const near1 = rings[0]?.half === a.size ? rings[0] : null,
    wide = near1 && reader(near1.p, near1.half * 2),
    more = near1
      ? await belt(f, near1, wide!, off).catch(
          e => (say(`trees past the edge missing: ${(e as Error).message}`), []),
        )
      : [];
  if (more.length) {
    const g = await landCover(a.lat, a.lon, half + 750);
    kind.push(
      ...species(
        more,
        stand(
          more,
          more.map(t => wide!.nir(t.x, t.y, 2)),
          12,
        ),
        more.map(t => nlcdAt(g, ...f.toLatLon(t.x, t.y)).code),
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
    credits: [
      'Elevation: USGS 3DEP',
      'Imagery: USDA NAIP (public domain), via Microsoft Planetary Computer and USGS',
      'Tree heights: Meta and World Resources Institute, canopy height map v2',
      'Roads, water, buildings: © OpenStreetMap contributors, OpenFreeMap, OpenMapTiles',
      'Buildings: FEMA USA Structures',
      cover.code
        ? 'Conifer or broadleaf: USGS NLCD 2021 land cover'
        : 'Conifer or broadleaf: guessed from the photo, the NLCD server did not answer',
    ],
    seconds: 0,
  };
  meta.seconds = +((Date.now() - t0) / 1000).toFixed(1);
  const out = glb.bytes(meta);
  say(
    `scene: ${(out.length / 1e6).toFixed(1)} MB, ${kept.length.toLocaleString('en')} trees, ${meta.counts.triangles.toLocaleString('en')} triangles, ${stats.requests} requests (${(stats.bytes / 1e6).toFixed(0)} MB), ${stats.cached} from cache`,
  );
  return { glb: out, meta };
}
