/** Single trees out of a canopy height map, and where the sun stood when the photo was taken. Pure. */
import { sample } from './frame';
import type { Grid } from './frame';

export interface Crown {
  x: number;
  y: number;
  /** metres */
  h: number;
  r: number;
}
/** 3×3 binomial blur: takes the pixel noise off a crown without moving its top */
export function smooth(g: Grid<ArrayLike<number>>): Grid {
  const { w, h, v } = g,
    t = new Float32Array(w * h),
    o = new Float32Array(w * h);
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const i = r * w + c;
      t[i] = (v[c ? i - 1 : i] + 2 * v[i] + v[c < w - 1 ? i + 1 : i]) / 4;
    }
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const i = r * w + c;
      o[i] = (t[r ? i - w : i] + 2 * t[i] + t[r < h - 1 ? i + w : i]) / 4;
    }
  return { ...g, v: o };
}

/** a tree at each local top; taller trees claim more room, and a crown ends where the canopy falls away or rises again */
export function crowns(
  chm: Grid<ArrayLike<number>>,
  min = 3,
  /** how far a tree of this height keeps others off, metres */
  room = (z: number) => Math.min(3.2, Math.max(1.3, 0.9 + 0.05 * z)),
): Crown[] {
  const s = smooth(chm),
    { w, h, d, v } = s,
    out: Crown[] = [];
  for (let r = 2; r < h - 2; r++)
    for (let c = 2; c < w - 2; c++) {
      const i = r * w + c,
        z = v[i];
      /* of equal neighbours the first one is the top */
      if (z < min * 0.8 || v[i - 1] >= z || v[i + 1] > z || v[i - w] >= z || v[i + w] > z) continue;
      const R = room(z) / d,
        k = Math.ceil(R);
      let top = true,
        peak = 0;
      for (let a = -k; a <= k && top; a++)
        for (let b = -k; b <= k; b++) {
          if (a * a + b * b > R * R || r + a < 0 || r + a >= h || c + b < 0 || c + b >= w) continue;
          const q = (r + a) * w + c + b,
            n = v[q];
          if (n > z || (n === z && q < i)) {
            top = false;
            break;
          }
          if (a * a + b * b <= 2) peak = Math.max(peak, chm.v[q]);
        }
      if (!top || peak < min) continue;
      let sum = 0;
      for (let a = 0; a < 8; a++) {
        const dx = Math.cos((a * Math.PI) / 4),
          dy = Math.sin((a * Math.PI) / 4);
        let low = z,
          at = 1;
        for (; at < 9 / d; at += 0.7) {
          const cc = Math.round(c + dx * at),
            rr = Math.round(r + dy * at);
          if (cc < 0 || rr < 0 || cc >= w || rr >= h) break;
          const n = v[rr * w + cc];
          if (n < z * 0.5 || n > low + 0.6) break;
          low = Math.min(low, n);
        }
        sum += at;
      }
      const reach = (sum / 8) * d;
      out.push({
        x: s.x0 + c * d,
        y: s.y0 - r * d,
        h: peak,
        r: Math.min(Math.max(reach, 0.9 + peak * 0.035), 1.4 + peak * 0.17),
      });
    }
  return out;
}

/** mean over a (2k+1)² window, by running sums */
export function blur(g: Grid<ArrayLike<number>>, k: number): Grid {
  const { w, h, v } = g,
    t = new Float32Array(w * h),
    o = new Float32Array(w * h),
    at = (i: number, n: number) => (i < 0 ? 0 : i >= n ? n - 1 : i);
  for (let r = 0; r < h; r++) {
    let s = 0;
    for (let c = -k; c <= k; c++) s += v[r * w + at(c, w)];
    for (let c = 0; c < w; c++) {
      t[r * w + c] = s / (2 * k + 1);
      s += v[r * w + at(c + k + 1, w)] - v[r * w + at(c - k, w)];
    }
  }
  const s = new Float64Array(w);
  for (let r = -k; r <= k; r++) for (let c = 0; c < w; c++) s[c] += t[at(r, h) * w + c];
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      o[r * w + c] = s[c] / (2 * k + 1);
      s[c] += t[at(r + k + 1, h) * w + c] - t[at(r - k, h) * w + c];
    }
  return { ...g, v: o };
}
/** near-infrared, which leaves throw back strongly, less its own surroundings: a sunlit crown stands out bright from the shade around it */
export function crownLight(nir: Grid<ArrayLike<number>>): Grid {
  const fine = blur(blur(nir, 1), 1),
    wide = blur(nir, Math.round(7 / nir.d)),
    v = fine.v as Float32Array;
  for (let i = 0; i < v.length; i++) v[i] -= wide.v[i];
  return fine;
}
/** how far the height map sits from the photo: the shift, up to 14 m, that puts the most crowns on bright leaves */
export function register(trees: Crown[], light: Grid): { dx: number; dy: number } {
  const tall = trees.filter(t => t.h > 8),
    pick = tall.filter((_, i) => i % Math.ceil(tall.length / 5000) === 0),
    score = (dx: number, dy: number) => pick.reduce((s, t) => s + sample(light, t.x + dx, t.y + dy), 0);
  if (pick.length < 80) return { dx: 0, dy: 0 };
  let best = { dx: 0, dy: 0, s: score(0, 0) };
  for (const [reach, step] of [
    [14, 2],
    [2, 0.5],
  ]) {
    const c = { ...best };
    for (let a = -reach; a <= reach; a += step)
      for (let b = -reach; b <= reach; b += step) {
        const s = score(c.dx + a, c.dy + b);
        if (s > best.s) best = { dx: c.dx + a, dy: c.dy + b, s };
      }
  }
  return { dx: best.dx, dy: best.dy };
}
/**
 * Trees placed where the photo shows their crowns, as tall as the height map
 * says, plus the height map's own crowns where the photo shows only shade.
 * `chm` must already be shifted onto the photo.
 */
