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

/** the ground mesh, its normals left to the relief picture, and a skirt down its edge */
export function addGround(
  glb: Glb,
  name: string,
  g: Grid,
  m: { cr: Uint16Array; tri: Uint32Array },
  base: number,
  half: number,
  material: number,
  skirt: number,
) {
  const n = m.cr.length / 2,
    T = g.w - 1,
    edge: number[][] = [[], [], [], []];
  for (let i = 0; i < n; i++) {
    const c = m.cr[i * 2],
      r = m.cr[i * 2 + 1];
    if (r === 0) edge[0].push(i);
    if (c === T) edge[1].push(i);
    if (r === T) edge[2].push(i);
    if (c === 0) edge[3].push(i);
  }
  edge[0].sort((a, b) => m.cr[a * 2] - m.cr[b * 2]);
  edge[1].sort((a, b) => m.cr[a * 2 + 1] - m.cr[b * 2 + 1]);
  edge[2].sort((a, b) => m.cr[b * 2] - m.cr[a * 2]);
  edge[3].sort((a, b) => m.cr[b * 2 + 1] - m.cr[a * 2 + 1]);
  const extra = skirt ? edge.reduce((s, e) => s + e.length, 0) : 0,
    pos = new Float32Array((n + extra) * 3),
    uv = new Uint16Array((n + extra) * 2),
    nor = new Int8Array((n + extra) * 4),
    idx = new Uint32Array(m.tri.length + (skirt ? edge.reduce((s, e) => s + (e.length - 1) * 6, 0) : 0));
  const put = (k: number, i: number, down: number) => {
    const c = m.cr[i * 2],
      r = m.cr[i * 2 + 1];
    pos.set([-half + c * g.d, g.v[r * g.w + c] - base - down, -half + r * g.d], k * 3);
    uv.set([(c / T) * 65535, (r / T) * 65535], k * 2);
    nor[k * 4 + 1] = 127;
  };
  for (let i = 0; i < n; i++) put(i, i, 0);
  idx.set(m.tri);
  if (skirt) {
    let k = n,
      q = m.tri.length;
    for (const e of edge) {
      e.forEach((i, j) => {
        put(k + j, i, skirt);
        if (j) {
          idx.set([e[j - 1], k + j - 1, i, i, k + j - 1, k + j], q);
          q += 6;
        }
      });
      k += e.length;
    }
  }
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
