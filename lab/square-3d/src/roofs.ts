/**
 * A building's real shape from laser heights. The footprint is turned to its
 * own long side and cut into small cells; cells that lie on one plane become
 * one piece of roof, and a wall stands wherever two pieces don't meet. Pitched
 * roofs, setbacks, penthouses and stadium bowls all come out of the same rule.
 * Pure.
 */
import { box } from './solids';

/** z = a·p + b·q + c, in the building's own frame */
export type Plane = [number, number, number];
export interface Plan {
  o: ReturnType<typeof box>;
  /** cells along and across, and their sides, metres */
  nx: number;
  ny: number;
  gx: number;
  gy: number;
  /** which plane each cell is on; OPEN where there is no roof, OUT past the footprint */
  on: Int16Array;
  planes: Plane[];
  /** the footprint in the building's own frame */
  ring: number[];
  /** typical roof height above `ground` */
  tall: number;
  /** height of its highest parts above `ground` */
  peak: number;
  /** how ragged the measured heights are, 0 to 1 */
  ragged: number;
}
export const OUT = -2,
  OPEN = -1;

const middle = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
export function area(r: number[]) {
  let s = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) s += r[j] * r[i + 1] - r[i] * r[j + 1];
  return Math.abs(s / 2);
}
export function holds(r: number[], x: number, y: number) {
  let c = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2)
    if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i])
      c = !c;
  return c;
}
/** least-squares plane, kept as running sums so a cell is cheap to add */
class Fit {
  private s = new Float64Array(9);
  add(p: number, q: number, z: number) {
    const s = this.s;
    s[0]++;
    s[1] += p;
    s[2] += q;
    s[3] += p * p;
    s[4] += p * q;
    s[5] += q * q;
    s[6] += z;
    s[7] += p * z;
    s[8] += q * z;
  }
  plane(): Plane {
    const [n, p, q, pp, pq, qq, z, pz, qz] = this.s,
      A = pp - (p * p) / n,
      B = pq - (p * q) / n,
      C = qq - (q * q) / n,
      D = pz - (p * z) / n,
      E = qz - (q * z) / n,
      det = A * C - B * B;
    if (n < 3 || det < 1e-6 * (A * C + 1e-9)) return [0, 0, z / n];
    const a = (D * C - E * B) / det,
      b = (A * E - B * D) / det;
    return [a, b, (z - a * p - b * q) / n];
  }
}

/**
 * How much of a height picture is ragged, 0 to 1: a roof runs straight from one
 * cell to the next, whatever its pitch, and branches don't.
 */
function roughness(z: Float32Array, nx: number, g: number): number {
  let bad = 0,
    of = 0;
  for (let i = 0; i < z.length; i++) {
    const c = i % nx,
      bend = Math.max(
        ...[
          c && c < nx - 1 ? z[i] - (z[i - 1] + z[i + 1]) / 2 : NaN,
          i >= nx && i < z.length - nx ? z[i] - (z[i - nx] + z[i + nx]) / 2 : NaN,
        ]
          .filter(v => v === v)
          .map(Math.abs),
      );
    if (!(bend >= 0)) continue;
    of++;
    if (bend > Math.max(0.7, 0.4 * g)) bad++;
  }
  return of ? bad / of : 0;
}

/**
 * Whether what was measured is the trees over a building and not its roof:
 * ragged, and green in the photo on it and close round it. City roofs are
 * ragged with machinery, but they aren't green.
 */
export function overgrown(p: Plan, green: (x: number, y: number) => number): boolean {
  let n = 0,
    of = 0;
  for (let u = -1; u <= 1.01; u += 0.2)
    for (let v = -1; v <= 1.01; v += 0.2) {
      const a = u * (p.o.l + 5),
        b = v * (p.o.w + 5);
      if (green(p.o.cx + a * p.o.ux - b * p.o.uy, p.o.cy + a * p.o.uy + b * p.o.ux) > 0.05) n++;
      of++;
    }
  return (
    (p.ragged > 0.5 && n > of * 0.25) ||
    (p.ragged > 0.35 && n > of * 0.6) ||
    /* one crown can cover a hut smoothly, but houses in a wood aren't towers */
    (p.peak > Math.max(12, 1.2 * Math.sqrt(area(p.ring))) && n > of * 0.6)
  );
}

