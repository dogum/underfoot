import { describe, expect, it } from 'vitest';
import { chain } from '../src/features';
import type { Road } from '../src/features';
import { frame } from '../src/frame';
import { shaded } from '../src/grove';
import { affordable, at, blank, choose, drop, flown, mend, patch, settle } from '../src/lidar';
import { clear, lift, offshore, shadeMap } from '../src/relight';
import { pieces } from '../src/outline';
import { area, survey } from '../src/roofs';
import { shell } from '../src/shell';
import { deck, join, ribs, shapeOf, unkink } from '../src/spans';
import { course, drops, water } from '../src/streams';

const box = (l: number, w: number) => [-l / 2, -w / 2, l / 2, -w / 2, l / 2, w / 2, -l / 2, w / 2];
const road = (line: number[], more: Partial<Road> = {}): Road => ({
  line,
  cls: 'primary',
  width: 9,
  paved: true,
  bridge: true,
  marked: false,
  name: '',
  ...more,
});
const along = (from: number, to: number, y = 0, step = 3) => {
  const o: number[] = [];
  for (let x = from; x <= to; x += step) o.push(x, y);
  return o;
};

describe('laser heights', () => {
  it('keep the top of a tree and what is under it apart', () => {
    const H = blank(20, 90);
    drop(H, 3, 4, 118, false);
    drop(H, 3, 4, 100.02, true);
    expect(at(H, H.top, 3, 4)).toBeCloseTo(118, 1);
    expect(at(H, H.hard, 3, 4)).toBeCloseTo(100, 1);
    expect(at(H, H.top, -3, 4)).toBeNaN();
    expect(at(H, H.top, 300, 4)).toBeNaN();
  });
  it('lose a bird, close a pinhole and leave a river open', () => {
    const H = blank(20, 90);
    for (let x = -20; x < 20; x += 0.5)
      for (let y = -20; y < 0; y += 0.5)
        if (Math.hypot(x - 5, y + 10) > 0.6) drop(H, x + 0.25, y + 0.25, 100, true);
    drop(H, -8.25, -8.25, 160, true);
    mend(H);
    expect(at(H, H.top, -8.25, -8.25)).toBeCloseTo(100, 1);
    expect(at(H, H.top, 5.25, -9.75)).toBeCloseTo(100, 1);
    expect(at(H, H.top, 0.25, 10.25)).toBeNaN();
  });
  it('take an older survey only where the newer has nothing', () => {
    const a = blank(16, 0),
      b = blank(16, 0);
    for (let x = -15.75; x < 16; x += 0.5)
      for (let y = -15.75; y < 16; y += 0.5) {
        if (x < 0) drop(a, x, y, 10, true);
        drop(b, x, y, 20, true);
      }
    expect(patch(a, b)).toBeCloseTo(0.5, 2);
    expect(at(a, a.top, -8.25, 0.25)).toBeCloseTo(10, 1);
    expect(at(a, a.top, 8.25, 0.25)).toBeCloseTo(20, 1);
  });
  it('know a survey in feet from one in metres', () => {
    const ground = Array.from({ length: 400 }, (_, i) => 200 + (i % 40)),
      feet = settle(ground.map(g => [g / 0.3048 + 0.3, g])),
      metres = settle(ground.map(g => [g - 0.4, g]));
    expect(feet?.unit).toBe(0.3048);
    expect(metres?.unit).toBe(1);
    expect(metres?.add).toBeCloseTo(0.4, 5);
    expect(settle([[1, 1]])).toBeNull();
  });
});

describe('a survey with too many points', () => {
  const levels = [
    { n: 10, depth: 0 },
    { n: 20, depth: 1 },
    { n: 20, depth: 1 },
    { n: 80, depth: 2 },
    { n: 80, depth: 2 },
  ];
  it('is read whole when it fits', () => expect(affordable(levels, 210)).toBe(5));
  it('loses its finest level, never part of one', () => expect(affordable(levels, 200)).toBe(3));
});

