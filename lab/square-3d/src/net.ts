/** Bytes over HTTP for the build: retried, capped per call, and kept on disk so a second run is quick. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

let dir: string | null = null;
export const useCache = (d: string | null) => {
  dir = d;
  if (d) mkdirSync(d, { recursive: true });
};
const UA = 'square-3d/0.1';
export const stats = { requests: 0, bytes: 0, cached: 0 };

export interface Ask {
  range?: [number, number];
  body?: string;
  timeout?: number;
  tries?: number;
  /** sent but left out of the cache key: a signature that changes hourly */
  query?: string;
  keep?: boolean;
}
export async function bytes(url: string, o: Ask = {}): Promise<Uint8Array> {
  const key = createHash('sha1')
      .update(`${url}|${o.range ?? ''}|${o.body ?? ''}`)
      .digest('hex'),
    file = dir && o.keep !== false ? join(dir, key) : null;
  if (file && existsSync(file)) {
    stats.cached++;
    return new Uint8Array(readFileSync(file));
  }
  const headers: Record<string, string> = { 'user-agent': UA };
  if (o.range) headers.range = `bytes=${o.range[0]}-${o.range[1]}`;
  if (o.body) headers['content-type'] = 'application/json';
  let last: unknown;
  for (let t = 0; t < (o.tries ?? 5); t++) {
    if (t) await new Promise(r => setTimeout(r, 500 * 2 ** t));
    try {
      const r = await fetch(url + (o.query ? '?' + o.query : ''), {
        method: o.body ? 'POST' : 'GET',
        headers,
        body: o.body,
        signal: AbortSignal.timeout(o.timeout ?? 45000),
      });
      if (r.status === 404 || r.status === 403)
        throw Object.assign(new Error('HTTP ' + r.status), { gone: true });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const b = new Uint8Array(await r.arrayBuffer());
      stats.requests++;
      stats.bytes += b.length;
      if (file) writeFileSync(file, b);
      return b;
    } catch (e) {
      last = e;
      if ((e as { gone?: boolean }).gone) break;
    }
  }
  throw new Error(`${new URL(url).host}: ${(last as Error).message}`);
}
export const json = async (url: string, o: Ask = {}) =>
  JSON.parse(new TextDecoder().decode(await bytes(url, o)));

/** fn over every item, n at a time, in order; the first failure stops it */
export async function each<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k], k);
      }
    }),
  );
  return out;
}