/** `hard` gives the elevation the laser found, NaN for nothing; null when it says too little to go by */
export function survey(ring: number[], hard: (x: number, y: number) => number, ground: number): Plan | null {
  const o = box(ring),
    R: number[] = [];
  if (o.l < 1.5 || o.w < 1.5) return null;
  for (let i = 0; i < ring.length; i += 2) {
    const x = ring[i] - o.cx,
      y = ring[i + 1] - o.cy;
    R.push(x * o.ux + y * o.uy, -x * o.uy + y * o.ux);
  }
  const size = area(R),
    g = Math.min(3, Math.max(0.45, Math.sqrt(size) / 55)),
    nx = Math.max(3, Math.round((2 * o.l) / g)),
    ny = Math.max(3, Math.round((2 * o.w) / g)),
    gx = (2 * o.l) / nx,
    gy = (2 * o.w) / ny,
    N = nx * ny,
    P = (c: number) => -o.l + (c + 0.5) * gx,
    Q = (r: number) => -o.w + (r + 0.5) * gy,
    z = new Float32Array(N).fill(NaN),
    on = new Int16Array(N).fill(OUT),
    near = (i: number, fn: (k: number) => void) => {
      const c = i % nx;
      if (c) fn(i - 1);
      if (c < nx - 1) fn(i + 1);
      if (i >= nx) fn(i - nx);
      if (i < N - nx) fn(i + nx);
    };
  let inside = 0,
    seen = 0;
  for (let i = 0; i < N; i++) {
    const p = P(i % nx),
      q = Q((i / nx) | 0);
    if (!holds(R, p, q)) continue;
    on[i] = OPEN;
    inside++;
    const v: number[] = [];
    for (const a of [-0.3, 0, 0.3])
      for (const b of [-0.3, 0, 0.3]) {
        const s = p + a * gx,
          t = q + b * gy,
          h = hard(o.cx + s * o.ux - t * o.uy, o.cy + s * o.uy + t * o.ux);
        if (h === h) v.push(h);
      }
    if (v.length) {
      z[i] = middle(v);
      seen++;
    }
  }
  if (inside < 9 || seen < inside * 0.6) return null;
  const highs = [...z].filter(v => v - ground > 2),
    peak = highs.sort((a, b) => a - b)[Math.floor(highs.length * 0.92)] - ground,
    ragged = roughness(z, nx, g);
  /* mostly at ground level: built since the survey, or gone before it */
  if (highs.length < seen * 0.35) return null;
  const tall = middle(highs) - ground,
    low = ground + Math.max(1.8, Math.min(tall * 0.35, 6));

  /* the footprint and the survey disagree by a metre or two: ground showing just inside the edge is roof */
  let rim: number[] = [];
  for (let i = 0; i < N; i++) {
    if (on[i] !== OPEN) continue;
    let edge = i % nx === 0 || i % nx === nx - 1 || i < nx || i >= N - nx;
    near(i, k => (edge ||= on[k] === OUT));
    if (edge) rim.push(i);
  }
  /* the outermost cells mix roof with ground and gutter, so on anything but a shed they take after the next ones in */
  if (inside > 40 && Math.min(nx, ny) > 6) for (const i of rim) if (g < 1.5) z[i] = NaN;
  const been = new Uint8Array(N);
  for (let deep = 0; deep < Math.ceil(2.2 / g) && rim.length; deep++) {
    const next: number[] = [];
    for (const i of rim) {
      if (been[i]) continue;
      been[i] = 1;
      if (z[i] > low && deep) continue;
      if (!(z[i] > low)) z[i] = NaN;
      near(i, k => on[k] === OPEN && !been[k] && next.push(k));
    }
    rim = next;
  }
  /* what nothing was measured for takes after its neighbours, but has no say in what the roof looks like */
  const told = Uint8Array.from(z, v => (v === v ? 1 : 0));
  let queue: number[] = [];
  for (let i = 0; i < N; i++) if (on[i] === OPEN && z[i] === z[i]) queue.push(i);
  while (queue.length) {
    const next: number[] = [];
    for (const i of queue)
      near(i, k => {
        if (on[k] === OPEN && z[k] !== z[k]) {
          z[k] = z[i];
          next.push(k);
        }
      });
    queue = next;
  }

  /* --- planes: start where the roof is smoothest and spread while cells agree --- */
  const roof = (i: number) => on[i] !== OUT && z[i] > low,
    rough = new Float32Array(N).fill(1e9),
    tol = size > 900 ? 0.45 : 0.28;
  for (let i = 0; i < N; i++) {
    if (!roof(i) || !told[i]) continue;
    const f = new Fit(),
      c = i % nx,
      r = (i / nx) | 0,
      set: number[] = [];
    for (let a = Math.max(0, r - 1); a <= Math.min(ny - 1, r + 1); a++)
      for (let b = Math.max(0, c - 1); b <= Math.min(nx - 1, c + 1); b++) {
        const k = a * nx + b;
        if (roof(k) && told[k]) {
          set.push(k);
          f.add(P(b), Q(a), z[k]);
        }
      }
    if (set.length < 5) continue;
    const [A, B, C] = f.plane();
    rough[i] = set.reduce(
      (m, k) => Math.max(m, Math.abs(z[k] - A * P(k % nx) - B * Q((k / nx) | 0) - C)),
      Math.hypot(A, B) > 2.2 ? 1e6 : 0,
    );
  }
  const order = [...rough.keys()].filter(i => rough[i] < tol * 1.5).sort((a, b) => rough[a] - rough[b]),
    planes: Plane[] = [],
    least = Math.max(4, Math.ceil(3.5 / (gx * gy)));
  for (const s of order) {
    if (on[s] !== OPEN) continue;
    const id = planes.length,
      f = new Fit(),
      mine = [s];
    let pl: Plane = [0, 0, z[s]],
      due = 6;
    f.add(P(s % nx), Q((s / nx) | 0), z[s]);
    on[s] = id;
    /* the first few cells set the slope, so they come from the smooth patch round the seed */
    near(s, k => {
      if (on[k] === OPEN && roof(k) && told[k] && Math.abs(z[k] - z[s]) < 2.2 * g + tol)
        f.add(P(k % nx), Q((k / nx) | 0), z[k]);
    });
    pl = f.plane();
    for (let h = 0; h < mine.length; h++)
      near(mine[h], k => {
        if (on[k] !== OPEN || !roof(k) || !told[k]) return;
        const p = P(k % nx),
          q = Q((k / nx) | 0);
        if (Math.abs(z[k] - pl[0] * p - pl[1] * q - pl[2]) > tol) return;
        on[k] = id;
        mine.push(k);
        f.add(p, q, z[k]);
        if (mine.length >= due) {
          pl = f.plane();
          due = Math.ceil(due * 1.4);
        }
      });
    if (mine.length < least) {
      for (const k of mine) on[k] = OPEN;
      rough[s] = 1e9;
      continue;
    }
    pl = f.plane();
    /* nearly flat is flat */
    if (Math.hypot(pl[0], pl[1]) < 0.035) pl = [0, 0, mine.reduce((m, k) => m + z[k], 0) / mine.length];
    planes.push(pl);
    if (planes.length > 250) break;
  }
  if (!planes.length) {
    planes.push([0, 0, ground + tall]);
    for (let i = 0; i < N; i++) if (roof(i)) on[i] = 0;
  }
  /* leftovers join whichever neighbouring piece passes nearest to them */
  const height = (k: number, i: number) =>
    planes[k][0] * P(i % nx) + planes[k][1] * Q((i / nx) | 0) + planes[k][2];
  for (let more = true; more;) {
    more = false;
    const set: [number, number][] = [];
    for (let i = 0; i < N; i++) {
      if (on[i] !== OPEN || !roof(i)) continue;
      let best = OPEN,
        gap = Infinity;
      near(i, k => {
        if (on[k] < 0) return;
        const e = Math.abs(height(on[k], i) - z[i]);
        if (e < gap) {
          gap = e;
          best = on[k];
        }
      });
      if (best !== OPEN) set.push([i, best]);
    }
    for (const [i, k] of set) {
      on[i] = k;
      if (!told[i]) z[i] = height(k, i);
    }
    more = set.length > 0;
  }
  /* along a ridge or a valley each cell goes to whichever slope passes nearer to what was measured */
  for (let pass = 0; pass < 2; pass++) {
    const was = on.slice();
    for (let i = 0; i < N; i++) {
      if (was[i] < 0) continue;
      let best = was[i],
        gap = Math.abs(height(best, i) - z[i]);
      near(i, k => {
        if (was[k] < 0 || was[k] === best) return;
        const e = Math.abs(height(was[k], i) - z[i]);
        if (e < gap - 0.03) {
          gap = e;
          best = was[k];
        }
      });
      on[i] = best;
    }
  }
  /* straighten ragged outlines: a cell goes with most of its neighbours */
  for (let pass = 0; pass < 2; pass++) {
    const was = on.slice();
    for (let i = 0; i < N; i++) {
      if (was[i] === OUT) continue;
      const c = i % nx,
        r = (i / nx) | 0,
        votes = new Map<number, number>();
      let cast = 0;
      for (let a = Math.max(0, r - 1); a <= Math.min(ny - 1, r + 1); a++)
        for (let b = Math.max(0, c - 1); b <= Math.min(nx - 1, c + 1); b++) {
          const v = was[a * nx + b];
          if (v === OUT) continue;
          votes.set(v, (votes.get(v) ?? 0) + (a === r && b === c ? 1.5 : 1));
          cast++;
        }
      const [k, n] = [...votes].reduce((m, v) => (v[1] > m[1] ? v : m));
      if (n > cast * 0.55 && k !== was[i]) on[i] = k;
    }
  }
  return { o, nx, ny, gx, gy, on, planes, ring: R, tall, peak, ragged };
}
