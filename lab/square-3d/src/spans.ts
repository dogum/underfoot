/**
 * Bridges as a laser survey found them: where the deck runs, how wide it is,
 * and the steel that stands over it. The survey looks down, so the line of an
 * arch, a truss or a cable is measured, and what hangs from it is filled in.
 * Pure.
 */
import type { Road } from './features';
import { under } from './leaves';

export interface Span extends Road {
  /** height of the deck at each point of the line, and how far it reaches left and right of it */
  z: number[];
  left: number[];
  right: number[];
  /** where it meets the next deck and has no wall of its own */
  open?: { left: Uint8Array; right: Uint8Array };
}
export interface Rib {
  /** x, y, deck height and height of the steel's top, every STEP metres */
  at: [number, number, number, number][];
  /** hangs from towers rather than standing as an arch or truss */
  shape: 'arch' | 'truss' | 'cable';
}
type Height = (x: number, y: number) => number;
/** metres between points along a bridge */
export const STEP = 3;

const pick = (v: number[], q: number) =>
  v.sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * q))];
/** a run of numbers, each the middle one of those within k of it, then evened out */
export function calm(v: number[], k: number, m: number): number[] {
  const near = (a: number[], i: number, r: number) => a.slice(Math.max(0, i - r), i + r + 1),
    /* the window shrinks towards an end so the end itself stays put */
    reach = (i: number, r: number) => Math.min(r, i, v.length - 1 - i),
    a = v.map((_, i) => pick(near(v, i, Math.max(1, reach(i, k))), 0.5));
  return a.map((_, i) => {
    const w = near(a, i, reach(i, m));
    return w.reduce((s, x) => s + x, 0) / w.length;
  });
}

/** map tiles cut bridges in pieces: pieces that carry straight on from each other become one */
export function join(roads: Road[]): Road[] {
  const left = roads.map(r => ({ ...r, line: [...r.line] })),
    out: Road[] = [];
  const dir = (l: number[], end: boolean) => {
    const n = l.length,
      k = Math.min(n - 2, 6),
      [a, b, c, d] = end ? [l[n - 2 - k], l[n - 1 - k], l[n - 2], l[n - 1]] : [l[0], l[1], l[k], l[k + 1]],
      m = Math.hypot(c - a, d - b) || 1;
    return [(c - a) / m, (d - b) / m];
  };
  while (left.length) {
    const r = left.pop()!;
    for (let more = true; more;) {
      more = false;
      for (let i = 0; i < left.length; i++) {
        const s = left[i];
        if (s.cls !== r.cls) continue;
        const ends: [number[], number[]][] = [
          [r.line, s.line],
          [s.line, r.line],
        ];
        for (const [a, b] of ends) {
          const n = a.length,
            u = dir(a, true),
            v = dir(b, false);
          if (Math.hypot(a[n - 2] - b[0], a[n - 1] - b[1]) > 5 || u[0] * v[0] + u[1] * v[1] < 0.9) continue;
          r.line = [...a, ...b.slice(Math.hypot(a[n - 2] - b[0], a[n - 1] - b[1]) < 1 ? 2 : 0)];
          left.splice(i, 1);
          more = true;
          break;
        }
        if (more) break;
      }
    }
    out.push(r);
  }
  return out;
}
/** unit vector along a line at point i, and its left */
function way(l: number[], i: number): [number, number] {
  const n = l.length / 2,
    a = Math.max(0, i - 1),
    b = Math.min(n - 1, i + 1),
    dx = l[b * 2] - l[a * 2],
    dy = l[b * 2 + 1] - l[a * 2 + 1],
    m = Math.hypot(dx, dy) || 1;
  return [dx / m, dy / m];
}