export function plant(light: Grid, chm: Grid<ArrayLike<number>>, own: Crown[], min = 3): Crown[] {
  const { w, h, d, v } = light,
    out: Crown[] = [],
    cell = 6,
    bins = new Map<number, number[]>(),
    key = (x: number, y: number) => Math.floor(x / cell) * 100003 + Math.floor(y / cell),
    put = (t: Crown) => {
      const k = key(t.x, t.y);
      bins.set(k, [...(bins.get(k) ?? []), out.length]);
      out.push(t);
    },
    around = (x: number, y: number, fn: (t: Crown, gap: number) => void) => {
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (const i of bins.get(key(x + a * cell, y + b * cell)) ?? [])
            fn(out[i], Math.hypot(out[i].x - x, out[i].y - y));
    },
    height = (x: number, y: number) => {
      let m = 0;
      for (let a = -2; a <= 2; a++)
        for (let b = -2; b <= 2; b++)
          if (a * a + b * b < 6) m = Math.max(m, sample(chm, x + a * 1.2, y + b * 1.2));
      return m * 0.7 + sample(chm, x, y) * 0.3;
    };
  for (let r = 3; r < h - 3; r++)
    for (let c = 3; c < w - 3; c++) {
      const i = r * w + c,
        z = v[i];
      if (z < 4 || v[i - 1] >= z || v[i + 1] > z || v[i - w] >= z || v[i + w] > z) continue;
      const x = light.x0 + c * d,
        y = light.y0 - r * d,
        t = height(x, y);
      if (t < min) continue;
      const R = Math.min(3.4, 1.2 + 0.055 * t) / d,
        k = Math.ceil(R);
      let top = true;
      for (let a = -k; a <= k && top; a++)
        for (let b = -k; b <= k; b++)
          if (
            a * a + b * b <= R * R &&
            r + a >= 0 &&
            r + a < h &&
            c + b >= 0 &&
            c + b < w &&
            v[(r + a) * w + c + b] > z
          ) {
            top = false;
            break;
          }
      if (top) put({ x, y, h: t, r: 0 });
    }
  for (const t of own) {
    let near = Infinity;
    around(t.x, t.y, (_, g) => (near = Math.min(near, g)));
    if (near > 2 + t.h * 0.09) put({ ...t, r: 0 });
  }
  /* a crown fills about the room it has, within what its height allows */
  for (const t of out) {
    const g: number[] = [];
    around(t.x, t.y, (_, gap) => gap > 0.01 && g.push(gap));
    g.sort((a, b) => a - b);
    const room = g.length ? (g.slice(0, 4).reduce((a, b) => a + b, 0) / Math.min(4, g.length)) * 0.62 : 9;
    t.r = Math.min(Math.max(room, 0.8 + t.h * 0.08), 1.3 + t.h * 0.14);
  }
  return out;
}

/** where the sun stands at a latitude on a day of the year, `hour` in solar time: degrees */
export function sunAt(lat: number, day: number, hour: number): { azimuth: number; elevation: number } {
  const R = Math.PI / 180,
    dec = -23.44 * R * Math.cos((2 * Math.PI * (day + 10)) / 365.25),
    H = (hour - 12) * 15 * R,
    p = lat * R,
    el = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H)),
    az = Math.atan2(
      -Math.cos(dec) * Math.sin(H),
      Math.sin(dec) * Math.cos(p) - Math.cos(dec) * Math.sin(p) * Math.cos(H),
    );
  return { azimuth: (az / R + 360) % 360, elevation: el / R };
}
/**
 * The sun in the photo. The date fixes the path it took across the sky; the
 * trees' shadows say where on it. Each hour is tried, and the one where the
 * open ground a shadow's length from the tall trees is darkest is kept.
 * `light` gives the photo's brightness, or NaN where something stands.
 */
export function photoSun(
  trees: Crown[],
  light: (x: number, y: number) => number,
  lat: number,
  day: number,
): { azimuth: number; elevation: number; hour: number; contrast: number } | null {
  const tall = trees.filter(t => t.h > 12 && t.h < 45),
    pick = tall.filter((_, i) => i % Math.ceil(tall.length / 6000) === 0);
  if (pick.length < 60) return null;
  const tried: { azimuth: number; elevation: number; hour: number; v: number }[] = [];
  for (let hour = 7; hour <= 17; hour += 0.25) {
    const s = sunAt(lat, day, hour);
    if (s.elevation < 15) continue;
    const a = s.azimuth * (Math.PI / 180),
      L = 1 / Math.tan(s.elevation * (Math.PI / 180));
    let sum = 0,
      n = 0;
    for (const t of pick)
      for (const q of [0.4, 0.6, 0.8]) {
        const l = light(t.x - Math.sin(a) * L * t.h * q, t.y - Math.cos(a) * L * t.h * q);
        if (l === l) {
          sum += l;
          n++;
        }
      }
    if (n > 100) tried.push({ ...s, hour, v: sum / n });
  }
  if (tried.length < 8) return null;
  const best = tried.reduce((p, q) => (q.v < p.v ? q : p)),
    mid = tried.map(t => t.v).sort((p, q) => p - q)[tried.length >> 1];
  return { azimuth: best.azimuth, elevation: best.elevation, hour: best.hour, contrast: 1 - best.v / mid };
}
