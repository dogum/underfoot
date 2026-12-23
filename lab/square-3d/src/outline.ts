/** The pieces of a roof as polygons: the footprint cut along the borders between them. Pure. */
import { arcs } from './borders';
import type { P2 } from './borders';
import { area, holds, OPEN, OUT } from './roofs';
import type { Plan } from './roofs';

export interface Piece {
  label: number;
  /** outline first, then any holes in it */
  rings: P2[][];
}
export interface Border {
  a: P2;
  b: P2;
  /** the pieces on either side; OUT for the open air */
  left: number;
  right: number;
  /** how far along its stretch of outline `a` is */
  along: number;
}
/** the footprint cut along the borders; null when the pieces don't add up to it */
export function pieces(s: Plan): { faces: Piece[]; borders: Border[] } | null {
  let ring: P2[] = [],
    turn = 0;
  for (let i = 0, j = s.ring.length - 2; i < s.ring.length; j = i, i += 2) {
    turn += s.ring[j] * s.ring[i + 1] - s.ring[i] * s.ring[j + 1];
    if (Math.hypot(s.ring[i] - s.ring[j], s.ring[i + 1] - s.ring[j + 1]) > 0.02)
      ring.push([s.ring[i], s.ring[i + 1]]);
  }
  if (turn < 0) ring = ring.reverse();
  const flat = ring.flat(),
    V: P2[] = ring.slice(),
    E: { a: number; b: number; left: number; right: number; along: number }[] = [],
    cuts: { t: number; v: number }[][] = ring.map(() => []),
    nodes = new Map<number, number>(),
    add = (p: P2) => V.push(p) - 1;
  for (const a of arcs(s)) {
    const id = a.pts.map((p, i) => {
      const n = i === 0 ? a.from : i === a.pts.length - 1 ? a.to : -1;
      if (n < 0) return add(p);
      if (!nodes.has(n)) nodes.set(n, add(p));
      return nodes.get(n)!;
    });
    if (a.from < 0) id[id.length - 1] = id[0];
    for (let i = 1; i < id.length; i++) {
      const p = V[id[i - 1]],
        q = V[id[i]],
        on: { t: number; v: number }[] = [];
      for (let k = 0; k < ring.length; k++) {
        const c = ring[k],
          d = ring[(k + 1) % ring.length],
          u = [q[0] - p[0], q[1] - p[1]],
          v = [d[0] - c[0], d[1] - c[1]],
          det = u[0] * v[1] - u[1] * v[0];
        if (Math.abs(det) < 1e-9) continue;
        const t = ((c[0] - p[0]) * v[1] - (c[1] - p[1]) * v[0]) / det,
          e = ((c[0] - p[0]) * u[1] - (c[1] - p[1]) * u[0]) / det;
        if (t <= 0 || t >= 1 || e <= 0 || e >= 1) continue;
        const n = add([p[0] + u[0] * t, p[1] + u[1] * t]);
        on.push({ t, v: n });
        cuts[k].push({ t: e, v: n });
      }
      const stops = [id[i - 1], ...on.sort((x, y) => x.t - y.t).map(x => x.v), id[i]];
      for (let k = 1; k < stops.length; k++) {
        const [x, y] = [V[stops[k - 1]], V[stops[k]]];
        if (holds(flat, (x[0] + y[0]) / 2, (x[1] + y[1]) / 2))
          E.push({ a: stops[k - 1], b: stops[k], left: a.left, right: a.right, along: 0 });
      }
    }
  }
  const wall = E.length;
  ring.forEach((c, k) => {
    const n = (k + 1) % ring.length,
      L = Math.hypot(ring[n][0] - c[0], ring[n][1] - c[1]),
      stops = [{ t: 0, v: k }, ...cuts[k].sort((x, y) => x.t - y.t), { t: 1, v: n }];
    for (let i = 1; i < stops.length; i++)
      E.push({ a: stops[i - 1].v, b: stops[i].v, left: NaN, right: OUT, along: stops[i - 1].t * L });
  });
  /* --- faces: keep to the left at every corner --- */
  const star: number[][] = V.map(() => []),
    from = (h: number) => (h & 1 ? E[h >> 1].b : E[h >> 1].a),
    to = (h: number) => from(h ^ 1),
    dead = new Uint8Array(E.length);
  E.forEach((_, i) => {
    star[from(i * 2)].push(i * 2);
    star[from(i * 2 + 1)].push(i * 2 + 1);
  });
  /* a border that leads nowhere is no border */
  for (let again = true; again;) {
    again = false;
    for (const q of star)
      if (q.length === 1) {
        const h = q[0];
        dead[h >> 1] = 1;
        q.length = 0;
        const other = star[to(h)];
        other.splice(other.indexOf(h ^ 1), 1);
        again = true;
      }
  }
  const angle = (h: number) => Math.atan2(V[to(h)][1] - V[from(h)][1], V[to(h)][0] - V[from(h)][0]);
  for (const q of star) q.sort((x, y) => angle(x) - angle(y));
  const done = new Uint8Array(E.length * 2),
    /* which face lies to the left of each half-edge */
    face = new Int32Array(E.length * 2).fill(-1),
    solid: { ring: P2[]; size: number; half: number[]; holes: P2[][] }[] = [],
    holes: typeof solid = [];
  for (let h0 = 0; h0 < E.length * 2; h0++) {
    if (done[h0] || dead[h0 >> 1]) continue;
    const f: (typeof solid)[number] = { ring: [], size: 0, half: [], holes: [] };
    let air = false;
    for (let h = h0; !done[h];) {
      done[h] = 1;
      const [a, b] = [V[from(h)], V[to(h)]],
        q = star[to(h)];
      f.ring.push(a);
      f.half.push(h);
      f.size += (a[0] * b[1] - b[0] * a[1]) / 2;
      if (h >> 1 >= wall && h & 1) air = true;
      h = q[(q.indexOf(h ^ 1) + q.length - 1) % q.length];
    }
    /* two borders on the same line have nothing between them */
    if (air || Math.abs(f.size) < 0.01) continue;
    (f.size > 0 ? solid : holes).push(f);
  }
  solid.forEach((f, i) => f.half.forEach(h => (face[h] = i)));
  for (const q of holes) {
    const [x, y] = q.ring[0];
    let home = -1;
    solid.forEach((f, i) => {
      if (f.size <= -q.size || (home >= 0 && f.size >= solid[home].size)) return;
      if (!f.ring.includes(q.ring[0]) && holds(f.ring.flat(), x, y)) home = i;
    });
    if (home < 0) return null;
    solid[home].holes.push(q.ring);
    for (const h of q.half) face[h] = home;
  }
  /* --- a face is whatever most of the cells in it are --- */
  const { o, nx, ny, gx, gy, on } = s,
    votes = solid.map(() => new Map<number, number>()),
    flats = solid.map(f => [f.ring, ...f.holes].map(r => r.flat())),
    spans = flats.map(([r]) => {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < r.length; i++) {
        b[i % 2] = Math.min(b[i % 2], r[i]);
        b[2 + (i % 2)] = Math.max(b[2 + (i % 2)], r[i]);
      }
      return b;
    });
  let cells = 0,
    wrong = 0;
  for (let i = 0; i < nx * ny; i++) {
    if (on[i] === OUT) continue;
    const x = -o.l + ((i % nx) + 0.5) * gx,
      y = -o.w + (((i / nx) | 0) + 0.5) * gy,
      f = flats.findIndex(([r, ...hole], k) => {
        const b = spans[k];
        return (
          x >= b[0] &&
          x <= b[2] &&
          y >= b[1] &&
          y <= b[3] &&
          holds(r, x, y) &&
          !hole.some(q => holds(q, x, y))
        );
      });
    if (f < 0) continue;
    cells++;
    votes[f].set(on[i], (votes[f].get(on[i]) ?? 0) + 1);
  }
  const label = votes.map((v, i) => {
    if (v.size) {
      const [k, n] = [...v].reduce((m, q) => (q[1] > m[1] ? q : m));
      for (const m of v.values()) wrong += m;
      wrong -= n;
      return k;
    }
    /* a sliver between cells: what its borders say */
    for (const h of solid[i].half) if (h >> 1 < wall) return h & 1 ? E[h >> 1].right : E[h >> 1].left;
    return OPEN;
  });
  /* --- does it add up? --- */
  const whole = area(flat),
    all = flats.reduce((m, r) => m + r.reduce((n, q, i) => n + (i ? -1 : 1) * area(q), 0), 0);
  if (Math.abs(all - whole) > whole * 0.01 || wrong > cells * 0.15) return null;
  const side = (h: number, air: number) => (face[h] < 0 ? air : label[face[h]]);
  return {
    faces: solid.map((f, i) => ({ label: label[i], rings: [f.ring, ...f.holes] })),
    borders: E.flatMap((e, i) =>
      dead[i] || (face[i * 2] < 0 && face[i * 2 + 1] < 0)
        ? []
        : [
            {
              a: V[e.a],
              b: V[e.b],
              left: side(i * 2, OPEN),
              right: i >= wall ? OUT : side(i * 2 + 1, OPEN),
              along: e.along,
            },
          ],
    ),
  };
}
