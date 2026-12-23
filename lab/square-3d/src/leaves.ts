/**
 * What trees do to a laser survey. The laser looks down, so branches over a
 * house or a footbridge are measured in place of it. Leaves are green in the
 * photo, and no deck climbs like a tree.
 * Pure.
 */
import { OPEN, OUT, area } from './roofs';
import type { Plan } from './roofs';

type Green = (x: number, y: number) => number;
/** share of green above which a spot counts as leaves */
const LEAF = 0.05;

/**
 * Whether what was measured is the trees over a building and not its roof:
 * ragged, and green in the photo on it and close round it. City roofs are
 * ragged with machinery, but they aren't green.
 */
export function overgrown(p: Plan, green: Green): boolean {
  let n = 0,
    of = 0;
  for (let u = -1; u <= 1.01; u += 0.2)
    for (let v = -1; v <= 1.01; v += 0.2) {
      const a = u * (p.o.l + 5),
        b = v * (p.o.w + 5);
      if (green(p.o.cx + a * p.o.ux - b * p.o.uy, p.o.cy + a * p.o.uy + b * p.o.ux) > LEAF) n++;
      of++;
    }
  return (
    (p.ragged > 0.5 && n > of * 0.25) ||
    (p.ragged > 0.35 && n > of * 0.6) ||
    /* one crown can cover a hut smoothly, but houses in a wood aren't towers */
    (p.peak > Math.max(12, 1.2 * Math.sqrt(area(p.ring))) && n > of * 0.6)
  );
}

/**
 * Takes the crowns off a roof that's otherwise seen: a small green piece far
 * above the rest goes, and the roof beside it carries on underneath. Gives
 * back how many went.
 */
export function lop(p: Plan, green: Green, ground: number): number {
  const { o, nx, ny, gx, gy, on, planes } = p,
    P = (i: number) => -o.l + ((i % nx) + 0.5) * gx,
    Q = (i: number) => -o.w + (((i / nx) | 0) + 0.5) * gy,
    cells: number[][] = planes.map(() => []);
  let roof = 0;
  on.forEach((k, i) => {
    if (k < 0) return;
    cells[k].push(i);
    roof++;
  });
  const gone = new Set<number>();
  cells.forEach((c, k) => {
    /* half a roof is not a branch */
    if (!c.length || c.length > roof * 0.3) return;
    const [a, b, z] = planes[k],
      high = c.reduce((m, i) => m + a * P(i) + b * Q(i) + z, 0) / c.length - ground;
    /* past 40 m it's a tower, whose photo leans away from it */
    if (high < p.tall * 1.35 || high < p.tall + 3.5 || high > 40) return;
    const leaves = c.filter(
      i => green(o.cx + P(i) * o.ux - Q(i) * o.uy, o.cy + P(i) * o.uy + Q(i) * o.ux) > LEAF,
    ).length;
    if (leaves > c.length * 0.7) gone.add(k);
  });
  if (!gone.size) return 0;
  let bare = [...on.keys()].filter(i => gone.has(on[i]));
  for (const i of bare) on[i] = OPEN;
  /* from the edge inwards, each cell goes with the roof next to it */
  while (bare.length) {
    const set: [number, number][] = [],
      left: number[] = [];
    for (const i of bare) {
      const c = i % nx,
        k = [c ? i - 1 : -1, c < nx - 1 ? i + 1 : -1, i - nx, i + nx < nx * ny ? i + nx : -1]
          .filter(j => j >= 0 && on[j] !== OUT && on[j] !== OPEN)
          .map(j => on[j])[0];
      if (k === undefined) left.push(i);
      else set.push([i, k]);
    }
    if (!set.length) break;
    for (const [i, k] of set) on[i] = k;
    bare = left;
  }
  return gone.size;
}

/** steepest a deck climbs, metres per metre: a ramp for people, and a road or a railway */
const CLIMB = { path: 0.2, road: 0.1 };
/**
 * The heights along a bridge, `step` metres apart, with whatever hangs over
 * the deck taken out: branches, a roof it runs into, another road above. The
 * deck carries on level from where it was seen. Null when nothing hung over it.
 */
export function under(raw: number[], path: boolean, step: number): number[] | null {
  const n = raw.length,
    near = raw.map((_, i) => raw.slice(Math.max(0, i - 1), i + 2).sort((a, b) => a - b)),
    even = near.map(v => v[(v.length - 1) >> 1]),
    climb = path ? CLIMB.path : CLIMB.road,
    seen = even.map((h, i) => even.every((e, j) => h <= e + climb * step * Math.abs(i - j) + 0.6));
  if (seen.every(Boolean)) return null;
  const at = seen.flatMap((s, i) => (s ? [i] : []));
  return Array.from({ length: n }, (_, i) => {
    if (seen[i]) return Math.min(raw[i], even[i] + 0.6);
    const b = at.find(j => j > i),
      a = at.filter(j => j < i).pop();
    if (a === undefined) return even[b!];
    if (b === undefined) return even[a];
    return even[a] + ((even[b] - even[a]) * (i - a)) / (b - a);
  });
}
