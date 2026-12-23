/** A building's plan (see roofs.ts) as flat pieces of roof and the walls between them. Pure. */
import { ShapeUtils, Vector2 } from 'three';
import { pieces } from './outline';
import { area, holds, OPEN, OUT } from './roofs';
import type { Plan } from './roofs';

/** the part of a footprint inside a rectangle, as one ring */
export function clip(ring: number[], x0: number, y0: number, x1: number, y1: number): number[] {
  let v = ring;
  for (const [k, lim, sign] of [
    [0, x0, 1],
    [0, x1, -1],
    [1, y0, 1],
    [1, y1, -1],
  ]) {
    const o: number[] = [];
    for (let i = 0, j = v.length - 2; i < v.length; j = i, i += 2) {
      const a = (v[j + k] - lim) * sign,
        b = (v[i + k] - lim) * sign;
      if (a >= 0 !== b >= 0) {
        const t = a / (a - b);
        o.push(v[j] + (v[i] - v[j]) * t, v[j + 1] + (v[i + 1] - v[j + 1]) * t);
      }
      if (b >= 0) o.push(v[i], v[i + 1]);
    }
    v = o;
    if (v.length < 6) return [];
  }
  return v;
}

export interface Shell {
  /** pieces of roof: rings of x, y, z in the square's frame */
  tops: number[][];
  /** walls: from, to, bottom at each end, top at each end, and whether it's on the outside */
  walls: {
    a: [number, number];
    b: [number, number];
    lo: [number, number];
    hi: [number, number];
    out: boolean;
    /** metres along its side of the building where it starts */
    along?: number;
  }[];
  /** false when the outline had to be built cell by cell */
  traced?: boolean;
}
/** a plan as flat pieces; `base` is where the outside walls start */
export function shell(s: Plan, base: number): Shell {
  const { o, planes } = s,
    cut = pieces(s);
  if (!cut) return blocky(s, base);
  const W = (p: number, q: number): [number, number] => [
      o.cx + p * o.ux - q * o.uy,
      o.cy + p * o.uy + q * o.ux,
    ],
    z = (k: number, p: number, q: number) =>
      k < 0 ? base : planes[k][0] * p + planes[k][1] * q + planes[k][2],
    out: Shell = { tops: [], walls: [], traced: true };
  for (const f of cut.faces) {
    if (f.label < 0) continue;
    const [ring, ...holes] = f.rings.map(r => r.map(p => new Vector2(p[0], p[1]))),
      all = [ring, ...holes].flat();
    for (const t of ShapeUtils.triangulateShape(ring, holes))
      out.tops.push(t.flatMap(i => [...W(all[i].x, all[i].y), z(f.label, all[i].x, all[i].y)]));
  }
  for (const e of cut.borders) {
    const wall = (a: [number, number], b: [number, number], along: number) => {
      const [A, B] = [e.left, e.right].map(k => [z(k, ...a), z(k, ...b)]);
      if (e.right !== OUT && Math.max(Math.abs(A[0] - B[0]), Math.abs(A[1] - B[1])) < 0.12) return;
      out.walls.push({
        a: W(...a),
        b: W(...b),
        lo: [Math.min(A[0], B[0]), Math.min(A[1], B[1])],
        hi: [Math.max(A[0], B[0]), Math.max(A[1], B[1])],
        out: e.right === OUT,
        along,
      });
    };
    if (e.right === OUT) {
      if (e.left >= 0) wall(e.a, e.b, e.along);
      continue;
    }
    /* where one slope passes through the other the wall ends and starts again on the other side */
    const d0 = z(e.left, ...e.a) - z(e.right, ...e.a),
      d1 = z(e.left, ...e.b) - z(e.right, ...e.b);
    if (d0 * d1 < 0 && Math.min(Math.abs(d0), Math.abs(d1)) > 0.05) {
      const t = d0 / (d0 - d1),
        m: [number, number] = [e.a[0] + (e.b[0] - e.a[0]) * t, e.a[1] + (e.b[1] - e.a[1]) * t];
      wall(e.a, m, 0);
      wall(m, e.b, 0);
    } else wall(e.a, e.b, 0);
  }
  return out;
}
/** the same from the cells themselves, for the few outlines that can't be traced */
function blocky(s: Plan, base: number): Shell {
  const { o, nx, ny, gx, gy, planes, ring } = s,
    N = nx * ny,
    W = (p: number, q: number): [number, number] => [o.cx + p * o.ux - q * o.uy, o.cy + p * o.uy + q * o.ux],
    z = (k: number, p: number, q: number) =>
      k < 0 ? base : planes[k][0] * p + planes[k][1] * q + planes[k][2],
    out: Shell = { tops: [], walls: [] };
  /* cells the outline only cuts through take after the one beside them */
  const on = s.on.slice(),
    cut = new Uint8Array(N),
    cell = (p: number, q: number) =>
      Math.min(ny - 1, Math.max(0, Math.floor((q + o.w) / gy))) * nx +
      Math.min(nx - 1, Math.max(0, Math.floor((p + o.l) / gx)));
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const n =
      Math.ceil(Math.hypot(ring[i] - ring[j], ring[i + 1] - ring[j + 1]) / (Math.min(gx, gy) * 0.2)) || 1;
    for (let t = 0; t <= n; t++)
      cut[
        cell(ring[j] + ((ring[i] - ring[j]) * t) / n, ring[j + 1] + ((ring[i + 1] - ring[j + 1]) * t) / n)
      ] = 1;
  }
  for (let pass = 0; pass < 2; pass++) {
    const was = on.slice();
    for (let i = 0; i < N; i++) {
      if (was[i] !== OUT || !cut[i]) continue;
      const c = i % nx;
      for (const k of [
        c ? i - 1 : -1,
        c < nx - 1 ? i + 1 : -1,
        i - nx,
        i + nx,
        i - nx - 1,
        i - nx + 1,
        i + nx - 1,
        i + nx + 1,
      ])
        if (k >= 0 && k < N && was[k] !== OUT) {
          on[i] = was[k];
          break;
        }
    }
  }
  /* --- roofs: the fewest rectangles, trimmed to the outline --- */
  const done = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const k = on[i];
    if (done[i] || k < 0) continue;
    const c = i % nx,
      r = (i / nx) | 0;
    let w = 1,
      h = 1;
    while (c + w < nx && on[i + w] === k && !done[i + w]) w++;
    grow: for (; r + h < ny; h++)
      for (let q = 0; q < w; q++) {
        const e = i + h * nx + q;
        if (on[e] !== k || done[e]) break grow;
      }
    let edge = false;
    for (let a = 0; a < h; a++)
      for (let b = 0; b < w; b++) {
        done[i + a * nx + b] = 1;
        edge ||= !!cut[i + a * nx + b];
      }
    const x0 = -o.l + c * gx,
      y0 = -o.w + r * gy,
      x1 = x0 + w * gx,
      y1 = y0 + h * gy,
      v = edge ? clip(ring, x0 - 1e-6, y0 - 1e-6, x1 + 1e-6, y1 + 1e-6) : [x0, y0, x1, y0, x1, y1, x0, y1];
    if (v.length < 6 || area(v) < 0.02) continue;
    const t: number[] = [];
    for (let q = 0; q < v.length; q += 2) t.push(...W(v[q], v[q + 1]), z(k, v[q], v[q + 1]));
    out.tops.push(t);
  }
  /* --- walls between pieces that don't meet --- */
  const inner = (k: number, m: number, p0: number, q0: number, p1: number, q1: number) => {
    const A = [z(k, p0, q0), z(k, p1, q1)],
      B = [z(m, p0, q0), z(m, p1, q1)];
    if (Math.max(Math.abs(A[0] - B[0]), Math.abs(A[1] - B[1])) < 0.12) return;
    out.walls.push({
      a: W(p0, q0),
      b: W(p1, q1),
      lo: [Math.min(A[0], B[0]), Math.min(A[1], B[1])],
      hi: [Math.max(A[0], B[0]), Math.max(A[1], B[1])],
      out: false,
    });
  };
  for (const across of [true, false]) {
    const n = across ? nx : ny,
      m = across ? ny : nx,
      id = (u: number, v: number) => (across ? v * nx + u : u * nx + v);
    for (let u = 1; u < n; u++) {
      let from = -1,
        A = 0,
        B = 0;
      for (let v = 0; v <= m; v++) {
        let a = OUT,
          b = OUT;
        if (v < m) {
          a = on[id(u - 1, v)];
          b = on[id(u, v)];
          const p = across ? -o.l + u * gx : -o.l + (v + 0.5) * gx,
            q = across ? -o.w + (v + 0.5) * gy : -o.w + u * gy;
          if (a === OUT || b === OUT || a === b || !holds(ring, p, q)) a = b = OUT;
        }
        if (from >= 0 && (a !== A || b !== B)) {
          if (across) inner(A, B, -o.l + u * gx, -o.w + from * gy, -o.l + u * gx, -o.w + v * gy);
          else inner(A, B, -o.l + from * gx, -o.w + u * gy, -o.l + v * gx, -o.w + u * gy);
          from = -1;
        }
        if (from < 0 && a !== OUT) {
          from = v;
          A = a;
          B = b;
        }
      }
    }
  }
  /* --- the outside, along the footprint itself --- */
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const dx = ring[i] - ring[j],
      dy = ring[i + 1] - ring[j + 1],
      L = Math.hypot(dx, dy);
    if (L < 0.05) continue;
    const n = Math.max(1, Math.round(L / (Math.min(gx, gy) * 0.5))),
      ix = (-dy / L) * Math.min(gx, gy) * 0.4,
      iy = (dx / L) * Math.min(gx, gy) * 0.4,
      label = (t: number) => {
        const k = on[cell(ring[j] + (dx * (t + 0.5)) / n + ix, ring[j + 1] + (dy * (t + 0.5)) / n + iy)];
        return k === OUT ? OPEN : k;
      };
    let from = 0,
      k = label(0);
    for (let t = 1; t <= n; t++) {
      const m = t < n ? label(t) : OUT;
      if (m === k) continue;
      if (k >= 0) {
        const p0 = ring[j] + (dx * from) / n,
          q0 = ring[j + 1] + (dy * from) / n,
          p1 = ring[j] + (dx * t) / n,
          q1 = ring[j + 1] + (dy * t) / n;
        out.walls.push({
          a: W(p0, q0),
          b: W(p1, q1),
          lo: [base, base],
          hi: [z(k, p0, q0), z(k, p1, q1)],
          out: true,
        });
      }
      from = t;
      k = m;
    }
  }
  return out;
}
