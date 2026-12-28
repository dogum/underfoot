/** What people built and what flows: roads, bridges, water and buildings, from OpenStreetMap and FEMA, in the square's metres. */
import { ringArea, ringContains } from '../../../src/core/geo';
import { ofmTile, tilesFor } from '../../../src/data/openfreemap';
import { structuresFor } from '../../../src/data/fema';
import type { Frame } from './frame';
import { each } from './net';

export interface Road {
  /** flat x, y, about 3 m apart */
  line: number[];
  cls: string;
  width: number;
  paved: boolean;
  bridge: boolean;
  /** a painted centre line */
  marked: boolean;
  name: string;
}
export interface Building {
  /** outer ring, flat x, y, open, counter-clockwise */
  ring: number[];
  height: number | null;
  use: string;
  from: 'fema' | 'osm';
}
export interface Features {
  roads: Road[];
  buildings: Building[];
  /** one entry per mapped shape: its rings, holes included */
  water: number[][][];
  /** middle lines of whatever flows, each running downstream */
  streams: { line: number[]; cls: string }[];
}
const WIDTH: Record<string, number> = {
  motorway: 11,
  trunk: 9,
  primary: 8.5,
  secondary: 7.5,
  tertiary: 7,
  minor: 6,
  service: 4,
  track: 3,
  path: 1.7,
  rail: 3,
  busway: 6.5,
  raceway: 10,
};

function signed(r: number[]) {
  let s = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += r[j] * r[i + 1] - r[i] * r[j + 1];
  return s / 2;
}
/** open, counter-clockwise, points closer than 0.4 m and points on a straight side dropped */
export function tidy(ring: ArrayLike<number>): number[] {
  let p: number[] = [];
  for (let i = 0; i < ring.length; i += 2) {
    const n = p.length;
    if (n && Math.hypot(ring[i] - p[n - 2], ring[i + 1] - p[n - 1]) < 0.4) continue;
    p.push(ring[i], ring[i + 1]);
  }
  while (p.length > 4 && Math.hypot(p[0] - p[p.length - 2], p[1] - p[p.length - 1]) < 0.4) p = p.slice(0, -2);
  const q: number[] = [],
    n = p.length / 2;
  for (let i = 0; i < n; i++) {
    const a = ((i + n - 1) % n) * 2,
      b = i * 2,
      c = ((i + 1) % n) * 2,
      ux = p[b] - p[a],
      uy = p[b + 1] - p[a + 1],
      vx = p[c] - p[b],
      vy = p[c + 1] - p[b + 1];
    if (Math.abs(ux * vy - uy * vx) > 0.045 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) q.push(p[b], p[b + 1]);
  }
  const o = q.length >= 6 ? q : p;
  if (signed(o) < 0) {
    const r: number[] = [];
    for (let i = o.length - 2; i >= 0; i -= 2) r.push(o[i], o[i + 1]);
    return r;
  }
  return o;
}
/** a line at even steps */
export function dense(l: ArrayLike<number>, step: number): number[] {
  const o = [l[0], l[1]];
  for (let i = 2; i < l.length; i += 2) {
    const dx = l[i] - l[i - 2],
      dy = l[i + 1] - l[i - 1],
      n = Math.max(1, Math.round(Math.hypot(dx, dy) / step));
    for (let k = 1; k <= n; k++) o.push(l[i - 2] + (dx * k) / n, l[i - 1] + (dy * k) / n);
  }
  return o;
}

/** the mapped water of a wider square, for the country just outside */
export async function waters(f: Frame): Promise<number[][][]> {
  const half = f.size / 2,
    spots: { lat: number; lon: number }[] = [],
    n = Math.max(4, Math.ceil(f.size / 600));
  for (let a = 0; a <= n; a++)
    for (let b = 0; b <= n; b++) {
      const [lat, lon] = f.toLatLon((a / n - 0.5) * 2 * half, (b / n - 0.5) * 2 * half);
      spots.push({ lat, lon });
    }
  const out: number[][][] = [];
  for (const t of await each(tilesFor(spots, 5), 6, ([x, y]) => ofmTile(x, y)))
    for (const g of t.feats)
      if (g.L === 'water' && g.t === 3 && g.p.brunnel !== 'tunnel')
        out.push(
          g.r.map((r: ArrayLike<number>) => {
            const o: number[] = [];
            for (let i = 0; i < r.length; i += 2) o.push(...f.toLocal(r[i + 1], r[i]));
            return o;
          }),
        );
  return out;
}

