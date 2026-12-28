/**
 * The borders between the pieces of a roof, traced once and shared, so nothing
 * gapes. Steps at an angle come out straight, and two slopes that meet do so on
 * the line where their planes cross. Pure.
 */
import { area, OUT } from './roofs';
import type { Plan } from './roofs';

export type P2 = [number, number];
export interface Arc {
  pts: P2[];
  /** grid nodes at its ends; -1 for a closed loop */
  from: number;
  to: number;
  left: number;
  right: number;
}
const PAD = 2,
  off = (p: P2, a: P2, b: P2) => {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      L = Math.hypot(dx, dy);
    return L < 1e-9
      ? Math.hypot(p[0] - a[0], p[1] - a[1])
      : Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / L;
  };

/** fewest points that stay within `tol` of the line */
export function simple(p: P2[], tol: number): P2[] {
  if (p.length < 3) return p;
  let best = 0,
    at = 0;
  for (let i = 1; i + 1 < p.length; i++) {
    const e = off(p[i], p[0], p[p.length - 1]);
    if (e > best) {
      best = e;
      at = i;
    }
  }
  if (best <= tol) return [p[0], p[p.length - 1]];
  return [...simple(p.slice(0, at + 1), tol).slice(0, -1), ...simple(p.slice(at), tol)];
}
/** where a corner was cut off by half a cell, put it back */
function sharpen(p: P2[], cell: number): P2[] {
  const o = p.slice();
  for (let i = 0; i + 3 < o.length; i++) {
    const [a, b, c, d] = o.slice(i, i + 4),
      len = (u: P2, v: P2) => Math.hypot(u[0] - v[0], u[1] - v[1]);
    if (len(b, c) > cell * 1.4 || len(a, b) < cell * 1.5 || len(c, d) < cell * 1.5) continue;
    const u = [b[0] - a[0], b[1] - a[1]],
      v = [d[0] - c[0], d[1] - c[1]],
      det = u[0] * v[1] - u[1] * v[0];
    if (Math.abs(det) < 0.4 * Math.hypot(...u) * Math.hypot(...v)) continue;
    const t = ((c[0] - a[0]) * v[1] - (c[1] - a[1]) * v[0]) / det,
      x: P2 = [a[0] + u[0] * t, a[1] + u[1] * t];
    if (len(x, b) < cell * 1.5 && len(x, c) < cell * 1.5) o.splice(i + 1, 2, x);
  }
  return o;
}

