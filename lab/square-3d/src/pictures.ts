/** The photo as numbers: what colour a spot is, and pictures made to match each other. */
import type { Photo } from './sources';

/** sRGB byte to linear light */
export const lin = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

export function reader(p: Photo, size: number) {
  const n = p.n,
    s = n / size,
    each = (x: number, y: number, r: number, fn: (i: number) => void) => {
      const c = (x + size / 2) * s,
        q = (size / 2 - y) * s,
        k = Math.max(0, r * s);
      for (let a = Math.max(0, Math.floor(q - k)); a <= Math.min(n - 1, Math.floor(q + k)); a++)
        for (let b = Math.max(0, Math.floor(c - k)); b <= Math.min(n - 1, Math.floor(c + k)); b++)
          fn(a * n + b);
    },
    rgb = (x: number, y: number, r: number) => {
      const o = [0, 0, 0];
      let m = 0;
      each(x, y, r, i => {
        for (let k = 0; k < 3; k++) o[k] += p.rgb[i * 3 + k];
        m++;
      });
      return o.map(v => v / (m || 1));
    },
    nir = (x: number, y: number, r: number) => {
      let o = 0,
        m = 0;
      each(x, y, r, i => {
        o += p.nir ? p.nir[i] : 0;
        m++;
      });
      return o / (m || 1);
    },
    /** NDVI: how green, from −1 to 1 */
    green = (x: number, y: number, r: number) => {
      const a = nir(x, y, r),
        b = rgb(x, y, r)[0];
      return p.nir ? (a - b) / (a + b || 1) : 0.2;
    };
  return {
    rgb,
    nir,
    green,
    light: (x: number, y: number) => {
      const c = rgb(x, y, 0.6);
      return c[0] + c[1] + c[2];
    },
    /** mean colour and greenness over a footprint's corners and middle */
    over(ring: number[]): [number[], number] {
      let cx = 0,
        cy = 0;
      for (let i = 0; i < ring.length; i += 2) {
        cx += (ring[i] * 2) / ring.length;
        cy += (ring[i + 1] * 2) / ring.length;
      }
      const pts: [number, number][] = [[cx, cy]];
      for (let i = 0; i < ring.length; i += 2) pts.push([(ring[i] + cx) / 2, (ring[i + 1] + cy) / 2]);
      const c = [0, 0, 0];
      let g = 0;
      for (const [x, y] of pts) {
        rgb(x, y, 1).forEach((v, k) => (c[k] += v / pts.length));
        g += green(x, y, 1) / pts.length;
      }
      return [c, g];
    },
  };
}

/** glTF's roughness picture: water smooth (green), the water mask kept in red, and ground the photo only saw as treetops in blue */
export function surface(wet: Uint8Array, wood?: Uint8Array): Uint8Array {
  const o = new Uint8Array(wet.length * 3);
  for (let i = 0; i < wet.length; i++) {
    o[i * 3] = wet[i] ? 255 : 0;
    o[i * 3 + 1] = wet[i] ? 14 : 245;
    if (wood && !wet[i]) o[i * 3 + 2] = wood[i];
  }
  return o;
}

export function crop(v: Uint8Array, from: number, to: number) {
  const o = new Uint8Array(to * to * 3);
  for (let r = 0; r < to; r++) o.set(v.subarray(r * from * 3, (r * from + to) * 3), r * to * 3);
  return o;
}

/** move a far photo's colours to the square's own, measured where they show the same ground */
export function tone(
  p: Photo,
  half: number,
  hole: number,
  core: { rgb: Uint8Array; n: number; half: number },
) {
  const n = p.n,
    /* sums of value and square, theirs and ours */
    S = [0, 1, 2].map(() => [0, 0, 0, 0]);
  let m = 0;
  for (let r = 0; r < n; r += 3)
    for (let c = 0; c < n; c += 3) {
      const x = -half + ((c + 0.5) * 2 * half) / n,
        y = half - ((r + 0.5) * 2 * half) / n;
      if (Math.abs(x) > hole * 0.98 || Math.abs(y) > hole * 0.98) continue;
      const i =
        (Math.floor(((core.half - y) / (2 * core.half)) * core.n) * core.n +
          Math.floor(((x + core.half) / (2 * core.half)) * core.n)) *
        3;
      for (let k = 0; k < 3; k++) {
        const a = p.rgb[(r * n + c) * 3 + k],
          b = core.rgb[i + k];
        S[k][0] += a;
        S[k][1] += b;
        S[k][2] += a * a;
        S[k][3] += b * b;
      }
      m++;
    }
  if (m < 100) return;
  const lut = S.map(([a, b, aa, bb]) => {
    const ma = a / m,
      mb = b / m,
      gain = Math.min(1.5, Math.max(0.6, Math.sqrt((bb / m - mb * mb) / Math.max(1, aa / m - ma * ma))));
    return Uint8Array.from({ length: 256 }, (_, v) => Math.max(0, Math.min(255, (v - ma) * gain + mb)));
  });
  for (let i = 0; i < p.rgb.length; i++) p.rgb[i] = lut[i % 3][p.rgb[i]];
}
