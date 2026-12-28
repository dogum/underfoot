/** Tree shapes for the eye: three conifers and two broadleaf trees, one unit tall and one in radius, built of cards. */
import { BufferAttribute, BufferGeometry } from 'three';
import type { Kind } from '../src/shapes';

export const rng = (s: number) => () => {
  s = (Math.imul(s, 1664525) + 1013904223) | 0;
  return ((s >>> 8) & 0xffffff) / 0x1000000;
};
/** how wide a typical tree is for its height: what the pictures are taken at */
export const LEAN: Record<Kind, number> = { conifer: 0.19, broadleaf: 0.36 };
export const STYLES: Record<Kind, number> = { conifer: 3, broadleaf: 2 };

interface Habit {
  /** where the crown starts */
  from: number;
  /** reach of the boughs, by height within the crown */
  shape: (u: number) => number;
  whorls: number;
  arms: number;
  /** share of boughs missing */
  gap: number;
  /** how far out the needles begin */
  bare: number;
  droop: number;
}
const HABIT: Habit[] = [
  /* a fir: full to the ground */
  {
    from: 0.07,
    shape: u => (1 - u) ** 0.82 * Math.min(1, 0.7 + u * 3),
    whorls: 34,
    arms: 6,
    gap: 0.12,
    bare: 0,
    droop: 1,
  },
  /* an old pine: a long bare trunk and an open, rounded top */
  {
    from: 0.37,
    shape: u => Math.min(1, 0.5 + u * 2.2) * Math.sqrt(1 - u ** 2.4),
    whorls: 17,
    arms: 5,
    gap: 0.24,
    bare: 0.3,
    droop: 0.4,
  },
  /* a cedar or spruce: narrow, close, its boughs hanging */
  { from: 0.15, shape: u => (1 - u) ** 0.6 * 0.74, whorls: 38, arms: 5, gap: 0.1, bare: 0, droop: 1.7 },
];

