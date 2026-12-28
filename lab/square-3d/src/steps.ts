/**
 * What the build screen shows: each layer of the square as it's read, small
 * enough to send to the page. Pictures are PX a side, north up. Places are
 * whole numbers from 0 to FULL, east from the west edge and south from the north.
 */
import { flown } from './lidar';
import type { Heights } from './lidar';
import type { Building, Features } from './features';
import type { Grid } from './frame';
import type { Photo } from './sources';
import type { Crown } from './trees';

export const FULL = 65535,
  PX = 1000;
export type Part = 'map' | 'photo' | 'ground' | 'laser' | 'trees' | 'buildings';
export interface Step {
  part: Part;
  /** seconds since the build began */
  t: number;
  /** what was found, in a few words */
  note: string;
  /** false while more of it is still coming */
  done: boolean;
  /** nothing to show: the source has nothing here */
  none?: boolean;
  /** a JPEG, base64 */
  image?: string;
  lines?: { kind: 'road' | 'path' | 'stream'; width: number; at: number[] }[];
  water?: number[][][];
  /** five bytes a tree, base64: east, south (two each, low byte first), then broadleaf (top bit) and height out of the tallest */
  trees?: string;
  rings?: number[][];
}
type Send = (s: Step) => void;
const n = (v: number) => v.toLocaleString('en'),
  many = (v: number, one: string, more = one + 's') => `${n(v)} ${v === 1 ? one : more}`,
  b64 = (b: Uint8Array) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString('base64');

/** a photo made smaller by averaging */
export function shrink(rgb: Uint8Array, from: number, to = PX): Uint8Array {
  const o = new Uint8Array(to * to * 3);
  for (let r = 0; r < to; r++)
    for (let c = 0; c < to; c++) {
      const y0 = Math.floor((r * from) / to),
        y1 = Math.max(y0 + 1, Math.floor(((r + 1) * from) / to)),
        x0 = Math.floor((c * from) / to),
        x1 = Math.max(x0 + 1, Math.floor(((c + 1) * from) / to)),
        m = (y1 - y0) * (x1 - x0);
      for (let k = 0; k < 3; k++) {
        let v = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) v += rgb[(y * from + x) * 3 + k];
        o[(r * to + c) * 3 + k] = v / m;
      }
    }
  return o;
}
/** heights resampled to the picture's pixels, highest of each cell's middle and quarters */
function heights(size: number, z: (x: number, y: number) => number): Float32Array {
  const v = new Float32Array(PX * PX),
    d = size / PX;
  for (let r = 0; r < PX; r++)
    for (let c = 0; c < PX; c++) v[r * PX + c] = z(-size / 2 + (c + 0.5) * d, size / 2 - (r + 0.5) * d);
  return v;
}
/** light from the north-west on a height picture, 0 to 1 */
export function light(v: Float32Array, w: number, d: number): Float32Array {
  const o = new Float32Array(v.length),
    h = v.length / w;
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const i = r * w + c,
        e = (v[c < w - 1 ? i + 1 : i] - v[c ? i - 1 : i]) / (2 * d),
        s = (v[r < h - 1 ? i + w : i] - v[r ? i - w : i]) / (2 * d);
      o[i] = Math.min(1, Math.max(0, ((e + s) * 0.88 + 0.63) / Math.hypot(e * 1.6, s * 1.6, 1)));
    }
  return o;
}
/** low to high: indigo, teal, green, yellow, cream */
const RAMP = [
  [28, 30, 84],
  [33, 113, 141],
  [63, 188, 115],
  [240, 200, 60],
  [252, 250, 220],
];

export class Steps {
  private low = 0;
  private high = 1;
  private bare: Float32Array | null = null;
  private seen = 0;
  constructor(
    private size: number,
    private send: Send | undefined,
    private jpeg: (rgb: Uint8Array, w: number, h: number, quality: number) => Promise<Uint8Array>,
    private t0: number,
  ) {}
  /** resolves when everything so far has been sent */
  sent: Promise<void> = Promise.resolve();
  /** steps leave in the order they were made, though a picture takes longer to pack than a list */
  private out(s: Omit<Step, 't'>, rgb?: Uint8Array) {
    const t = +((Date.now() - this.t0) / 1000).toFixed(1),
      /* a picture that fails to pack must not stop the build */
      packed = rgb ? this.jpeg(rgb, PX, PX, 80).then(b64, () => undefined) : undefined;
    this.sent = this.sent.then(async () => {
      const image = await packed;
      this.send!(image ? { ...s, t, image } : { ...s, t });
    });
  }
  /** a place on the page */
  private to = (ring: ArrayLike<number>, gap = 0) => {
    const o: number[] = [];
    let px = Infinity,
      py = Infinity;
    for (let i = 0; i < ring.length; i += 2) {
      if (i && i < ring.length - 2 && Math.hypot(ring[i] - px, ring[i + 1] - py) < gap) continue;
      px = ring[i];
      py = ring[i + 1];
      o.push(Math.round((px / this.size + 0.5) * FULL), Math.round((0.5 - py / this.size) * FULL));
    }
    return o;
  };

