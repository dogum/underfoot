/** What stands in the square and isn't a building: old piers in rivers, and trees. */
import { describe, expect, it } from 'vitest';
import { grove, growth } from '../src/grove';
import { lop, overgrown, under } from '../src/leaves';
import { survey } from '../src/roofs';
import { ruins } from '../src/ruins';
import { deck } from '../src/spans';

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

describe('a cabin under pines', () => {
  const ring = [-6, -4, 6, -4, 6, 4, -6, 4],
    /* branches: any height from 8 to 32 m, with no pattern from one half metre to the next */
    pines = (x: number, y: number) =>
      120 + 12 * Math.sin(Math.round(x * 2) * 12.9 + Math.round(y * 2) * 78.2),
    gable = (_: number, y: number) => 107 - Math.abs(y) * 0.8;
  it('is not as tall as the pines', () => {
    expect(overgrown(survey(ring, pines, 100)!, () => 0.4)).toBe(true);
  });
  it('keeps a roof the laser saw, among trees or not', () => {
    expect(overgrown(survey(ring, gable, 100)!, () => 0.4)).toBe(false);
  });
  it('nor is a hut under one smooth crown', () => {
    const hut = [-3, -3, 3, -3, 3, 3, -3, 3],
      crown = (x: number, y: number) => 124 - (x * x + y * y) * 0.1;
    expect(overgrown(survey(hut, crown, 100)!, () => 0.4)).toBe(true);
    expect(overgrown(survey(hut, crown, 100)!, () => -0.1)).toBe(false);
  });
  it('nor is a low house with one crown over its corner', () => {
    const over = (x: number, y: number) => (x > 3 && y > 0 ? 122 : gable(x, y));
    expect(overgrown(survey(ring, over, 100)!, () => 0.4)).toBe(true);
    expect(overgrown(survey(ring, over, 100)!, () => -0.1)).toBe(false);
  });
  it('and a city roof full of machinery is still a roof', () => {
    expect(overgrown(survey(ring, pines, 100)!, () => -0.1)).toBe(false);
  });
});

describe('branches over a roof', () => {
  const ring = [-15, -8, 15, -8, 15, 8, -15, 8],
    house = (x: number, y: number) => (x > 11 && y > 3 ? 119 : 107 - Math.abs(y) * 0.4),
    highest = (green: () => number) => {
      const p = survey(ring, house, 100)!,
        gone = lop(p, green, 100);
      let top = 0;
      p.on.forEach((k, i) => {
        if (k < 0) return;
        const [a, b, c] = p.planes[k],
          x = -p.o.l + ((i % p.nx) + 0.5) * p.gx,
          y = -p.o.w + (((i / p.nx) | 0) + 0.5) * p.gy;
        top = Math.max(top, a * x + b * y + c);
      });
      return { gone, top, holes: p.on.filter(k => k === -1).length };
    };
  it('come off, and the roof closes under them', () => {
    const r = highest(() => 0.4);
    expect(r.gone).toBeGreaterThan(0);
    expect(r.top).toBeLessThan(108);
    expect(r.holes).toBe(0);
  });
  it('and a chimney or a stair tower stays', () => {
    const r = highest(() => -0.1);
    expect(r.gone).toBe(0);
    expect(r.top).toBeGreaterThan(118);
  });
});

describe('a footbridge under trees', () => {
  const line = Array.from({ length: 13 }, (_, i) => [i * 3 - 18, 0]).flat(),
    walk = { line, cls: 'path', width: 2, bridge: true } as never,
    bank = () => 100;
  it('stays down where part of it was seen', () => {
    const s = deck(
      walk,
      x => (x > 6 ? 125 : 101),
      bank,
      () => 0.4,
    )!;
    expect(Math.max(...s.z)).toBeLessThan(102);
  });
  it('is drawn bank to bank where none of it was', () => {
    const crowns = (x: number) => 125 + 9 * Math.sin(x * 1.3);
    expect(deck(walk, crowns, bank, () => 0.4)).toBeNull();
  });
  it('and one that climbs as a ramp does is left alone', () => {
    const ramp = line.filter((_, i) => i % 2 === 0).map(x => 100 + (x + 18) * 0.15);
    expect(under(ramp, true, 3)).toBeNull();
  });
});

describe('the edge of a survey', () => {
  it('leaves no bare strip through a wood', () => {
    const half = 64,
      n = half * 2,
      wood = { w: n, h: n, d: 1, x0: -half + 0.5, y0: half - 0.5, v: new Uint8Array(n * n).fill(20) },
      /* flown to 5 m short of the middle, which is no whole number of blocks */
      seen = ((_h: unknown, _g: unknown, x: number) => (x < -5 ? 20 : NaN)) as never,
      g = growth(
        half,
        wood,
        { d: 0.5 } as never,
        seen,
        () => 0,
        () => false,
      );
    expect(Math.min(...g.v)).toBeGreaterThan(15);
  });
});
