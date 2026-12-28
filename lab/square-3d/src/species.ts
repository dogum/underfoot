/** Conifer or broadleaf, tree by tree, and the colour of its leaves. */
import { NLCD_NAME } from '../../../src/data/nlcd';
import { nlcdGrids } from '../../../src/data/nlcdgrid';
import { lin } from './pictures';
import type { Kind } from './shapes';

/** NLCD, asked up to three times: its server drops requests now and then, and without it conifers are a guess */
export async function landCover(lat: number, lon: number, half: number) {
  for (let t = 0; ; t++) {
    const g = await nlcdGrids(lat, lon, half);
    if (g.code || t === 2) return g;
    await new Promise(r => setTimeout(r, 1500 * (t + 1)));
  }
}

/** more deciduous than evergreen, going by the land-cover map; without one, no */
export function leafy(g: Awaited<ReturnType<typeof landCover>>): boolean {
  let d = 0,
    e = 0;
  for (const c of g.code?.px ?? [])
    if (c === 41 || c === 43 || c === 90) d++;
    else if (c === 42) e++;
  return d > e;
}
/** the classes the trees stand in, most first */
export function mix(codes: (number | null)[]) {
  const n = new Map<string, number>();
  for (const c of codes) {
    const k = c == null ? 'unmapped' : ((NLCD_NAME as Record<number, string>)[c] ?? String(c));
    n.set(k, (n.get(k) ?? 0) + 1);
  }
  return [...n]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([k, v]) => `${Math.round((v / codes.length) * 100)}% ${k.toLowerCase()}`)
    .join(', ');
}

/** each tree's value averaged with its neighbours' within `r` metres */
export function stand(t: { x: number; y: number }[], v: number[], r: number): number[] {
  const bins = new Map<number, number[]>(),
    key = (x: number, y: number) => Math.floor(x / r) * 100003 + Math.floor(y / r);
  t.forEach((q, i) => {
    const k = key(q.x, q.y),
      b = bins.get(k);
    if (b) b.push(i);
    else bins.set(k, [i]);
  });
  return t.map((q, i) => {
    let s = v[i] * 2,
      n = 2;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const j of bins.get(key(q.x + a * r, q.y + b * r)) ?? [])
          if ((t[j].x - q.x) ** 2 + (t[j].y - q.y) ** 2 < r * r) {
            s += v[j];
            n++;
          }
    return s / n;
  });
}

/** a leaf colour that keeps the photo's hue and drops its shadows */
export function leafColour(c: number[], k: Kind, q: number): number[] {
  const l = c.map(lin),
    m = (l[0] + l[1] + l[2]) / 3 || 0.01,
    want = k === 'conifer' ? [0.05, 0.075, 0.032] : [0.09, 0.125, 0.04],
    wm = (want[0] + want[1] + want[2]) / 3,
    bright = Math.min(1.7, Math.max(0.7, (m / wm) ** 0.45)) * (0.82 + q * 0.36);
  return want.map((v, i) => (v * 0.55 + (l[i] / m) * wm * 0.45) * bright);
}

/**
 * Conifer or broadleaf. NLCD calls a stand evergreen or deciduous when more
 * than three quarters of its trees are, and mixed otherwise; within each class
 * the brightest trees in near-infrared are taken as broadleaf up to the share
 * that fits. Trees outside mapped forest follow the forest around them, and
 * with no map at all the split is wherever the brightness divides best.
 */
export function species(t: { h: number }[], shine: number[], code: (number | null)[]): Kind[] {
  const out: Kind[] = t.map(() => 'conifer'),
    count = (c: number) => code.filter(x => x === c).length,
    [leafy, ever, mixed] = [count(41), count(42), count(43)],
    share: Record<string, number> = { 41: 0.9, 42: 0.12, 43: 0.5, 90: 0.75 };
  if (code.every(c => c == null)) {
    const cut = otsu(shine);
    return t.map((_, i) => (shine[i] > cut ? 'broadleaf' : 'conifer'));
  }
  const woods = leafy + ever + mixed,
    /* in town and in the open, planted and pioneer trees lean leafy */
    rest =
      woods > 200 ? Math.min(0.92, ((leafy * 0.9 + ever * 0.12 + mixed * 0.5) / woods) * 0.8 + 0.18) : 0.7,
    groups = new Map<string, number[]>();
  code.forEach((c, i) => {
    const k = share[String(c)] != null ? String(c) : 'rest',
      g = groups.get(k);
    if (g) g.push(i);
    else groups.set(k, [i]);
  });
  for (const [k, g] of groups) {
    const s = share[k] ?? rest,
      /* where conifers rule, the tallest are conifers */
      score = (i: number) => shine[i] - (s < 0.6 ? Math.max(0, t[i].h - 14) * 2 : 0);
    g.sort((a, b) => score(b) - score(a));
    for (const i of g.slice(0, Math.round(g.length * s))) out[i] = 'broadleaf';
  }
  return out;
}

/** the split that best separates a list into two groups (Otsu 1979) */
export function otsu(v: number[]): number {
  const h = new Float64Array(256);
  for (const x of v) h[Math.max(0, Math.min(255, Math.round(x)))]++;
  let sum = 0;
  h.forEach((c, i) => (sum += c * i));
  let w = 0,
    s = 0,
    best = 0,
    at = 255;
  for (let i = 0; i < 256; i++) {
    w += h[i];
    s += h[i] * i;
    const o = v.length - w;
    if (!w || !o) continue;
    const g = w * o * (s / w - (sum - s) / o) ** 2;
    if (g > best) {
      best = g;
      at = i;
    }
  }
  return at;
}
