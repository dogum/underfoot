import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { frame, sample } from '../src/frame';
import type { Grid } from '../src/frame';
import { mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fill } from '../src/features';
import { seam } from '../src/land';
import { lane, trim } from '../src/net';
import { zoomFor } from '../src/horizon';
import { building, soup } from '../src/solids';
import { flights, inLeaf } from '../src/sources';
import { species } from '../src/species';
import { errors, fit } from '../src/terrain';
import { inMemory, openTiff, readWindow } from '../src/tiff';
import { crowns, sunAt } from '../src/trees';
import { past, ringed } from '../src/belt';
import { cards, STYLES } from '../view/crowns';
import { banks, levels } from '../view/hear';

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

describe('water', () => {
  const box = (x0: number, x1: number, y0 = -20, y1 = 20) => [x0, y0, x1, y0, x1, y1, x0, y1],
    at = (m: Uint8Array, x: number, y: number) => m[Math.floor(50 - y) * 100 + Math.floor(x + 50)];
  it('stays water where two map tiles both draw the river', () => {
    const m = fill([[box(-50, 5)], [box(-5, 50)]], 100, 100);
    expect([at(m, -30, 0), at(m, 0, 0), at(m, 30, 0)]).toEqual([1, 1, 1]);
  });
  it('leaves an island dry', () => {
    const m = fill([[box(-50, 50), box(-10, 10, -5, 5)]], 100, 100);
    expect([at(m, -30, 0), at(m, 0, 0)]).toEqual([1, 0]);
  });
});

describe('the seam between near and far ground', () => {
  it('covers the whole gap where a cliff parts them', () => {
    const cliff = (t: number) => (t < 5 ? 0 : 100),
      own = Array.from({ length: 17 }, (_, t) => [t, cliff(t)] as [number, number]),
      far = (t: number) => {
        const a = Math.min(8, Math.floor(t / 8) * 8);
        return cliff(a) + ((cliff(a + 8) - cliff(a)) * (t - a)) / 8;
      };
    for (const [t, low, high] of seam(own, 8, far)) {
      expect(low).toBeLessThan(Math.min(cliff(t), far(t)));
      expect(high).toBeGreaterThan(Math.max(cliff(t), far(t)));
    }
  });
  it('has a corner wherever either side has one', () => {
    expect(
      seam(
        [
          [0, 0],
          [3, 1],
          [16, 2],
        ],
        8,
        () => 0,
      ).map(c => c[0]),
    ).toEqual([0, 3, 8, 16]);
  });
});

describe('the download cache', () => {
  it('drops what was used longest ago once it is over its limit', () => {
    const d = mkdtempSync(join(tmpdir(), 'square-'));
    ['old', 'mid', 'new'].forEach((n, i) => {
      writeFileSync(join(d, n), new Uint8Array(100));
      utimesSync(join(d, n), 1000 + i, 1000 + i);
    });
    expect(trim(d, 250)).toEqual({ kept: 200, gone: 100 });
    expect(readdirSync(d).sort()).toEqual(['mid', 'new']);
  });
});

describe('requests', () => {
  it('never sends one server more than six at a time, and gets through them all', async () => {
    let now = 0,
      most = 0,
      done = 0;
    await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        lane('example.org', async () => {
          most = Math.max(most, ++now);
          await new Promise(r => setTimeout(r, 1 + (i % 3)));
          now--;
          done++;
          if (i === 4) throw new Error('one fails');
        }).catch(() => {}),
      ),
    );
    expect([most, done, now]).toEqual([6, 30, 0]);
  });
});