/** steeper than this and it isn't the deck that was measured */
const SHEER = 0.3;
/** null where the survey shows no deck: it gets drawn bank to bank instead */
export function deck(r: Road, hard: Height, ground: Height, green: Height = () => 0): Span | null {
  const l = r.line,
    n = l.length / 2,
    bank = Array.from({ length: n }, (_, i) => ground(l[i * 2], l[i * 2 + 1]));
  let raw: number[] = [],
    seen = 0;
  for (let i = 0; i < n; i++) {
    const [dx, dy] = way(l, i),
      v: number[] = [];
    for (let s = -1; s <= 1; s++)
      for (let t = -3; t <= 3; t++) {
        const q = (t / 3) * Math.max(0.5, r.width / 2 - 0.8),
          h = hard(l[i * 2] + dx * s - dy * q, l[i * 2 + 1] + dy * s + dx * q);
        if (h === h) v.push(h);
      }
    /* the lower part of what's there: traffic, lamps and bracing stand above a deck */
    raw.push(v.length > 5 ? pick(v, 0.35) : NaN);
    if (v.length > 5) seen++;
  }
  if (seen < n * 0.5 || seen < 2) return null;
  let last = raw.find(h => h === h)!;
  for (let i = 0; i < n; i++) raw[i] === raw[i] ? (last = raw[i]) : (raw[i] = last);
  const steep = (v: number[]) => v.some((h, i) => i && Math.abs(h - v[i - 1]) > SHEER * STEP);
  if (steep(calm(raw, 9, 4))) {
    raw = under(raw, r.cls === 'path', STEP) ?? raw;
    /* still up in the leaves at both ends: the deck was never seen */
    const leaves = bank.filter((_, i) => green(l[i * 2], l[i * 2 + 1]) > 0.05).length;
    if (Math.min(raw[0] - bank[0], raw[n - 1] - bank[n - 1]) > 3 && leaves > n * 0.3) return null;
  }
  const z = calm(raw, 9, 4).map((h, i) => Math.max(h, bank[i])),
    /* a boardwalk is as low as the meadow beside it, so its edges can't be measured: the map's width has to do */
    low =
      pick(
        z.map((h, i) => h - bank[i]),
        0.75,
      ) < 1.6,
    side = (sign: number) =>
      calm(
        z.map((h, i) => {
          const [dx, dy] = way(l, i);
          let w = Math.max(1, r.width / 2 - 0.5),
            miss = 0;
          for (let q = w; !low && q < 13 && miss < 2; q += 0.5) {
            const e = hard(l[i * 2] - dy * q * sign, l[i * 2 + 1] + dx * q * sign);
            /* a kerb or a rail is still deck; a drop, or steel, is its end */
            if (Math.abs(e - h) < 1.3) {
              w = q;
              miss = 0;
            } else miss++;
          }
          return w;
        }),
        9,
        5,
      );
  return { ...r, z, left: side(1), right: side(-1) };
}

/** decks that lie side by side meet halfway, and a footway that is part of a wider deck goes */
export function share(all: Span[]): Span[] {
  const bins = new Map<string, [Span, number][]>(),
    C = 30,
    key = (x: number, y: number) => `${Math.floor(x / C)},${Math.floor(y / C)}`;
  for (const s of all)
    for (let i = 0; i < s.z.length; i++) {
      const k = key(s.line[i * 2], s.line[i * 2 + 1]);
      bins.set(k, [...(bins.get(k) ?? []), [s, i]]);
    }
  const under = new Map<Span, number>();
  for (const s of all) {
    s.open = { left: new Uint8Array(s.z.length), right: new Uint8Array(s.z.length) };
    for (let i = 0; i < s.z.length; i++) {
      const x = s.line[i * 2],
        y = s.line[i * 2 + 1],
        [dx, dy] = way(s.line, i);
      let inside = false;
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (const [o, j] of bins.get(key(x + a * C, y + b * C)) ?? []) {
            if (o === s || Math.abs(o.z[j] - s.z[i]) > 1.6) continue;
            const px = o.line[j * 2] - x,
              py = o.line[j * 2 + 1] - y;
            if (Math.abs(px * dx + py * dy) > STEP * 0.7) continue;
            const q = -px * dy + py * dx,
              foot = o.cls === 'path';
            if (s.cls === 'path' && !foot && Math.abs(q) < Math.max(o.left[j], o.right[j]) + 1) inside = true;
            if (foot && s.cls !== 'path') continue;
            const [mine, theirs, w] = q > 0 ? [s.left, o, s.open.left] : [s.right, o, s.open.right],
              gap = Math.abs(q);
            if (gap > mine[i] + Math.max(theirs.left[j], theirs.right[j]) + 0.8) continue;
            mine[i] = Math.min(mine[i], gap / 2 + 0.02);
            w[i] = 1;
          }
      if (inside) under.set(s, (under.get(s) ?? 0) + 1);
    }
  }
  return all.filter(s => (under.get(s) ?? 0) < s.z.length * 0.5);
}

