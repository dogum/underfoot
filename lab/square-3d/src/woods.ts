/** Every tree into the scene: one shape per kind, and a place, size, turn and colour for each. */
import type { Glb } from './glb';
import { treeShape } from './shapes';
import type { Kind } from './shapes';
import { leafColour } from './species';
import type { Crown } from './trees';

/** returns how many triangles it added */
export function addWoods(
  glb: Glb,
  kept: Crown[],
  kind: Kind[],
  /** the photo's colour there */
  rgb: (x: number, y: number, r: number) => number[],
  up: (x: number, y: number) => number,
): number {
  let triangles = 0;
  glb.extension('EXT_mesh_gpu_instancing');
  const leaf = glb.material({
    name: 'tree',
    pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.95 },
    doubleSided: true,
  });
  for (const k of ['conifer', 'broadleaf'] as Kind[]) {
    const s = treeShape(k, 1),
      which = kept.map((_, i) => i).filter(i => kind[i] === k),
      n = which.length;
    if (!n) continue;
    const at = new Float32Array(n * 3),
      turn = new Float32Array(n * 4),
      size = new Float32Array(n * 3),
      tint = new Float32Array(n * 3);
    which.forEach((i, j) => {
      const t = kept[i],
        q = ((i * 2654435761) >>> 0) / 4294967296;
      at.set([t.x, up(t.x, t.y) - 0.15, -t.y], j * 3);
      turn.set([0, Math.sin(q * Math.PI), 0, Math.cos(q * Math.PI)], j * 4);
      /* a leafy crown is never a needle, a conifer never a ball */
      const wide =
        k === 'broadleaf' ? Math.max(t.r, t.h * 0.3) : Math.min(Math.max(t.r, t.h * 0.1), t.h * 0.3);
      size.set([wide, t.h, wide], j * 3);
      tint.set(leafColour(rgb(t.x, t.y, Math.min(2.4, t.r * 0.7)), k, q), j * 3);
    });
    const c = new Uint8Array(s.col.length * 4).fill(255);
    s.col.forEach((v, i) => c.set(v > 1.5 ? [90, 70, 52] : [v * 255, v * 255, v * 255], i * 4));
    glb.node({
      name: k,
      mesh: glb.mesh(
        k,
        {
          POSITION: glb.data(Float32Array.from(s.pos), 3, { range: true }),
          NORMAL: glb.data(Float32Array.from(s.nor), 3),
          COLOR_0: glb.data(c, 4, { norm: true }),
        },
        glb.data(Uint32Array.from(s.idx), 1, { index: true }),
        leaf,
      ),
      extensions: {
        EXT_mesh_gpu_instancing: {
          attributes: {
            TRANSLATION: glb.data(at, 3, { loose: true }),
            ROTATION: glb.data(turn, 4, { loose: true }),
            SCALE: glb.data(size, 3, { loose: true }),
            _COLOR_0: glb.data(tint, 3, { loose: true }),
          },
        },
      },
    });
    triangles += (s.idx.length / 3) * n;
  }
  return triangles;
}
