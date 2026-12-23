/** Buildings and roads as triangles. Pure: ground heights come in as a function. */
import { ShapeUtils, Vector2 } from 'three';
import type { Building, Road } from './features';

export interface Soup {
  pos: number[];
  nor: number[];
  uv: number[];
  col: number[];
  idx: number[];
}
export const soup = (): Soup => ({ pos: [], nor: [], uv: [], col: [], idx: [] });
type P3 = [number, number, number];
/** x east, y north, z up in; glTF's Y-up out */
function face(s: Soup, p: P3[], uv: [number, number][], col: number[]) {
  const [a, b, c] = p,
    u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
    n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
    L = Math.hypot(...n) || 1,
    o = s.pos.length / 3;
  p.forEach((q, i) => {
    s.pos.push(q[0], q[2], -q[1]);
    s.nor.push(n[0] / L, n[2] / L, -n[1] / L);
    s.uv.push(...uv[i]);
    s.col.push(...col);
  });
  for (let i = 1; i + 1 < p.length; i++) s.idx.push(o, o + i, o + i + 1);
}

/** the smallest rectangle around a ring: centre, unit long axis, half length, half width */
export function box(ring: number[]) {
  let best = { a: Infinity, cx: 0, cy: 0, ux: 1, uy: 0, l: 0, w: 0 };
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length,
      L = Math.hypot(ring[j] - ring[i], ring[j + 1] - ring[i + 1]);
    if (L < 0.5) continue;
    const ux = (ring[j] - ring[i]) / L,
      uy = (ring[j + 1] - ring[i + 1]) / L;
    let a = Infinity,
      b = -Infinity,
      c = Infinity,
      d = -Infinity;
    for (let k = 0; k < ring.length; k += 2) {
      const p = ring[k] * ux + ring[k + 1] * uy,
        q = -ring[k] * uy + ring[k + 1] * ux;
      a = Math.min(a, p);
      b = Math.max(b, p);
      c = Math.min(c, q);
      d = Math.max(d, q);
    }
    const area = (b - a) * (d - c);
    if (area < best.a) {
      const m = (a + b) / 2,
        n = (c + d) / 2,
        long = b - a >= d - c;
      best = {
        a: area,
        cx: m * ux - n * uy,
        cy: m * uy + n * ux,
        ux: long ? ux : -uy,
        uy: long ? uy : ux,
        l: Math.max(b - a, d - c) / 2,
        w: Math.min(b - a, d - c) / 2,
      };
    }
  }
  return best;
}
/** a guess when nobody recorded a height: storeys from the footprint */
export function guessHeight(area: number, use: string) {
  if (/dwelling|residential/i.test(use)) return area > 220 ? 6 : 4;
  return area < 70 ? 3 : area < 250 ? 4 : area < 900 ? 5.5 : 7;
}

export interface Look {
  wall: number[];
  /** marked for the viewer by adding 1000 (glass) or 2000 (stone) to how far along the wall a point is */
  face?: 'siding' | 'glass' | 'stone';
  roof: number[];
  /** the photo sees this roof: use it */
  seen: boolean;
}
export function building(
  b: Building,
  look: Look,
  ground: (x: number, y: number) => number,
  uv: (x: number, y: number) => [number, number],
  walls: Soup,
  roofs: Soup,
  plain: Soup,
) {
  const r = b.ring;
  let area = 0,
    lo = Infinity,
    hi = -Infinity;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    area += (r[j] * r[i + 1] - r[i] * r[j + 1]) / 2;
    const g = ground(r[i], r[i + 1]);
    lo = Math.min(lo, g);
    hi = Math.max(hi, g);
  }
  const g0 = look.face === 'glass' ? 1000 : look.face === 'stone' ? 2000 : 0,
    o = box(r),
    H = b.height ?? guessHeight(area, b.use),
    base = lo - 0.6,
    at = lo + (hi - lo) * 0.5,
    top = look.seen ? roofs : plain,
    wall = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) => {
      const L = Math.hypot(x1 - x0, y1 - y0);
      face(
        walls,
        [
          [x0, y0, base],
          [x1, y1, base],
          [x1, y1, z1],
          [x0, y0, z0],
        ],
        [
          [g0, base - at],
          [g0 + L, base - at],
          [g0 + L, z1 - at],
          [g0, z0 - at],
        ],
        look.wall,
      );
    },
    tile = (p: P3[]) =>
      face(
        top,
        p,
        p.map(q => uv(q[0], q[1])),
        look.seen ? [1, 1, 1] : look.roof,
      );
  const pitched = area / o.a > 0.7 && o.w < 11 && H < 13 && (b.height == null || H < 11);
  if (pitched) {
    const rise = Math.min(o.w * 0.62, H * 0.55),
      eave = at + H - rise * 0.75,
      over = 0.45,
      P = (l: number, w: number, z: number): P3 => [
        o.cx + o.ux * l - o.uy * w,
        o.cy + o.uy * l + o.ux * w,
        z,
      ],
      c = [P(-o.l, -o.w, 0), P(o.l, -o.w, 0), P(o.l, o.w, 0), P(-o.l, o.w, 0)];
    wall(c[0][0], c[0][1], c[1][0], c[1][1], eave, eave);
    wall(c[2][0], c[2][1], c[3][0], c[3][1], eave, eave);
    for (const s of [1, -1]) {
      const a = P(s * o.l, -s * o.w, eave),
        d = P(s * o.l, s * o.w, eave),
        k = P(s * o.l, 0, eave + rise),
        W = o.w * 2;
      wall(a[0], a[1], d[0], d[1], eave, eave);
      face(
        walls,
        [a, d, k],
        [
          [0, eave - at],
          [W, eave - at],
          [W / 2, eave + rise - at],
        ],
        look.wall,
      );
    }
    const l = o.l + over,
      w = o.w + over,
      drop = (rise / o.w) * over;
    tile([P(-l, -w, eave - drop), P(l, -w, eave - drop), P(l, 0, eave + rise), P(-l, 0, eave + rise)]);
    tile([P(l, w, eave - drop), P(-l, w, eave - drop), P(-l, 0, eave + rise), P(l, 0, eave + rise)]);
    return;
  }
  const z = at + H;
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length;
    wall(r[i], r[i + 1], r[j], r[j + 1], z + 0.4, z + 0.4);
  }
  const pts: Vector2[] = [];
  for (let i = 0; i < r.length; i += 2) pts.push(new Vector2(r[i], r[i + 1]));
  for (const t of ShapeUtils.triangulateShape(pts, [])) tile(t.map(i => [pts[i].x, pts[i].y, z] as P3));
}

