/**
 * Stone standing in a river with no bridge on it any more. The map leaves these
 * out and from above they pass for treetops, but the laser goes through leaves
 * and not through stone. Pure.
 */
import type { Road } from './features';
import { box, face } from './solids';
import type { P3, Soup } from './solids';

export interface Ruin {
  /** centre, unit long axis, half length, half width */
  o: ReturnType<typeof box>;
  /** height of its top */
  top: number;
}

/** lone solid things in the water, `hard` being the highest thing the laser couldn't get through, NaN for nothing */
export function ruins(
  half: number,
  up: (x: number, y: number) => number,
  hard: (x: number, y: number) => number,
  wet: (x: number, y: number) => boolean,
  /** buildings, and bridges that still stand */
  taken: (x: number, y: number) => boolean,
  /** colour in the photo, 0 to 255, averaged over a radius */
  rgb: (x: number, y: number, r: number) => number[],
): Ruin[] {
  const n = Math.floor(half * 2),
    X = (c: number) => c + 0.5 - half,
    Y = (r: number) => half - r - 0.5,
    solid = new Uint8Array(n * n),
    out: Ruin[] = [];
  for (let r = 1; r < n - 1; r++)
    for (let c = 1; c < n - 1; c++) {
      const x = X(c),
        y = Y(r);
      /* near water first: that rules out nearly everything cheaply */
      if (!wet(x, y) && !wet(x + 9, y) && !wet(x - 9, y) && !wet(x, y + 9) && !wet(x, y - 9)) continue;
      if (hard(x, y) - up(x, y) > 2 && !taken(x, y)) solid[r * n + c] = 1;
    }
  for (let i = 0; i < n * n; i++) {
    if (solid[i] !== 1) continue;
    const mine = [i];
    solid[i] = 2;
    for (let k = 0; k < mine.length && mine.length < 700; k++)
      for (const d of [1, -1, n, -n, n + 1, n - 1, -n + 1, -n - 1]) {
        const j = mine[k] + d;
        if (j < 0 || j >= n * n || solid[j] !== 1) continue;
        solid[j] = 2;
        mine.push(j);
      }
    if (mine.length < 20 || mine.length > 500) continue;
    const own = new Set(mine),
      p = mine.map(j => [X(j % n), Y((j / n) | 0)]),
      /* the rim is half stone and half water to the laser, so the middle has to speak for it */
      z = mine
        .filter(j => [1, -1, n, -n].every(d => own.has(j + d)))
        .map(j => hard(X(j % n), Y((j / n) | 0)))
        .sort((a, b) => a - b);
    if (z.length < 8) continue;
    const mid = z[z.length >> 1],
      /* masonry is level on top; boulders are round, and what the laser finds inside a crown is all heights */
      level = z.filter(v => Math.abs(v - mid) < 0.6).length / z.length;
    if (level < 0.6) continue;
    /* and it rises straight out of the water: two metres off its edge there's nothing half as high */
    const beside = new Set<number>();
    for (const j of mine)
      for (let a = -2; a <= 2; a++)
        for (let b = -2; b <= 2; b++) {
          const k = j + a * n + b;
          if (Math.max(Math.abs(a), Math.abs(b)) === 2 && k >= 0 && k < n * n) beside.add(k);
        }
    for (const j of mine)
      for (const d of [0, 1, -1, n, -n, n + 1, n - 1, -n + 1, -n - 1]) beside.delete(j + d);
    let sheer = 0;
    for (const j of beside) {
      const x = X(j % n),
        y = Y((j / n) | 0),
        h = hard(x, y) - up(x, y);
      if (!(h > (mid - up(x, y)) * 0.5)) sheer++;
    }
    if (sheer < beside.size * 0.7) continue;
    const o = box(
      p.flatMap(([x, y]) => [x - 0.5, y - 0.5, x + 0.5, y - 0.5, x + 0.5, y + 0.5, x - 0.5, y + 0.5]),
    );
    if (o.l > 16 || mine.length < o.l * o.w * 4 * 0.45) continue;
    /* water nearly all the way round */
    let round = 0;
    const river = [0, 0, 0];
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * 2 * Math.PI,
        x = o.cx + Math.cos(a) * (o.l + 7),
        y = o.cy + Math.sin(a) * (o.l + 7);
      if (!wet(x, y)) continue;
      round++;
      rgb(x, y, 1).forEach((v, c) => (river[c] += v));
    }
    if (round < 12 || mid - up(o.cx, o.cy) <= 2.8) continue;
    /* the photo is from another year: stone is still there, a boat has sailed */
    const seen = rgb(o.cx, o.cy, Math.max(1, o.w * 0.7));
    if (Math.hypot(...river.map((v, c) => seen[c] - v / round)) > 13) out.push({ o, top: mid });
  }
  return out;
}

/** where a bridge stands, so its own piers and deck aren't taken for ruins */
export function spanned(roads: Road[]) {
  const seen = new Set<string>(),
    key = (x: number, y: number) => `${Math.floor(x / 4)},${Math.floor(y / 4)}`;
  for (const r of roads) {
    if (!r.bridge) continue;
    for (let i = 2; i < r.line.length; i += 2) {
      const [x0, y0, x1, y1] = r.line.slice(i - 2, i + 2),
        n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3) || 1,
        w = r.width / 2 + 5;
      for (let k = 0; k <= n; k++)
        for (let a = -w; a <= w; a += 3)
          for (let b = -w; b <= w; b += 3)
            seen.add(key(x0 + ((x1 - x0) * k) / n + a, y0 + ((y1 - y0) * k) / n + b));
    }
  }
  return (x: number, y: number) => seen.has(key(x, y));
}

/** a block of old masonry, wider at the foot, pointed upstream and down */
export function stand(s: Soup, r: Ruin, up: (x: number, y: number) => number) {
  const { o, top } = r,
    foot = up(o.cx, o.cy) - 1.5,
    nose = Math.min(o.w * 0.8, o.l * 0.4),
    ring = (k: number, z: number): P3[] =>
      (
        [
          [-o.l + nose, -o.w],
          [o.l - nose, -o.w],
          [o.l, 0],
          [o.l - nose, o.w],
          [-o.l + nose, o.w],
          [-o.l, 0],
        ] as [number, number][]
      ).map(([p, q]) => [o.cx + (p * o.ux - q * o.uy) * k, o.cy + (p * o.uy + q * o.ux) * k, z]),
    low = ring(1.06, foot),
    high = ring(0.94, top),
    uv = (p: P3[]): [number, number][] => p.map(q => [q[0], q[1]]);
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6,
      f: P3[] = [low[i], low[j], high[j], high[i]],
      tone = 0.9 + ((i * 7) % 5) * 0.04;
    face(s, f, uv(f), [0.2 * tone, 0.185 * tone, 0.16 * tone]);
  }
  face(s, high, uv(high), [0.17, 0.18, 0.12]);
}