  map(f: Features) {
    if (!this.send) return;
    const gap = this.size / 250,
      roads = f.roads.filter(r => r.cls !== 'path').length;
    this.out({
      part: 'map',
      done: true,
      note: `${many(roads, 'stretch', 'stretches')} of road, ${many(f.buildings.length, 'building outline')}`,
      lines: [
        ...f.streams.map(s => ({ kind: 'stream' as const, width: 3, at: this.to(s.line, gap) })),
        ...f.roads.map(r => ({
          kind: r.cls === 'path' ? ('path' as const) : ('road' as const),
          width: r.width,
          at: this.to(r.line, gap),
        })),
      ],
      water: f.water.map(w => w.map(r => this.to(r, gap))),
    });
  }
  photo(p: Photo) {
    if (!this.send) return;
    const day = p.date
      ? new Date(p.date).toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'UTC',
        })
      : '';
    this.out(
      {
        part: 'photo',
        done: true,
        note: `${(this.size / p.n).toFixed(1)} m a pixel${day ? ', taken ' + day : ''}`,
      },
      shrink(p.rgb, p.n),
    );
  }
  ground(g: Grid) {
    if (!this.send) return;
    const at = (x: number, y: number) =>
        g.v[
          Math.min(g.h - 1, Math.max(0, Math.round((g.y0 - y) / g.d))) * g.w +
            Math.min(g.w - 1, Math.max(0, Math.round((x - g.x0) / g.d)))
        ],
      v = (this.bare = heights(this.size, at));
    this.low = v.reduce((m, z) => Math.min(m, z), Infinity);
    this.high = Math.max(
      this.low + 1,
      v.reduce((m, z) => Math.max(m, z), -Infinity),
    );
    const s = light(v, PX, this.size / PX),
      o = new Uint8Array(PX * PX * 3);
    for (let i = 0; i < s.length; i++) {
      o[i * 3] = 8 + 235 * s[i];
      o[i * 3 + 1] = 8 + 232 * s[i];
      o[i * 3 + 2] = 10 + 222 * s[i];
    }
    this.out(
      { part: 'ground', done: true, note: `${n(Math.round(this.high - this.low))} m from lowest to highest` },
      o,
    );
  }
  /** what the laser has touched so far, over the bare ground; called often, sent every three seconds */
  scan(H: Heights, points: number, done?: string[]) {
    if (!this.send || (!done && Date.now() - this.seen < 3000)) return;
    this.seen = Date.now();
    const bare = this.bare!,
      hit = new Uint8Array(PX * PX),
      v = heights(this.size, (x, y) => {
        const c = Math.min(H.w - 1, Math.max(0, Math.round((x - H.x0) / H.d))),
          r = Math.min(H.h - 1, Math.max(0, Math.round((H.y0 - y) / H.d)));
        return H.top[r * H.w + c] ? H.low + H.top[r * H.w + c] * 0.03 : NaN;
      });
    let top = this.high;
    for (let i = 0; i < v.length; i++)
      if (v[i] === v[i]) {
        hit[i] = 1;
        top = Math.max(top, v[i]);
      } else v[i] = bare[i];
    const s = light(v, PX, this.size / PX),
      o = new Uint8Array(PX * PX * 3);
    for (let i = 0; i < v.length; i++) {
      const q = Math.min(3.999, Math.max(0, ((v[i] - this.low) / (top - this.low)) ** 0.6 * 4)),
        k = q | 0;
      for (let c = 0; c < 3; c++)
        o[i * 3 + c] = hit[i]
          ? Math.min(255, (RAMP[k][c] * (1 - q + k) + RAMP[k + 1][c] * (q - k)) * (0.35 + 0.8 * s[i]))
          : 90 * s[i] + 8;
    }
    const m = points ? `${(points / 1e6).toFixed(1)} million points` : '';
    const years = [...new Set((done ?? []).map(flown))].filter(y => y > 2000).sort(),
      when = years.length ? `flown ${years.join(' and ')}` : '';
    this.out(
      {
        part: 'laser',
        done: !!done,
        note: done ? [m, when].filter(Boolean).join(', ') || 'read' : m + ' so far',
      },
      o,
    );
  }
  unscanned(failed: boolean) {
    if (this.send)
      this.out({
        part: 'laser',
        done: true,
        none: true,
        note: failed ? "didn't load this time" : 'no survey to read here',
      });
  }
  trees(all: Crown[], broad: (i: number) => boolean) {
    if (!this.send) return;
    const b = Buffer.alloc(all.length * 5),
      tall = all.reduce((m, t) => Math.max(m, t.h), 1);
    all.forEach((t, i) => {
      const [x, y] = this.to([t.x, t.y]).map(v => Math.min(FULL, Math.max(0, v)));
      b.writeUInt16LE(x, i * 5);
      b.writeUInt16LE(y, i * 5 + 2);
      b[i * 5 + 4] = (broad(i) ? 128 : 0) + Math.round((t.h / tall) * 127);
    });
    this.out({
      part: 'trees',
      done: true,
      note: all.length ? `${n(all.length)}, one by one` : 'none here',
      trees: b64(b),
    });
  }
  buildings(all: Building[], measured: number) {
    if (!this.send) return;
    this.out({
      part: 'buildings',
      done: true,
      note: !all.length
        ? 'none here'
        : n(all.length) + (measured ? `, ${n(measured)} measured by laser` : ', heights from the map'),
      rings: all.map(b => this.to(b.ring)),
    });
  }
}
