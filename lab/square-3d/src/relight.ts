/**
 * What the photo caught that isn't the ground: the shade of its own morning,
 * and the bridges, boats and glare on its rivers. Pure.
 */
import { lin } from './pictures';

const byte = Uint8Array.from({ length: 4097 }, (_, i) => {
  const v = i / 4096;
  return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
});
const LIN = Float32Array.from({ length: 256 }, (_, i) => lin(i)),
  srgb = (v: number) => byte[Math.min(4096, Math.max(0, Math.round(v * 4096)))],
  ease = (a: number, b: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

/**
 * Where the sun didn't reach: `n`×`n` heights of whatever stood there, `d`
 * metres apart, rows from north to south. Goes over the square once, away from
 * the sun, carrying the height of the shade along.
 */
export function shadeMap(top: Float32Array, n: number, d: number, azimuth: number, elevation: number) {
  const R = Math.PI / 180,
    /* the way the shade falls: columns east, rows south */
    dx = -Math.sin(azimuth * R),
    dy = Math.cos(azimuth * R),
    down = Math.abs(dy) >= Math.abs(dx),
    lead = down ? dy : dx,
    side = (down ? dx : dy) / Math.abs(lead),
    fall = Math.hypot(1, side) * d * Math.tan(elevation * R),
    out = new Uint8Array(n * n),
    id = (a: number, b: number) => (down ? a * n + b : b * n + a);
  let before = new Float32Array(n).fill(-1e9);
  for (let k = 0; k < n; k++) {
    const a = lead > 0 ? k : n - 1 - k,
      now = new Float32Array(n);
    for (let b = 0; b < n; b++) {
      const from = b - side,
        i = Math.floor(from),
        t = from - i,
        s = i >= 0 && i + 1 < n ? before[i] * (1 - t) + before[i + 1] * t - fall : -1e9,
        z = top[id(a, b)];
      if (s > z + 0.6) out[id(a, b)] = 1;
      now[b] = Math.max(s, z);
    }
    before = now;
  }
  return out;
}

/**
 * Bring the shaded parts of a photo up to the light around them. `shade` says
 * where shade should be, on its own coarser grid; only pixels that really are
 * dark for their surroundings are changed. Returns the share of the photo it lifted.
 */
export function lift(rgb: Uint8Array, P: number, shade: Uint8Array, n: number): number {
  const B = Math.max(8, Math.round(P / 60)),
    m = Math.ceil(P / B),
    lit = new Float64Array(m * m * 4),
    all = { lit: [0, 0, 0, 0], dark: [0, 0, 0, 0] },
    at = (r: number, c: number) =>
      shade[Math.min(n - 1, ((r * n) / P) | 0) * n + Math.min(n - 1, ((c * n) / P) | 0)];
  for (let r = 0; r < P; r += 2)
    for (let c = 0; c < P; c += 2) {
      const i = (r * P + c) * 3,
        dark = at(r, c),
        q = (((r / B) | 0) * m + ((c / B) | 0)) * 4,
        to = dark ? all.dark : all.lit;
      for (let k = 0; k < 3; k++) {
        const v = LIN[rgb[i + k]];
        to[k] += v;
        if (!dark) lit[q + k] += v;
      }
      to[3]++;
      if (!dark) lit[q + 3]++;
    }
  if (all.dark[3] < 500 || all.lit[3] < 500) return 0;
  const gain = [0, 1, 2].map(k =>
      Math.min(6, Math.max(1, all.lit[k] / all.lit[3] / (all.dark[k] / all.dark[3]))),
    ),
    mean = [0, 1, 2].map(k => all.lit[k] / all.lit[3]),
    lum = (a: ArrayLike<number>, o = 0) => a[o] * 0.3 + a[o + 1] * 0.59 + a[o + 2] * 0.11,
    around = new Float32Array(m * m * 3);
  for (let i = 0; i < m * m; i++) {
    /* the sunlit ground nearest by, a hundred metres round; the whole square has a say only where there's none */
    const sum = mean.map(v => v * B * B * 0.004);
    let of = B * B * 0.004;
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++) {
        const y = ((i / m) | 0) + a,
          x = (i % m) + b,
          w = 1 / (1 + 3 * (a * a + b * b));
        if (y < 0 || x < 0 || y >= m || x >= m) continue;
        for (let k = 0; k < 3; k++) sum[k] += lit[(y * m + x) * 4 + k] * w;
        of += lit[(y * m + x) * 4 + 3] * w;
      }
    for (let k = 0; k < 3; k++) around[i * 3 + k] = sum[k] / of;
  }
  /* how much of each spot is shade, softened, so no edge shows */
  const soft = new Float32Array(n * n),
    pass = new Float32Array(n * n),
    K = 2;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      let s = 0;
      for (let b = -K; b <= K; b++) s += shade[r * n + Math.min(n - 1, Math.max(0, c + b))];
      pass[r * n + c] = s / (2 * K + 1);
    }
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      let s = 0;
      for (let a = -K; a <= K; a++) s += pass[Math.min(n - 1, Math.max(0, r + a)) * n + c];
      soft[r * n + c] = s / (2 * K + 1);
    }
  let changed = 0;
  for (let r = 0; r < P; r++)
    for (let c = 0; c < P; c++) {
      const s = soft[Math.min(n - 1, ((r * n) / P) | 0) * n + Math.min(n - 1, ((c * n) / P) | 0)];
      if (s < 0.05) continue;
      const i = (r * P + c) * 3,
        v = [LIN[rgb[i]], LIN[rgb[i + 1]], LIN[rgb[i + 2]]],
        /* the light around, bilinear between blocks */
        y = Math.min(m - 1.001, Math.max(0, (r + 0.5) / B - 0.5)),
        x = Math.min(m - 1.001, Math.max(0, (c + 0.5) / B - 0.5)),
        yi = y | 0,
        xi = x | 0,
        fy = y - yi,
        fx = x - xi,
        beside = [0, 1, 2].map(
          k =>
            (around[(yi * m + xi) * 3 + k] * (1 - fx) +
              around[(yi * m + Math.min(m - 1, xi + 1)) * 3 + k] * fx) *
              (1 - fy) +
            (around[(Math.min(m - 1, yi + 1) * m + xi) * 3 + k] * (1 - fx) +
              around[(Math.min(m - 1, yi + 1) * m + Math.min(m - 1, xi + 1)) * 3 + k] * fx) *
              fy,
        ),
        near = lum(beside),
        t = ease(0.05, 0.75, s) * ease(0.75, 0.42, lum(v) / near);
      if (t <= 0) continue;
      changed++;
      const w = v.map((e, k) => e * gain[k]),
        l = lum(w),
        /* the darker it was, the less its colour means: near black, take the hue of the sunlit ground beside it */
        plain = ease(0.5, 0.12, lum(v) / near) * 0.85;
      for (let k = 0; k < 3; k++) {
        const usual = (beside[k] / near) * l;
        w[k] = Math.min(usual * 1.35, Math.max(usual * 0.7, w[k])) * (1 - plain) + usual * plain;
      }
      const over = Math.min(1, (near * 1.05) / Math.max(1e-4, l));
      for (let k = 0; k < 3; k++) rgb[i + k] = srgb(v[k] * (1 - t) + w[k] * over * t);
    }
  return changed / (P * P);
}

