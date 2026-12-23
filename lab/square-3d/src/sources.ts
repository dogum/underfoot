/**
 * Where the square's data comes from. Every source is free and keyless:
 *   ground    USGS 3DEP, 1 m lidar where it's been flown
 *   photo     USDA NAIP at 0.6 m with near-infrared, public domain, from Microsoft's Planetary Computer
 *   canopy    Meta and WRI's canopy height map v2, 1.2 m
 *   far view  3DEP and USGS's NAIP mosaic, coarser
 */
import { toUTM } from '../../../src/core/utm';
import { PLATFORM } from '../../../src/data/platform';
import { ringContains } from '../../../src/core/geo';
import { bounds } from './frame';
import type { Frame, Grid } from './frame';
import { bytes, each, json } from './net';
import { inMemory, openTiff, readWindow } from './tiff';

const DEP = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';
const NAIP_WEB =
  'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage';
const PC = 'https://planetarycomputer.microsoft.com/api';
const CHM = 'https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/';

/** an ImageServer picture of n×n samples d metres apart, asked for in blocks */
async function blocks(
  f: Frame,
  half: number,
  n: number,
  d: number,
  step: number,
  put: (b: Uint8Array, c: number, r: number, w: number, h: number) => Promise<void>,
  url: string,
  extra: string,
) {
  const parts: [number, number][] = [];
  for (let r = 0; r < n; r += step) for (let c = 0; c < n; c += step) parts.push([c, r]);
  await each(parts, 6, async ([c, r]) => {
    const w = Math.min(step, n - c),
      h = Math.min(step, n - r),
      x = (i: number) => f.mx + (-half + i * d) / f.k,
      y = (i: number) => f.my + (half - i * d) / f.k,
      box = [x(c - 0.5), y(r + h - 0.5), x(c + w - 0.5), y(r - 0.5)].map(v => v.toFixed(4)).join(',');
    const b = await bytes(`${url}?bbox=${box}&bboxSR=3857&imageSR=3857&size=${w},${h}&${extra}&f=image`, {
      timeout: 60000,
    });
    await put(b, c, r, w, h);
  });
}

/** ground elevation, metres, n×n samples from edge to edge of a square `half` metres each way */
export async function ground(f: Frame, half: number, n: number): Promise<Grid> {
  const d = (2 * half) / (n - 1),
    v = new Float32Array(n * n);
  await blocks(
    f,
    half,
    n,
    d,
    Math.ceil(n / 3),
    async (b, c, r, w, h) => {
      const t = await openTiff(inMemory(b), 1),
        a = await readWindow(t, t.levels[0], 0, 0, w, h);
      for (let i = 0; i < h; i++) v.set(a.subarray(i * w, (i + 1) * w) as Float32Array, (r + i) * n + c);
    },
    DEP,
    'format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation',
  );
  /* no-data (sea, or outside the survey) takes the nearest value along the row, else sea level */
  let last = 0;
  for (let i = 0; i < v.length; i++) {
    if (!(v[i] > -500 && v[i] < 9000)) v[i] = last;
    else last = v[i];
  }
  return { w: n, h: n, d, x0: -half, y0: half, v };
}

/** RGBA pixels, n×n, pixel centres half a pixel in from the edges */
export interface Photo {
  n: number;
  rgb: Uint8Array;
  /** near-infrared, or null when the source has none */
  nir: Uint8Array | null;
  date: string;
  from: string;
}
interface Item {
  id: string;
  geometry: { coordinates: [number, number][][] };
  properties: Record<string, unknown>;
  assets: { image: { href: string } };
}

/** leaves are on from mid-May to late September nearly everywhere in the lower 48 */
export const inLeaf = (date: string) => {
  const d = date.slice(5, 10);
  return d >= '05-10' && d <= '09-28';
};
/**
 * Which sheets to use: one state's flight for the whole square when a leafy one
 * covers it, otherwise the newest leafy sheet for each spot, then any sheet.
 * Null when a corner has no photo at all.
 */