/** a road laid on the ground, or a bridge carried straight from bank to bank */
export function road(
  r: Road,
  col: number[],
  ground: (x: number, y: number) => number,
  lift: number,
  out: Soup,
  deck: Soup,
) {
  const l = r.line,
    n = l.length / 2;
  if (n < 2) return;
  const s = r.bridge ? deck : out,
    b = s.pos.length / 3,
    w = r.width / 2,
    /* the banks, read a little back from the ends so the drop to the water isn't in it */
    bank = (i: number, j: number) => {
      const L = Math.hypot(l[i * 2] - l[j * 2], l[i * 2 + 1] - l[j * 2 + 1]) || 1,
        dx = (l[i * 2] - l[j * 2]) / L,
        dy = (l[i * 2 + 1] - l[j * 2 + 1]) / L;
      let z = -Infinity;
      for (let q = 0; q <= 8; q += 2) z = Math.max(z, ground(l[i * 2] + dx * q, l[i * 2 + 1] + dy * q));
      return z;
    },
    z0 = r.bridge ? bank(0, 1) : 0,
    z1 = r.bridge ? bank(n - 1, n - 2) : 0;
  let d = 0;
  const L: P3[] = [],
    R: P3[] = [],
    D: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = Math.max(0, i - 1),
      q = Math.min(n - 1, i + 1);
    let dx = l[q * 2] - l[p * 2],
      dy = l[q * 2 + 1] - l[p * 2 + 1];
    const m = Math.hypot(dx, dy) || 1;
    dx /= m;
    dy /= m;
    if (i) d += Math.hypot(l[i * 2] - l[i * 2 - 2], l[i * 2 + 1] - l[i * 2 - 1]);
    const x = l[i * 2],
      y = l[i * 2 + 1],
      a: P3 = [x - dy * w, y + dx * w, 0],
      c: P3 = [x + dy * w, y - dx * w, 0];
    if (r.bridge) a[2] = c[2] = z0 + ((z1 - z0) * i) / (n - 1) + 0.25;
    else {
      const g = ground(x, y);
      /* a road is level side to side; let it lean no more than the ground nearly does */
      a[2] = Math.max(g, ground(a[0], a[1])) + lift;
      c[2] = Math.max(g, ground(c[0], c[1])) + lift;
    }
    L.push(a);
    R.push(c);
    D.push(d);
  }
  for (let i = 0; i < n; i++) {
    for (const [p, u] of [
      [L[i], 0],
      [R[i], 1],
    ] as [P3, number][]) {
      s.pos.push(p[0], p[2], -p[1]);
      s.nor.push(0, 1, 0);
      /* across in metres from the middle, along in metres; the sign of v's offset says marked or not */
      s.uv.push((u - 0.5) * r.width + (r.marked ? 100 : 0), D[i]);
      s.col.push(...col);
    }
    if (i) {
      const k = b + i * 2;
      s.idx.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
  }
  if (!r.bridge) return;
  const stone = [0.3, 0.29, 0.27];
  for (let i = 1; i < n; i++)
    for (const [E, k] of [
      [L, 1],
      [R, -1],
    ] as [P3[], number][]) {
      const p = E[i - 1],
        q = E[i],
        lo = -1.1,
        up = 0.85,
        F: P3[] = [
          [p[0], p[1], p[2] + lo],
          [q[0], q[1], q[2] + lo],
          [q[0], q[1], q[2] + up],
          [p[0], p[1], p[2] + up],
        ],
        uv: [number, number][] = [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ];
      face(deck, k > 0 ? F : F.slice().reverse(), uv, stone);
      face(deck, k > 0 ? F.slice().reverse() : F, uv, stone);
    }
}
