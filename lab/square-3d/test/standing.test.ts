/** What stands in the square and isn't a building: old piers in rivers, and trees. */
import { describe, expect, it } from 'vitest';
import { grove } from '../src/grove';
import { ruins } from '../src/ruins';

describe('old piers in a river', () => {
  /* a river 100 m wide running east; a stone block, a tree on a bar, and a pier of a bridge that still stands */
  const wet = (_: number, y: number) => Math.abs(y) < 50,
    near = (x: number, y: number, r: number) => Math.hypot(x, y) < r,
    hard = (x: number, y: number) =>
      Math.abs(x - 20) < 3 && Math.abs(y) < 6
        ? 9
        : near(x + 40, y, 6)
          ? 3 + 4 * Math.abs(Math.sin(x * 9.1 + y * 5.7))
          : Math.abs(x - 70) < 3 && Math.abs(y) < 6
            ? 9
            : 0;
  const photo = (x: number, y: number) => (hard(x, y) > 0 ? [128, 128, 115] : [50, 75, 75]);
  it('are told from trees, and from piers with a bridge on them', () => {
    const r = ruins(
      100,
      () => 0,
      hard,
      wet,
      x => Math.abs(x - 70) < 8,
      photo,
    );
    expect(r).toHaveLength(1);
    expect(r[0].o.cx).toBeCloseTo(20, 0);
    expect(r[0].top).toBeCloseTo(9, 1);
    expect(r[0].o.l).toBeCloseTo(6, 0);
  });
  it('are left out when the photo shows only water, as when a boat has sailed', () => {
    expect(
      ruins(
        100,
        () => 0,
        hard,
        wet,
        x => Math.abs(x - 70) < 8,
        () => [50, 75, 75],
      ),
    ).toHaveLength(0);
  });
  it('are not looked for on land', () => {
    expect(
      ruins(
        100,
        () => 0,
        hard,
        () => false,
        () => false,
        photo,
      ),
    ).toHaveLength(0);
  });
});

describe('a survey that stops halfway across the square', () => {
  /* round crowns every 16 m on the canopy map, and the laser saw the western half: the same trees, taller */
  const half = 64,
    n = half * 2,
    crown = (x: number, y: number, h: number) => {
      const a = ((((x + 8) % 16) + 16) % 16) - 8,
        b = ((((y + 8) % 16) + 16) % 16) - 8;
      return Math.max(0, h - (a * a + b * b) * 0.6);
    },
    v = new Uint8Array(n * n);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) v[r * n + c] = crown(c + 0.5 - half, half - r - 0.5, 15);
  const go = (laser: boolean) =>
    grove(
      half,
      { roads: [], buildings: [], water: [] } as never,
      { w: n, h: n, d: 1, x0: -half + 0.5, y0: half - 0.5, v: v.slice() },
      { n: 64, nir: null } as never,
      { green: () => 0.3 } as never,
      () => 0,
      { built: () => false, wet: () => false },
      laser
        ? {
            H: { d: 0.5 } as never,
            at: ((_h: unknown, _g: unknown, x: number, y: number) =>
              x < 0 ? crown(x, y, 25) : NaN) as never,
            ground: () => 0,
          }
        : null,
      false,
    ).kept;
  it('keeps the trees of the other half', () => {
    const before = go(false).filter(t => t.x > 4),
      after = go(true).filter(t => t.x > 4);
    expect(before.length).toBeGreaterThan(15);
    expect(after).toEqual(before);
  });
  it('and measures those it flew over', () => {
    const west = go(true).filter(t => t.x < -4);
    expect(west.length).toBeGreaterThan(15);
    for (const t of west) expect(t.h).toBeGreaterThan(20);
  });
});
