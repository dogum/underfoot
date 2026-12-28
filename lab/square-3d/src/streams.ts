/** Running water too narrow for the map to outline: streams in their beds, and a waterfall wherever one goes off a cliff. Pure. */
import { dense } from './features';
import { face, soup } from './solids';
import type { P3, Soup } from './solids';

export interface Stream {
  /** flat x, y, downstream */
  line: number[];
  cls: string;
}
export interface Fall {
  /** where it lands */
  x: number;
  y: number;
  top: number;
  foot: number;
}
type Height = (x: number, y: number) => number;
const STEP = 2,
  WIDTH: Record<string, number> = { river: 7, canal: 5, stream: 2, ditch: 1, drain: 1 };

/** the mapped line moved into the low of its bed, running downhill, with the ground's height at each point */
export function course(line: number[], up: Height, reach = 8): { at: P3[]; wayX: number[]; wayY: number[] } {
  let l = dense(line, STEP);
  const n = l.length / 2;
  if (up(l[0], l[1]) < up(l[n * 2 - 2], l[n * 2 - 1]) - 1) {
    const r: number[] = [];
    for (let i = n - 1; i >= 0; i--) r.push(l[i * 2], l[i * 2 + 1]);
    l = r;
  }
  const wayX: number[] = [],
    wayY: number[] = [],
    aside: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 2) * 2,
      b = Math.min(n - 1, i + 2) * 2,
      dx = l[b] - l[a],
      dy = l[b + 1] - l[a + 1],
      d = Math.hypot(dx, dy) || 1;
    wayX.push(dx / d);
    wayY.push(dy / d);
    let best = 0,
      low = Infinity;
    for (let q = -reach; q <= reach; q++) {
      const z = up(l[i * 2] - (dy / d) * q, l[i * 2 + 1] + (dx / d) * q) + Math.abs(q) * 0.12;
      if (z < low) {
        low = z;
        best = q;
      }
    }
    aside.push(best);
  }
  const at: P3[] = [];
  for (let i = 0; i < n; i++) {
    let s = 0,
      c = 0;
    for (let k = Math.max(0, i - 4); k <= Math.min(n - 1, i + 4); k++) {
      s += aside[k];
      c++;
    }
    const q = s / c,
      x = l[i * 2] - wayY[i] * q,
      y = l[i * 2 + 1] + wayX[i] * q;
    at.push([x, y, up(x, y)]);
  }
  return { at, wayX, wayY };
}

/** stretches that drop at least `least` metres at better than 50 degrees, as [first, last] points */
export function drops(at: P3[], least = 8): [number, number][] {
  const out: [number, number][] = [],
    steep = at.map((_, i) => {
      const a = at[Math.max(0, i - 2)],
        b = at[Math.min(at.length - 1, i + 2)];
      return (a[2] - b[2]) / (Math.hypot(a[0] - b[0], a[1] - b[1]) || 1) > 1.2;
    });
  let from = -1,
    gap = 0;
  const flush = (to: number) => {
    if (from >= 0 && at[from][2] - at[to][2] >= least) out.push([from, to]);
    from = -1;
  };
  for (let i = 0; i < at.length; i++)
    if (steep[i]) {
      if (from < 0) from = i;
      gap = 0;
    } else if (from >= 0 && ++gap > 3) flush(i - gap);
  if (from >= 0) flush(at.length - 1 - gap);
  return out;
}

