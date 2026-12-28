/**
 * Laser surveys over the network: the public USGS archive on AWS, where each
 * survey is an octree of small files, so a square reads only its own corner of
 * one. Surveys that archive lacks can be fetched by hand and turned into tiles
 * (see `keepTile`). Both end up as the same two height pictures.
 */
import { existsSync, readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { deflateSync, inflateSync } from 'node:zlib';
import { toUTM } from '../../../src/core/utm';
import type { Frame, Grid } from './frame';
import { sample } from './frame';
import { head, points } from './laz';
import { affordable, at, blank, choose, drop, flown, mend, patch, settle, STEP } from './lidar';
import type { Heights, Survey } from './lidar';
import { bytes, json, kept, keep } from './net';
import type { Found, Job } from './worker';

const LIST = 'https://raw.githubusercontent.com/hobuinc/usgs-lidar/master/boundaries/resources.geojson',
  ARCHIVE = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/';

interface Boundaries {
  features: {
    properties: { name: string };
    geometry: { type: string; coordinates: number[][][] | number[][][][] };
  }[];
}
async function list(): Promise<Survey[]> {
  const g = (await json(LIST, { timeout: 90000 })) as Boundaries;
  return g.features.map(s => ({
    name: s.properties.name,
    year: flown(s.properties.name),
    rings:
      s.geometry.type === 'Polygon'
        ? [(s.geometry.coordinates as number[][][])[0]]
        : (s.geometry.coordinates as number[][][][]).map(p => p[0]),
  }));
}

/** a few threads that turn files into points */
class Crew {
  private free: Worker[] = [];
  private all: Worker[] = [];
  private queue: ((w: Worker) => void)[] = [];
  constructor(n: number) {
    for (let i = 0; i < n; i++) {
      const w = new Worker(join(import.meta.dirname, 'worker.mjs'));
      this.all.push(w);
      this.free.push(w);
    }
  }
  async run(j: Job): Promise<Found> {
    const w = this.free.pop() ?? (await new Promise<Worker>(go => this.queue.push(go)));
    try {
      return await new Promise<Found>((ok, no) => {
        w.once('message', (m: Found) => (w.off('error', no), m.error ? no(new Error(m.error)) : ok(m)));
        w.once('error', no);
        w.postMessage(j, [j.file.buffer as ArrayBuffer]);
      });
    } finally {
      const next = this.queue.shift();
      if (next) next(w);
      else this.free.push(w);
    }
  }
  end = () => Promise.all(this.all.map(w => w.terminate()));
}

/** one survey's points over the square, into `H`; says how many */
async function read(
  s: Survey,
  f: Frame,
  half: number,
  H: Heights,
  ground: Grid,
  crew: Crew,
  most: number,
  say: (s: string) => void,
  peek: (H: Heights, points: number) => void,
) {
  const base = `${ARCHIVE}${s.name}/`,
    e = await json(base + 'ept.json'),
    W = e.bounds[3] - e.bounds[0],
    r = half / f.k,
    nodes: { key: string; n: number; depth: number }[] = [];
  const walk = async (from: string): Promise<void> => {
    const j = (await json(`${base}ept-hierarchy/${from}.json`)) as Record<string, number>,
      more: string[] = [];
    for (const [key, n] of Object.entries(j)) {
      const [D, X, Y] = key.split('-').map(Number),
        side = W / 2 ** D,
        x = e.bounds[0] + X * side,
        y = e.bounds[1] + Y * side;
      if (x > f.mx + r || x + side < f.mx - r || y > f.my + r || y + side < f.my - r) continue;
      /* each level doubles the detail: stop once the one above already has a point for every cell */
      if ((W / e.span / 2 ** (D - 1)) * f.k < H.d) continue;
      if (n === -1) {
        if (key !== from) more.push(key);
      } else if (n) nodes.push({ key, n, depth: D });
    }
    await Promise.all(more.map(walk));
  };
  await walk('0-0-0-0');
  nodes.sort((a, b) => a.depth - b.depth);
  const all = nodes.length;
  nodes.splice(affordable(nodes, most));
  const count = nodes.reduce((m, n) => m + n.n, 0);
  if (nodes.length < all) say(`lidar: ${s.name} is denser than needed, its finest points are skipped`);
  if (count < 0.7 * (2 * half) ** 2 * 0.2) return { count, fit: null };
  let fit: ReturnType<typeof settle> = null;
  const wait: Found[] = [],
    pairs: [number, number][] = [],
    put = (m: Found) => {
      for (let i = 0; i < m.kind.length; i++)
        drop(H, m.xyz[i * 3], m.xyz[i * 3 + 1], m.xyz[i * 3 + 2] * fit!.unit + fit!.add, !!(m.kind[i] & 1));
    };
  let i = 0,
    got = 0;
  const one = async () => {
    while (i < nodes.length) {
      const id = i++,
        file = await bytes(`${base}ept-data/${nodes[id].key}.laz`, { keep: false, timeout: 60000 }),
        m = await crew.run({ id, file: file.slice(), mx: f.mx, my: f.my, k: f.k, half });
      got += nodes[id].n;
      if (fit) {
        put(m);
        peek(H, got);
      } else {
        wait.push(m);
        for (let q = 0; q < m.kind.length; q += 3)
          if (m.kind[q] & 2) pairs.push([m.xyz[q * 3 + 2], sample(ground, m.xyz[q * 3], m.xyz[q * 3 + 1])]);
        /* the first points in come from all over the square: enough of them say what its heights are measured in */
        if (pairs.length > 4000) {
          fit = settle(pairs);
          wait.splice(0).forEach(put);
        }
      }
    }
  };
  await Promise.all(Array.from({ length: 10 }, one));
  if (!fit) {
    fit = settle(pairs) ?? { unit: 1, add: 0, spread: NaN };
    wait.splice(0).forEach(put);
  }
  return { count, fit };
}

/* --- height pictures on disk --- */
const pack = (H: Heights, more: object = {}) => {
  const text = Buffer.from(JSON.stringify({ ...H, top: undefined, hard: undefined, ...more })),
    out = Buffer.alloc(4 + text.length + H.top.byteLength * 2),
    raw = (v: Uint16Array) => {
      /* each cell less the one before it, low bytes then high: packs to half the size */
      const o = Buffer.alloc(v.length * 2);
      for (let i = 0, p = 0; i < v.length; i++) {
        const q = (v[i] - p) & 65535;
        o[i] = q & 255;
        o[v.length + i] = q >> 8;
        p = v[i];
      }
      return o;
    };
  out.writeUInt32LE(text.length, 0);
  text.copy(out, 4);
  raw(H.top).copy(out, 4 + text.length);
  raw(H.hard).copy(out, 4 + text.length + H.top.byteLength);
  return deflateSync(out, { level: 4 });
};
const unpack = (b: Uint8Array): Heights & { zone?: number } => {
  const o = inflateSync(b),
    n = o.readUInt32LE(0),
    H = JSON.parse(o.subarray(4, 4 + n).toString()),
    cells = H.w * H.h,
    raw = (from: number) => {
      const v = new Uint16Array(cells);
      for (let i = 0, p = 0; i < cells; i++)
        v[i] = p = (p + o[from + i] + (o[from + cells + i] << 8)) & 65535;
      return v;
    };
  return { ...H, top: raw(4 + n), hard: raw(4 + n + cells * 2) };
};

/** a LAZ tile fetched by hand, made into a height picture in its own UTM metres and kept in `dir`; the LAZ can go */
export async function keepTile(file: string, dir: string, d = 0.5): Promise<string> {
  const b = new Uint8Array(readFileSync(file)),
    h = head(b),
    zone = +(h.crs.match(/UTM[ _]zone[ _](\d+)N/i)?.[1] ?? 0),
    feet = /foot|feet|ftUS/i.test(h.crs);
  if (!zone) throw new Error(`${file}: only UTM tiles are read, this one says ${h.crs.slice(0, 120)}`);
  const w = Math.ceil((h.max[0] - h.min[0]) / d),
    n = Math.ceil((h.max[1] - h.min[1]) / d),
    low = Math.floor(h.min[2] * (feet ? 0.3048 : 1)) - 5,
    H: Heights = {
      w,
      h: n,
      d,
      x0: h.min[0] + d / 2,
      y0: h.max[1] - d / 2,
      low,
      top: new Uint16Array(w * n),
      hard: new Uint16Array(w * n),
    };
  await points(b, (x, y, z, kind, echo, echoes) => {
    if (kind !== 7 && kind !== 18) drop(H, x, y, feet ? z * 0.3048 : z, echo >= echoes);
  });
  mkdirSync(dir, { recursive: true });
  const name = file
      .split('/')
      .pop()!
      .replace(/\.laz$/i, '.heights'),
    out = pack(H, { zone });
  writeFileSync(join(dir, name), out);
  return `${name}: ${(h.count / 1e6).toFixed(0)} million points, ${(b.length / 1e6).toFixed(0)} MB, kept as ${(out.length / 1e6).toFixed(1)} MB`;
}
/** tiles made by `keepTile` that touch the square, into `H`; says how many */
function fromTiles(dir: string, f: Frame, half: number, H: Heights) {
  let used = 0;
  if (!existsSync(dir)) return used;
  for (const name of readdirSync(dir).filter(n => n.endsWith('.heights'))) {
    const T = unpack(readFileSync(join(dir, name))),
      C = 64,
      m = Math.ceil(H.w / C) + 1,
      ux = new Float64Array(m * m),
      uy = new Float64Array(m * m);
    for (let r = 0; r < m; r++)
      for (let c = 0; c < m; c++) {
        const [la, lo] = f.toLatLon(H.x0 + c * C * H.d, H.y0 - r * C * H.d),
          u = toUTM(la, lo, T.zone!, false);
        ux[r * m + c] = (u.x - T.x0) / T.d;
        uy[r * m + c] = (T.y0 - u.y) / T.d;
      }
    let any = false;
    for (let r = 0; r < H.h; r++)
      for (let c = 0; c < H.w; c++) {
        const i = Math.floor(r / C) * m + Math.floor(c / C),
          a = (c % C) / C,
          b = (r % C) / C,
          mix = (v: Float64Array) =>
            (v[i] * (1 - a) + v[i + 1] * a) * (1 - b) + (v[i + m] * (1 - a) + v[i + m + 1] * a) * b,
          x = Math.round(mix(ux)),
          y = Math.round(mix(uy));
        if (x < 0 || y < 0 || x >= T.w || y >= T.h) continue;
        const q = y * T.w + x,
          o = r * H.w + c,
          to = (v: number) => (v ? Math.max(1, Math.round(v + (T.low - H.low) / STEP)) : 0);
        if (!T.top[q]) continue;
        any = true;
        H.top[o] = Math.max(H.top[o], to(T.top[q]));
        H.hard[o] = Math.max(H.hard[o], to(T.hard[q]));
      }
    if (any) used++;
  }
  return used;
}

/** the square's laser heights, or null where nobody has flown one that can be read */
export async function lidar(
  f: Frame,
  half: number,
  ground: Grid,
  dir: string | null,
  say: (s: string) => void,
  /** the pictures so far, while a survey is being read */
  peek: (H: Heights, points: number) => void = () => {},
): Promise<{ H: Heights; from: string[]; cover: number; points: number } | null> {
  let low = Infinity;
  for (const z of ground.v) low = Math.min(low, z);
  low = Math.floor(low) - 20;
  const H = blank(half, low),
    from: string[] = [],
    mine = dir ? fromTiles(join(dir, 'lidar'), f, half, H) : 0;
  if (mine) {
    from.push(`${mine} tiles fetched by hand`);
    /* their heights against the ground's: the commonest gap is the ground itself */
    const gaps: number[] = [];
    for (let i = 0; i < H.hard.length; i += 97)
      if (H.hard[i] && H.top[i] - H.hard[i] < 5) {
        const x = H.x0 + (i % H.w) * H.d,
          y = H.y0 - Math.floor(i / H.w) * H.d;
        gaps.push(at(H, H.hard, x, y) - sample(ground, x, y));
      }
    gaps.sort((a, b) => a - b);
    say(
      `lidar: ${mine} tiles from disk, ${gaps[Math.floor(gaps.length * 0.3)]?.toFixed(2)} m from the ground survey`,
    );
  }
  const pick = mine ? [] : choose(await list(), f, half - f.size / 2);
  const crew = pick.length ? new Crew(4) : null;
  /* 0 when every survey came from the cache, which keeps only their heights */
  let points = 0;
  try {
    for (const s of pick.slice(0, 3)) {
      const key = `lidar|2|${s.name}|${f.lat}|${f.lon}|${half}|${H.d}|${low}`,
        old = kept(key);
      let part: Heights;
      if (old) part = unpack(old);
      else {
        part = blank(half, low, H.d);
        const got = await read(s, f, half, part, ground, crew!, 160e6, say, peek);
        if (!got.fit) {
          say(`lidar: ${s.name} is too thin here`);
          continue;
        }
        say(
          `lidar: ${s.name}, ${(got.count / 1e6).toFixed(1)} million points, ground within ${got.fit.spread.toFixed(2)} m of the survey's${got.fit.unit === 1 ? '' : ' (it was in feet)'}`,
        );
        points += got.count;
        keep(key, pack(part));
      }
      if (patch(H, part) > 0.005) from.push(s.name);
    }
  } finally {
    await crew?.end();
  }
  if (!from.length) return null;
  mend(H);
  let n = 0;
  for (const v of H.top) if (v) n++;
  return { H, from, cover: n / H.top.length, points };
}
