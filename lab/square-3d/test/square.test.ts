import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { frame, sample } from '../src/frame';
import type { Grid } from '../src/frame';
import { building, soup } from '../src/solids';
import { flights, inLeaf } from '../src/sources';
import { species } from '../src/species';
import { errors, fit } from '../src/terrain';
import { inMemory, openTiff, readWindow } from '../src/tiff';
import { crowns, sunAt } from '../src/trees';

const grid = (n: number, d: number, z: (x: number, y: number) => number): Grid => {
  const h = ((n - 1) * d) / 2,
    v = new Float32Array(n * n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) v[r * n + c] = z(-h + c * d, h - r * d);
  return { w: n, h: n, d, x0: -h, y0: h, v };
};

describe('the square', () => {
  it('goes to degrees and back within a millimetre', () => {
    const f = frame(37.747, -119.592, 3000),
      [la, lo] = f.toLatLon(1234.5, -987.6),
      [x, y] = f.toLocal(la, lo);
    expect(Math.hypot(x - 1234.5, y + 987.6)).toBeLessThan(0.001);
  });
  it('is its stated size on the ground', () => {
    const f = frame(39.3235, -77.7335, 3000),
      [a] = f.toLatLon(0, -1500),
      [b] = f.toLatLon(0, 1500);
    expect(((b - a) * Math.PI * 6371008.8) / 180).toBeGreaterThan(2985);
    expect(((b - a) * Math.PI * 6371008.8) / 180).toBeLessThan(3015);
  });
});

describe('ground', () => {
  it('spends two triangles on a flat field', () => {
    expect(fit(65, errors(grid(65, 1, () => 5)), 1e5, 0.3).tri.length / 3).toBe(2);
  });
  it('stays within the error it reports on a hill', () => {
    const g = grid(129, 2, (x, y) => 40 * Math.exp(-(x * x + y * y) / 2000)),
      m = fit(129, errors(g), 1e5, 0.5);
    let worst = 0;
    for (let t = 0; t < m.tri.length; t += 3) {
      const p = [0, 1, 2].map(k => [m.cr[m.tri[t + k] * 2], m.cr[m.tri[t + k] * 2 + 1]]),
        c = (p[0][0] + p[1][0] + p[2][0]) / 3,
        r = (p[0][1] + p[1][1] + p[2][1]) / 3,
        flat = p.reduce((s, [a, b]) => s + g.v[b * 129 + a], 0) / 3;
      worst = Math.max(worst, Math.abs(flat - sample(g, g.x0 + c * 2, g.y0 - r * 2)));
    }
    expect(m.error).toBeLessThanOrEqual(0.5);
    expect(worst).toBeLessThan(1);
  });
});

describe('trees', () => {
  it('finds each crown once, at its height', () => {
    const at = [
        [-10, 0, 20],
        [9, 4, 12],
      ],
      t = crowns(
        grid(61, 1, (x, y) =>
          at.reduce((m, [a, b, h]) => Math.max(m, h - ((x - a) ** 2 + (y - b) ** 2) * 0.6), 0),
        ),
      );
    expect(t).toHaveLength(2);
    const tall = t.sort((a, b) => b.h - a.h)[0];
    expect(Math.hypot(tall.x + 10, tall.y)).toBeLessThan(1);
    expect(tall.h).toBeGreaterThan(17);
  });
  const many = Array.from({ length: 1000 }, () => ({ h: 12 })),
    shine = many.map((_, i) => 60 + (i % 100));
  it('keeps an evergreen stand mostly conifer and a deciduous one mostly leafy', () => {
    const leafy = (code: number) =>
      species(
        many,
        shine,
        many.map(() => code),
      ).filter(k => k === 'broadleaf').length;
    expect(leafy(42)).toBe(120);
    expect(leafy(43)).toBe(500);
    expect(leafy(41)).toBe(900);
  });
  it('takes the brightest trees as the leafy ones', () => {
    const k = species(
      many,
      shine,
      many.map(() => 42),
    );
    expect(k[99]).toBe('broadleaf');
    expect(k[0]).toBe('conifer');
  });
  it('splits by brightness alone when there is no land-cover map', () => {
    const two = many.map((_, i) => (i % 4 ? 80 : 190));
    expect(
      species(
        many,
        two,
        many.map(() => null),
      ).filter(k => k === 'broadleaf'),
    ).toHaveLength(250);
  });
});

describe('sun', () => {
  it('stands due south at the equinox noon, at 90° less the latitude', () => {
    const s = sunAt(40, 80, 12);
    expect(s.azimuth).toBeCloseTo(180, 0);
    expect(Math.abs(s.elevation - 50)).toBeLessThan(1);
  });
  it('is east in the morning', () => expect(sunAt(37.7, 212, 8.8).azimuth).toBeLessThan(130));
});