/** the borders between a plan's pieces, in the building's own frame, reaching a little past the footprint */
export function arcs(s: Plan): Arc[] {
  const { o, nx, ny, gx, gy, planes } = s,
    w = nx + PAD * 2,
    h = ny + PAD * 2,
    cell = Math.max(gx, gy),
    lab = new Int16Array(w * h).fill(OUT);
  let edge: number[] = [];
  for (let r = 0; r < ny; r++)
    for (let c = 0; c < nx; c++) {
      const k = s.on[r * nx + c],
        i = (r + PAD) * w + c + PAD;
      lab[i] = k;
      if (k !== OUT) edge.push(i);
    }
  /* past the footprint everything takes after the nearest piece, so borders run on straight across the outline */
  while (edge.length) {
    const next: number[] = [];
    for (const i of edge) {
      const c = i % w;
      for (const k of [c ? i - 1 : -1, c < w - 1 ? i + 1 : -1, i - w, i + w])
        if (k >= 0 && k < w * h && lab[k] === OUT) {
          lab[k] = lab[i];
          next.push(k);
        }
    }
    edge = next;
  }
  const W = w + 1,
    P = (c: number, r: number): P2 => [-o.l + (c - PAD) * gx, -o.w + (r - PAD) * gy],
    /* the unit edges leaving a node: where to, what's on either side, and a name for the edge */
    out = (n: number) => {
      const c = n % W,
        r = (n / W) | 0,
        e: { to: number; left: number; right: number; id: number; mid: P2 }[] = [],
        /* a vertical edge above node (c, y), a horizontal one right of node (x, r) */
        up = (y: number) => c > 0 && c < w && y >= 0 && y < h && lab[y * w + c - 1] !== lab[y * w + c],
        side = (x: number) => r > 0 && r < h && x >= 0 && x < w && lab[(r - 1) * w + x] !== lab[r * w + x];
      if (up(r))
        e.push({
          to: n + W,
          left: lab[r * w + c - 1],
          right: lab[r * w + c],
          id: n * 2,
          mid: P(c, r + 0.5),
        });
      if (up(r - 1))
        e.push({
          to: n - W,
          left: lab[(r - 1) * w + c],
          right: lab[(r - 1) * w + c - 1],
          id: (n - W) * 2,
          mid: P(c, r - 0.5),
        });
      if (side(c))
        e.push({
          to: n + 1,
          left: lab[r * w + c],
          right: lab[(r - 1) * w + c],
          id: n * 2 + 1,
          mid: P(c + 0.5, r),
        });
      if (side(c - 1))
        e.push({
          to: n - 1,
          left: lab[(r - 1) * w + c - 1],
          right: lab[r * w + c - 1],
          id: (n - 1) * 2 + 1,
          mid: P(c - 0.5, r),
        });
      return e;
    },
    seen = new Set<number>(),
    list: Arc[] = [],
    walk = (n: number, first: ReturnType<typeof out>[number], loop: boolean) => {
      const pts: P2[] = loop ? [] : [P(n % W, (n / W) | 0)];
      let e = first,
        at = n;
      for (;;) {
        seen.add(e.id);
        pts.push(e.mid);
        at = e.to;
        const more = out(at);
        if (at === n || more.length !== 2) break;
        e = more[0].id === e.id ? more[1] : more[0];
      }
      if (loop) pts.push(pts[0]);
      else pts.push(P(at % W, (at / W) | 0));
      list.push({ pts, from: loop ? -1 : n, to: loop ? -1 : at, left: first.left, right: first.right });
    };
  const total = W * (h + 1);
  for (let n = 0; n < total; n++) {
    const e = out(n);
    if (e.length && e.length !== 2) for (const q of e) if (!seen.has(q.id)) walk(n, q, false);
  }
  for (let n = 0; n < total; n++) for (const q of out(n)) if (!seen.has(q.id)) walk(n, q, true);

  /* --- two slopes that meet: the border is the line their planes share --- */
  const line = (a: Arc) => {
      if (a.left < 0 || a.right < 0 || a.from < 0) return null;
      const A = planes[a.left],
        B = planes[a.right],
        u = [A[0] - B[0], A[1] - B[1], A[2] - B[2]],
        g = Math.hypot(u[0], u[1]);
      if (g < 0.06) return null;
      const l = [u[0] / g, u[1] / g, u[2] / g],
        near = a.pts.filter(p => Math.abs(l[0] * p[0] + l[1] * p[1] + l[2]) < cell * 1.4).length;
      return near > a.pts.length * 0.8 ? l : null;
    },
    crease = list.map(line),
    move = new Map<number, P2>(),
    ends = new Map<number, number[][]>();
  list.forEach((a, i) => {
    const l = crease[i];
    if (l) for (const n of [a.from, a.to]) ends.set(n, [...(ends.get(n) ?? []), l]);
  });
  for (const [n, L] of ends) {
    const p = P(n % W, (n / W) | 0);
    let to: P2 | null = null,
      cross = 0.2;
    for (let i = 0; i < L.length; i++)
      for (let j = 0; j < i; j++) {
        const d = L[i][0] * L[j][1] - L[i][1] * L[j][0];
        if (Math.abs(d) <= cross) continue;
        cross = Math.abs(d);
        to = [(L[i][1] * L[j][2] - L[j][1] * L[i][2]) / d, (L[j][0] * L[i][2] - L[i][0] * L[j][2]) / d];
      }
    if (!to || Math.hypot(to[0] - p[0], to[1] - p[1]) > cell * 2) {
      const e = L[0][0] * p[0] + L[0][1] * p[1] + L[0][2];
      to = Math.abs(e) < cell * 1.6 ? [p[0] - L[0][0] * e, p[1] - L[0][1] * e] : null;
    }
    if (to) move.set(n, to);
  }
  const far = (p: P2, l: number[]) => Math.abs(l[0] * p[0] + l[1] * p[1] + l[2]);
  return list
    .map((a, i) => {
      const p = a.pts.slice(),
        l = crease[i];
      if (a.from >= 0) p[0] = move.get(a.from) ?? p[0];
      if (a.to >= 0) p[p.length - 1] = move.get(a.to) ?? p[p.length - 1];
      if (l && far(p[0], l) < cell * 0.6 && far(p[p.length - 1], l) < cell * 0.6)
        return { ...a, pts: [p[0], p[p.length - 1]] };
      if (a.from < 0) {
        /* a loop is cut where it runs straight, and again at its far side */
        const q = p.slice(0, -1),
          n = q.length;
        let at = 0;
        for (let k = 0; k < n; k++)
          if (off(q[k], q[(k + n - 2) % n], q[(k + 2) % n]) < 1e-6 && n > 6) {
            at = k;
            break;
          }
        const turn = [...q.slice(at), ...q.slice(0, at + 1)];
        let mid = 0;
        turn.forEach((v, k) => {
          const d = Math.hypot(v[0] - turn[0][0], v[1] - turn[0][1]);
          if (d > Math.hypot(turn[mid][0] - turn[0][0], turn[mid][1] - turn[0][1])) mid = k;
        });
        const v = sharpen(
          [
            ...simple(turn.slice(0, mid + 1), cell * 0.62).slice(0, -1),
            ...simple(turn.slice(mid), cell * 0.62),
          ],
          cell,
        );
        return { ...a, pts: v };
      }
      return { ...a, pts: sharpen(simple(p, cell * 0.62), cell) };
    })
    .filter(a => a.from >= 0 || (a.pts.length > 3 && area(a.pts.flat()) > cell * cell * 1.5));
}
