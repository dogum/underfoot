/** Buildings, roads, trails and bridges into the scene. */
import type { Building, Features } from './features';
import type { Glb } from './glb';
import { lin } from './pictures';
import type { reader } from './pictures';
import { crossings, pier } from './crossings';
import { addSoup, matte } from './parts';
import { box, building, road, soup } from './solids';
import { ringArea, ringContains } from '../../../src/core/geo';
import type { Plan } from './roofs';
import type { Soup } from './solids';

/** wall colours by kind of building, linear light: guesses, since no source records them */
const GLASS = [
    [0.05, 0.075, 0.095],
    [0.035, 0.05, 0.06],
    [0.08, 0.1, 0.11],
    [0.045, 0.07, 0.075],
  ],
  STONE = [
    [0.42, 0.36, 0.28],
    [0.3, 0.25, 0.2],
    [0.17, 0.105, 0.08],
    [0.36, 0.34, 0.32],
    [0.24, 0.2, 0.17],
    [0.5, 0.46, 0.4],
    [0.2, 0.19, 0.18],
  ],
  HOUSE = [
    [0.55, 0.52, 0.47],
    [0.24, 0.1, 0.07],
    [0.3, 0.23, 0.16],
    [0.42, 0.42, 0.4],
    [0.2, 0.22, 0.2],
    [0.17, 0.11, 0.075],
  ];

/** returns how many triangles it added */
export function addTown(
  glb: Glb,
  map: Features,
  look: ReturnType<typeof reader>,
  up: (x: number, y: number) => number,
  size: number,
  photoTex: number,
  /** each building's shape from a laser survey, where there is one */
  plans: (Plan | null)[],
  /** height of the highest solid thing, from the same survey; NaN where it saw nothing */
  hard: ((x: number, y: number) => number) | null,
  wet: (x: number, y: number) => boolean,
  say: (s: string) => void,
): number {
  let triangles = 0;
  const walls = soup(),
    roofs = soup(),
    plain = soup(),
    lanes = soup(),
    trails = soup(),
    deck = soup(),
    metal = soup(),
    uv = (x: number, y: number): [number, number] => [(x + size / 2) / size, (size / 2 - y) / size];
  let clean = 0;
  for (const [i, b] of map.buildings.entries()) {
    /* drawn as a building on the map, but it's a pier standing in the river under a bridge */
    if (pier(b, map.roads, wet)) continue;
    const [c, g] = look.over(b.ring),
      tint = c.map(v => lin(v)),
      m = (tint[0] + tint[1] + tint[2]) / 3 || 0.1,
      q = Math.abs(Math.sin(b.ring[0] * 12.9898 + b.ring[1] * 78.233) * 43758.5453) % 1,
      tall = b.height ?? 0,
      /* a chimney */
      stack = tall > 20 && box(b.ring).l * 2 < tall * 0.35 && box(b.ring).l < 7,
      /* nobody records what a wall looks like, so this is a guess: glass gets likelier with height, houses are painted or brick */
      glass = tall > 45 && q < Math.min(0.75, (tall - 30) / 160 + 0.2),
      from = glass ? GLASS : tall > 18 ? STONE : HOUSE,
      wall = from[Math.floor(((q * 97) % 1) * from.length)].map(
        (v, i) => v * 0.8 + 0.2 * v * Math.min(2, tint[i] / m),
      );
    clean += +building(
      b,
      {
        wall,
        face: stack ? 'blank' : glass ? 'glass' : tall > 18 ? 'stone' : 'siding',
        roof: roofing(b, look, q),
        /* only a wide, low roof has anything on it the photo can show; on the rest it's shade and lean */
        seen: g < 0.12 && ringArea(b.ring) > 4000 && tall < 30,
      },
      up,
      uv,
      walls,
      roofs,
      plain,
      plans[i],
    );
  }
  if (hard)
    say(`roofs: ${clean} of ${plans.filter(p => p).length} traced as outlines, the rest built cell by cell`);
  const order = [
    'path',
    'track',
    'service',
    'minor',
    'tertiary',
    'secondary',
    'primary',
    'trunk',
    'motorway',
  ];
  const { flat, guessed, decks } = crossings(map.roads, look, up, hard, wet, deck, metal);
  for (const r of [...flat, ...guessed, ...decks]) {
    if (r.cls === 'rail') {
      road(r, [0.2, 0.185, 0.17], up, 0.12, lanes, deck);
      continue;
    }
    const cols: number[][] = [];
    for (let i = 0; i < r.line.length; i += 2)
      if (look.green(r.line[i], r.line[i + 1], 0.5) < 0.06)
        cols.push(look.rgb(r.line[i], r.line[i + 1], 0.5));
    const mid = cols.sort((p, q) => p[0] + p[1] + p[2] - q[0] - q[1] - q[2])[cols.length >> 1],
      dflt = r.paved ? [0.13, 0.13, 0.135] : [0.27, 0.21, 0.145],
      col = mid ? dflt.map((v, i) => v * 0.5 + 0.5 * Math.min(0.4, Math.max(0.05, lin(mid[i])))) : dflt;
    road(r, col, up, 0.07 + 0.015 * Math.max(0, order.indexOf(r.cls)), r.paved ? lanes : trails, deck);
  }
  triangles += addSoup(glb, 'walls', walls, matte(0.85));
  triangles += addSoup(
    glb,
    'roofs',
    roofs,
    {
      pbrMetallicRoughness: {
        metallicFactor: 0,
        roughnessFactor: 0.8,
        baseColorTexture: { index: photoTex },
      },
      doubleSided: true,
    },
    false,
  );
  triangles += addSoup(glb, 'roofs-plain', plain, matte(0.9));
  triangles += addSoup(glb, 'roads', lanes, matte(0.92));
  triangles += addSoup(glb, 'trails', trails, matte(1));
  triangles += addSoup(glb, 'bridges', deck, matte(0.9));
  triangles += addSoup(glb, 'steel', metal, matte(0.55));
  return triangles;
}

/** what a roof is covered with, going by the brighter part of what the photo shows of it: linear light */
export function roofing(b: Building, look: ReturnType<typeof reader>, lot: number): number[] {
  const seen: number[][] = [],
    o = box(b.ring);
  /* a tall roof is somewhere else in the photo altogether: gravel, membrane or tar */
  if ((b.height ?? 0) > 30) return [0.3, 0.29, 0.275].map(v => v * [1, 0.72, 0.42, 1.5][Math.floor(lot * 4)]);
  for (let i = -3; i <= 3; i++)
    for (let j = -3; j <= 3; j++) {
      const p = (i / 3.6) * o.l,
        q = (j / 3.6) * o.w,
        x = o.cx + p * o.ux - q * o.uy,
        y = o.cy + p * o.uy + q * o.ux;
      if (ringContains(x, y, b.ring) && look.green(x, y, 0.5) < 0.1) seen.push(look.rgb(x, y, 0.5));
    }
  if (seen.length < 5) return [0.075, 0.062, 0.052];
  seen.sort((p, q) => p[0] + p[1] + p[2] - q[0] - q[1] - q[2]);
  const c = seen[Math.floor(seen.length * 0.62)].map(v => Math.min(0.5, Math.max(0.02, lin(v) * 0.62))),
    grey = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  /* the blue in a roof is mostly sky */
  return c.map((v, k) => (v > grey && k === 2 ? grey : v));
}
