/** One thread of point reading: a LAZ file in, the points inside the square out. */
import { parentPort } from 'node:worker_threads';
import { points } from './laz';

export interface Job {
  id: number;
  file: Uint8Array;
  /** the square's middle in the file's own metres, its ground metres per file metre, and how far out to keep */
  mx: number;
  my: number;
  k: number;
  half: number;
}
export interface Found {
  id: number;
  /** x, y, z by turns */
  xyz: Float32Array;
  /** 1 the last echo of its pulse, 2 called ground */
  kind: Uint8Array;
  error?: string;
}
parentPort!.on('message', async (j: Job) => {
  const xyz: number[] = [],
    kind: number[] = [];
  let error: string | undefined;
  try {
    await points(j.file, (x, y, z, cls, echo, echoes) => {
      const a = (x - j.mx) * j.k,
        b = (y - j.my) * j.k;
      /* 7 and 18 are what the survey itself calls noise */
      if (cls === 7 || cls === 18 || Math.abs(a) > j.half || Math.abs(b) > j.half) return;
      xyz.push(a, b, z);
      kind.push((echo >= echoes ? 1 : 0) | (cls === 2 ? 2 : 0));
    });
  } catch (e) {
    error = (e as Error).message ?? String(e);
  }
  const m: Found = { id: j.id, xyz: Float32Array.from(xyz), kind: Uint8Array.from(kind), error };
  parentPort!.postMessage(m, [m.xyz.buffer as ArrayBuffer, m.kind.buffer as ArrayBuffer]);
});
