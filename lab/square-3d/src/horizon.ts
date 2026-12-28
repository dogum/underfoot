/** The photo of the far country, out to the horizon: coarse, already mosaicked, from USGS. */
import { PLATFORM } from '../../../src/data/platform';
import type { Frame } from './frame';
import { bytes, each } from './net';
import { blocks } from './sources';
import type { Photo } from './sources';

const NAIP_WEB =
  'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage';
const TILES = 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/',
  WORLD = 2 * Math.PI * 6378137;

/** the photo out to the horizon: USGS's ready-made map tiles, or its mosaic server when they don't answer */
export async function farPhoto(f: Frame, half: number, n: number): Promise<Photo> {
  try {
    return await tiled(f, half, n);
  } catch {
    return mosaic(f, half, n);
  }
}
/** the zoom whose pixels are no coarser than `d` metres on the ground, as far in as the tiles go */
export const zoomFor = (d: number, k: number) =>
  Math.min(16, Math.max(5, Math.ceil(Math.log2((WORLD * k) / (256 * d)) - 0.35)));
const SEA = [38, 58, 74];
async function tiled(f: Frame, half: number, n: number): Promise<Photo> {
  const d = (2 * half) / n,
    z = zoomFor(d, f.k),
    px = WORLD / 2 ** z / 256,
    /* the picture's corner and step, in the zoom's own pixels */
    x0 = (f.mx - half / f.k + WORLD / 2) / px,
    y0 = (WORLD / 2 - f.my - half / f.k) / px,
    s = d / f.k / px,
    from = [Math.floor(x0 / 256), Math.floor(y0 / 256)],
    to = [Math.floor((x0 + n * s) / 256), Math.floor((y0 + n * s) / 256)],
    w = (to[0] - from[0] + 1) * 256,
    h = (to[1] - from[1] + 1) * 256,
    all = new Uint8Array(w * h * 3),
    list: [number, number][] = [];
  for (let y = from[1]; y <= to[1]; y++) for (let x = from[0]; x <= to[0]; x++) list.push([x, y]);
  let gone = 0;
  await each(list, 6, async ([x, y]) => {
    const put = (at: (i: number, k: number) => number) => {
      for (let r = 0; r < 256; r++)
        for (let c = 0; c < 256; c++) {
          const o = (((y - from[1]) * 256 + r) * w + (x - from[0]) * 256 + c) * 3;
          for (let k = 0; k < 3; k++) all[o + k] = at(r * 256 + c, k);
        }
    };
    try {
      const b = await bytes(`${TILES}${z}/${y}/${x}`, { timeout: 20000, tries: 3 }),
        p = await picture(b);
      put((i, k) => p.data[i * 4 + k]);
    } catch (e) {
      /* there are no tiles of open sea */
      if (!/\b404\b/.test((e as Error).message) || ++gone > list.length * 0.7) throw e;
      put((_, k) => SEA[k]);
    }
  });
  const rgb = new Uint8Array(n * n * 3);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const x = Math.min(w - 1.001, Math.max(0, x0 + (c + 0.5) * s - from[0] * 256 - 0.5)),
        y = Math.min(h - 1.001, Math.max(0, y0 + (r + 0.5) * s - from[1] * 256 - 0.5)),
        i = ((y | 0) * w + (x | 0)) * 3,
        a = x - (x | 0),
        b = y - (y | 0);
      for (let k = 0; k < 3; k++)
        rgb[(r * n + c) * 3 + k] =
          (all[i + k] * (1 - a) + all[i + 3 + k] * a) * (1 - b) +
          (all[i + w * 3 + k] * (1 - a) + all[i + w * 3 + 3 + k] * a) * b;
    }
  return { n, rgb, nir: null, date: '', from: 'USGS imagery tiles' };
}
/** blank ones come as PNG whatever was asked for */
const picture = (b: Uint8Array) =>
  PLATFORM.decode!(
    b.slice().buffer as ArrayBuffer,
    b[0] === 0x89 && b[1] === 0x50 ? 'image/png' : 'image/jpeg',
  );
async function mosaic(f: Frame, half: number, n: number): Promise<Photo> {
  const rgb = new Uint8Array(n * n * 3),
    d = (2 * half) / n;
  /* pixel centres sit half a pixel in, so the block grid is shifted by d/2 */
  const g = { ...f, mx: f.mx + d / 2 / f.k, my: f.my - d / 2 / f.k };
  await blocks(
    g,
    half,
    n,
    d,
    1024,
    async (b, c, r, w, h) => {
      const p = await picture(b);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          for (let k = 0; k < 3; k++) rgb[((r + y) * n + c + x) * 3 + k] = p.data[(y * w + x) * 4 + k];
    },
    NAIP_WEB,
    'format=jpg&compressionQuality=88&bandIds=0,1,2',
  );
  return { n, rgb, nir: null, date: '', from: 'USGS NAIP mosaic' };
}
