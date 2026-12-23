/**
 * A height grid as triangles: right-triangulated irregular networks (Evans,
 * Kirkpatrick and Townsend 2001; the bottom-up form is Mapbox's Martini). Big
 * triangles where the ground is flat, down to one cell where it isn't, no
 * cracks. Pure.
 */
import type { Grid } from './frame';

export interface Mesh {
  /** grid column and row of each vertex */
  cr: Uint16Array;
  tri: Uint32Array;
}
/** the error at each grid point if it were left out, times `weight` there */
export function errors(g: Grid, weight?: Float32Array): Float32Array {
  const n = g.w,
    T = n - 1,
    v = g.v,
    e = new Float32Array(n * n),
    all = T * T * 2 - 2,
    parents = all - T * T;
  if (T & (T - 1)) throw new Error('the grid must be 2^k + 1 across');
  for (let i = all - 1; i >= 0; i--) {
    let id = i + 2,
      ax = 0,
      ay = 0,
      bx = 0,
      by = 0,
      cx = 0,
      cy = 0;
    if (id & 1) bx = by = cx = T;
    else ax = ay = cy = T;
    while ((id >>= 1) > 1) {
      const mx = (ax + bx) >> 1,
        my = (ay + by) >> 1;
      if (id & 1) {
        bx = ax;
        by = ay;
        ax = cx;
        ay = cy;
      } else {
        ax = bx;
        ay = by;
        bx = cx;
        by = cy;
      }
      cx = mx;
      cy = my;
    }
    const mx = (ax + bx) >> 1,
      my = (ay + by) >> 1,
      px = mx + my - ay,
      py = my + ax - mx,
      m = my * n + mx;
    let x = Math.abs((v[ay * n + ax] + v[by * n + bx]) / 2 - v[m]) * (weight ? weight[m] : 1);
    if (i < parents) {
      const l = ((ay + py) >> 1) * n + ((ax + px) >> 1),
        r = ((by + py) >> 1) * n + ((bx + px) >> 1);
      x = Math.max(x, e[l], e[r]);
    }
    if (x > e[m]) e[m] = x;
  }
  return e;
}
/** `skip` drops whole triangles, by the grid position of their middle */
export function mesh(
  n: number,
  e: Float32Array,
  max: number,
  skip?: (c: number, r: number) => boolean,
): Mesh {
  const T = n - 1,
    ids = new Uint32Array(n * n),
    cr: number[] = [],
    tri: number[] = [];
  const id = (x: number, y: number) => {
    const i = y * n + x;
    if (!ids[i]) {
      cr.push(x, y);
      ids[i] = cr.length / 2;
    }
    return ids[i] - 1;
  };
  const go = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => {
    const mx = (ax + bx) >> 1,
      my = (ay + by) >> 1;
    if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && e[my * n + mx] > max) {
      go(cx, cy, ax, ay, mx, my);
      go(bx, by, cx, cy, mx, my);
    } else if (!skip?.((ax + bx + cx) / 3, (ay + by + cy) / 3)) tri.push(id(ax, ay), id(bx, by), id(cx, cy));
  };
  go(0, 0, T, T, T, 0);
  go(T, T, 0, 0, 0, T);
  return { cr: Uint16Array.from(cr), tri: Uint32Array.from(tri) };
}
/** the finest mesh of at most `most` triangles, no finer than `floor` metres */
export function fit(
  n: number,
  e: Float32Array,
  most: number,
  floor: number,
  skip?: (c: number, r: number) => boolean,
) {
  let m = floor,
    out = mesh(n, e, m, skip);
  while (out.tri.length / 3 > most) out = mesh(n, e, (m *= 1.35), skip);
  return { ...out, error: m };
}
/** the ground's normals as a picture: red east, green north, blue up */
export function normals(g: Grid): Uint8Array {
  const { w, h, d, v } = g,
    o = new Uint8Array(w * h * 3);
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const i = r * w + c,
        a = c ? i - 1 : i,
        b = c < w - 1 ? i + 1 : i,
        n = r ? i - w : i,
        s = r < h - 1 ? i + w : i,
        gx = (v[b] - v[a]) / ((b - a) * d || 1),
        gy = (v[n] - v[s]) / (((s - n) / w) * d || 1),
        L = Math.hypot(gx, gy, 1);
      o[i * 3] = (-gx / L) * 127.5 + 127.5;
      o[i * 3 + 1] = (-gy / L) * 127.5 + 127.5;
      o[i * 3 + 2] = (1 / L) * 127.5 + 127.5;
    }
  return o;
}
