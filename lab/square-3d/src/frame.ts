/**
 * The square's own frame: metres east (x) and north (y) of its centre. It's
 * web mercator scaled by cos(lat), which over a few kilometres differs from a
 * true tangent plane by centimetres, and it lines up with every raster asked
 * for in EPSG:3857.
 */
import { D2R, R2D, R_E } from '../../../src/core/geo';

export interface Frame {
  lat: number;
  lon: number;
  /** side, metres */
  size: number;
  /** centre in EPSG:3857 */
  mx: number;
  my: number;
  /** ground metres per mercator metre */
  k: number;
  toLocal(lat: number, lon: number): [number, number];
  toLatLon(x: number, y: number): [number, number];
}
export const mercX = (lon: number) => R_E * lon * D2R;
export const mercY = (lat: number) => R_E * Math.asinh(Math.tan(lat * D2R));

export function frame(lat: number, lon: number, size: number): Frame {
  const mx = mercX(lon),
    my = mercY(lat),
    k = Math.cos(lat * D2R);
  return {
    lat,
    lon,
    size,
    mx,
    my,
    k,
    toLocal: (la, lo) => [(mercX(lo) - mx) * k, (mercY(la) - my) * k],
    toLatLon: (x, y) => [Math.atan(Math.sinh((my + y / k) / R_E)) * R2D, ((mx + x / k) / R_E) * R2D],
  };
}
/** west, south, east, north in degrees, `pad` metres out from the square */
export function bounds(f: Frame, pad = 0): [number, number, number, number] {
  const h = f.size / 2 + pad,
    [s, w] = f.toLatLon(-h, -h),
    [n, e] = f.toLatLon(h, h);
  return [w, s, e, n];
}

/** a raster in the frame: sample (c, r) sits at x0 + c·d east, y0 − r·d north; rows run north to south */
export interface Grid<T extends ArrayLike<number> = Float32Array> {
  w: number;
  h: number;
  d: number;
  x0: number;
  y0: number;
  v: T;
}
/** bilinear, held at the edges */
export function sample(g: Grid<ArrayLike<number>>, x: number, y: number): number {
  const c = Math.min(Math.max((x - g.x0) / g.d, 0), g.w - 1.0001),
    r = Math.min(Math.max((g.y0 - y) / g.d, 0), g.h - 1.0001),
    c0 = c | 0,
    r0 = r | 0,
    fx = c - c0,
    fy = r - r0,
    i = r0 * g.w + c0,
    v = g.v;
  return (v[i] * (1 - fx) + v[i + 1] * fx) * (1 - fy) + (v[i + g.w] * (1 - fx) + v[i + g.w + 1] * fx) * fy;
}