/** each water cell's distance from the shore, in cells, up to 255 */
export function offshore(wet: Uint8Array, n: number): Uint8Array {
  const d = Uint8Array.from(wet, v => (v ? 255 : 0)),
    least = (i: number, k: number) => {
      if (d[k] + 1 < d[i]) d[i] = d[k] + 1;
    };
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      if (c) least(i, i - 1);
      if (r) least(i, i - n);
    }
  for (let r = n - 1; r >= 0; r--)
    for (let c = n - 1; c >= 0; c--) {
      const i = r * n + c;
      if (c < n - 1) least(i, i + 1);
      if (r < n - 1) least(i, i + n);
    }
  return d;
}
/** out from the banks, wide water takes the middle colour of the water around it: bridges, their shade and boats go */
export function clear(rgb: Uint8Array, P: number, wet: Uint8Array, n: number, size: number) {
  const far = offshore(wet, n),
    cell = size / n,
    B = Math.max(1, Math.round((110 / size) * P)),
    m = Math.ceil(P / B),
    out = (r: number, c: number) =>
      far[Math.min(n - 1, ((r * n) / P) | 0) * n + Math.min(n - 1, ((c * n) / P) | 0)] * cell,
    seen: number[][][] = Array.from({ length: m * m }, () => [[], [], []]);
  for (let r = 0; r < P; r += 3)
    for (let c = 0; c < P; c += 3)
      if (out(r, c) > 7)
        for (let k = 0; k < 3; k++) seen[((r / B) | 0) * m + ((c / B) | 0)][k].push(rgb[(r * P + c) * 3 + k]);
  const col = seen.map(s => (s[0].length > 60 ? s.map(v => v.sort((a, b) => a - b)[v.length >> 1]) : null));
  if (!col.some(Boolean)) return;
  /* blocks without open water take after their neighbours */
  for (let pass = 0; pass < 40 && col.some(c => !c); pass++) {
    const was = col.slice();
    for (let i = 0; i < m * m; i++) {
      if (was[i]) continue;
      const c = i % m,
        by = [c ? was[i - 1] : null, c < m - 1 ? was[i + 1] : null, was[i - m], was[i + m]].filter(
          v => v,
        ) as number[][];
      if (by.length) col[i] = [0, 1, 2].map(k => by.reduce((s, v) => s + v[k], 0) / by.length);
    }
  }
  const at = (y: number, x: number) =>
    col[Math.min(m - 1, Math.max(0, y)) * m + Math.min(m - 1, Math.max(0, x))] ?? [60, 75, 70];
  for (let r = 0; r < P; r++)
    for (let c = 0; c < P; c++) {
      const t = ease(6, 15, out(r, c));
      if (t <= 0) continue;
      const y = (r + 0.5) / B - 0.5,
        x = (c + 0.5) / B - 0.5,
        yi = Math.floor(y),
        xi = Math.floor(x),
        fy = y - yi,
        fx = x - xi,
        a = at(yi, xi),
        b = at(yi, xi + 1),
        e = at(yi + 1, xi),
        g = at(yi + 1, xi + 1),
        i = (r * P + c) * 3;
      for (let k = 0; k < 3; k++)
        rgb[i + k] =
          rgb[i + k] * (1 - t) +
          ((a[k] * (1 - fx) + b[k] * fx) * (1 - fy) + (e[k] * (1 - fx) + g[k] * fx) * fy) * t;
    }
}
