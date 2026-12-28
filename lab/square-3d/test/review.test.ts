import { describe, expect, it } from 'vitest';
import { paint } from '../src/crossings';
import { combine } from '../src/features';
import type { Building } from '../src/features';
import { slug } from '../src/meta';

const box = (x: number, y: number, w: number, height: number | null = null): Building => ({
  ring: [x, y, x + w, y, x + w, y + w, x, y + w],
  height,
  use: '',
  from: 'osm',
});

describe('buildings from two maps', () => {
  it('takes one near a tile edge once', () => {
    const all: Building[] = [];
    expect(combine(all, [box(0, 0, 20), box(0.2, 0, 20, 12)])).toBe(1);
    expect(all[0].height).toBe(12);
  });
  it('keeps a tower and the wider base it stands on', () => {
    expect(combine([], [box(0, 0, 60), box(20, 20, 20)])).toBe(2);
  });
  it('leaves out what FEMA has already', () => {
    expect(combine([{ ...box(0, 0, 60), from: 'fema' }], [box(20, 20, 20)])).toBe(0);
  });
});

describe('a grey bridge', () => {
  it('is bare steel when the photo has no colour at all', () => {
    const rib = { at: [[0, 0, 0, 20]] } as unknown as Parameters<typeof paint>[0][number],
      look = { rgb: () => [180, 180, 180], green: () => 0 } as unknown as Parameters<typeof paint>[1];
    expect(paint([rib], look)).toEqual([0.3, 0.31, 0.32]);
  });
});

describe("a scene's file name", () => {
  const at = { lat: 44.5905, lon: -104.7155 };
  it('is the name in plain letters', () =>
    expect(slug({ ...at, name: 'Devils Tower' })).toBe('devils-tower'));
  it('falls back to the place', () => {
    expect(slug({ ...at, name: '森林' })).toBe('44.5905--104.7155');
    expect(slug({ ...at, name: '44.5905, -104.7155' })).toBe('44.5905--104.7155');
  });
});
