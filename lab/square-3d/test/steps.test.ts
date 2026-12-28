import { describe, expect, it } from 'vitest';
import type { Features } from '../src/features';
import type { Grid } from '../src/frame';
import { blank, drop } from '../src/lidar';
import { FULL, PX, Steps, light, shrink } from '../src/steps';
import type { Step } from '../src/steps';
import { trouble } from '../view/progress';

const SIZE = 1000,
  flat: Grid = { w: 3, h: 3, d: 500, x0: -500, y0: 500, v: new Float32Array(9).fill(100) };
/** a build's steps, with pictures kept as they were before packing; `slow` packs them late */
function watch(slow = 0) {
  const got: Step[] = [],
    pics: Uint8Array[] = [];
  const s = new Steps(
    SIZE,
    v => got.push(v),
    async rgb => {
      pics.push(rgb);
      await new Promise(r => setTimeout(r, slow));
      return new Uint8Array([1, 2, 3]);
    },
    Date.now(),
  );
  return { s, got, pics };
}

describe('steps of a build', () => {
  it('leave in the order they were made, however long a picture takes to pack', async () => {
    const { s, got } = watch(20);
    s.ground(flat);
    s.trees([], () => false);
    await s.sent;
    expect(got.map(v => v.part)).toEqual(['ground', 'trees']);
    expect(got[0].image).toBe('AQID');
  });
  it('go on without a picture that fails to pack', async () => {
    const got: Step[] = [],
      s = new Steps(
        SIZE,
        v => got.push(v),
        () => Promise.reject(new Error('no')),
        Date.now(),
      );
    s.ground(flat);
    await s.sent;
    expect(got[0].part).toBe('ground');
    expect(got[0].image).toBeUndefined();
  });
  it('cost nothing when nobody is watching', async () => {
    let packed = 0;
    const s = new Steps(SIZE, undefined, async () => (packed++, new Uint8Array()), Date.now());
    s.ground(flat);
    s.scan(blank(SIZE / 2, 0), 5, []);
    s.unscanned(false);
    await s.sent;
    expect(packed).toBe(0);
  });
  it('put a north-west tree at the top left, with its kind and height', async () => {
    const { s, got } = watch();
    s.trees(
      [
        { x: -500, y: 500, h: 10, r: 2 },
        { x: 500, y: -500, h: 20, r: 2 },
      ],
      i => i === 1,
    );
    await s.sent;
    const b = Buffer.from(got[0].trees!, 'base64');
    expect([b.readUInt16LE(0), b.readUInt16LE(2), b[4]]).toEqual([0, 0, 64]);
    expect([b.readUInt16LE(5), b.readUInt16LE(7), b[9]]).toEqual([FULL, FULL, 255]);
  });
  it('count roads without paths, and say one as one', async () => {
    const { s, got } = watch(),
      road = { line: [-500, 0, 500, 0], width: 6, paved: true, bridge: false, marked: false, name: '' };
    s.map({
      roads: [
        { ...road, cls: 'minor' },
        { ...road, cls: 'path' },
      ],
      buildings: [],
      water: [],
      streams: [],
    } as Features);
    await s.sent;
    expect(got[0].note).toBe('1 stretch of road, 0 building outlines');
    expect(got[0].lines![0].at).toEqual([0, FULL / 2 + 0.5, FULL, FULL / 2 + 0.5]);
  });
  it('colour what the laser touched and leave the rest grey', async () => {
    const { s, got, pics } = watch(),
      H = blank(SIZE / 2, 0);
    s.ground(flat);
    for (let x = -499; x < 0; x += 0.5) for (let y = -20; y < 20; y += 0.5) drop(H, x, y, 130, true);
    s.scan(H, 2_400_000, ['WY_Somewhere_2019_D19']);
    await s.sent;
    expect(got[1].note).toBe('2.4 million points, flown 2019');
    const at = (c: number) => [...pics[1].subarray((500 * PX + c) * 3, (500 * PX + c) * 3 + 3)];
    expect(new Set(at(900)).size).toBe(1);
    expect(new Set(at(200)).size).toBeGreaterThan(1);
  });
  it('tell a place with no survey from one that failed to load', async () => {
    const { s, got } = watch();
    s.unscanned(false);
    s.unscanned(true);
    await s.sent;
    expect(got.every(v => v.none && v.done)).toBe(true);
    expect(got[0].note).not.toBe(got[1].note);
  });
});

describe('small pictures', () => {
  it('average the pixels they stand for', () => {
    expect([...shrink(new Uint8Array([0, 0, 0, 100, 100, 100, 0, 0, 0, 100, 100, 100]), 2, 1)]).toEqual([
      50, 50, 50,
    ]);
  });
  it('light a slope that faces north-west more than one that faces away', () => {
    const w = 9,
      hill = Float32Array.from({ length: w * w }, (_, i) => 10 - Math.abs((i % w) + Math.floor(i / w) - 8)),
      s = light(hill, w, 1);
    expect(s[2 * w + 2]).toBeGreaterThan(s[6 * w + 6]);
  });
});

describe('what the person watching is told', () => {
  it('is what will look different, and nothing else', () => {
    expect(trouble('  9.1s  country out to 12 km missing: HTTP 504')).toContain('12 km');
    expect(trouble(' 12.0s  photo read')).toBeNull();
  });
});