/** the lines of steel over a deck, looked for where it crosses water */
export function ribs(
  s: Span,
  hard: Height,
  wet: (x: number, y: number) => boolean,
  known: Rib[] = [],
): Rib[] {
  const n = s.z.length,
    over = s.z.map((_, i) => wet(s.line[i * 2], s.line[i * 2 + 1]));
  if (over.filter(Boolean).length * STEP < 45) return [];
  const R = 18,
    D = 0.5,
    m = (2 * R) / D + 1,
    up = (i: number, q: number) => {
      const [dx, dy] = way(s.line, i);
      let h = 0;
      for (const t of [-1, 0, 1]) {
        const e = hard(s.line[i * 2] + dx * t - dy * q, s.line[i * 2 + 1] + dy * t + dx * q) - s.z[i];
        if (e > h && e < 90) h = e;
      }
      return h;
    },
    count = Array.from({ length: m }, (_, k) => {
      let c = 0;
      for (let i = 0; i < n; i++) if (over[i] && up(i, -R + k * D) > 2.2) c++;
      return c;
    }),
    even = count.map((_, k) => Math.max(count[k], ((count[k - 1] ?? 0) + (count[k + 1] ?? 0)) / 2)),
    most = Math.max(...even);
  if (most * STEP < 36) return [];
  /* bracing fills the middle; the ribs are the outermost lines that carry on as far */
  const strong = even.map((c, k) => (c >= most * 0.6 ? k : -1)).filter(k => k >= 0),
    sides = [strong[0], strong[strong.length - 1]].map(k => {
      let b = k;
      for (let j = Math.max(0, k - 2); j <= Math.min(m - 1, k + 2); j++) if (even[j] > even[b]) b = j;
      return -R + b * D;
    }),
    out: Rib[] = [];
  for (const q of Math.abs(sides[0] - sides[1]) < 3 ? [sides[0]] : sides) {
    const high = Array.from({ length: n }, (_, i) =>
        Math.max(up(i, q - 1), up(i, q - 0.5), up(i, q), up(i, q + 0.5), up(i, q + 1)),
      ),
      /* short gaps closed, lone spikes (a lamp, a gull) gone */
      h = calm(high, 1, 1);
    /* another deck passing overhead goes on level to one side or both; steel is a line */
    let broad = 0,
      tall_ = 0;
    for (let i = 0; i < n; i += 2)
      if (high[i] > 2.2 && over[i]) {
        tall_++;
        if ([-1, 1].some(e => [2, 3, 4, 5].every(o => Math.abs(up(i, q + e * o) - high[i]) < 0.9))) broad++;
      }
    if (broad > tall_ * 0.5) continue;
    let run: Rib['at'] = [];
    const flush = () => {
      run = unkink(run);
      while (run.length && run[run.length - 1][3] - run[run.length - 1][2] < 1.2) run.pop();
      const wide = run.length * STEP,
        [x, y] = run[run.length >> 1] ?? [0, 0],
        twice = [...known, ...out].some(k => k.at.some(p => Math.hypot(p[0] - x, p[1] - y) < 4));
      if (wide > 36 && !twice && Math.max(...run.map(p => p[3] - p[2])) > 3.2)
        out.push({ at: run, shape: shapeOf(run.map(p => p[3] - p[2])) });
      run = [];
    };
    let gap = 0;
    for (let i = 0; i < n; i++) {
      const ok = h[i] > 1.2,
        [dx, dy] = way(s.line, i);
      gap = ok ? 0 : gap + 1;
      if (gap > 4) {
        flush();
        continue;
      }
      if (ok || run.length)
        run.push([s.line[i * 2] - dy * q, s.line[i * 2 + 1] + dx * q, s.z[i], s.z[i] + Math.max(0.4, h[i])]);
    }
    flush();
  }
  return out;
}
/** steel runs straight or in one easy curve: where the mapped road turns off at an end, the steel stops */
export function unkink(at: Rib['at']): Rib['at'] {
  const n = at.length;
  if (n < 8) return at;
  const turn = (i: number) => {
      const [a, b, c] = [at[i - 2], at[i], at[i + 2]],
        u = Math.atan2(b[1] - a[1], b[0] - a[0]),
        v = Math.atan2(c[1] - b[1], c[0] - b[0]);
      return Math.abs(Math.atan2(Math.sin(v - u), Math.cos(v - u)));
    },
    mid = n >> 1;
  let from = 0,
    to = n;
  for (let i = 2; i < n - 2; i++)
    if (turn(i) > 0.3) {
      if (i < mid) from = i;
      else {
        to = i + 1;
        break;
      }
    }
  return at.slice(from, to);
}
/** cables sag between their towers, arches rise to one top, trusses keep level */
export function shapeOf(h: number[]): Rib['shape'] {
  const top = Math.max(...h),
    mean = h.reduce((a, b) => a + b, 0) / h.length,
    n = h.length;
  if (mean > top * 0.78) return 'truss';
  let peaks = 0;
  for (let i = 0; i < n; i++) {
    if (h[i] < top * 0.75) continue;
    const near = (from: number, to: number) => h.slice(Math.max(0, from), Math.min(n, to));
    const l = near(i - 12, i - 5),
      r = near(i + 6, i + 13);
    /* a tower: the steel falls away on both sides of it, faster close to it */
    if (
      l.length &&
      r.length &&
      Math.max(...l) < h[i] * 0.8 &&
      Math.max(...r) < h[i] * 0.8 &&
      h[i] >= Math.max(...near(i - 5, i + 6))
    )
      peaks++;
  }
  return peaks > 1 ? 'cable' : 'arch';
}
