/** A fitted ground mesh into the scene, with a skirt so no edge shows daylight. */
import type { Grid } from './frame';
import type { Glb } from './glb';

/** make a changed error grid consistent again: a parent at least its children */
export function lift(e: Float32Array, n: number) {
  const T = n - 1;
  for (let i = T * T * 2 - 3; i >= 0; i--) {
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
      if (id & 1) [bx, by, ax, ay] = [ax, ay, cx, cy];
      else [ax, ay, bx, by] = [bx, by, cx, cy];
      cx = mx;
      cy = my;
    }
    const mx = (ax + bx) >> 1,
      my = (ay + by) >> 1,
      px = mx + my - ay,
      py = my + ax - mx,
      m = my * n + mx;
    if (i < T * T * 2 - 2 - T * T)
      e[m] = Math.max(
        e[m],
        e[((ay + py) >> 1) * n + ((ax + px) >> 1)],
        e[((by + py) >> 1) * n + ((bx + px) >> 1)],
      );
  }
}

/**
 * Two grounds meet along a line, one with long steps and one with short, so on
 * a cliff they part by many metres and sky shows between them. This is the
 * strip that closes the gap: [place, low, high] at every corner of either line.
 */
export function seam(
  own: [number, number][],
  step: number,
  other: (t: number) => number,
): [number, number, number][] {
  const last = own[own.length - 1][0],
    at = new Set(own.map(o => o[0]));
  for (let t = 0; t <= last; t += step) at.add(t);
  let k = 0;
  return [...at]
    .sort((p, q) => p - q)
    .map(t => {
      while (k < own.length - 2 && own[k + 1][0] < t) k++;
      const [t0, h0] = own[k],
        [t1, h1] = own[Math.min(k + 1, own.length - 1)],
        h = t1 > t0 ? h0 + ((h1 - h0) * (t - t0)) / (t1 - t0) : h0,
        o = other(t);
      return [t, Math.min(h, o) - 0.3, Math.max(h, o) + 0.02];
    });
}

/**
 * The ground mesh, its normals left to the relief picture. Its edge drops a
 * skirt, and where coarser ground carries on beyond it (`step` of this grid's
 * cells to one of that one's) a strip joins the two.
 */
export function addGround(
  glb: Glb,
  name: string,
  g: Grid,
  m: { cr: Uint16Array; tri: Uint32Array },
  base: number,
  half: number,
  material: number,
  skirt: number,
  step = 0,
) {
  const n = m.cr.length / 2,
    T = g.w - 1,
    height = (c: number, r: number) => g.v[r * g.w + c],
    /* column, row and height of each corner beyond the mesh's own */
    more: [number, number, number][] = [],
    tri: number[] = [];
  /* the four sides, each walked so the skirt faces out */
  const sides: [(i: number) => boolean, (i: number) => number, (t: number) => [number, number], boolean][] = [
    [i => m.cr[i * 2 + 1] === 0, i => m.cr[i * 2], t => [t, 0], false],
    [i => m.cr[i * 2] === T, i => m.cr[i * 2 + 1], t => [T, t], false],
    [i => m.cr[i * 2 + 1] === T, i => m.cr[i * 2], t => [t, T], true],
    [i => m.cr[i * 2] === 0, i => m.cr[i * 2 + 1], t => [0, t], true],
  ];
  for (const [on, along, cell, back] of sides) {
    const edge: number[] = [];
    for (let i = 0; i < n; i++) if (on(i)) edge.push(i);
    edge.sort((p, q) => along(p) - along(q));
    if (skirt) {
      const e = back ? [...edge].reverse() : edge,
        k = n + more.length;
      e.forEach((i, j) => {
        more.push([m.cr[i * 2], m.cr[i * 2 + 1], height(m.cr[i * 2], m.cr[i * 2 + 1]) - skirt]);
        if (j) tri.push(e[j - 1], k + j - 1, i, i, k + j - 1, k + j);
      });
    }
    if (step) {
      const k = n + more.length,
        far = (t: number) => {
          const a = Math.min(T - step, Math.floor(t / step) * step),
            q = (t - a) / step;
          return height(...cell(a)) * (1 - q) + height(...cell(a + step)) * q;
        };
      seam(
        edge.map(i => [along(i), height(m.cr[i * 2], m.cr[i * 2 + 1])]),
        step,
        far,
      ).forEach(([t, low, high], j) => {
        const [c, r] = cell(t),
          v = k + j * 2;
        more.push([c, r, low], [c, r, high]);
        /* seen from either side */
        if (j) tri.push(v - 2, v, v - 1, v - 1, v, v + 1, v - 2, v - 1, v, v - 1, v + 1, v);
      });
    }
  }
  const all = n + more.length,
    pos = new Float32Array(all * 3),
    uv = new Uint16Array(all * 2),
    nor = new Int8Array(all * 4),
    idx = new Uint32Array(m.tri.length + tri.length);
  const put = (k: number, c: number, r: number, h: number) => {
    pos.set([-half + c * g.d, h - base, -half + r * g.d], k * 3);
    uv.set([(c / T) * 65535, (r / T) * 65535], k * 2);
    nor[k * 4 + 1] = 127;
  };
  for (let i = 0; i < n; i++) put(i, m.cr[i * 2], m.cr[i * 2 + 1], height(m.cr[i * 2], m.cr[i * 2 + 1]));
  more.forEach(([c, r, h], i) => put(n + i, c, r, h));
  idx.set(m.tri);
  idx.set(tri, m.tri.length);
  glb.node({
    name,
    mesh: glb.mesh(
      name,
      {
        POSITION: glb.data(pos, 3, { range: true }),
        NORMAL: glb.data(nor, 4, { norm: true }),
        TEXCOORD_0: glb.data(uv, 2, { norm: true }),
      },
      glb.data(idx, 1, { index: true }),
      material,
    ),
  });
  /* NORMAL is VEC3 with a byte of padding */
  const p = glb.doc.meshes[glb.doc.meshes.length - 1].primitives[0].attributes.NORMAL,
    acc = glb.doc.accessors[p];
  acc.type = 'VEC3';
  glb.doc.bufferViews[acc.bufferView].byteStride = 4;
}
