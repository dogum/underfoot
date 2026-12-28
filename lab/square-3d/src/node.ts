/** Node's side: pictures in and out, the cache, and the build. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { useNode } from '../../../src/headless/node';
import { build } from './build';
import type { Ask } from './build';
import { trim, useCache } from './net';
export { keepTile } from './cloud';
export { slug } from './meta';

let enc:
  | ((d: { data: Uint8ClampedArray; width: number; height: number }, o: object) => Promise<ArrayBuffer>)
  | null = null;
export async function makeScene(a: Omit<Ask, 'jpeg'> & { cacheDir?: string | null; cacheMB?: number }) {
  const dir = a.cacheDir ?? null;
  useCache(dir && join(dir, 'raw'));
  await useNode({ cacheDir: dir && join(dir, 'map'), userAgent: 'square-3d/0.1' });
  if (!enc) {
    const req = createRequire(import.meta.url),
      m = await import('@jsquash/jpeg/encode.js');
    await m.init(
      await WebAssembly.compile(readFileSync(req.resolve('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm'))),
    );
    enc = m.default as never;
  }
  const made = await build({
    ...a,
    tiles: dir,
    jpeg: async (rgb, width, height, quality) => {
      const d = new Uint8ClampedArray(width * height * 4);
      for (let i = 0; i < width * height; i++) {
        d[i * 4] = rgb[i * 3];
        d[i * 4 + 1] = rgb[i * 3 + 1];
        d[i * 4 + 2] = rgb[i * 3 + 2];
        d[i * 4 + 3] = 255;
      }
      /* plain Huffman coding: a third of the time for a few per cent more bytes */
      return new Uint8Array(
        await enc!(
          { data: d, width, height },
          { quality, progressive: false, optimize_coding: true, trellis_multipass: false },
        ),
      );
    },
  }); /* what was fetched is only kept to make the next build quick, so it has a ceiling */
  if (dir) {
    const { kept, gone } = trim(join(dir, 'raw'), (a.cacheMB ?? 3000) * 1e6);
    a.log?.(
      `downloads kept for next time: ${(kept / 1e6).toFixed(0)} MB${gone ? `, ${(gone / 1e6).toFixed(0)} MB of the oldest deleted` : ''}`,
    );
  }
  return made;
}
