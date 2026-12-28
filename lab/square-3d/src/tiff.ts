/**
 * TIFFs read by range request or from memory: classic and BigTIFF, tiled or in
 * strips, any number of interleaved bands, 8-bit or 32-bit float, raw or
 * DEFLATE, with or without the horizontal predictor, overviews included.
 */
import { inflate } from 'node:zlib';
import { promisify } from 'node:util';
import { each } from './net';

const unzip = promisify(inflate) as (b: Uint8Array) => Promise<Buffer>;
export type Read = (from: number, to: number) => Promise<Uint8Array>;
export const inMemory =
  (b: Uint8Array): Read =>
  async (a, z) =>
    b.subarray(a, z + 1);

export interface Level {
  w: number;
  h: number;
  tw: number;
  th: number;
  bands: number;
  float: boolean;
  comp: number;
  pred: number;
  off: number[];
  cnt: number[];
}
export interface Tiff {
  read: Read;
  levels: Level[];
  /** x0, y0 of the first pixel's corner, and the pixel's size */
  geo: { x0: number; y0: number; d: number } | null;
}
const SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 12: 8, 13: 4, 16: 8, 18: 8 };

export async function openTiff(read: Read, maxLevels = 8): Promise<Tiff> {
  let head = await read(0, 65535);
  const at = async (a: number, n: number) => {
    const b = a + n <= head.length ? head.subarray(a, a + n) : await read(a, a + n - 1);
    return new DataView(b.buffer, b.byteOffset, b.byteLength);
  };
  const h = await at(0, 16),
    le = h.getUint8(0) === 0x49,
    magic = h.getUint16(2, le),
    big = magic === 43;
  if (magic !== 42 && !big) throw new Error('not a TIFF');
  let ifd = big ? Number(h.getBigUint64(8, le)) : h.getUint32(4, le);
  const levels: Level[] = [];
  let geo: Tiff['geo'] = null;
  while (ifd && levels.length < maxLevels) {
    const c = await at(ifd, 8),
      n = big ? Number(c.getBigUint64(0, le)) : c.getUint16(0, le),
      es = big ? 20 : 12,
      hs = big ? 8 : 2,
      d = await at(ifd + hs, n * es + 8),
      tags = new Map<number, { t: number; n: number; at: number }>();
    for (let i = 0; i < n; i++) {
      const e = i * es,
        t = d.getUint16(e + 2, le),
        k = big ? Number(d.getBigUint64(e + 4, le)) : d.getUint32(e + 4, le),
        inline = k * (SIZE[t] ?? 1) <= (big ? 8 : 4),
        vp = e + (big ? 12 : 8);
      tags.set(d.getUint16(e, le), {
        t,
        n: k,
        at: inline ? ifd + hs + vp : big ? Number(d.getBigUint64(vp, le)) : d.getUint32(vp, le),
      });
    }
    ifd = big ? Number(d.getBigUint64(n * es, le)) : d.getUint32(n * es, le);
    const all = async (tag: number): Promise<number[]> => {
      const g = tags.get(tag);
      if (!g) return [];
      const s = SIZE[g.t] ?? 1,
        v = await at(g.at, g.n * s);
      return Array.from({ length: g.n }, (_, i) =>
        g.t === 12
          ? v.getFloat64(i * 8, le)
          : s === 8
            ? Number(v.getBigUint64(i * 8, le))
            : s === 4
              ? v.getUint32(i * 4, le)
              : s === 2
                ? v.getUint16(i * 2, le)
                : v.getUint8(i),
      );
    };
    const one = async (tag: number, dflt: number) => (await all(tag))[0] ?? dflt;
    /* a mask stored beside the picture isn't an overview of it */
    if ((await one(254, 0)) & 4) continue;
    const w = await one(256, 0),
      tiled = tags.has(322);
    levels.push({
      w,
      h: await one(257, 0),
      tw: tiled ? await one(322, 0) : w,
      th: tiled ? await one(323, 0) : await one(278, await one(257, 0)),
      bands: await one(277, 1),
      float: (await one(339, 1)) === 3,
      comp: await one(259, 1),
      pred: await one(317, 1),
      off: await all(tiled ? 324 : 273),
      cnt: await all(tiled ? 325 : 279),
    });
    if (!geo) {
      const s = await all(33550),
        t = await all(33922);
      if (s.length && t.length) geo = { x0: t[3] - t[0] * s[0], y0: t[4] + t[1] * s[1], d: s[0] };
    }
  }
  head = new Uint8Array(0);
  return { read, levels, geo };
}

async function block(t: Tiff, l: Level, i: number): Promise<Uint8Array | null> {
  if (!l.cnt[i]) return null;
  let b = await t.read(l.off[i], l.off[i] + l.cnt[i] - 1);
  if (l.comp === 8 || l.comp === 32946) b = await unzip(b);
  else if (l.comp !== 1) throw new Error(`TIFF compression ${l.comp} isn't read`);
  if (l.pred === 2 && !l.float) {
    const row = l.tw * l.bands;
    for (let r = 0; r + row <= b.length; r += row)
      for (let c = l.bands; c < row; c++) b[r + c] = (b[r + c] + b[r + c - l.bands]) & 255;
  } else if (l.pred !== 1) throw new Error(`TIFF predictor ${l.pred} isn't read`);
  return b;
}

/** pixels [c0, c0+w) × [r0, r0+h) of a level, bands interleaved, zero outside the picture */
export async function readWindow(t: Tiff, l: Level, c0: number, r0: number, w: number, h: number, n = 12) {
  const out = l.float ? new Float32Array(w * h * l.bands) : new Uint8Array(w * h * l.bands),
    across = Math.ceil(l.w / l.tw),
    down = Math.ceil(l.h / l.th),
    want: [number, number][] = [];
  for (
    let r = Math.max(0, Math.floor(r0 / l.th));
    r <= Math.min(down - 1, Math.floor((r0 + h - 1) / l.th));
    r++
  )
    for (
      let c = Math.max(0, Math.floor(c0 / l.tw));
      c <= Math.min(across - 1, Math.floor((c0 + w - 1) / l.tw));
      c++
    )
      want.push([r, c]);
  await each(want, n, async ([br, bc]) => {
    const raw = await block(t, l, br * across + bc);
    if (!raw) return;
    const px = l.float ? new Float32Array(raw.slice().buffer) : raw,
      y0 = br * l.th,
      x0 = bc * l.tw,
      a = Math.max(c0, x0),
      z = Math.min(c0 + w, x0 + l.tw, l.w);
    for (let y = Math.max(r0, y0); y < Math.min(r0 + h, y0 + l.th, l.h); y++) {
      const s = ((y - y0) * l.tw + (a - x0)) * l.bands;
      if (z > a) out.set(px.subarray(s, s + (z - a) * l.bands), ((y - r0) * w + (a - c0)) * l.bands);
    }
  });
  return out;
}
