/**
 * Every tree in the square, drawn at three levels of detail: a few hundred
 * leafy ones near the eye, thousands of plainer ones behind them, and the rest
 * as pictures. Trees are kept by 90 m cell so whole cells can be skipped.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Sphere,
  Vector3,
} from 'three';
import type { BufferGeometry as Geo, Camera, Material, Texture, WebGLRenderer } from 'three';
import { treeShape } from '../src/shapes';
import type { Kind } from '../src/shapes';
import { cards, STYLES } from './crowns';
import { leafMaterial, spray } from './foliage';
import { impostor } from './impostor';

const CELL = 90,
  ROOM = [900, 16000];
interface Cell {
  from: number;
  n: number;
  ball: Sphere;
}
interface Stock {
  kind: Kind;
  n: number;
  m: Float32Array;
  tint: Float32Array;
  cells: Cell[];
  lod: InstancedMesh[];
  caster: InstancedMesh;
}
function geometry(kind: Kind, lod: 0 | 1 | 2) {
  const s = treeShape(kind, lod),
    g = new BufferGeometry(),
    c = new Float32Array(s.col.length * 3);
  s.col.forEach((v, i) => c.set([v, v, v], i * 3));
  g.setAttribute('position', new BufferAttribute(Float32Array.from(s.pos), 3));
  g.setAttribute('normal', new BufferAttribute(Float32Array.from(s.nor), 3));
  g.setAttribute('color', new BufferAttribute(c, 3));
  g.setIndex(s.idx);
  return g;
}
export class Forest extends Group {
  private stock: Stock[] = [];
  private eye = new Vector3(1e9, 0, 0);
  private look = new Matrix4();
  drawn = 0;
  constructor(r: WebGLRenderer, source: InstancedMesh[]) {
    super();
    for (const src of source) {
      const kind = src.name as Kind,
        a = src.instanceMatrix.array as Float32Array,
        c = src.instanceColor!.array as Float32Array,
        by: number[][] = Array.from({ length: STYLES[kind] }, () => []),
        paint = spray(kind),
        near = leafMaterial(paint, kind);
      for (let i = 0; i < src.count; i++) {
        /* young conifers are full to the ground; what older ones look like is drawn by lot, the same lot every time */
        const q = Math.abs(Math.sin(a[i * 16 + 12] * 12.9898 + a[i * 16 + 14] * 78.233) * 43758.5453) % 1,
          old = a[i * 16 + 5] > 13;
        by[kind === 'broadleaf' ? (q < 0.55 ? 0 : 1) : !old || q < 0.36 ? 0 : q < 0.78 ? 1 : 2].push(i);
      }
      by.forEach((ids, style) => ids.length && this.plant(r, kind, style, ids, a, c, paint, near));
    }
  }
  private plant(
    r: WebGLRenderer,
    kind: Kind,
    style: number,
    ids: number[],
    a: Float32Array,
    c: Float32Array,
    paint: Texture,
    near: Material,
  ) {
    const n = ids.length,
      bins = new Map<string, number[]>();
    for (const i of ids) {
      const k = Math.floor(a[i * 16 + 12] / CELL) + ',' + Math.floor(a[i * 16 + 14] / CELL),
        b = bins.get(k);
      if (b) b.push(i);
      else bins.set(k, [i]);
    }
    const m = new Float32Array(n * 16),
      tint = new Float32Array(n * 3),
      cells: Cell[] = [];
    let at = 0;
    for (const b of bins.values()) {
      const from = at,
        lo = new Vector3(1e9, 1e9, 1e9),
        hi = new Vector3(-1e9, -1e9, -1e9);
      for (const i of b) {
        m.set(a.subarray(i * 16, i * 16 + 16), at * 16);
        /* a photo of trees in shade is lit by blue sky: leaves are never bluer or less red than this */
        const g = c[i * 3 + 1];
        tint.set([Math.max(c[i * 3], g * 0.76), g, Math.min(c[i * 3 + 2], g * 0.46)], at * 3);
        /* wider than this for its height is several trees read as one, and it stretches the leaves */
        const w = Math.hypot(a[i * 16], a[i * 16 + 2]),
          most = a[i * 16 + 5] * (kind === 'broadleaf' ? 0.55 : 0.3);
        if (w > most) for (const q of [0, 1, 2, 8, 9, 10]) m[at * 16 + q] *= most / w;
        const p = new Vector3(a[i * 16 + 12], a[i * 16 + 13], a[i * 16 + 14]);
        lo.min(p);
        p.y += a[i * 16 + 5];
        hi.max(p);
        at++;
      }
      const mid = lo.clone().add(hi).multiplyScalar(0.5);
      cells.push({ from, n: b.length, ball: new Sphere(mid, mid.distanceTo(hi) + 6) });
    }
    const make = (shape: Geo, look: Material, room: number) => {
      const g = new InstancedMesh(shape, look, Math.max(1, room));
      g.instanceMatrix.setUsage(DynamicDrawUsage);
      g.instanceColor = new InstancedBufferAttribute(new Float32Array(Math.max(1, room) * 3), 3).setUsage(
        DynamicDrawUsage,
      );
      g.frustumCulled = false;
      g.receiveShadow = true;
      g.count = 0;
      this.add(g);
      return g;
    };
    const far = impostor(r, kind, paint, style),
      lod = [
        make(cards(kind, true, style), near, Math.min(n, ROOM[0])),
        make(cards(kind, false, style), near, Math.min(n, ROOM[1])),
        make(far.geometry, far.material, n),
      ];
    /* shadows come from the simple shapes, whatever the eye sees */
    const caster = new InstancedMesh(geometry(kind, 2), new MeshStandardMaterial({ side: DoubleSide }), n);
    caster.frustumCulled = false;
    caster.castShadow = true;
    caster.count = 0;
    const st: Stock = { kind, n, m, tint, cells, lod, caster };
    caster.onBeforeRender = () => void (caster.count = 0);
    this.add(caster);
    this.stock.push(st);
  }
  /** how much sky the crowns hide, 0 to 255, on an n × n picture of the square */
  shade(size: number, n: number): Uint8Array {
    const o = new Float32Array(n * n),
      k = n / size;
    for (const s of this.stock)
      for (let i = 0; i < s.n; i++) {
        const r = (Math.hypot(s.m[i * 16], s.m[i * 16 + 2]) * 1.35 + 0.8) * k,
          x = (s.m[i * 16 + 12] / size + 0.5) * n - 0.5,
          y = (s.m[i * 16 + 14] / size + 0.5) * n - 0.5;
        for (let q = Math.max(0, Math.ceil(y - r)); q <= Math.min(n - 1, y + r); q++)
          for (let p = Math.max(0, Math.ceil(x - r)); p <= Math.min(n - 1, x + r); p++)
            o[q * n + p] += Math.max(0, 1 - ((p - x) ** 2 + (q - y) ** 2) / (r * r));
      }
    return Uint8Array.from(o, v => 255 * (1 - Math.exp(-1.5 * v)));
  }
  /** how many trees of each kind stand within r metres */
  around(x: number, z: number, r: number): Record<Kind, number> {
    const out = { conifer: 0, broadleaf: 0 };
    for (const s of this.stock)
      for (const c of s.cells) {
        if (Math.hypot(c.ball.center.x - x, c.ball.center.z - z) > c.ball.radius + r) continue;
        for (let i = c.from; i < c.from + c.n; i++)
          if (Math.hypot(s.m[i * 16 + 12] - x, s.m[i * 16 + 14] - z) < r) out[s.kind]++;
      }
    return out;
  }
  /** the nearest trunk to a point within 15 m, and how far off it is */
  trunk(x: number, z: number): { x: number; z: number; d: number } | null {
    let best: { x: number; z: number; d: number } | null = null;
    for (const s of this.stock)
      for (const c of s.cells) {
        if (Math.hypot(c.ball.center.x - x, c.ball.center.z - z) > c.ball.radius + 15) continue;
        for (let i = c.from; i < c.from + c.n; i++) {
          const tx = s.m[i * 16 + 12],
            tz = s.m[i * 16 + 14],
            d = Math.hypot(tx - x, tz - z);
          if (d < (best?.d ?? 15)) best = { x: tx, z: tz, d };
        }
      }
    return best;
  }
  /** choose what to draw from here; cheap enough for every frame the view moves */
  update(cam: Camera, near: number, middle: number, force = false) {
    const p = cam.position;
    if (!force && p.distanceToSquared(this.eye) < 0.25 && this.look.equals(cam.matrixWorld)) return;
    this.eye.copy(p);
    this.look.copy(cam.matrixWorld);
    const f = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse),
      cam.coordinateSystem,
      (cam as { reversedDepth?: boolean }).reversedDepth,
    );
    this.drawn = 0;
    for (const s of this.stock) {
      const k = [0, 0, 0],
        M = s.lod.map(l => l.instanceMatrix.array as Float32Array),
        C = s.lod.map(l => l.instanceColor!.array as Float32Array),
        put = (l: number, from: number, n: number) => {
          M[l].set(s.m.subarray(from * 16, (from + n) * 16), k[l] * 16);
          C[l].set(s.tint.subarray(from * 3, (from + n) * 3), k[l] * 3);
          k[l] += n;
        };
      for (const c of s.cells) {
        if (!f.intersectsSphere(c.ball)) continue;
        const d = Math.max(0, c.ball.center.distanceTo(p) - c.ball.radius);
        if (d > middle) put(2, c.from, c.n);
        else
          for (let i = c.from; i < c.from + c.n; i++) {
            const q = Math.hypot(s.m[i * 16 + 12] - p.x, s.m[i * 16 + 13] - p.y, s.m[i * 16 + 14] - p.z);
            put(
              q < near && k[0] < s.lod[0].instanceMatrix.count
                ? 0
                : q < middle && k[1] < s.lod[1].instanceMatrix.count
                  ? 1
                  : 2,
              i,
              1,
            );
          }
      }
      s.lod.forEach((l, i) => {
        l.count = k[i];
        l.visible = k[i] > 0;
        for (const [a, n] of [
          [l.instanceMatrix, 16],
          [l.instanceColor!, 3],
        ] as [InstancedBufferAttribute, number][]) {
          a.clearUpdateRanges();
          a.addUpdateRange(0, k[i] * n);
          a.needsUpdate = true;
        }
        this.drawn += k[i];
      });
    }
  }
  /** fill the shadow casters with the trees within `r` of a point; call before the shadow map is redrawn */
  cast(x: number, z: number, r: number) {
    for (const s of this.stock) {
      const a = s.caster.instanceMatrix.array as Float32Array;
      let k = 0;
      for (const c of s.cells) {
        if (Math.hypot(c.ball.center.x - x, c.ball.center.z - z) > r + c.ball.radius) continue;
        a.set(s.m.subarray(c.from * 16, (c.from + c.n) * 16), k * 16);
        k += c.n;
      }
      const im = s.caster.instanceMatrix;
      im.clearUpdateRanges();
      im.addUpdateRange(0, k * 16);
      im.needsUpdate = true;
      s.caster.count = k;
    }
  }
}
