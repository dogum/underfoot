/**
 * Laser surveys as height pictures. A survey is billions of loose points; a
 * scene only needs two heights for each half metre: the highest thing the
 * laser touched (leaves, wires, steelwork) and the highest thing it couldn't
 * get through (roofs, decks, ground). Pure.
 */
import { ringContains } from '../../../src/core/geo';
import type { Frame } from './frame';

/** heights are kept in steps of this, metres; 0 means nothing was measured there */
export const STEP = 0.03;

export interface Heights {
  w: number;
  h: number;
  /** side of a cell, metres */
  d: number;
  /** middle of the first cell; rows run north to south */
  x0: number;
  y0: number;
  /** elevation of a stored 0 */
  low: number;
  top: Uint16Array;
  hard: Uint16Array;
}
export function blank(half: number, low: number, d = Math.max(0.5, half / 3000)): Heights {
  const n = Math.ceil((2 * half) / d);
  return {
    w: n,
    h: n,
    d,
    x0: -half + d / 2,
    y0: half - d / 2,
    low,
    top: new Uint16Array(n * n),
    hard: new Uint16Array(n * n),
  };
}
/** one point; `last` when nothing of its pulse went on further */
export function drop(H: Heights, x: number, y: number, z: number, last: boolean) {
  const c = Math.round((x - H.x0) / H.d),
    r = Math.round((H.y0 - y) / H.d),
    v = Math.round((z - H.low) / STEP);
  if (c < 0 || r < 0 || c >= H.w || r >= H.h || v < 1 || v > 65535) return;
  const i = r * H.w + c;
  if (v > H.top[i]) H.top[i] = v;
  if (last && v > H.hard[i]) H.hard[i] = v;
}
/** elevation from one of the two pictures, NaN where nothing was measured */
export function at(H: Heights, v: Uint16Array, x: number, y: number): number {
  const c = Math.round((x - H.x0) / H.d),
    r = Math.round((H.y0 - y) / H.d);
  if (c < 0 || r < 0 || c >= H.w || r >= H.h) return NaN;
  const q = v[r * H.w + c];
  return q ? H.low + q * STEP : NaN;
}

/** birds and stray echoes out, then gaps up to `reach` cells wide filled from around them */
export function mend(H: Heights, reach = 3) {
  const { w, h } = H,
    lone = 12 / STEP;
  for (const v of [H.top, H.hard]) {
    for (let r = 2; r < h - 2; r++)
      for (let c = 2; c < w - 2; c++) {
        const i = r * w + c;
        if (v[i] < lone) continue;
        let m = 0;
        for (let a = -2; a <= 2; a++)
          for (let b = -2; b <= 2; b++) if (a || b) m = Math.max(m, v[i + a * w + b]);
        if (v[i] - m > lone) v[i] = m;
      }
    for (let k = 0; k < reach; k++) {
      const s = v.slice();
      for (let r = 1; r < h - 1; r++)
        for (let c = 1; c < w - 1; c++) {
          const i = r * w + c;
          if (s[i]) continue;
          let sum = 0,
            n = 0;
          for (const q of [i - 1, i + 1, i - w, i + w])
            if (s[q]) {
              sum += s[q];
              n++;
            }
          /* two sides or more: the edge of a survey, or of a river, stays where it is */
          if (n > 1) v[i] = sum / n;
        }
    }
  }
}
/** what `from` measured, wherever `H` has a whole block of nothing */
export function patch(H: Heights, from: Heights, block = 16) {
  let used = 0;
  for (let r = 0; r < H.h; r += block)
    for (let c = 0; c < H.w; c += block) {
      let any = false;
      for (let a = r; a < Math.min(H.h, r + block) && !any; a++)
        for (let b = c; b < Math.min(H.w, c + block); b++) if (H.top[a * H.w + b]) any = true;
      if (any) continue;
      for (let a = r; a < Math.min(H.h, r + block); a++)
        for (let b = c; b < Math.min(H.w, c + block); b++) {
          const i = a * H.w + b;
          H.top[i] = from.top[i];
          H.hard[i] = from.hard[i];
          if (from.top[i]) used++;
        }
    }
  return used / (H.w * H.h);
}

export interface Survey {
  name: string;
  year: number;
  rings: number[][][];
}
/** the year a survey was flown, as far as its name says: "PA_WesternPA_2_2019", "VA_NorthernVA_1_B22" */
export function flown(name: string): number {
  const full = [...name.matchAll(/(?<!\d)(?:19|20)\d\d(?!\d)/g)].map(m => +m[0]),
    short = name.match(/_[A-D](\d\d)(?:_|$)/);
  return full.length ? Math.min(...full) : short ? 2000 + +short[1] : 2016;
}
/**
 * Which surveys to read, newest first, until every spot of the square is under
 * one. `open` is the archive's own outline of each. Surveys of river beds
 * leave out what stands on the banks, so they don't count.
 */
export function choose(all: Survey[], f: Frame, pad = 0): Survey[] {
  const left: [number, number][] = [],
    h = f.size / 2 + pad,
    out: Survey[] = [];
  for (let a = -1; a <= 1; a += 0.1)
    for (let b = -1; b <= 1; b += 0.1) left.push(f.toLatLon(a * h * 0.99, b * h * 0.99));
  let open = left;
  for (const s of all.filter(s => !/bathy/i.test(s.name)).sort((a, b) => b.year - a.year)) {
    const now = open.filter(([la, lo]) => !s.rings.some(r => ringContains(lo, la, r.flat())));
    if (now.length === open.length) continue;
    out.push(s);
    open = now;
    if (open.length < left.length * 0.01) break;
  }
  return out;
}

/** metres per unit of a survey's heights, and what to add, from points it calls ground and the ground known there */
export function settle(pairs: [number, number][]): { unit: number; add: number; spread: number } | null {
  if (pairs.length < 200) return null;
  const mid = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
  let best: { unit: number; add: number; spread: number } | null = null;
  for (const unit of [1, 0.3048]) {
    const add = mid(pairs.map(([z, g]) => g - z * unit)),
      spread = mid(pairs.map(([z, g]) => Math.abs(g - z * unit - add)));
    if (!best || Math.abs(add) + 4 * spread < Math.abs(best.add) + 4 * best.spread)
      best = { unit, add, spread };
  }
  return best;
}

/** how many of a survey's files to read, coarsest first: whole levels only, so the detail is even across the square */
export function affordable(nodes: { n: number; depth: number }[], most: number): number {
  let sum = 0,
    keep = 0;
  for (let i = 0; i < nodes.length; i++) {
    sum += nodes[i].n;
    if (sum > most) break;
    if (i + 1 === nodes.length || nodes[i + 1].depth > nodes[i].depth) keep = i + 1;
  }
  return keep;
}
