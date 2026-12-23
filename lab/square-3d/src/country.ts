/** The country around the square, out to the horizon: three rings, each coarser than the one inside it. */
import { fill, waters } from './features';
import { frame, sample } from './frame';
import type { Frame, Grid } from './frame';
import type { Glb } from './glb';
import { addGround, lift } from './land';
import { crop, surface, tone } from './pictures';
import { farPhoto } from './horizon';
import { ground, photo } from './sources';
import type { Photo } from './sources';
import { errors, fit, normals } from './terrain';

export interface Ring {
  half: number;
  n: number;
  px: number;
  g: Grid<Float32Array>;
  p: Photo;
  /** mapped water, on every ring but the farthest */
  wet: Uint8Array | null;
}
/** the rings, nearest first; one that can't be read is left out, and the next reaches in to cover for it */
export async function country(f: Frame, say: (s: string) => void): Promise<Ring[]> {
  const all = await Promise.all(
    [
      { half: f.size, n: 2049, px: 4096 },
      { half: f.size * 2, n: 1025, px: 3072 },
      { half: f.size * 8, n: 1025, px: 3072 },
    ].map(async (r): Promise<Ring | null> => {
      const wide = () => farPhoto(f, r.half, r.px),
        km = `${((r.half * 2) / 1000).toFixed(0)} km`;
      try {
        const [g, p, wet] = await Promise.all([
          ground(f, r.half, r.n),
          /* near country from the same choice of flights as the square; the far country from USGS's tiles */
          r.half <= 6000
            ? photo(
                frame(f.lat, f.lon, r.half * 2),
                r.px,
                s => say(s.replace('photo:', `out to ${km}:`)),
                1.35,
              ).catch(e => (say(`out to ${km}: ${(e as Error).message}, using USGS's own imagery`), wide()))
            : wide(),
          r.half <= f.size * 2
            ? waters(frame(f.lat, f.lon, r.half * 2))
                .then(w => fill(w, 2048, r.half * 2))
                .catch(e => (say(`water out to ${km} missing: ${(e as Error).message}`), null))
            : null,
        ]);
        say(`country out to ${km} read`);
        return { ...r, g, p, wet } as Ring;
      } catch (e) {
        /* the next ring out reaches in to cover for it */
        say(`country out to ${km} missing: ${(e as Error).message}`);
        return null;
      }
    }),
  );
  return all.filter(r => r !== null);
}

/** into the scene, each with a hole where the last one goes; returns how many triangles */
export async function addCountry(
  glb: Glb,
  rings: Ring[],
  mid: { G: Grid<Float32Array>; rgb: Uint8Array; n: number; half: number; base: number },
  jpeg: (rgb: Uint8Array, w: number, h: number, quality: number) => Promise<Uint8Array>,
): Promise<number> {
  let inner = mid.half,
    from = mid.G,
    last = { rgb: mid.rgb, n: mid.n, half: mid.half },
    triangles = 0;
  for (const r of rings) {
    tone(r.p, r.half, inner, last);
    const hole = inner,
      T = (r.n - 1) / 2,
      e = errors(r.g);
    /* triangles must end on the hole's edge, so the edge is kept at full detail */
    const c0 = T - hole / r.g.d,
      c1 = T + hole / r.g.d;
    for (let y = 0; y < r.n; y++)
      for (let x = 0; x < r.n; x++) {
        const dx = Math.min(Math.abs(x - c0), Math.abs(x - c1)),
          dy = Math.min(Math.abs(y - c0), Math.abs(y - c1));
        if ((dx < 1.5 && y > c0 - 2 && y < c1 + 2) || (dy < 1.5 && x > c0 - 2 && x < c1 + 2))
          e[y * r.n + x] = 1e9;
      }
    lift(e, r.n);
    /* its inner edge takes the heights of the finer ground it meets */
    for (let y = 0; y < r.n; y++)
      for (let x = 0; x < r.n; x++)
        if (((x === c0 || x === c1) && y >= c0 && y <= c1) || ((y === c0 || y === c1) && x >= c0 && x <= c1))
          r.g.v[y * r.n + x] = sample(from, -r.half + x * r.g.d, r.half - y * r.g.d);
    const m = fit(r.n, e, 220_000, 2, (x, y) => x > c0 && x < c1 && y > c0 && y < c1);
    const id = rings.indexOf(r) + 1;
    addGround(
      glb,
      `far${id}`,
      r.g,
      m,
      mid.base,
      r.half,
      glb.material({
        name: `far${id}`,
        pbrMetallicRoughness: {
          baseColorTexture: {
            index: glb.texture(await jpeg(r.p.rgb, r.p.n, r.p.n, 82), `far photo ${id}`),
          },
          ...(r.wet
            ? {
                metallicRoughnessTexture: {
                  index: glb.texture(await jpeg(surface(r.wet), 2048, 2048, 85), `far surface ${id}`),
                },
              }
            : {}),
          metallicFactor: 0,
          roughnessFactor: 1,
        },
        normalTexture: {
          index: glb.texture(
            await jpeg(crop(normals(r.g), r.n, r.n - 1), r.n - 1, r.n - 1, 90),
            `far relief ${id}`,
          ),
        },
      }),
      0,
      rings[id] ? Math.round(rings[id].g.d / r.g.d) : 0,
    );
    triangles += m.tri.length / 3;
    inner = r.half;
    from = r.g;
    last = { rgb: r.p.rgb, n: r.p.n, half: r.half };
  }
  return triangles;
}