export async function features(f: Frame, log: (s: string) => void): Promise<Features> {
  const half = f.size / 2,
    local = (r: ArrayLike<number>) => {
      const o: number[] = [];
      for (let i = 0; i < r.length; i += 2) o.push(...f.toLocal(r[i + 1], r[i]));
      return o;
    },
    grid: { lat: number; lon: number }[] = [];
  for (let a = -1; a <= 1; a += 0.25)
    for (let b = -1; b <= 1; b += 0.25) {
      const [lat, lon] = f.toLatLon(a * half, b * half);
      grid.push({ lat, lon });
    }
  const [tiles, fema] = await Promise.all([
    each(tilesFor(grid, 5), 6, ([x, y]) => ofmTile(x, y)),
    structuresFor(grid.length ? cells(f) : [], 1).catch(e => {
      log(`buildings: FEMA didn't answer (${(e as Error).message}), using OpenStreetMap alone`);
      return [];
    }),
  ]);
  const roads: Road[] = [],
    water: number[][][] = [],
    streams: Features['streams'] = [],
    osm: Building[] = [],
    H = half - 0.5;
  for (const t of tiles) {
    const lon = (x: number) => (x / 2 ** 14) * 360 - 180,
      lat = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** 14))) * 180) / Math.PI,
      [tw, ts] = f.toLocal(lat(t.y + 1), lon(t.x)),
      [te, tn] = f.toLocal(lat(t.y), lon(t.x + 1));
    /* tiles overlap a little at their edges: keep each line to its own tile, and to the square */
    const own = (l: number[]) => {
      const d = dense(l, 3),
        runs: number[][] = [[]];
      for (let i = 0; i < d.length; i += 2) {
        const [x, y] = [d[i], d[i + 1]],
          here = x >= tw - 2 && x <= te + 2 && y >= ts - 2 && y <= tn + 2;
        if (here && Math.abs(x) < H && Math.abs(y) < H) runs[runs.length - 1].push(x, y);
        else if (runs[runs.length - 1].length) runs.push([]);
      }
      return runs.filter(r => r.length >= 4);
    };
    for (const g of t.feats) {
      const p = g.p;
      if (g.L === 'transportation' && g.t === 2) {
        if (p.brunnel === 'tunnel' || ['ferry', 'pier', 'aerialway'].includes(p.class)) continue;
        const cls = String(p.class).replace('_construction', '').replace('transit', 'rail'),
          paved = p.surface ? p.surface === 'paved' : !['track', 'path'].includes(cls);
        for (const r of g.r) {
          for (const run of own(local(r)))
            roads.push({
              line: run,
              cls,
              width:
                (WIDTH[cls] ?? 5) *
                (p.oneway === 1 && ['motorway', 'trunk', 'primary'].includes(cls) ? 0.8 : 1),
              paved,
              bridge: p.brunnel === 'bridge',
              marked: ['trunk', 'primary', 'secondary', 'tertiary'].includes(cls) && !p.oneway,
              name: '',
            });
        }
      } else if (g.L === 'waterway' && g.t === 2 && p.brunnel !== 'tunnel') {
        for (const r of g.r)
          for (const run of own(local(r))) streams.push({ line: run, cls: String(p.class) });
      } else if (g.L === 'water' && g.t === 3 && p.brunnel !== 'tunnel') {
        water.push(g.r.map(local));
      } else if (g.L === 'building' && g.t === 3 && !p.hide_3d) {
        for (const r of g.r) {
          const ring = tidy(local(r));
          if (ring.length >= 6 && ringArea(ring) > 12)
            osm.push({ ring, height: p.render_height ? +p.render_height : null, use: '', from: 'osm' });
        }
      }
    }
  }
  const inside = (b: Building) => b.ring.every(v => Math.abs(v) < H);
  const buildings: Building[] = fema
    .filter(s => s.r[0])
    .map(s => ({
      ring: tidy(local(s.r[0])),
      height: s.a.HEIGHT && s.a.HEIGHT > 1.5 ? +s.a.HEIGHT : null,
      use: s.a.PRIM_OCC ?? '',
      from: 'fema' as const,
    }))
    .filter(b => b.ring.length >= 6 && inside(b));
  const extra = combine(buildings, osm.filter(inside));
  log(
    `map: ${roads.length} road and path runs, ${water.length} water outlines, ${buildings.length} buildings (${extra} only in OSM)`,
  );
  return { roads, buildings, water, streams: chain(streams) };
}
const mid = (r: number[]) => {
  let x = 0,
    y = 0;
  for (let i = 0; i < r.length; i += 2) {
    x += r[i];
    y += r[i + 1];
  }
  return [(x * 2) / r.length, (y * 2) / r.length];
};
/**
 * OSM adds to `buildings` what FEMA misses, and its height where FEMA has none; says how many it added.
 * Map tiles overlap, so one near an edge comes twice: a second of about the same size in the same place is a copy.
 */
