/** Bytes over HTTP for the build: retried, capped per call, and kept on disk so a second run is quick. */
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

let dir: string | null = null;
export const useCache = (d: string | null) => {
  dir = d;
  if (d) mkdirSync(d, { recursive: true });
};
/** keep the newest `most` bytes of what's been fetched, by when each was last used; returns what's left and what went */
export function trim(d: string, most: number) {
  const all = readdirSync(d)
    .map(n => ({ f: join(d, n), s: statSync(join(d, n)) }))
    .filter(e => e.s.isFile())
    .sort((a, b) => b.s.mtimeMs - a.s.mtimeMs);
  let kept = 0,
    gone = 0;
  for (const e of all)
    if (kept + e.s.size <= most) kept += e.s.size;
    else {
      unlinkSync(e.f);
      gone += e.s.size;
    }
  return { kept, gone };
}
const UA = 'square-3d/0.1';
export const stats = { requests: 0, bytes: 0, cached: 0 };

/** at most this many requests at a time to one server, however many parts of the build want it */
const LANES = 6,
  lanes = new Map<string, { busy: number; queue: (() => void)[] }>();
export async function lane<T>(host: string, fn: () => Promise<T>): Promise<T> {
  const l = lanes.get(host) ?? { busy: 0, queue: [] };
  lanes.set(host, l);
  if (l.busy >= LANES) await new Promise<void>(go => l.queue.push(go));
  else l.busy++;
  try {
    return await fn();
  } finally {
    /* the place passes straight to whoever is next */
    const next = l.queue.shift();
    if (next) next();
    else l.busy--;
  }
}

/** something worked out from what was fetched, kept beside it under a name of its own */
const named = (key: string) => join(dir!, createHash('sha1').update(key).digest('hex'));
export function kept(key: string): Uint8Array | null {
  if (!dir || !existsSync(named(key))) return null;
  const now = new Date();
  utimesSync(named(key), now, now);
  return new Uint8Array(readFileSync(named(key)));
}
export const keep = (key: string, b: Uint8Array) => {
  if (dir) writeFileSync(named(key), b);
};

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
    const now = new Date();
    utimesSync(file, now, now);
    return new Uint8Array(readFileSync(file));
  }
  const headers: Record<string, string> = { 'user-agent': UA };
  if (o.range) headers.range = `bytes=${o.range[0]}-${o.range[1]}`;
  if (o.body) headers['content-type'] = 'application/json';
  let last: unknown;
  for (let t = 0; t < (o.tries ?? 6); t++) {
    if (t) await new Promise(r => setTimeout(r, 500 * 2 ** t));
    try {
      const b = await lane(new URL(url).host, async () => {
        const r = await fetch(url + (o.query ? '?' + o.query : ''), {
          method: o.body ? 'POST' : 'GET',
          headers,
          body: o.body,
          signal: AbortSignal.timeout(o.timeout ?? 45000),
        });
        if (r.status === 404 || r.status === 403)
          throw Object.assign(new Error('HTTP ' + r.status), { gone: true });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return new Uint8Array(await r.arrayBuffer());
      });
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