export function water(
  all: Stream[],
  up: Height,
  wet: (x: number, y: number) => boolean,
): { bed: Soup; air: Soup; falls: Fall[] } {
  const bed = soup(),
    air = soup(),
    falls: Fall[] = [];
  for (const s of all) {
    if (s.line.length < 6) continue;
    const { at, wayX, wayY } = course(s.line, up, s.cls === 'stream' || s.cls === 'river' ? 8 : 2),
      half = (WIDTH[s.cls] ?? 1.5) / 2,
      cliffs = drops(at);
    let far = 0;
    for (let i = 0; i + 1 < at.length; i++) {
      const a = at[i],
        b = at[i + 1],
        run = Math.hypot(a[0] - b[0], a[1] - b[1]);
      far += run;
      /* a river's middle line, where the map also has its outline */
      if (wet(a[0], a[1]) || wet(b[0], b[1])) continue;
      if (cliffs.some(([p, q]) => i >= p && i < q)) continue;
      const side = (k: number, w: number): P3 => {
          /* narrower and wider as it goes, the same at every build */
          const h = half * (1 + 0.3 * Math.sin(k * 0.61) + 0.2 * Math.sin(k * 0.23 + 1)),
            x = at[k][0] - wayY[k] * h * w,
            y = at[k][1] + wayX[k] * h * w;
          return [x, y, Math.min(up(x, y), at[k][2] + 0.25) + 0.1];
        },
        foam = Math.min(1, Math.max(0, (a[2] - b[2]) / (run || 1) - 0.03) * 3.5);
      face(
        bed,
        [side(i, 1), side(i, -1), side(i + 1, -1), side(i + 1, 1)],
        [
          [-1, far - run],
          [1, far - run],
          [1, far],
          [-1, far],
        ],
        [foam, foam, foam],
      );
    }
    for (const [p, q] of cliffs) {
      const top = at[p][2],
        foot = at[q][2],
        tall = top - foot,
        /* the way it goes over */
        ox = at[q][0] - at[p][0],
        oy = at[q][1] - at[p][1],
        o = Math.hypot(ox, oy) || 1,
        ux = ox / o,
        uy = oy / o,
        w0 = half * 1.3 + 0.6,
        path: P3[] = [];
      for (let i = p; i < q; i++) {
        const k = Math.max(1, Math.ceil((at[i][2] - at[i + 1][2]) / 4));
        for (let j = 0; j < k; j++)
          path.push([0, 1, 2].map(c => at[i][c] + ((at[i + 1][c] - at[i][c]) * j) / k) as P3);
      }
      path.push(at[q]);
      /* wet rock behind, then two sheets a little apart, so it has depth from the side */
      for (const sheet of [-1, 0, 1]) {
        const edge = (i: number, w: number): P3 => {
          const [x, y, z] = path[i],
            d = top - z,
            off = Math.min(1, d / 6) * (1.8 + sheet * 1.4) + (sheet < 0 ? 0 : Math.min(3, d * 0.012)),
            h = (w0 * (1 + sheet * 0.5) + Math.min(15, d * 0.055)) * (sheet < 0 ? 4 : 1);
          return [x + ux * off - uy * h * w, y + uy * off + ux * h * w, z + 0.3];
        };
        for (let i = 0; i + 1 < path.length; i++) {
          const d0 = top - path[i][2],
            d1 = top - path[i + 1][2],
            c = [Math.min(1, tall / 200), Math.max(0, sheet), d0 / tall],
            u = sheet < 0 ? 20 : 0;
          face(
            air,
            [edge(i, 1), edge(i, -1), edge(i + 1, -1), edge(i + 1, 1)],
            [
              [u - 1, d0],
              [u + 1, d0],
              [u + 1, d1],
              [u - 1, d1],
            ],
            c,
          );
        }
      }
      /* spray where it lands: upright cards the page draws as mist; uv.x carries +10 to tell them apart */
      const R = Math.min(38, 4 + tall * 0.16),
        [fx, fy] = [at[q][0] + ux * 3, at[q][1] + uy * 3];
      for (let k = 0; k < 3; k++) {
        const t = (k / 3) * Math.PI + 0.4,
          cx = Math.cos(t) * R,
          cy = Math.sin(t) * R;
        face(
          air,
          [
            [fx - cx, fy - cy, foot + R * 1.3],
            [fx - cx, fy - cy, foot - 1],
            [fx + cx, fy + cy, foot - 1],
            [fx + cx, fy + cy, foot + R * 1.3],
          ],
          [
            [9, 1],
            [9, -1],
            [11, -1],
            [11, 1],
          ],
          [Math.min(1, tall / 200), k / 3, 1],
        );
      }
      falls.push({ x: fx, y: fy, top, foot });
    }
  }
  return { bed, air, falls };
}