describe('which survey', () => {
  it('reads the year out of its name', () => {
    expect(flown('PA_WesternPA_2_2019')).toBe(2019);
    expect(flown('VA_NorthernVA_1_B22')).toBe(2022);
    expect(flown('MD_FEMA_WashingtonCounty_2012')).toBe(2012);
    expect(flown('NY_NewYorkCity')).toBe(2016);
  });
  it('takes the newest, an older one only for what that leaves out, and never a river bed', () => {
    const f = frame(40, -80, 2000),
      ring = (w: number, s: number, e: number, n: number) => {
        const p = ([x, y]: number[]) => f.toLatLon(x, y).reverse();
        return [
          [w, s],
          [e, s],
          [e, n],
          [w, n],
          [w, s],
        ].map(p);
      },
      all = [
        { name: 'old_2012', year: 2012, rings: [ring(-3000, -3000, 3000, 3000)] },
        { name: 'half_2020', year: 2020, rings: [ring(-3000, -3000, 0, 3000)] },
        { name: 'river_Bathy_2022', year: 2022, rings: [ring(-3000, -3000, 3000, 3000)] },
        { name: 'elsewhere_2023', year: 2023, rings: [ring(5000, 5000, 6000, 6000)] },
        { name: 'older_2008', year: 2008, rings: [ring(-3000, -3000, 3000, 3000)] },
      ];
    expect(choose(all, f).map(s => s.name)).toEqual(['half_2020', 'old_2012']);
  });
});

describe('a roof from laser heights', () => {
  it('finds both slopes of a gable and where they meet', () => {
    const p = survey(box(16, 10), (_, y) => 109 - Math.abs(y) * 0.7, 100)!;
    expect(p.planes.length).toBe(2);
    expect(p.tall).toBeGreaterThan(6);
    expect(p.tall).toBeLessThan(9);
    const { tops } = shell(p, 100),
      high = Math.max(...tops.flatMap(t => t.filter((_, i) => i % 3 === 2)));
    expect(high).toBeGreaterThan(108.4);
    expect(high).toBeLessThan(109.6);
  });
  it('puts a wall where a tower steps back', () => {
    const p = survey(box(40, 30), x => (x > 0 ? 160 : 120), 100)!,
      inner = shell(p, 100).walls.filter(w => !w.out);
    expect(p.planes.length).toBe(2);
    expect(inner.length).toBeGreaterThan(0);
    for (const w of inner) expect(Math.abs(w.hi[0] - w.lo[0])).toBeCloseTo(40, 0);
  });
  it('says nothing where the survey saw nothing', () => {
    expect(survey(box(16, 10), () => NaN, 100)).toBeNull();
  });
});

