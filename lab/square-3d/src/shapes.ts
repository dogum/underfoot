/**
 * Tree shapes one unit tall and one unit in radius, with their own shading
 * baked in (dark inside, light at the tips). Used by the exporter and by the
 * viewer, which swaps between them with distance. Pure.
 */
export interface Shape {
  pos: number[];
  nor: number[];
  /** brightness, 0–1 */
  col: number[];
  idx: number[];
}
export type Kind = 'conifer' | 'broadleaf';
const rng = (s: number) => () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const unit = (x: number, y: number, z: number) => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

/** lod 0 near, 1 middle, 2 far */
export function treeShape(kind: Kind, lod: 0 | 1 | 2, seed = 1): Shape {
  return kind === 'conifer' ? conifer(lod, seed) : broadleaf(lod, seed);
}
function trunk(s: Shape, r: number, top: number, sides: number) {
  const b = s.pos.length / 3;
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2,
      x = Math.cos(a),
      z = Math.sin(a);
    s.pos.push(x * r, -0.03, z * r, x * r * 0.35, top, z * r * 0.35);
    s.nor.push(x, 0, z, x, 0, z);
    /* over 1.5 marks bark: the viewer colours it brown */
    s.col.push(1.8, 1.7);
  }
  for (let i = 0; i < sides; i++) {
    const p = b + i * 2,
      q = b + ((i + 1) % sides) * 2;
    s.idx.push(p, p + 1, q, q, p + 1, q + 1);
  }
}
function conifer(lod: number, seed: number): Shape {
  const s: Shape = { pos: [], nor: [], col: [], idx: [] },
    R = rng(seed);
  /* bare lower trunk, widest a third of the way up, a narrow top */
  const reach = (t: number) => Math.pow(1 - t, 0.8) * Math.min(1, 0.45 + (t - 0.1) * 2.6);
  if (lod === 2) {
    const ring = (y: number, r: number, c: number, up: number) => {
      const b = s.pos.length / 3;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + y * 7;
        s.pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
        s.nor.push(...unit(Math.cos(a), up, Math.sin(a)));
        s.col.push(c);
      }
      return b;
    };
    const a = ring(0.1, 0.5, 0.35, 0.1),
      b = ring(0.3, 0.86, 0.72, 0.45),
      c = ring(0.66, 0.42, 0.9, 0.5),
      t = s.pos.length / 3;
    s.pos.push(0, 1, 0);
    s.nor.push(0, 1, 0);
    s.col.push(1);
    for (let i = 0; i < 5; i++) {
      const j = (i + 1) % 5;
      s.idx.push(
        a + i,
        b + i,
        a + j,
        a + j,
        b + i,
        b + j,
        b + i,
        c + i,
        b + j,
        b + j,
        c + i,
        c + j,
        c + i,
        t,
        c + j,
      );
    }
    return s;
  }
  trunk(s, 0.055, 0.9, lod ? 3 : 6);
  const whorls = lod ? 10 : 20,
    arms = lod ? 6 : 10;
  for (let w = 0; w < whorls; w++) {
    const t = 0.1 + 0.88 * Math.pow(w / (whorls - 1), 0.92),
      n = Math.max(4, Math.round(arms * (1 - t * 0.45))),
      off = R() * 6.28;
    for (let i = 0; i < n; i++) {
      const a = off + ((i + R() * 0.5) / n) * Math.PI * 2,
        len = Math.max(0.05, reach(t) * (0.78 + R() * 0.38)),
        x = Math.cos(a),
        z = Math.sin(a),
        y = t + (R() - 0.5) * 0.02,
        droop = 0.035 + 0.05 * (1 - t) * (0.6 + R() * 0.8),
        half = len * (lod ? 0.5 : 0.34) + 0.03,
        b = s.pos.length / 3,
        put = (l: number, side: number, yy: number, c: number) => {
          s.pos.push(x * l - z * side, yy, z * l + x * side);
          s.nor.push(...unit(x * 0.75 - z * side * 1.4, 0.72, z * 0.75 + x * side * 1.4));
          s.col.push(c);
        };
      put(0, 0, y + 0.012, 0.3);
      put(len * 0.62, half, y - droop * 0.75, 0.72);
      put(len, 0, y - droop, 1);
      put(len * 0.62, -half, y - droop * 0.75, 0.72);
      if (lod) s.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      else {
        /* a raised spine folds the frond so it catches light on one side */
        put(len * 0.55, 0, y - droop * 0.3 + 0.012, 0.8);
        s.idx.push(b, b + 1, b + 4, b + 4, b + 1, b + 2, b + 4, b + 2, b + 3, b, b + 4, b + 3);
      }
    }
  }
  const b = s.pos.length / 3;
  s.pos.push(0.05, 0.92, 0, -0.03, 0.92, 0.045, -0.03, 0.92, -0.045, 0, 1.0, 0);
  s.nor.push(1, 0.4, 0, -0.5, 0.4, 0.8, -0.5, 0.4, -0.8, 0, 1, 0);
  s.col.push(0.8, 0.8, 0.8, 1);
  s.idx.push(b, b + 3, b + 1, b + 1, b + 3, b + 2, b + 2, b + 3, b);
  return s;
}

