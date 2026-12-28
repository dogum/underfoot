/** Which trees stand in the square, where, how tall and how wide. */
import type { at as reading, Heights } from './lidar';
import { sample } from './frame';
import type { Grid } from './frame';
import type { Features } from './features';
import type { reader } from './pictures';
import type { Photo } from './sources';
import { blur, crownLight, crowns, plant, register } from './trees';
import type { Crown } from './trees';

/**
 * Height of what grows, on 1 m cells: from the laser where it has been, from
 * the canopy map elsewhere. Roofs and decks count as bare. `flown` says which
 * of the two a place got.
 */
export function growth(
  half: number,
  chm: Grid<ArrayLike<number>>,
  laser: Heights,
  look: typeof reading,
  ground: (x: number, y: number) => number,
  bare: (x: number, y: number) => boolean,
): Grid<Float32Array> & { flown: (x: number, y: number) => boolean } {
  const n = Math.round(half * 2),
    v = new Float32Array(n * n),
    B = 16,
    m = Math.ceil(n / B),
    been = new Uint8Array(m * m),
    hit = new Uint8Array(n * n),
    k = Math.max(1, Math.round(1 / laser.d));
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const x = c + 0.5 - half,
        y = half - r - 0.5;
      let top = NaN;
      for (let a = 0; a < k; a++)
        for (let b = 0; b < k; b++) {
          const z = look(laser, laser.top, x + ((b + 0.5) / k - 0.5), y + ((a + 0.5) / k - 0.5));
          if (z === z && !(z < top)) top = z;
        }
      if (top !== top) continue;
      hit[r * n + c] = 1;
      been[((r / B) | 0) * m + ((c / B) | 0)] = 1;
      if (!bare(x, y)) v[r * n + c] = Math.min(110, Math.max(0, top - ground(x, y)));
    }
  /* past the edge of the survey, which can run through the middle of a block; a river inside it is just bare */
  const edge = (r: number, c: number) => {
    for (let a = Math.max(0, r - 1); a <= Math.min(m - 1, r + 1); a++)
      for (let b = Math.max(0, c - 1); b <= Math.min(m - 1, c + 1); b++) if (!been[a * m + b]) return true;
    return false;
  };
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (!hit[r * n + c] && edge((r / B) | 0, (c / B) | 0))
        v[r * n + c] = sample(chm, c + 0.5 - half, half - r - 0.5);
  const block = (t: number) => Math.min(m - 1, Math.max(0, Math.floor(t / B))),
    flown = (x: number, y: number) => !!been[block(half - y) * m + block(x + half)];
  return { w: n, h: n, d: 1, x0: -half + 0.5, y0: half - 0.5, v, flown };
}

/**
 * Where leaves hide the ground from above, 0 to 255, on an n × n picture of
 * the square. Crowns reach a little past what was measured, and the gaps
 * between them count too: the photo shows those in deep shade. Up to 128 is
 * how sure that is, and the rest how thick the wood is round about, since one
 * tree in a yard stands on grass.
 */
export function shaded(tall: Grid<ArrayLike<number>>, n: number, size: number): Uint8Array {
  const d = size / n,
    raw = new Float32Array(n * n);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      raw[r * n + c] = Math.min(
        1,
        Math.max(0, (sample(tall, ((c + 0.5) / n - 0.5) * size, (0.5 - (r + 0.5) / n) * size) - 1.5) / 2),
      );
  const near = soften(raw, n, Math.max(1, Math.round(1.5 / d))),
    wide = soften(raw, n, Math.max(1, Math.round(6 / d))),
    thick = soften(raw, n, Math.max(1, Math.round(14 / d)));
  return Uint8Array.from(raw, (v, i) => {
    const hid = Math.min(1, Math.max(v, near[i] * 2, (wide[i] - 0.22) * 8));
    return hid * (128 + 127 * Math.min(1, Math.max(0, (thick[i] - 0.3) / 0.35)));
  });
}
/** a box blur, `k` cells each way */
function soften(v: Float32Array, n: number, k: number) {
  const go = (from: Float32Array, step: number, row: number) => {
    const o = new Float32Array(n * n),
      get = (a: number, b: number) => from[a * row + Math.min(n - 1, Math.max(0, b)) * step];
    for (let a = 0; a < n; a++) {
      let s = 0;
      for (let b = -k; b <= k; b++) s += get(a, b);
      for (let b = 0; b < n; b++) {
        o[a * row + b * step] = s / (2 * k + 1);
        s += get(a, b + k + 1) - get(a, b - k);
      }
    }
    return o;
  };
  return go(go(v, 1, n), n, 1);
}

