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
import type { BufferGeometry as Geo, Camera, Material, WebGLRenderer } from 'three';
import { treeShape } from '../src/shapes';
import type { Kind } from '../src/shapes';
import { cards, leafMaterial, spray } from './foliage';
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
        n = src.count,
        a = src.instanceMatrix.array as Float32Array,
        c = src.instanceColor!.array as Float32Array,
        bins = new Map<string, number[]>();
      for (let i = 0; i < n; i++) {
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
          tint.set(c.subarray(i * 3, i * 3 + 3), at * 3);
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
      const paint = spray(kind),
        near = leafMaterial(paint),
        far = impostor(r, kind, paint),
        lod = [
          make(cards(kind, true), near, Math.min(n, ROOM[0])),
          make(cards(kind, false), near, Math.min(n, ROOM[1])),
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
