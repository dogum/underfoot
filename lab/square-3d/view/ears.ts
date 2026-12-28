/** The scene as the ear needs it: where the water, roads and houses are. */
import type { Mesh, MeshStandardMaterial, Object3D } from 'three';
import type { Forest } from './forest';
import { banks } from './hear';
import type { Around, Bank } from './hear';
import type { Meta } from '../src/meta';

export type Step = 'road' | 'water' | 'earth';
export class Ears {
  private cells: Bank[] = [];
  private wet: Uint8Array;
  private roads: [number, number][] = [];
  private walls = new Float32Array(64 * 64);
  private size: number;
  constructor(
    meta: Pick<Meta, 'size' | 'falls'>,
    ground: Mesh,
    built: Object3D,
    flow: Object3D,
    private forest: Forest,
    height: (x: number, z: number) => number,
  ) {
    const size = (this.size = meta.size),
      N = 512,
      c = document.createElement('canvas'),
      g = ((c.width = c.height = N), c.getContext('2d', { willReadFrequently: true })!),
      map = (ground.material as MeshStandardMaterial).roughnessMap;
    this.wet = new Uint8Array(N * N);
    if (map) {
      g.drawImage(map.image as CanvasImageSource, 0, 0, N, N);
      const d = g.getImageData(0, 0, N, N).data;
      for (let i = 0; i < N * N; i++) this.wet[i] = d[i * 4] > 135 ? 1 : 0;
    }
    const at = (i: number) => ((i + 0.5) / N - 0.5) * size,
      K = 6;
    for (let r = 0; r < N; r += 2)
      for (let q = 0; q < N; q += 2) {
        if (!this.wet[r * N + q]) continue;
        /* how fast it falls: the height it loses to water a few cells on */
        let drop = 0;
        for (const [a, b] of [
          [K, 0],
          [0, K],
          [K, K],
          [K, -K],
        ]) {
          const y = r + a,
            x = q + b;
          if (y < N && x >= 0 && x < N && this.wet[y * N + x])
            drop = Math.max(
              drop,
              Math.abs(height(at(q), at(r)) - height(at(x), at(y))) / ((Math.hypot(a, b) / N) * size),
            );
        }
        this.cells.push({ x: at(q), z: at(r), d: 0, drop: Math.min(1, drop * 9) });
      }
    /* streams, every few metres of them; the colour says how white the water runs */
    flow.traverse(o => {
      const g = (o as Mesh).geometry;
      if (o.name !== 'streams' || !g) return;
      const p = g.attributes.position,
        c = g.attributes.color;
      for (let i = 0; i < p.count; i += 16)
        this.cells.push({ x: p.getX(i), z: p.getZ(i), d: 0, drop: 0.25 + 0.6 * c.getX(i), size: 0.5 });
    });
    for (const f of meta.falls ?? [])
      this.cells.push({ x: f.x, z: f.z, d: 0, drop: 1, size: 1 + Math.min(8, f.drop / 25) });
    const seen = new Set<string>();
    built.traverse(o => {
      const p = (o as Mesh).geometry?.attributes.position;
      if (!p) return;
      if (o.name === 'roads')
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i),
            z = p.getZ(i),
            k = `${Math.round(x / 6)},${Math.round(z / 6)}`;
          if (!seen.has(k)) (seen.add(k), this.roads.push([x, z]));
        }
      if (o.name === 'walls')
        for (let i = 0; i < p.count; i++) {
          const a = Math.floor((p.getX(i) / size + 0.5) * 64),
            b = Math.floor((p.getZ(i) / size + 0.5) * 64);
          /* taller walls count for more: towers make a city */
          if (a >= 0 && a < 64 && b >= 0 && b < 64)
            this.walls[b * 64 + a] += Math.max(0, p.getY(i) - height(p.getX(i), p.getZ(i)));
        }
    });
  }
  around(x: number, z: number, above: number, hour: number): Around {
    const t = this.forest.visible ? this.forest.around(x, z, 60) : { conifer: 0, broadleaf: 0 },
      n = Math.max(1, Math.round((250 / this.size) * 64)),
      a = Math.floor((x / this.size + 0.5) * 64),
      b = Math.floor((z / this.size + 0.5) * 64);
    let mass = 0,
      road = Infinity;
    for (let q = Math.max(0, b - n); q <= Math.min(63, b + n); q++)
      for (let p = Math.max(0, a - n); p <= Math.min(63, a + n); p++) mass += this.walls[q * 64 + p];
    for (const [rx, rz] of this.roads) road = Math.min(road, Math.hypot(rx - x, rz - z));
    return {
      hour,
      above,
      water: banks(this.cells, x, z),
      conifers: t.conifer,
      broadleaf: t.broadleaf,
      road,
      town: Math.min(1, mass / 60000),
    };
  }
  /** what a foot lands on */
  step(x: number, z: number): Step {
    const c = Math.floor((x / this.size + 0.5) * 512),
      r = Math.floor((z / this.size + 0.5) * 512);
    if (this.roads.some(([a, b]) => Math.hypot(a - x, b - z) < 3.5)) return 'road';
    return this.wet[r * 512 + c] ? 'water' : 'earth';
  }
}
