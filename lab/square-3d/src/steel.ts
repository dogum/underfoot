/** What holds a bridge up, as triangles: arches, trusses, cables, hangers, bracing and piers. Pure. */
import { face } from './solids';
import type { P3, Soup } from './solids';
import { STEP } from './spans';
import type { Rib, Span } from './spans';

const CONCRETE = [0.33, 0.32, 0.3];

/** a straight member from a to b, `w` wide and `h` deep */
export function beam(s: Soup, a: P3, b: P3, w: number, h: number, col: number[]) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    L = Math.hypot(...d);
  if (L < 0.05) return;
  const flat = Math.hypot(d[0], d[1]),
    /* sideways, level; for an upright any direction will do */
    x: P3 = flat > 0.01 * L ? [-d[1] / flat, d[0] / flat, 0] : [1, 0, 0],
    y: P3 = [
      (d[1] * x[2] - d[2] * x[1]) / L,
      (d[2] * x[0] - d[0] * x[2]) / L,
      (d[0] * x[1] - d[1] * x[0]) / L,
    ],
    at = (p: P3, i: number, j: number): P3 => [
      p[0] + (x[0] * w * i + y[0] * h * j) / 2,
      p[1] + (x[1] * w * i + y[1] * h * j) / 2,
      p[2] + (x[2] * w * i + y[2] * h * j) / 2,
    ],
    uv: [number, number][] = [
      [0, 0],
      [L, 0],
      [L, 1],
      [0, 1],
    ];
  for (const [i, j, k, l] of [
    [-1, -1, 1, -1],
    [1, -1, 1, 1],
    [1, 1, -1, 1],
    [-1, 1, -1, -1],
  ])
    face(s, [at(a, k, l), at(b, k, l), at(b, i, j), at(a, i, j)], uv, col);
}

/** steelwork along each rib, and across between the two that share a bridge */
export function steel(s: Soup, sides: Rib[], ground: (x: number, y: number) => number, col: number[]) {
  const each = 2,
    dark = col.map(v => v * 0.8);
  for (const r of sides) {
    const p = r.at,
      n = p.length,
      top = (i: number): P3 => [p[i][0], p[i][1], p[i][3]],
      low = (i: number): P3 => [p[i][0], p[i][1], p[i][2]],
      tall = Math.max(...p.map(q => q[3] - q[2])),
      deep = r.shape === 'arch' && tall > 11 ? 2.4 : 0,
      under = (i: number): P3 => [p[i][0], p[i][1], Math.max(p[i][2] + 0.2, p[i][3] - deep)],
      size = r.shape === 'cable' ? 0.45 : tall > 11 ? 0.85 : 0.6;
    for (let i = 0; i < n - 1; i += each) {
      const j = Math.min(n - 1, i + each);
      beam(s, top(i), top(j), size, size * 1.15, col);
      if (deep) {
        beam(s, under(i), under(j), size * 0.8, size * 0.9, col);
        beam(s, i % (each * 2) ? top(i) : under(i), i % (each * 2) ? under(j) : top(j), 0.35, 0.35, dark);
      }
      if (p[i][3] - p[i][2] > 1.6)
        beam(s, low(i), deep ? under(i) : top(i), r.shape === 'truss' ? 0.4 : 0.18, 0.18, dark);
      if (r.shape === 'truss')
        beam(s, i % (each * 2) ? low(i) : top(i), i % (each * 2) ? top(j) : low(j), 0.4, 0.3, dark);
      /* the floor beam it all hangs on */
      beam(s, low(i), low(j), 0.5, 0.9, dark);
    }
    if (r.shape === 'cable')
      for (let i = 2; i < n - 2; i++) {
        const h = p[i][3] - p[i][2];
        if (
          h < tall * 0.8 ||
          p
            .slice(Math.max(0, i - 7), i + 8)
            .some((q, k) => q[3] - q[2] > h || (q[3] - q[2] === h && k < Math.min(7, i)))
        )
          continue;
        beam(
          s,
          [p[i][0], p[i][1], ground(p[i][0], p[i][1]) - 1],
          [p[i][0], p[i][1], p[i][3] + 1.2],
          1.5,
          1.9,
          col,
        );
      }
  }
  if (sides.length < 2) return;
  const [a, b] = sides;
  let last: [P3, P3] | null = null;
  for (let i = 0; i < a.at.length; i += each * 2) {
    const p = a.at[i],
      q = b.at.reduce((m, v) =>
        Math.hypot(v[0] - p[0], v[1] - p[1]) < Math.hypot(m[0] - p[0], m[1] - p[1]) ? v : m,
      );
    const now: [P3, P3] = [
      [p[0], p[1], p[3]],
      [q[0], q[1], q[3]],
    ];
    /* only where a lorry fits under it, and never from a cable */
    if (
      a.shape !== 'cable' &&
      Math.min(p[3] - p[2], q[3] - q[2]) > 6.5 &&
      Math.hypot(p[0] - q[0], p[1] - q[1]) < 34
    ) {
      beam(s, now[0], now[1], 0.5, 0.6, dark);
      if (last) {
        beam(s, last[0], now[1], 0.3, 0.3, dark);
        beam(s, last[1], now[0], 0.3, 0.3, dark);
      }
      last = now;
    } else last = null;
  }
}

