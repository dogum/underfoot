/** One kind of thing in the scene, as one mesh with its own material. */
import type { Glb } from './glb';
import type { Soup } from './solids';

export const matte = (roughnessFactor: number) => ({
  pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor },
  doubleSided: true,
});
/** returns how many triangles it added */
export function addSoup(glb: Glb, name: string, s: Soup, m: Record<string, unknown>, tint = true): number {
  if (!s.idx.length) return 0;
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
  return s.idx.length / 3;
}