export function combine(buildings: Building[], osm: Building[]): number {
  const known = buildings.map(b => ({ b, m: mid(b.ring), area: 0 }));
  let extra = 0;
  for (const o of osm) {
    const [x, y] = mid(o.ring),
      area = Math.abs(ringArea(o.ring)),
      hit = known.find(
        k =>
          (!k.area || Math.min(k.area, area) > 0.8 * Math.max(k.area, area)) &&
          (ringContains(x, y, k.b.ring) || ringContains(k.m[0], k.m[1], o.ring)),
      );
    if (hit) hit.b.height ??= o.height && o.height !== 5 ? o.height : null;
    else {
      buildings.push(o);
      known.push({ b: o, m: [x, y], area });
      extra++;
    }
  }
  return extra;
}
/** a stream cut at the edges of map tiles, put back together */
export function chain(all: Features['streams'], reach = 7): Features['streams'] {
  const left = [...all],
    out: Features['streams'] = [];
  while (left.length) {
    const s = { ...left.shift()! };
    for (let found = true; found;) {
      found = false;
      const l = s.line,
        n = l.length;
      for (const [i, o] of left.entries()) {
        const m = o.line,
          k = m.length;
        if (o.cls !== s.cls) continue;
        if (Math.hypot(m[0] - l[n - 2], m[1] - l[n - 1]) < reach) s.line = [...l, ...m];
        else if (Math.hypot(m[k - 2] - l[0], m[k - 1] - l[1]) < reach) s.line = [...m, ...l];
        else continue;
        left.splice(i, 1);
        found = true;
        break;
      }
    }
    out.push(s);
  }
  return out;
}
/** points close enough together to touch every FEMA cell the square covers */
function cells(f: Frame) {
  const out: { lat: number; lon: number }[] = [],
    n = Math.ceil(f.size / 300);
  for (let a = 0; a <= n; a++)
    for (let b = 0; b <= n; b++) {
      const [lat, lon] = f.toLatLon((a / n - 0.5) * f.size, (b / n - 0.5) * f.size);
      out.push({ lat, lon });
    }
  return out;
}
/**
 * Shapes into an n×n picture of the square. Holes count within a shape, and
 * shapes only ever add: map tiles overlap at their edges, so the same river
 * comes twice there.
 */
export function fill(shapes: number[][][], n: number, size: number): Uint8Array {
  const o = new Uint8Array(n * n),
    s = n / size;
  for (const rings of shapes) {
    let lo = Infinity,
      hi = -Infinity;
    for (const g of rings)
      for (let i = 1; i < g.length; i += 2) {
        lo = Math.min(lo, g[i]);
        hi = Math.max(hi, g[i]);
      }
    const from = Math.max(0, Math.floor((size / 2 - hi) * s - 0.5)),
      to = Math.min(n - 1, Math.ceil((size / 2 - lo) * s - 0.5));
    for (let r = from; r <= to; r++) {
      const y = size / 2 - (r + 0.5) / s,
        xs: number[] = [];
      for (const g of rings)
        for (let i = 0, j = g.length - 2; i < g.length; j = i, i += 2)
          if (g[i + 1] > y !== g[j + 1] > y)
            xs.push(((g[j] - g[i]) * (y - g[i + 1])) / (g[j + 1] - g[i + 1]) + g[i]);
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const a = Math.max(0, Math.ceil((xs[i] + size / 2) * s - 0.5)),
          b = Math.min(n - 1, Math.floor((xs[i + 1] + size / 2) * s - 0.5));
        if (b >= a) o.fill(1, r * n + a, r * n + b + 1);
      }
    }
  }
  return o;
}