/** columns under a deck: close together over land, far apart over water, none in the middle of a span the steel carries */
export function piers(
  out: Soup,
  s: Span,
  ground: (x: number, y: number) => number,
  wet: (x: number, y: number) => boolean,
  /** something passes below here */
  busy: (x: number, y: number) => boolean,
  held: Rib[],
) {
  const n = s.z.length;
  let next = 14;
  const taken = (x: number, y: number) =>
    held.some(r => {
      const e = Math.min(4, r.at.length >> 2);
      return r.at.slice(e, -e).some(p => Math.hypot(p[0] - x, p[1] - y) < 16);
    });
  for (let i = 0; i < n; i++) {
    const d = i * STEP,
      x = s.line[i * 2],
      y = s.line[i * 2 + 1],
      g = ground(x, y),
      room = s.z[i] - 1.1 - g;
    if (d < next || room < 2.2 || i < 2 || i > n - 3) continue;
    if (busy(x, y) || taken(x, y)) continue;
    const a = Math.max(0, i - 1),
      b = Math.min(n - 1, i + 1),
      m = Math.hypot(s.line[b * 2] - s.line[a * 2], s.line[b * 2 + 1] - s.line[a * 2 + 1]) || 1,
      dx = (s.line[b * 2] - s.line[a * 2]) / m,
      dy = (s.line[b * 2 + 1] - s.line[a * 2 + 1]) / m,
      L = s.left[i] - 0.4,
      R = s.right[i] - 0.4,
      to = (q: number, z: number): P3 => [x - dy * q, y + dx * q, z],
      river = wet(x, y);
    if (river)
      beam(
        out,
        to((L - R) / 2, g - 3),
        to((L - R) / 2, s.z[i] - 1.1),
        Math.max(2, (L + R) * 0.8),
        2.2,
        CONCRETE,
      );
    else {
      const w = Math.min(1.5, 0.9 + room * 0.03);
      beam(out, to(L, s.z[i] - 1.6), to(-R, s.z[i] - 1.6), w, 1.1, CONCRETE);
      const posts = L + R > 9 ? [L * 0.7, -R * 0.7] : [(L - R) / 2];
      for (const q of posts) {
        const [px, py] = to(q, 0);
        beam(out, [px, py, ground(px, py) - 0.5], [px, py, s.z[i] - 2], w, w, CONCRETE);
      }
    }
    next = d + (river ? 58 : Math.min(48, Math.max(26, room * 2.6)));
  }
}
