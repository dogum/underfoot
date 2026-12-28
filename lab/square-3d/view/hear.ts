/** What there is to hear at a spot, worked out from what's on the map there. No sound is made here. */
export interface Bank {
  x: number;
  z: number;
  /** metres away over the ground */
  d: number;
  /** 0 for a pond, 1 for a stream falling steeply */
  drop: number;
  /** how far it carries, against a river's 1: half for a brook, up to 9 for a great waterfall */
  size?: number;
}
export interface Around {
  hour: number;
  /** the ear's height over the ground */
  above: number;
  water: Bank[];
  /** trees within 60 m */
  conifers: number;
  broadleaf: number;
  /** metres to the nearest road a car can use */
  road: number;
  /** 0 in the wild, 1 in a city centre */
  town: number;
}
export interface Levels {
  wind: number;
  needles: number;
  leaves: number;
  water: number[];
  /** close enough to hear single bubbles */
  gurgle: number;
  /** songs a second */
  birds: number;
  crickets: number;
  owls: number;
  /** cars a second */
  cars: number;
  hum: number;
}
export const ramp = (v: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** each loudness from 0 to about 1 */
export function levels(a: Around): Levels {
  const low = 1 - ramp(a.above, 20, 160),
    wood = Math.min(1, (a.conifers + a.broadleaf) / 45),
    leafy = a.broadleaf / Math.max(1, a.conifers + a.broadleaf),
    day = ramp(a.hour, 5, 6.2) * (1 - ramp(a.hour, 18.7, 19.8)),
    dawn = Math.exp(-(((a.hour - 6.4) / 1.1) ** 2)),
    night = Math.max(ramp(a.hour, 18.6, 19.8), 1 - ramp(a.hour, 5, 5.9)),
    wild = 1 - a.town;
  const water = a.water.map(
    w => (0.3 + 0.7 * w.drop) / (1 + (Math.hypot(w.d, a.above * 0.8) / (16 * (w.size ?? 1))) ** 1.5),
  );
  return {
    wind: 0.1 + 0.5 * ramp(a.above, 10, 260),
    needles: wood * (1 - leafy) * (0.25 + 0.75 * low),
    leaves: wood * leafy * (0.25 + 0.75 * low),
    water,
    gurgle: a.above < 12 ? Math.max(0, ...a.water.map(w => 1 - w.d / 22)) : 0,
    birds: low * day * (0.05 + 0.4 * wood) * (0.55 + dawn) * (0.35 + 0.65 * wild),
    crickets: low * night * (0.35 + 0.65 * wild) * 0.9,
    owls: low * night * wood * wild * 0.02,
    cars: a.road < 160 ? low * (0.012 + 0.22 * a.town) * (1 - a.road / 200) : 0,
    hum: a.town * (0.35 + 0.65 * (1 - ramp(a.above, 200, 900))),
  };
}
/** the nearest water, and the nearest in up to two other directions, so a river runs past you and not at a point */
export function banks(cells: Bank[], x: number, z: number, reach = 320): Bank[] {
  const got: Bank[] = [];
  for (let k = 0; k < 3; k++) {
    let best: Bank | null = null;
    for (const c of cells) {
      const dx = c.x - x,
        dz = c.z - z,
        d = Math.hypot(dx, dz),
        /* the loudest counts as nearest */
        e = d / (c.size ?? 1);
      if (e > (best ? best.d / (best.size ?? 1) : reach)) continue;
      if (got.some(g => ((g.x - x) * dx + (g.z - z) * dz) / (Math.max(g.d, 1) * Math.max(d, 1)) > 0.35))
        continue;
      best = { ...c, d };
    }
    if (!best) break;
    got.push(best);
  }
  return got;
}