export function flights(all: Item[], f: Frame): Item[] | null {
  const spots: [number, number][] = [],
    h = f.size / 2 - 1;
  for (let a = -1; a <= 1; a += 0.125)
    for (let b = -1; b <= 1; b += 0.125) spots.push(f.toLatLon(a * h, b * h));
  const groups = new Map<string, Item[]>();
  for (const i of all) {
    const d = String(i.properties.datetime),
      k = (inLeaf(d) ? '1' : '0') + d.slice(0, 4) + String(i.properties['naip:state'] ?? '');
    groups.set(k, [...(groups.get(k) ?? []), i]);
  }
  const under = new Map(
      all.map(i => [i, spots.map(([la, lo]) => ringContains(lo, la, i.geometry.coordinates[0].flat()))]),
    ),
    order = [...groups.keys()].sort().reverse(),
    use = (keys: string[]) => {
      const left = new Set(spots.keys()),
        got: Item[] = [];
      for (const k of keys)
        for (const i of groups.get(k)!) {
          const adds = [...left].filter(q => under.get(i)![q]);
          if (!adds.length) continue;
          got.push(i);
          adds.forEach(q => left.delete(q));
        }
      return left.size ? null : got;
    };
  for (const k of order)
    if (k[0] === '1') {
      const one = use([k]);
      if (one) return one;
    }
  return use(order);
}
/** the NAIP photo of a square, its sheets matched in colour where they overlap and feathered together */
export async function photo(f: Frame, n: number, log: (s: string) => void, loose = 1.05): Promise<Photo> {
  const found = (await json(`${PC}/stac/v1/search`, {
    body: JSON.stringify({ collections: ['naip'], bbox: bounds(f), limit: 500 }),
  })) as { features: Item[] };
  const items = flights(found.features, f);
  if (!items) throw new Error('no NAIP photo covers the whole square (NAIP is US only)');
  const { token } = await json(`${PC}/sas/v1/token/naip`, { keep: false });
  const days = [...new Set(items.map(i => String(i.properties.datetime).slice(0, 10)))];
  log(`photo: NAIP ${days.join(', ')}, ${items.length} sheet${items.length > 1 ? 's' : ''}`);

  const px = f.size / n,
    layers: { v: Uint8Array; w: Uint8Array }[] = [];
  for (const it of items) {
    const url = it.assets.image.href,
      t = await openTiff((a, b) => bytes(url, { range: [a, b], query: token })),
      code = String(it.properties['proj:epsg'] ?? it.properties['proj:code']).replace('EPSG:', ''),
      zone = +code % 100,
      base = t.levels[0],
      g = t.geo!;
    /* the coarsest level that's still as fine as the picture wanted */
    const lv = t.levels.filter(l => (g.d * base.w) / l.w <= px * loose).pop() ?? base,
      s = (g.d * base.w) / lv.w;
    /* UTM at the corners of 64 px cells, straight lines between: under a centimetre out */
    const C = 64,
      m = Math.ceil(n / C) + 1,
      ux = new Float64Array(m * m),
      uy = new Float64Array(m * m);
    for (let r = 0; r < m; r++)
      for (let c = 0; c < m; c++) {
        const [la, lo] = f.toLatLon(-f.size / 2 + (c * C + 0.5) * px, f.size / 2 - (r * C + 0.5) * px),
          u = toUTM(la, lo, zone, false);
        ux[r * m + c] = (u.x - g.x0) / s - 0.5;
        uy[r * m + c] = (g.y0 - u.y) / s - 0.5;
      }
    const lo = (a: Float64Array) => Math.floor(a.reduce((p, q) => Math.min(p, q), Infinity)) - 1,
      hi = (a: Float64Array) => Math.ceil(a.reduce((p, q) => Math.max(p, q), -Infinity)) + 2,
      c0 = Math.max(0, lo(ux)),
      r0 = Math.max(0, lo(uy)),
      w = Math.min(lv.w, hi(ux)) - c0,
      h = Math.min(lv.h, hi(uy)) - r0;
    if (w < 2 || h < 2) continue;
    const src = await readWindow(t, lv, c0, r0, w, h, 16),
      B = lv.bands,
      out = new Uint8Array(n * n * 4),
      wt = new Uint8Array(n * n),
      feather = 120 / s;
    for (let r = 0; r < n; r++) {
      const gr = Math.floor(r / C),
        fr = (r % C) / C;
      for (let c = 0; c < n; c++) {
        const gc = Math.floor(c / C),
          fc = (c % C) / C,
          i = gr * m + gc,
          mix = (a: Float64Array) =>
            (a[i] * (1 - fc) + a[i + 1] * fc) * (1 - fr) + (a[i + m] * (1 - fc) + a[i + m + 1] * fc) * fr,
          x = mix(ux) - c0,
          y = mix(uy) - r0;
        if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) continue;
        const xi = x | 0,
          yi = y | 0,
          fx = x - xi,
          fy = y - yi,
          p = (yi * w + xi) * B,
          q = p + w * B,
          o = (r * n + c) * 4;
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          const b = Math.min(k, B - 1),
            v =
              (src[p + b] * (1 - fx) + src[p + B + b] * fx) * (1 - fy) +
              (src[q + b] * (1 - fx) + src[q + B + b] * fx) * fy;
          out[o + k] = v + 0.5;
          sum += v;
        }
        if (sum < 1) continue;
        const edge = Math.min(x + c0, y + r0, lv.w - 1 - x - c0, lv.h - 1 - y - r0);
        wt[r * n + c] = Math.max(1, Math.min(255, (edge / feather) * 255));
      }
    }
    layers.push({ v: out, w: wt });
  }
  match(layers, log);
  const rgb = new Uint8Array(n * n * 3),
    nir = new Uint8Array(n * n);
  let bare = 0;
  for (let i = 0; i < n * n; i++) {
    let W = 0,
      a = 0,
      b = 0,
      c = 0,
      e = 0;
    for (const l of layers) {
      const w = l.w[i];
      if (!w) continue;
      W += w;
      a += w * l.v[i * 4];
      b += w * l.v[i * 4 + 1];
      c += w * l.v[i * 4 + 2];
      e += w * l.v[i * 4 + 3];
    }
    if (!W) {
      bare++;
      continue;
    }
    rgb[i * 3] = a / W;
    rgb[i * 3 + 1] = b / W;
    rgb[i * 3 + 2] = c / W;
    nir[i] = e / W;
  }
  if (bare > n * n * 0.0005)
    throw new Error(`the NAIP sheets leave ${((bare / n / n) * 100).toFixed(1)}% of it bare`);
  return { n, rgb, nir, date: String(items[0].properties.datetime).slice(0, 10), from: 'USDA NAIP' };
}