export interface Grove {
  kept: Crown[];
  found: number;
  /** the canopy map's shift onto the photo; `chm` has it applied */
  off: { dx: number; dy: number };
  /** height of what grows, in the square's metres */
  chm: Grid<ArrayLike<number>>;
}
export function grove(
  half: number,
  map: Features,
  chm: Grid<Uint8Array>,
  pic: Photo,
  look: ReturnType<typeof reader>,
  up: (x: number, y: number) => number,
  mask: { built: (x: number, y: number) => boolean; wet: (x: number, y: number) => boolean },
  laser: { H: Heights; at: typeof reading; ground: (x: number, y: number) => number } | null,
  /** mostly broadleaf country */
  leafy: boolean,
): Grove {
  const slope = (x: number, y: number) =>
      Math.hypot(up(x + 2, y) - up(x - 2, y), up(x, y + 2) - up(x, y - 2)) / 4,
    own = crowns(chm),
    px = (2 * half) / pic.n,
    shine = pic.nir
      ? crownLight({ w: pic.n, h: pic.n, d: px, x0: -half + px / 2, y0: half - px / 2, v: pic.nir })
      : null,
    off = shine ? register(own, shine) : { dx: 0, dy: 0 };
  chm.x0 += off.dx;
  chm.y0 += off.dy;
  for (const t of own) {
    t.x += off.dx;
    t.y += off.dy;
  }
  /* where the photo shows them; a survey may stop halfway across the square */
  const drawn = shine ? plant(shine, chm, own) : own;
  let all = drawn,
    flown = (_x: number, _y: number) => false,
    tall: Grid<ArrayLike<number>> = chm;
  if (laser) {
    const decks = new Set<number>(),
      cell = (x: number, y: number) => Math.floor((y + half) / 4) * 4096 + Math.floor((x + half) / 4);
    for (const r of map.roads)
      if (r.bridge)
        for (let i = 0; i < r.line.length; i += 2)
          for (let a = -2; a <= 2; a++)
            for (let b = -2; b <= 2; b++) decks.add(cell(r.line[i] + a * 4, r.line[i + 1] + b * 4));
    const bare = (x: number, y: number) =>
      mask.built(x, y) ||
      mask.built(x + 1.5, y) ||
      mask.built(x - 1.5, y) ||
      mask.built(x, y + 1.5) ||
      mask.built(x, y - 1.5) ||
      decks.has(cell(x, y));
    const g = growth(half, chm, laser.H, laser.at, laser.ground, bare);
    tall = g;
    flown = g.flown;
    /* laser crowns stand where they were measured, and are as wide as they were measured */
    const seen = leafy
      ? /* a broadleaf crown has many tops of its own, and the laser sees every one of them */
        crowns(blur(tall, 1), 3, z => Math.min(3.1, Math.max(1.3, 0.9 + 0.07 * z)))
      : crowns(tall);
    all = [...seen.filter(t => flown(t.x, t.y)), ...drawn.filter(t => !flown(t.x, t.y))];
  }
  /* in a closed wood a crown reaches its neighbours' */
  if (leafy) for (const t of all) if (flown(t.x, t.y)) t.r = Math.max(t.r * 1.15, 1.1 + t.h * 0.135);
  const raw = all.filter(t => Math.abs(t.x) < half - 1 && Math.abs(t.y) < half - 1),
    kept = raw.filter(t => {
      const by = flown(t.x, t.y),
        g = look.green(t.x, t.y, by ? 2 : 1.2);
      /* a crown may lean out over the bank; one well out in the water, or on a dot of land in it, is a pier, a rock or a riffle */
      const ring = (r: number) =>
          [0, 1, 2, 3, 4, 5, 6, 7].every(k =>
            mask.wet(t.x + r * Math.cos((k * Math.PI) / 4), t.y + r * Math.sin((k * Math.PI) / 4)),
          ),
        afloat = (mask.wet(t.x, t.y) && ring(4)) || ring(7);
      return (
        !afloat &&
        g > (by ? 0.05 : 0.02) &&
        slope(t.x, t.y) < (g > 0.15 ? 2.2 : 1.2) &&
        !(mask.built(t.x, t.y) && t.h < 12)
      );
    });
  return { kept, found: raw.length, off, chm: tall };
}
