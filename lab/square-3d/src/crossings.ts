/** Bridges: which of them the laser found, what stands over them and holds them up, and what colour it is. */
import type { Building, Road } from './features';
import { lin } from './pictures';
import type { reader } from './pictures';
import { box } from './solids';
import type { Soup } from './solids';
import { deck as found, join, ribs, share } from './spans';
import type { Rib, Span } from './spans';
import { piers, steel } from './steel';

const pairs = (l: number[]) => Array.from({ length: l.length / 2 }, (_, i) => [l[i * 2], l[i * 2 + 1]]);

/** steel goes to `metal` and piers to `deck`; the roadways come back to be laid with the rest */
export function crossings(
  roads: Road[],
  look: ReturnType<typeof reader>,
  up: (x: number, y: number) => number,
  hard: ((x: number, y: number) => number) | null,
  wet: (x: number, y: number) => boolean,
  deck: Soup,
  metal: Soup,
) {
  const flat = roads.filter(r => !r.bridge),
    all = join(roads.filter(r => r.bridge)),
    spans: Span[] = [],
    guessed: Road[] = [];
  for (const r of all) {
    const s = hard && r.line.length >= 6 ? found(r, hard, up, (x, y) => look.green(x, y, 0.8)) : null;
    if (s) spans.push(s);
    else guessed.push(r);
  }
  const decks = share(spans),
    below = new Set(
      flat.flatMap(r => pairs(r.line).map(([x, y]) => `${Math.round(x / 5)},${Math.round(y / 5)}`)),
    ),
    busy = (x: number, y: number) => below.has(`${Math.round(x / 5)},${Math.round(y / 5)}`),
    over: Rib[] = [];
  for (const s of [...decks].sort((a, b) => b.z.length - a.z.length)) {
    if (s.cls === 'path' || !hard) continue;
    const two = ribs(s, hard, wet, over);
    over.push(...two);
    if (two.length) steel(metal, two, up, paint(two, look));
  }
  for (const s of decks) if (s.cls !== 'path') piers(deck, s, up, wet, busy, over);
  return { flat, guessed, decks };
}
/** what bridges get painted, linear light, by hue in degrees, and how strong the hue must be: brick and earth near a bridge are reddish too */
const PAINT: [number, number, number[], number][] = [
    [0, 32, [0.42, 0.09, 0.045], 0.3],
    [32, 74, [0.62, 0.41, 0.065], 0.055],
    [74, 175, [0.09, 0.2, 0.125], 0.15],
    [175, 265, [0.13, 0.22, 0.42], 0.1],
    [265, 360, [0.42, 0.09, 0.045], 0.3],
  ],
  BARE = [0.3, 0.31, 0.32];
/**
 * The colour a bridge's steel is painted. From the air, glare and haze wash it
 * nearly white and the photo leans, so its hue is read from the strongest
 * colour near the ribs, against the grey of the deck, and the nearest thing
 * bridges really are painted is used. No clear hue: bare grey.
 */
export function paint(two: Rib[], look: ReturnType<typeof reader>): number[] {
  const seen: { c: number[]; s: number; hi: number }[] = [];
  for (const r of two)
    for (const [x, y, z, t] of r.at)
      if (t - z > 2.5) {
        const lean = Math.min(14, 3 + (t - z) * 0.35);
        for (let a = -1; a <= 1; a += 0.25)
          for (let b = -1; b <= 1; b += 0.25) {
            const px = x + a * lean,
              py = y + b * lean,
              c = look.rgb(px, py, 0.3),
              hi = Math.max(...c);
            /* steel in the sun is brighter than water and trees, and leaves shine in near-infrared */
            if (hi > 135 && (look.green(px, py, 0.3) < 0.05 || c[2] > c[1] + 8))
              seen.push({ c, hi, s: 1 - Math.min(...c) / hi });
          }
      }
  if (seen.length < 60) return BARE;
  const mid = (v: { c: number[] }[]) =>
      [0, 1, 2].map(k => v.map(q => q.c[k]).sort((a, b) => a - b)[v.length >> 1]),
    grey = mid(seen.sort((a, b) => a.s - b.s).slice(0, Math.ceil(seen.length * 0.2))),
    strong = mid(
      seen.sort((a, b) => b.s * b.hi ** 2 - a.s * a.hi ** 2).slice(0, Math.ceil(seen.length * 0.06)),
    ),
    [r, g, b] = strong.map((v, k) => (v / grey[k]) * Math.max(...grey)),
    hi = Math.max(r, g, b),
    d = hi - Math.min(r, g, b);
  if (!d) return BARE;
  const hue = ((hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60 + 360) % 360;
  const [, , paint, least] = PAINT.find(([from, to]) => hue >= from && hue < to)!;
  return d / hi < least ? BARE : paint;
}
/** a building on the map that's really a pier standing in the river under a bridge */
export function pier(b: Building, roads: Road[], wet: (x: number, y: number) => boolean) {
  const o = box(b.ring);
  if (!wet(o.cx, o.cy) || o.l > 25) return false;
  return roads.some(
    r => r.bridge && pairs(r.line).some(([x, y]) => Math.hypot(x - o.cx, y - o.cy) < o.l + r.width / 2),
  );
}