/** bring flights to a common colour: each moves halfway to the other's mean and spread where they overlap */
function match(L: { v: Uint8Array; w: Uint8Array }[], log: (s: string) => void) {
  for (let j = 1; j < L.length; j++) {
    const B = L[j],
      S = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
    let n = 0;
    for (let i = 0; i < B.w.length; i += 37) {
      const A = B.w[i] ? L.slice(0, j).find(l => l.w[i]) : undefined;
      if (A) {
        n++;
        for (let k = 0; k < 4; k++) {
          const a = A.v[i * 4 + k],
            b = B.v[i * 4 + k];
          S[k][0] += a;
          S[k][1] += b;
          S[k][2] += a * a;
          S[k][3] += b * b;
        }
      }
    }
    if (n < 2000) continue;
    const lut = (m0: number, s0: number, m1: number, s1: number) =>
      Uint8Array.from({ length: 256 }, (_, v) => Math.max(0, Math.min(255, ((v - m0) * s1) / s0 + m1)));
    const said: string[] = [];
    for (let k = 0; k < 4; k++) {
      const ma = S[k][0] / n,
        mb = S[k][1] / n,
        sa = Math.sqrt(S[k][2] / n - ma * ma) || 1,
        sb = Math.sqrt(S[k][3] / n - mb * mb) || 1,
        /* a third flight joins the pair already agreed */
        t = j === 1 ? 0.5 : 0,
        m = ma + (mb - ma) * t,
        s = sa + (sb - sa) * t,
        /* two sheets that share only a strip of water say nothing about contrast */
        near = (v: number, to: number) => Math.max(v * 0.7, Math.min(v * 1.4, to)),
        la = lut(ma, sa, m, near(sa, s)),
        lb = lut(mb, sb, m, near(sb, s));
      for (let i = k; i < B.v.length; i += 4) {
        if (t) for (let q = 0; q < j; q++) L[q].v[i] = la[L[q].v[i]];
        B.v[i] = lb[B.v[i]];
      }
      said.push((mb - ma).toFixed(0));
    }
    if (said.some(v => Math.abs(+v) > 3))
      log(`photo: sheet ${j + 1} differed by ${said.join('/')} (R/G/B/NIR), matched`);
  }
}

