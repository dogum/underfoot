/** Trees in the country just past the square, so the woods don't stop at its edge. */
import { canopy } from './sources';
import { crowns } from './trees';
import { frame, sample } from './frame';
import type { Frame, Grid } from './frame';
import type { reader } from './pictures';
import type { Crown } from './trees';

/** how far past the edge trees go, metres, and how many at most */
export const BAND = 700,
  MOST = 150_000;

/** how far outside the square a point is; negative inside */
export const past = (half: number, t: { x: number; y: number }) =>
  Math.max(Math.abs(t.x), Math.abs(t.y)) - half;

/**
 * Those outside the square and within `band` of it. They thin out over the last
 * 40%, by a lot that falls the same way every time, so the woods fade into the
 * photo. Past `most` trees the band is drawn in until they fit.
 */
export function ringed(all: Crown[], half: number, band: number, most = MOST): Crown[] {
  const out = all
      .filter(t => past(half, t) >= -1 && past(half, t) < band)
      .sort((a, b) => past(half, a) - past(half, b)),
    end = out.length > most ? past(half, out[most]) : band;
  return out.filter(t => {
    const lot = Math.abs(Math.sin(t.x * 12.9898 + t.y * 78.233) * 43758.5453) % 1,
      u = past(half, t) / end;
    return u < 1 && lot >= (u - 0.6) / 0.4;
  });
}

export async function belt(
  f: Frame,
  ring: { half: number; g: Grid<Float32Array>; wet: Uint8Array | null },
  look: ReturnType<typeof reader>,
  /** what it took to fit the height map to the photo inside the square */
  off: { dx: number; dy: number },
): Promise<Crown[]> {
  const half = f.size / 2,
    band = Math.min(half, BAND, ring.half - half - 10),
    chm = await canopy(frame(f.lat, f.lon, (half + band + 10) * 2));
  /* the inside has its trees already */
  for (let r = 0; r < chm.h; r++)
    for (let c = 0; c < chm.w; c++)
      if (past(half, { x: chm.x0 + c * chm.d, y: chm.y0 - r * chm.d }) < -15) chm.v[r * chm.w + c] = 0;
  const up = (x: number, y: number) => sample(ring.g, x, y),
    slope = (x: number, y: number) =>
      Math.hypot(up(x + 3, y) - up(x - 3, y), up(x, y + 3) - up(x, y - 3)) / 6,
    n = 2048,
    wet = (x: number, y: number) =>
      !!ring.wet?.[
        Math.min(n - 1, Math.max(0, (((ring.half - y) / ring.half / 2) * n) | 0)) * n +
          Math.min(n - 1, Math.max(0, (((x + ring.half) / ring.half / 2) * n) | 0))
      ];
  const all = crowns(chm).map(t => ({ ...t, x: t.x + off.dx, y: t.y + off.dy }));
  return ringed(all, half, band).filter(t => {
    const g = look.green(t.x, t.y, 1.5);
    return g > 0.02 && !wet(t.x, t.y) && slope(t.x, t.y) < (g > 0.15 ? 2.2 : 1.2);
  });
}