describe('photo sheets', () => {
  const f = frame(39.3, -77.7, 2000),
    sheet = (id: string, date: string, state: string, x0: number, x1: number) => {
      const p = (x: number, y: number) => f.toLatLon(x, y).slice().reverse() as [number, number];
      return {
        id,
        geometry: { coordinates: [[p(x0, -1200), p(x1, -1200), p(x1, 1200), p(x0, 1200), p(x0, -1200)]] },
        properties: { datetime: date + 'T00:00:00Z', 'naip:state': state },
        assets: { image: { href: '' } },
      };
    },
    ids = (s: ReturnType<typeof flights>) => s?.map(i => i.id) ?? null;
  it('knows when leaves are on', () => {
    expect(inLeaf('2022-07-22')).toBe(true);
    expect(inLeaf('2018-12-11')).toBe(false);
  });
  it('prefers one leafy flight over newer bare ones', () => {
    expect(
      ids(
        flights(
          [sheet('bare', '2023-10-23', 'va', -1200, 1200), sheet('leafy', '2022-07-22', 'wv', -1200, 1200)],
          f,
        ),
      ),
    ).toEqual(['leafy']);
  });
  it('joins two states when neither covers the square', () => {
    expect(
      ids(
        flights(
          [sheet('va', '2025-08-10', 'va', -1200, 100), sheet('md', '2023-07-12', 'md', -100, 1200)],
          f,
        ),
      )?.sort(),
    ).toEqual(['md', 'va']);
  });
  it('says so when part of the square has no photo', () => {
    expect(flights([sheet('half', '2024-07-01', 'wv', -1200, 0)], f)).toBeNull();
  });
});

describe('buildings', () => {
  const build = (ring: number[], height: number | null, face: 'siding' | 'glass' = 'siding') => {
    const w = soup(),
      r = soup(),
      p = soup();
    building(
      { ring, height, use: '' } as never,
      { wall: [1, 1, 1], roof: [1, 1, 1], seen: false, face },
      () => 100,
      () => [0, 0],
      w,
      r,
      p,
    );
    return { w, p, top: Math.max(...[...w.pos, ...p.pos].filter((_, i) => i % 3 === 1)) };
  };
  it('puts a flat roof at the recorded height', () => {
    expect(build([0, 0, 40, 0, 40, 40, 0, 40], 60).top).toBeCloseTo(160.4, 1);
  });
  it('gives a small house a ridge', () => {
    const b = build([0, 0, 12, 0, 12, 8, 0, 8], null);
    expect(new Set(b.p.pos.filter((_, i) => i % 3 === 1).map(v => v.toFixed(2))).size).toBeGreaterThan(1);
  });
  it('marks glass for the viewer', () => {
    expect(
      Math.min(...build([0, 0, 40, 0, 40, 40, 0, 40], 60, 'glass').w.uv.filter((_, i) => i % 2 === 0)),
    ).toBe(1000);
  });
});

describe('tiff', () => {
  it('reads a deflated strip with horizontal differencing', async () => {
    const w = 5,
      h = 3,
      px = Uint8Array.from({ length: w * h }, (_, i) => (i * 37) % 251),
      diff = px.map((v, i) => (i % w ? v - px[i - 1] : v)),
      z = deflateSync(diff),
      tags: [number, number, number, number][] = [
        [256, 3, 1, w],
        [257, 3, 1, h],
        [258, 3, 1, 8],
        [259, 3, 1, 8],
        [273, 4, 1, 8],
        [277, 3, 1, 1],
        [278, 3, 1, h],
        [279, 4, 1, z.length],
        [317, 3, 1, 2],
      ],
      at = 8 + z.length + (z.length % 2),
      b = new Uint8Array(at + 2 + tags.length * 12 + 4),
      d = new DataView(b.buffer);
    d.setUint16(0, 0x4949);
    d.setUint16(2, 42, true);
    d.setUint32(4, at, true);
    b.set(z, 8);
    d.setUint16(at, tags.length, true);
    tags.forEach(([t, y, n, v], i) => {
      const o = at + 2 + i * 12;
      d.setUint16(o, t, true);
      d.setUint16(o + 2, y, true);
      d.setUint32(o + 4, n, true);
      if (y === 3) d.setUint16(o + 8, v, true);
      else d.setUint32(o + 8, v, true);
    });
    const t = await openTiff(inMemory(b)),
      got = await readWindow(t, t.levels[0], 1, 1, 3, 2);
    expect([...got]).toEqual([6, 7, 8, 11, 12, 13].map(i => px[i]));
  });
});
