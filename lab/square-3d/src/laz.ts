/** Laser points out of LAZ files, one at a time, by way of laz-perf (the LASzip decoder built for WebAssembly). */
import { createLazPerf } from 'laz-perf';
import type { LazPerf } from 'laz-perf';

/** x, y and z as the file has them; the kind of surface; which echo of its pulse this is, and of how many */
export type Take = (x: number, y: number, z: number, kind: number, echo: number, echoes: number) => void;
export interface Head {
  count: number;
  min: [number, number, number];
  max: [number, number, number];
  /** the file's own words on its map projection */
  crs: string;
}

let lib: Promise<LazPerf> | null = null;

export function head(b: Uint8Array): Head {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength),
    f = (o: number) => v.getFloat64(o, true),
    text = new TextDecoder('latin1');
  if (text.decode(b.subarray(0, 4)) !== 'LASF') throw new Error('not a LAS or LAZ file');
  let at = v.getUint16(94, true),
    crs = '';
  for (let i = v.getUint32(100, true); i--;) {
    const id = v.getUint16(at + 18, true),
      n = v.getUint16(at + 20, true);
    if (id === 2112 || id === 34737) crs += text.decode(b.subarray(at + 54, at + 54 + n));
    at += 54 + n;
  }
  return {
    count: v.getUint8(25) >= 4 ? Number(v.getBigUint64(247, true)) : v.getUint32(107, true),
    min: [f(187), f(203), f(219)],
    max: [f(179), f(195), f(211)],
    crs,
  };
}

export async function points(b: Uint8Array, take: Take) {
  const L = await (lib ??= createLazPerf()),
    file = L._malloc(b.length);
  L.HEAPU8.set(b, file);
  const z = new L.LASZip();
  let p = 0;
  try {
    z.open(file, b.length);
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength),
      [sx, sy, sz, ox, oy, oz] = [131, 139, 147, 155, 163, 171].map(o => v.getFloat64(o, true)),
      size = z.getPointLength(),
      long = z.getPointFormat() >= 6;
    p = L._malloc(size);
    let mem = new DataView(L.HEAPU8.buffer, p, size);
    for (let i = z.getCount(); i--;) {
      z.getPoint(p);
      /* the decoder's memory may have grown, and moved */
      if (mem.buffer !== L.HEAPU8.buffer) mem = new DataView(L.HEAPU8.buffer, p, size);
      const e = mem.getUint8(14);
      take(
        mem.getInt32(0, true) * sx + ox,
        mem.getInt32(4, true) * sy + oy,
        mem.getInt32(8, true) * sz + oz,
        long ? mem.getUint8(16) : mem.getUint8(15) & 31,
        long ? e & 15 : e & 7,
        long ? e >> 4 : (e >> 3) & 7,
      );
    }
  } finally {
    z.delete();
    L._free(file);
    if (p) L._free(p);
  }
}
