/** The ground's height anywhere, from its own triangles, so the eye never goes through it. */
import type { BufferGeometry } from 'three';

/** every triangle's height on an n × n grid; cells no triangle covers stay NaN */
export function raster(g: BufferGeometry, size: number, n: number) {
  const p = g.attributes.position,
    ix = g.index!,
    h = new Float32Array(n * n).fill(NaN),
    s = (n - 1) / size,
    X = (i: number) => (p.getX(i) + size / 2) * s,
    Z = (i: number) => (p.getZ(i) + size / 2) * s;
  for (let t = 0; t < ix.count; t += 3) {
    const a = ix.getX(t),
      b = ix.getX(t + 1),
      c = ix.getX(t + 2),
      ax = X(a),
      az = Z(a),
      bx = X(b),
      bz = Z(b),
      cx = X(c),
      cz = Z(c),
      D = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(D) < 1e-9) continue;
    const ya = p.getY(a),
      yb = p.getY(b),
      yc = p.getY(c);
    for (
      let z = Math.max(0, Math.ceil(Math.min(az, bz, cz)));
      z <= Math.min(n - 1, Math.max(az, bz, cz));
      z++
    )
      for (
        let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx)));
        x <= Math.min(n - 1, Math.max(ax, bx, cx));
        x++
      ) {
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / D,
          v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / D;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001) h[z * n + x] = u * ya + v * yb + (1 - u - v) * yc;
      }
  }
  return h;
}
export function heights(g: BufferGeometry, size: number, n = 1024) {
  const h = raster(g, size, n),
    s = (n - 1) / size;
  for (let i = 1; i < h.length; i++) if (h[i] !== h[i]) h[i] = h[i - 1];
  return (x: number, z: number) => {
    const c = Math.min(n - 1.001, Math.max(0, (x + size / 2) * s)),
      r = Math.min(n - 1.001, Math.max(0, (z + size / 2) * s)),
      i = (r | 0) * n + (c | 0),
      u = c % 1,
      v = r % 1;
    return (h[i] * (1 - u) + h[i + 1] * u) * (1 - v) + (h[i + n] * (1 - u) + h[i + n + 1] * u) * v;
  };
}