/** `rich` is the one for near the eye */
export function cards(kind: Kind, rich: boolean, style = 0, seed = 3): BufferGeometry {
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    col: number[] = [],
    idx: number[] = [],
    R = rng(seed * 7919 + style * 131 + (rich ? 1 : 2)),
    lean = LEAN[kind],
    v = (x: number, y: number, z: number, n: number[], u: number, w: number, c: number) => {
      const l = Math.hypot(...n) || 1;
      pos.push(x, y, z);
      nor.push(n[0] / l, n[1] / l, n[2] / l);
      uv.push(u, w);
      col.push(c, c, c);
      return pos.length / 3 - 1;
    };
  /* bark is marked by brightness over 1.5: 2 in the open, less inside the crown. Its card coordinates sit where the spray is solid */
  const limb = (a: number[], b: number[], ra: number, rb: number, sides: number, la = 2, lb = 2) => {
    const base = pos.length / 3;
    for (let i = 0; i < sides; i++) {
      const t = (i / sides) * 6.283,
        x = Math.cos(t),
        z = Math.sin(t);
      v(a[0] + x * ra, a[1], a[2] + z * ra, [x, 0, z], 0.5, 0.45, la);
      v(b[0] + x * rb, b[1], b[2] + z * rb, [x, 0, z], 0.5, 0.45, lb);
    }
    for (let i = 0; i < sides; i++) {
      const p = base + i * 2,
        q = base + ((i + 1) % sides) * 2;
      idx.push(p, p + 1, q, q, p + 1, q + 1);
    }
  };
  /** one stem through several heights: [x, y, z, radius, light] each */
  const stem = (pts: number[][], sides: number, lobes = 0) => {
    const base = pos.length / 3;
    for (const [x, y, z, r, l] of pts)
      for (let i = 0; i <= sides; i++) {
        const t = (i / sides) * 6.283,
          c = Math.cos(t),
          q = Math.sin(t),
          /* roots run out from the foot in a few lobes */
          k = r * (1 + lobes * Math.max(0, 1 - (y + 0.03) / 0.07) * (0.5 + 0.5 * Math.sin(t * 5 + 1)));
        v(x + c * k, y, z + q * k, [c, 0, q], 0.5, 0.45, l);
      }
    for (let j = 0; j + 1 < pts.length; j++)
      for (let i = 0; i < sides; i++) {
        const a = base + j * (sides + 1) + i,
          b = a + sides + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
  };
  if (kind === 'conifer') conifer();
  else broadleaf();

  function conifer() {
    const h = HABIT[style],
      whorls = rich ? h.whorls : Math.round(h.whorls * 0.44),
      wide = rich ? 1 : 1.5;
    if (rich) limb([0, -0.03, 0], [0, 0.025, 0], 0.125, 0.078, 9);
    const foot = rich ? 0.025 : -0.03,
      k0 = (h.from - foot) / (0.94 - foot),
      r0 = 0.078 - 0.068 * k0;
    limb([0, foot, 0], [0, h.from, 0], 0.078, r0, rich ? 9 : 4, 2, 1.9);
    limb([0, h.from, 0], [0, 0.94, 0], r0, 0.01, rich ? 9 : 4, 1.72, 1.66);
    for (let w = 0; w < whorls; w++) {
      const u = Math.min(1, (w + (R() - 0.5) * 0.5) / (whorls - 1)),
        t = h.from + (0.97 - h.from) * Math.max(0, u),
        off = R() * 6.283,
        n = Math.max(3, Math.round(h.arms * (1.05 - Math.max(0, u) * 0.45)));
      for (let i = 0; i < n; i++) {
        if (R() < h.gap * (rich ? 1 : 0.5)) continue;
        const a = off + ((i + R() * 0.9) / n) * 6.283,
          len = Math.max(0.1, h.shape(Math.max(0, u)) * (0.55 + R() * 0.6)),
          x = Math.cos(a),
          z = Math.sin(a),
          y = t + (R() - 0.5) * 0.03,
          /* down at the bottom, level in the middle, up near the top */
          rise = ((t - 0.55) * 0.34 - 0.04) * len * lean * 2.2,
          half = len * 0.36 * wide * (h.bare ? 1.25 : 1),
          sag = 0.17 * len * lean * h.droop,
          tone = 0.86 + R() * 0.28,
          from = len * h.bare,
          /* along the bough, across it, and below it */
          at = (l: number, s: number, down: number): [number, number, number] => [
            x * l - z * s,
            y + rise * (l / len) - sag * (l / len) ** 2 - down,
            z * l + x * s,
          ],
          put = (q: [number, number, number], side: number, across: number, along: number, dark = 1) =>
            v(
              q[0],
              q[1],
              q[2],
              [x * 0.6 - z * side * 0.55, 0.74, z * 0.6 + x * side * 0.55],
              across,
              along,
              [0.4, 0.78, 1][Math.round(along * 2)] * (0.7 + 0.3 * t) * tone * dark,
            );
        if (h.bare && rich) limb([0, y, 0], at(len * 0.6, 0, 0.004), 0.014, 0.004, 3, 1.7, 1.7);
        const b = pos.length / 3;
        if (rich) {
          /* a ridge along the bough with needles falling away to both sides, so it has thickness from any angle */
          for (const al of [0, 0.5, 1])
            for (const s of [-1, 0, 1])
              put(
                at(from + (len * 1.04 - from) * al, half * s, Math.abs(s) * half * lean * 0.62),
                s,
                s / 2 + 0.5,
                al,
              );
          for (const r of [0, 3])
            for (const c of [0, 1])
              idx.push(b + r + c, b + r + c + 1, b + r + c + 3, b + r + c + 3, b + r + c + 1, b + r + c + 4);
          /* and twigs hanging under it */
          const k = pos.length / 3;
          for (const al of [0, 0.5, 1])
            for (const s of [0, 1])
              put(at(from + (len - from) * al, 0, (s - 0.35) * half * lean * 2), 0, s, al, 0.8);
          idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4, k + 4, k + 3, k + 5);
        } else {
          const roll = (R() - 0.5) * 1.1;
          for (const al of [0, 0.5, 1])
            for (const s of [-1, 1])
              put(
                at(
                  from + (len * 1.04 - from) * al,
                  half * s * Math.cos(roll),
                  s * Math.sin(roll) * half * lean,
                ),
                s,
                s / 2 + 0.5,
                al,
              );
          idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3, b + 2, b + 3, b + 4, b + 4, b + 3, b + 5);
        }
      }
    }
    /* the leader */
    for (let k = 0; k < 3; k++) {
      const a = k * 1.047,
        x = Math.cos(a) * 0.09,
        z = Math.sin(a) * 0.09,
        b = pos.length / 3;
      v(-x, 0.9, -z, [0, 1, 0], 0, 0, 0.8);
      v(x, 0.9, z, [0, 1, 0], 1, 0, 0.8);
      v(-x, 1.01, -z, [0, 1, 0], 0, 1, 1);
      v(x, 1.01, z, [0, 1, 0], 1, 1, 1);
      idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
  }
  /** a crown made of clumps, each with its own light and dark side, and gaps between them */
  function broadleaf() {
    const tall = style === 1,
      mid = tall ? 0.57 : 0.61,
      ry = tall ? 0.42 : 0.37,
      N = tall ? 13 : 11,
      each = rich ? 34 : 9,
      size = rich ? 0.27 : 0.5;
    if (rich) {
      const w = () => (R() - 0.5) * 0.05,
        [x1, z1, x2, z2] = [w(), w(), w(), w()],
        fork = mid - 0.24;
      stem(
        [
          [0, -0.03, 0, 0.068, 2],
          [0, 0, 0, 0.054, 2],
          [0, 0.03, 0, 0.045, 2],
          [x1 * 0.4, 0.12, z1 * 0.4, 0.041, 2],
          [x1, 0.25, z1, 0.037, 1.95],
          [x2 * 0.6, fork, z2 * 0.6, 0.033, 1.88],
          [x2, mid, z2, 0.025, 1.75],
          [x2 * 1.6, mid + 0.17, z2 * 1.6, 0.013, 1.66],
          [x2 * 1.4, mid + 0.3, z2 * 1.4, 0.003, 1.6],
        ],
        12,
        0.5,
      );
      /* the great forks, leaving the stem steeply and bending outward */
      const turn = R() * 6.283;
      for (let k = 0; k < 4; k++) {
        const a = turn + k * 1.72 + R() * 0.5,
          up = fork - 0.05 + k * 0.045,
          far = 0.42 + R() * 0.18,
          [c, q] = [Math.cos(a), Math.sin(a)];
        stem(
          [
            [x2 * 0.6, up - 0.02, z2 * 0.6, 0.026, 1.9],
            [x2 * 0.6 + c * far * 0.22, up + 0.07, z2 * 0.6 + q * far * 0.22, 0.021, 1.85],
            [c * far * 0.6, up + 0.17, q * far * 0.6, 0.015, 1.75],
            [c * far, up + 0.25 + R() * 0.06, q * far, 0.007, 1.66],
          ],
          6,
        );
      }
    } else limb([0, -0.03, 0], [0.02, mid + 0.12, 0], 0.056, 0.016, 4);
    for (let p = 0; p < N; p++) {
      const yy = 1 - (1.62 * (p + 0.5)) / N,
        rr = Math.sqrt(1 - yy * yy),
        a = p * 2.39996 + R() * 0.6,
        out = 0.5 + R() * 0.12,
        fat = 0.36 + R() * 0.13,
        c = [
          Math.cos(a) * rr * out * (tall ? 0.82 : 1.08),
          mid + yy * ry * 0.72,
          Math.sin(a) * rr * out * (tall ? 0.82 : 1.08),
        ];
      if (rich && p % 2 === 0)
        limb([0.01, mid - 0.2 - R() * 0.1, 0], [c[0] * 0.8, c[1], c[2] * 0.8], 0.022, 0.006, 4, 1.8, 1.66);
      for (let i = 0; i < each; i++) {
        const y1 = 1 - (2 * (i + 0.5)) / each,
          r1 = Math.sqrt(1 - y1 * y1),
          a1 = i * 2.39996 + p,
          d = [Math.cos(a1) * r1, y1, Math.sin(a1) * r1],
          k = fat * (0.72 + 0.34 * R()),
          q = [c[0] + d[0] * k, c[1] + d[1] * k * ry * 1.05, c[2] + d[2] * k],
          /* leaves turned to the middle of the tree are in its shade */
          open = 0.5 + 0.5 * (d[0] * Math.cos(a) * rr + d[1] * yy + d[2] * Math.sin(a) * rr),
          shade =
            (0.36 + 0.64 * open) *
            (0.62 + 0.38 * Math.min(1, Math.max(0, (q[1] - 0.28) / 0.6))) *
            (0.88 + R() * 0.24),
          s = size * (0.75 + R() * 0.5),
          th = Math.acos(Math.max(-1, Math.min(1, y1))) + (R() - 0.5) * 1.3,
          ph = a1 + (R() - 0.5) * 1.3,
          n1 = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)],
          e1 = [-Math.sin(ph), 0, Math.cos(ph)],
          e2 = [n1[1] * e1[2] - n1[2] * e1[1], n1[2] * e1[0] - n1[0] * e1[2], n1[0] * e1[1] - n1[1] * e1[0]],
          sp = R() * 6.283,
          b = pos.length / 3;
        for (const [f, w] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const g = (f - 0.5) * Math.cos(sp) - (w - 0.5) * Math.sin(sp),
            j = (f - 0.5) * Math.sin(sp) + (w - 0.5) * Math.cos(sp);
          v(
            q[0] + (e1[0] * g + e2[0] * j) * s,
            q[1] + (e1[1] * g + e2[1] * j) * s * lean * 1.2,
            q[2] + (e1[2] * g + e2[2] * j) * s,
            [d[0] + c[0] * 0.7, d[1] + yy * 0.4 + 0.3, d[2] + c[2] * 0.7],
            f,
            w,
            shade,
          );
        }
        idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
      }
    }
  }
  /* a tree is as tall as it was measured, its topmost leaf included */
  let top = 0;
  for (let i = 1; i < pos.length; i += 3) top = Math.max(top, pos[i]);
  for (let i = 1; i < pos.length; i += 3) pos[i] /= top;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(Float32Array.from(pos), 3));
  g.setAttribute('normal', new BufferAttribute(Float32Array.from(nor), 3));
  g.setAttribute('uv', new BufferAttribute(Float32Array.from(uv), 2));
  g.setAttribute('color', new BufferAttribute(Float32Array.from(col), 3));
  g.setIndex(idx);
  return g;
}