const T = (1 + Math.sqrt(5)) / 2,
  ICO = [
    -1,
    T,
    0,
    1,
    T,
    0,
    -1,
    -T,
    0,
    1,
    -T,
    0,
    0,
    -1,
    T,
    0,
    1,
    T,
    0,
    -1,
    -T,
    0,
    1,
    -T,
    T,
    0,
    -1,
    T,
    0,
    1,
    -T,
    0,
    -1,
    -T,
    0,
    1,
  ],
  FACE = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4,
    3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ];
function ball(depth: number) {
  let p: number[][] = [],
    f = FACE.slice();
  for (let i = 0; i < 12; i++) p.push(unit(ICO[i * 3], ICO[i * 3 + 1], ICO[i * 3 + 2]));
  for (let k = 0; k < depth; k++) {
    const mid = new Map<string, number>(),
      m = (a: number, b: number) => {
        const key = a < b ? a + ',' + b : b + ',' + a;
        let i = mid.get(key);
        if (i == null) {
          i = p.length;
          p.push(unit(p[a][0] + p[b][0], p[a][1] + p[b][1], p[a][2] + p[b][2]));
          mid.set(key, i);
        }
        return i;
      },
      g: number[] = [];
    for (let i = 0; i < f.length; i += 3) {
      const [a, b, c] = [f[i], f[i + 1], f[i + 2]],
        x = m(a, b),
        y = m(b, c),
        z = m(c, a);
      g.push(a, x, z, b, y, x, c, z, y, x, y, z);
    }
    f = g;
  }
  return { p, f };
}
function broadleaf(lod: number, seed: number): Shape {
  const s: Shape = { pos: [], nor: [], col: [], idx: [] },
    R = rng(seed + 77);
  const lump = (cx: number, cy: number, cz: number, rx: number, ry: number, depth: number, rough: number) => {
    const g = ball(depth),
      b = s.pos.length / 3,
      ph = [R() * 9, R() * 9, R() * 9];
    for (const [x, y, z] of g.p) {
      const k =
          1 +
          rough *
            (Math.sin(x * 4.1 + ph[0]) * Math.sin(y * 4.7 + ph[1]) +
              Math.sin(z * 5.3 + ph[2]) * 0.7 +
              (R() - 0.5) * 0.9),
        Y = cy + y * ry * k;
      s.pos.push(cx + x * rx * k, Y, cz + z * rx * k);
      s.nor.push(...unit(x, y + 0.35, z));
      s.col.push(Math.min(1, Math.max(0.28, 0.35 + Y * 0.72)));
    }
    for (const i of g.f) s.idx.push(b + i);
  };
  if (lod === 2) {
    lump(0, 0.58, 0, 0.92, 0.42, 0, 0.1);
    return s;
  }
  trunk(s, 0.06, 0.5, lod ? 3 : 6);
  if (lod === 1) {
    lump(0, 0.58, 0, 0.86, 0.4, 1, 0.16);
    return s;
  }
  lump(0, 0.62, 0, 0.62, 0.37, 2, 0.16);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.283 + R();
    lump(Math.cos(a) * 0.5, 0.42 + R() * 0.26, Math.sin(a) * 0.5, 0.42, 0.2 + R() * 0.06, 1, 0.2);
  }
  /* loose leaf clusters break up the outline */
  for (let i = 0; i < 170; i++) {
    const u = unit(R() * 2 - 1, R() * 1.7 - 0.6, R() * 2 - 1),
      k = 0.86 + R() * 0.2,
      c = [u[0] * k, 0.58 + u[1] * 0.42 * k, u[2] * k],
      b = s.pos.length / 3,
      q = 0.05 + R() * 0.07;
    for (let j = 0; j < 3; j++) {
      s.pos.push(c[0] + (R() - 0.5) * q * 2.4, c[1] + (R() - 0.5) * q * 1.5, c[2] + (R() - 0.5) * q * 2.4);
      s.nor.push(...unit(u[0], u[1] + 0.4, u[2]));
      s.col.push(Math.min(1, 0.45 + c[1] * 0.65));
    }
    s.idx.push(b, b + 1, b + 2);
  }
  return s;
}