describe('a bridge from laser heights', () => {
  const wet = (x: number) => Math.abs(x) < 100,
    arch = (x: number) => 30 * (1 - (x / 100) ** 2),
    hard = (x: number, y: number) => {
      if (Math.abs(y) > 7) return NaN;
      const rib = Math.abs(Math.abs(y) - 6) < 0.6 && Math.abs(x) < 100 ? arch(x) : 0;
      return 20 + rib;
    };
  it('has its deck at the height the laser found, and an arch on each side', () => {
    const s = deck(road(along(-150, 150)), hard, x => (wet(x) ? 0 : 5))!;
    expect(s.z[s.z.length >> 1]).toBeCloseTo(20, 1);
    const two = ribs(s, hard, wet);
    expect(two.length).toBe(2);
    expect(two[0].shape).toBe('arch');
    const top = Math.max(...two[0].at.map(p => p[3] - p[2]));
    expect(top).toBeGreaterThan(28);
    expect(top).toBeLessThan(31);
  });
  it('that is a boardwalk just above a meadow keeps the width the map gives it', () => {
    const walk = deck(
        road(along(-20, 20), { cls: 'path', width: 2 }),
        () => 5.6,
        () => 5,
      )!,
      high = deck(
        road(along(-20, 20), { cls: 'path', width: 2 }),
        (_, y) => (Math.abs(y) < 4 ? 12 : 5),
        () => 5,
      )!;
    for (const w of [...walk.left, ...walk.right]) expect(w).toBeLessThan(1.5);
    expect(high.left[high.left.length >> 1]).toBeGreaterThan(3);
  });
  it('takes no other deck overhead for steel', () => {
    const over = (x: number, y: number) => (Math.abs(y) > 12 ? NaN : Math.abs(y) < 11 ? 30 : 20 + 0 * x),
      s = {
        ...road(along(-150, 150)),
        z: along(-150, 150)
          .filter((_, i) => i % 2)
          .map(() => 20),
        left: [],
        right: [],
      };
    expect(ribs(s, over, wet)).toEqual([]);
  });
  it('is one bridge again after map tiles cut it', () => {
    const all = join([road(along(0, 60)), road(along(60, 120)), road(along(0, 60, 40))]);
    expect(all.map(r => r.line.length / 2).sort((a, b) => a - b)[1]).toBeGreaterThan(38);
    expect(all.length).toBe(2);
  });
  it('tells cables, trusses and arches apart', () => {
    const n = 80,
      line = (f: (u: number) => number) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));
    expect(shapeOf(line(u => 30 * (1 - (2 * u - 1) ** 2)))).toBe('arch');
    expect(shapeOf(line(() => 9))).toBe('truss');
    /* towers a quarter of the way in from both ends */
    expect(
      shapeOf(line(u => 3 + 27 * (1 - Math.min(Math.abs(u - 0.25), Math.abs(u - 0.75)) / 0.25) ** 2)),
    ).toBe('cable');
  });
  it('stops where the road turns off the end of it', () => {
    const l: [number, number, number, number][] = [];
    for (let i = 0; i < 40; i++) l.push([i * 3, 0, 20, 30]);
    for (let i = 1; i < 6; i++) l.push([117, i * 3, 20, 30]);
    expect(unkink(l).every(p => p[1] < 1)).toBe(true);
    expect(unkink(l).length).toBeGreaterThan(35);
  });
});

describe('streams and falls', () => {
  /* a stream over a 100 m cliff at x = 100, in a gully 3 m north of its mapped line */
  const up = (x: number, y: number) =>
    (x < 100 ? 200 - x * 0.02 : x < 104 ? 198 - (x - 100) * 25 : 98 - (x - 104) * 0.02) +
    Math.min(4, Math.abs(y - 3));
  it('run in the low of their bed, whichever way the line was drawn', () => {
    const { at: p } = course(along(0, 200), up),
      back = course(
        along(0, 200)
          .reverse()
          .map((v, i, a) => a[i % 2 ? i - 1 : i + 1]),
        up,
      ).at;
    expect(p[20][1]).toBeGreaterThan(1.5);
    expect(p[0][2]).toBeGreaterThan(p[p.length - 1][2]);
    expect(back[0][2]).toBeGreaterThan(back[back.length - 1][2]);
  });
  it('fall once, as far as the cliff is high', () => {
    const w = water([{ line: along(0, 200), cls: 'stream' }], up, () => false);
    expect(w.falls.length).toBe(1);
    expect(w.falls[0].top - w.falls[0].foot).toBeGreaterThan(95);
    expect(w.falls[0].top - w.falls[0].foot).toBeLessThan(105);
    expect(w.falls[0].x).toBeGreaterThan(100);
    expect(w.falls[0].x).toBeLessThan(115);
    expect(w.bed.idx.length).toBeGreaterThan(100);
  });
  it("don't fall down a steep hillside, and leave outlined rivers alone", () => {
    const hill = (x: number) => 200 - x * 0.7;
    expect(drops(course(along(0, 200), hill).at)).toEqual([]);
    expect(water([{ line: along(0, 200), cls: 'river' }], hill, () => true).bed.idx.length).toBe(0);
  });
  it('are whole again after map tiles cut them', () => {
    const one = chain([
      { line: along(60, 120), cls: 'stream' },
      { line: along(0, 60), cls: 'stream' },
      { line: along(0, 60, 50), cls: 'stream' },
    ]);
    expect(one.length).toBe(2);
    expect(Math.max(...one.map(s => s.line.length / 2))).toBe(42);
  });
});

