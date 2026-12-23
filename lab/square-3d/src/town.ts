/** Buildings, roads, trails and bridges into the scene. */
import type { Features } from './features';
import type { Glb } from './glb';
import { lin } from './pictures';
import type { reader } from './pictures';
import { building, road, soup } from './solids';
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
): number {
  let triangles = 0;
  const walls = soup(),
    roofs = soup(),
    plain = soup(),
    lanes = soup(),
    trails = soup(),
    deck = soup(),
    uv = (x: number, y: number): [number, number] => [(x + size / 2) / size, (size / 2 - y) / size];
  for (const b of map.buildings) {
    const [c, g] = look.over(b.ring),
      tint = c.map(v => lin(v)),
      m = (tint[0] + tint[1] + tint[2]) / 3 || 0.1,
      q = Math.abs(Math.sin(b.ring[0] * 12.9898 + b.ring[1] * 78.233) * 43758.5453) % 1,
      tall = b.height ?? 0,
      /* nobody records what a wall looks like, so this is a guess: glass gets likelier with height, houses are painted or brick */
      glass = tall > 45 && q < Math.min(0.75, (tall - 30) / 160 + 0.2),
      from = glass ? GLASS : tall > 18 ? STONE : HOUSE,
      wall = from[Math.floor(((q * 97) % 1) * from.length)].map(
        (v, i) => v * 0.8 + 0.2 * v * Math.min(2, tint[i] / m),
      );
    building(
      b,
      {
        wall,
        face: glass ? 'glass' : tall > 18 ? 'stone' : 'siding',
        roof: [0.075, 0.062, 0.052],
        seen: g < 0.12,
      },
      up,
      uv,
      walls,
      roofs,
      plain,
    );
  }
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
  for (const r of map.roads) {
    if (r.cls === 'rail') continue;
    const cols: number[][] = [];
    for (let i = 0; i < r.line.length; i += 2)
      if (look.green(r.line[i], r.line[i + 1], 0.5) < 0.06)
        cols.push(look.rgb(r.line[i], r.line[i + 1], 0.5));
    const mid = cols.sort((p, q) => p[0] + p[1] + p[2] - q[0] - q[1] - q[2])[cols.length >> 1],
      dflt = r.paved ? [0.13, 0.13, 0.135] : [0.27, 0.21, 0.145],
      col = mid ? dflt.map((v, i) => v * 0.5 + 0.5 * Math.min(0.4, Math.max(0.05, lin(mid[i])))) : dflt;
    road(r, col, up, 0.07 + 0.015 * Math.max(0, order.indexOf(r.cls)), r.paved ? lanes : trails, deck);
  }
  const add = (name: string, s: Soup, m: Record<string, unknown>, tint = true) => {
    if (!s.idx.length) return;
    triangles += s.idx.length / 3;
    const c = new Uint8Array((s.col.length / 3) * 4).fill(255);
    for (let i = 0; i < s.col.length / 3; i++)
      for (let k = 0; k < 3; k++) c[i * 4 + k] = Math.min(255, s.col[i * 3 + k] * 255);
    glb.node({
      name,
      mesh: glb.mesh(
        name,
        {
          POSITION: glb.data(Float32Array.from(s.pos), 3, { range: true }),
          NORMAL: glb.data(Float32Array.from(s.nor), 3),
          TEXCOORD_0: glb.data(Float32Array.from(s.uv), 2),
          ...(tint ? { COLOR_0: glb.data(c, 4, { norm: true }) } : {}),
        },
        glb.data(Uint32Array.from(s.idx), 1, { index: true }),
        glb.material({ name, ...m }),
      ),
    });
  };
  const matte = (roughnessFactor: number) => ({
    pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor },
    doubleSided: true,
  });
  add('walls', walls, matte(0.85));
  add(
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
  add('roofs-plain', plain, matte(0.9));
  add('roads', lanes, matte(0.92));
  add('trails', trails, matte(1));
  add('bridges', deck, matte(0.9));
  return triangles;
}