describe('what there is to hear', () => {
  const quiet = { hour: 12, above: 1.7, water: [], conifers: 0, broadleaf: 0, road: Infinity, town: 0 },
    at = (d: number, drop = 0.4) => [{ x: d, z: 0, d, drop }];
  it('hears a river louder the closer it is, and a steep one over a slow one', () => {
    const l = (d: number, drop?: number) => levels({ ...quiet, water: at(d, drop) }).water[0];
    expect(l(5)).toBeGreaterThan(l(40) * 2);
    expect(l(40)).toBeGreaterThan(l(200) * 2);
    expect(l(20, 1)).toBeGreaterThan(l(20, 0) * 2);
  });
  it('has birds by day, most at dawn, and crickets after sunset', () => {
    const wood = { ...quiet, conifers: 40 },
      l = (hour: number) => levels({ ...wood, hour });
    expect(l(6.4).birds).toBeGreaterThan(l(13).birds);
    expect(l(13).birds).toBeGreaterThan(0);
    expect(l(13).crickets).toBe(0);
    expect(l(20).crickets).toBeGreaterThan(0.5);
    expect(l(20).birds).toBe(0);
  });
  it('leaves the ground behind from the air', () => {
    const up = levels({ ...quiet, above: 600, conifers: 40, water: at(10) }),
      down = levels({ ...quiet, conifers: 40, water: at(10) });
    expect(up.water[0]).toBeLessThan(down.water[0] / 50);
    expect(up.birds).toBe(0);
    expect(up.wind).toBeGreaterThan(down.wind);
  });
  it('places a river on both sides of someone standing on its bank', () => {
    const line = Array.from({ length: 81 }, (_, i) => ({ x: (i - 40) * 5, z: 8, d: 0, drop: 0 })),
      b = banks(line, 0, 0);
    expect(b[0].d).toBeCloseTo(8, 0);
    expect(b.length).toBe(3);
    expect(Math.sign(b[1].x)).toBe(-Math.sign(b[2].x));
  });
});

describe('the horizon photo', () => {
  it('is read at a zoom fine enough and no finer than it needs', () => {
    for (const d of [3, 7.8, 12.5, 26]) {
      const k = Math.cos((40 * Math.PI) / 180),
        z = zoomFor(d, k),
        metres = (2 * Math.PI * 6378137 * k) / 256 / 2 ** z;
      expect(metres).toBeLessThan(d * 1.3);
      expect(metres).toBeGreaterThan(d * 0.6);
    }
  });
});

describe('trees past the edge', () => {
  const all = Array.from({ length: 160 * 160 }, (_, i) => ({
    x: ((i % 160) - 79.5) * 10,
    y: (Math.floor(i / 160) - 79.5) * 10,
    h: 10,
    r: 2,
  }));
  it('leave the square alone, stop at the band and thin out towards it', () => {
    const out = ringed(all, 300, 400),
      share = (a: number, b: number) => {
        const within = (t: { x: number; y: number }) => past(300, t) >= a && past(300, t) < b;
        return out.filter(within).length / all.filter(within).length;
      };
    expect(Math.min(...out.map(t => past(300, t)))).toBeGreaterThanOrEqual(-1);
    expect(Math.max(...out.map(t => past(300, t)))).toBeLessThan(400);
    expect(share(0, 230)).toBe(1);
    expect(share(300, 340)).toBeLessThan(0.75);
    expect(share(360, 400)).toBeLessThan(0.25);
    expect(ringed(all, 300, 400)).toEqual(out);
  });
  it('keep the nearest when there are too many', () => {
    const out = ringed(all, 300, 400, 3000);
    expect(out.length).toBeLessThanOrEqual(3000);
    expect(out.some(t => past(300, t) < 10)).toBe(true);
    expect(Math.max(...out.map(t => past(300, t)))).toBeLessThan(200);
  });
});

describe('tree shapes', () => {
  const foliage = (kind: 'conifer' | 'broadleaf', style: number) => {
    const g = cards(kind, true, style),
      p = g.attributes.position,
      c = g.attributes.color;
    return Array.from({ length: p.count }, (_, i) => i)
      .filter(i => c.getX(i) < 1.5)
      .map(i => [Math.hypot(p.getX(i), p.getZ(i)), p.getY(i)]);
  };
  it('fit the height and width the map gives them', () => {
    for (const kind of ['conifer', 'broadleaf'] as const)
      for (let s = 0; s < STYLES[kind]; s++) {
        const f = foliage(kind, s),
          wide = f.map(q => q[0]).sort((a, b) => a - b)[Math.floor(f.length * 0.98)];
        expect(Math.max(...f.map(q => q[1]))).toBeCloseTo(1, 5);
        expect(wide).toBeLessThan(1.3);
        expect(wide).toBeGreaterThan(0.6);
      }
  });
  it('leave an old pine bare low down and a fir full to the ground', () => {
    const low = (s: number) => foliage('conifer', s).filter(q => q[1] < 0.25).length;
    expect(low(1)).toBe(0);
    expect(low(0)).toBeGreaterThan(200);
  });
});