describe('what the photo caught', () => {
  it('shade falls away from the sun, as long as the thing is tall', () => {
    const n = 101,
      top = new Float32Array(n * n);
    for (let r = 48; r < 53; r++) for (let c = 48; c < 53; c++) top[r * n + c] = 20;
    /* sun in the east, 45 degrees up: 20 m of shade to the west */
    const s = shadeMap(top, n, 1, 90, 45);
    expect(s[50 * n + 40]).toBe(1);
    expect(s[50 * n + 31]).toBe(1);
    expect(s[50 * n + 25]).toBe(0);
    expect(s[50 * n + 60]).toBe(0);
  });
  it('is lifted to the light around it, and lit ground is left as it was', () => {
    const P = 240,
      rgb = new Uint8Array(P * P * 3).fill(150),
      shade = new Uint8Array(P * P);
    for (let r = 90; r < 150; r++)
      for (let c = 90; c < 150; c++) {
        shade[r * P + c] = 1;
        rgb.fill(60, (r * P + c) * 3, (r * P + c) * 3 + 3);
      }
    lift(rgb, P, shade, P);
    expect(rgb[(120 * P + 120) * 3]).toBeGreaterThan(125);
    expect(rgb[(120 * P + 120) * 3]).toBeLessThan(165);
    expect(rgb[(20 * P + 20) * 3]).toBe(150);
  });
  it('on a meadow comes out green, whatever colour the rest of the square is', () => {
    /* a small meadow in a lot of grey rock, with a nearly black shadow on it */
    const P = 960,
      rgb = new Uint8Array(P * P * 3).fill(170),
      shade = new Uint8Array(P * P),
      put = (r: number, c: number, v: number[]) => rgb.set(v, (r * P + c) * 3);
    for (let r = 400; r < 560; r++) for (let c = 400; c < 560; c++) put(r, c, [110, 120, 60]);
    for (let r = 440; r < 520; r++)
      for (let c = 440; c < 520; c++) {
        shade[r * P + c] = 1;
        put(r, c, [16, 20, 24]);
      }
    lift(rgb, P, shade, P);
    const [red, green, blue] = rgb.slice((480 * P + 480) * 3, (480 * P + 480) * 3 + 3);
    expect(green).toBeGreaterThan(red);
    expect(green).toBeGreaterThan(blue * 1.4);
  });
  it('a bridge goes from the middle of a wide river, the bank stays', () => {
    const P = 400,
      n = 400,
      rgb = new Uint8Array(P * P * 3).fill(70),
      wet = new Uint8Array(n * n);
    for (let r = 0; r < n; r++) for (let c = 100; c < 300; c++) wet[r * n + c] = 1;
    for (let r = 195; r < 205; r++) rgb.fill(230, r * P * 3, (r + 1) * P * 3);
    expect(offshore(wet, n)[200 * n + 200]).toBeGreaterThan(90);
    clear(rgb, P, wet, n, 800);
    expect(rgb[(200 * P + 200) * 3]).toBeLessThan(90);
    expect(rgb[(200 * P + 40) * 3]).toBe(230);
  });
});