/** height of the vegetation, metres, on its own 1.2 m pixels */
export async function canopy(f: Frame): Promise<Grid<Uint8Array>> {
  const D = 40075016.685578488 / 2 ** 25,
    O = 20037508.342789244,
    T = 32768,
    half = f.size / 2 / f.k,
    c0 = Math.floor((f.mx - half + O) / D),
    c1 = Math.ceil((f.mx + half + O) / D),
    r0 = Math.floor((O - f.my - half) / D),
    r1 = Math.ceil((O - f.my + half) / D),
    w = c1 - c0,
    h = r1 - r0,
    v = new Uint8Array(w * h);
  for (let ty = Math.floor(r0 / T); ty <= Math.floor((r1 - 1) / T); ty++)
    for (let tx = Math.floor(c0 / T); tx <= Math.floor((c1 - 1) / T); tx++) {
      let q = '';
      for (let i = 9; i >= 0; i--) q += ((tx >> i) & 1) | (((ty >> i) & 1) << 1);
      const open = async (set: string) => {
        const url = `${CHM}${set}/dinov3_global_chm_v2_ml3/chm/${q}.tif`;
        return openTiff((a, b) => bytes(url, { range: [a, b] }), 1);
      };
      const t = await open('California').catch(() => open('global')),
        a = Math.max(c0, tx * T),
        z = Math.min(c1, (tx + 1) * T),
        p = Math.max(r0, ty * T),
        y = Math.min(r1, (ty + 1) * T),
        px = await readWindow(t, t.levels[0], a - tx * T, p - ty * T, z - a, y - p, 16);
      for (let r = p; r < y; r++)
        v.set(px.subarray((r - p) * (z - a), (r - p + 1) * (z - a)) as Uint8Array, (r - r0) * w + a - c0);
    }
  for (let i = 0; i < v.length; i++) if (v[i] > 110) v[i] = 0;
  return {
    w,
    h,
    d: D * f.k,
    x0: ((c0 + 0.5) * D - O - f.mx) * f.k,
    y0: (O - (r0 + 0.5) * D - f.my) * f.k,
    v,
  };
}

/** the photo out to the horizon, from USGS's ready-made mosaic */
export async function farPhoto(f: Frame, half: number, n: number): Promise<Photo> {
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
      const p = await PLATFORM.decode!(b.slice().buffer as ArrayBuffer, 'image/jpeg');
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          for (let k = 0; k < 3; k++) rgb[((r + y) * n + c + x) * 3 + k] = p.data[(y * w + x) * 4 + k];
    },
    NAIP_WEB,
    'format=jpg&compressionQuality=88&bandIds=0,1,2',
  );
  return { n, rgb, nir: null, date: '', from: 'USGS NAIP mosaic' };
}