describe('the forest floor', () => {
  it('has no pinholes under a wood, and stops where the wood does', () => {
    const n = 256,
      size = 256,
      /* a wood on the west half, crowns 5 m apart with 2 m gaps */
      tall = {
        w: n,
        h: n,
        d: 1,
        x0: -127.5,
        y0: 127.5,
        v: Float32Array.from({ length: n * n }, (_, i) => {
          const c = i % n,
            r = (i / n) | 0;
          return c < 128 && c % 5 < 3 && r % 5 < 3 ? 18 : 0;
        }),
      },
      o = shaded(tall, n, size);
    let holes = 0,
      stray = 0;
    for (let r = 20; r < 236; r++)
      for (let c = 0; c < n; c++) {
        /* the ground is drawn as floor from about 100 up, and 128 is certain */
        if (c > 12 && c < 118 && o[r * n + c] < 100) holes++;
        if (c > 140 && o[r * n + c]) stray++;
      }
    expect(holes).toBe(0);
    expect(stray).toBe(0);
  });
  it('is not under one tree in a yard', () => {
    const n = 128,
      tall = { w: n, h: n, d: 1, x0: -63.5, y0: 63.5, v: new Float32Array(n * n) };
    for (let r = 60; r < 67; r++) for (let c = 60; c < 67; c++) tall.v[r * n + c] = 12;
    const o = shaded(tall, n, n);
    /* hidden, yes, but nothing over 128, which is what asks for fallen leaves */
    expect(o[63 * n + 63]).toBe(128);
    expect(Math.max(...o)).toBe(128);
  });
});

describe('roof outlines', () => {
  const size = (r: [number, number][][]) => r.reduce((m, q, i) => m + (i ? -1 : 1) * area(q.flat()), 0);
  it('meet along one straight ridge', () => {
    const p = survey(box(16, 10), (_, y) => 109 - Math.abs(y) * 0.7, 100)!,
      c = pieces(p)!,
      ridge = c.borders.filter(b => b.left >= 0 && b.right >= 0);
    expect(c.faces).toHaveLength(2);
    expect(ridge).toHaveLength(1);
    expect(Math.hypot(ridge[0].a[0] - ridge[0].b[0], ridge[0].a[1] - ridge[0].b[1])).toBeCloseTo(16, 1);
    for (const e of [ridge[0].a, ridge[0].b]) expect(Math.abs(e[1])).toBeLessThan(0.05);
    /* two slopes that meet need no wall between them */
    expect(shell(p, 100).walls.filter(w => !w.out)).toHaveLength(0);
  });
  it('keep a step that crosses the building at an angle straight', () => {
    const p = survey(box(60, 40), (x, y) => (x + y > 0 ? 160 : 130), 100)!,
      s = shell(p, 100),
      inner = s.walls.filter(w => !w.out);
    expect(s.traced).toBe(true);
    expect(inner.length).toBeLessThanOrEqual(3);
    const long = inner.reduce((m, w) => m + Math.hypot(w.a[0] - w.b[0], w.a[1] - w.b[1]), 0);
    expect(long).toBeGreaterThan(54);
    expect(long).toBeLessThan(60);
  });
  it('leave a hole in the roof where a penthouse stands on it, and cover everything once', () => {
    const p = survey(box(50, 30), (x, y) => (Math.abs(x) < 8 && Math.abs(y) < 5 ? 150 : 140), 100)!,
      c = pieces(p)!,
      main = c.faces.find(f => f.rings.length === 2)!;
    expect(c.faces).toHaveLength(2);
    expect(size(main.rings)).toBeCloseTo(50 * 30 - 16 * 10, -1.5);
    expect(c.faces.reduce((m, f) => m + size(f.rings), 0)).toBeCloseTo(1500, 0);
  });
  it('follow the footprint of an L with an open yard', () => {
    const ring = [-30, -20, 30, -20, 30, 0, 0, 0, 0, 20, -30, 20],
      p = survey(ring, (x, y) => (x > -20 && x < -8 && y > -8 && y < 8 ? 100.2 : 118), 100)!,
      s = shell(p, 100);
    expect(s.traced).toBe(true);
    const roof = s.tops.reduce((m, t) => {
      const [a, b, c] = [0, 1, 2].map(i => [t[i * 3], t[i * 3 + 1]]);
      return m + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    }, 0);
    expect(roof).toBeGreaterThan(1800 - 192 - 60);
    expect(roof).toBeLessThan(1800 - 192 + 60);
  });
});
