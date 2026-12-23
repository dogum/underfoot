/** What grows and lies on the ground near the eye: grass where the photo is green and open, ferns in the woods, stones most places. */
import { BufferAttribute, BufferGeometry, Group, IcosahedronGeometry } from 'three';
import { rng } from './crowns';
import { scatter } from './scatter';
import type { Floor } from './scatter';

function shape(pos: number[], idx: number[], nor?: number[]) {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(Float32Array.from(pos), 3));
  g.setAttribute(
    'normal',
    new BufferAttribute(
      nor ? Float32Array.from(nor) : Float32Array.from(pos, (_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.setIndex(idx);
  return g;
}
/** a tuft: five bent blades */
function tuft() {
  const pos: number[] = [],
    idx: number[] = [];
  for (let i = 0; i < 5; i++) {
    const a = i * 1.256 + 0.3,
      x = Math.cos(a),
      z = Math.sin(a),
      b = pos.length / 3,
      l = 0.35 + 0.2 * (i % 3),
      at = (r: number, y: number, w: number) => pos.push(x * r - z * w, y, z * r + x * w);
    at(0.12, 0, -0.03);
    at(0.12, 0, 0.03);
    at(0.12 + l * 0.35, 0.6, -0.02);
    at(0.12 + l * 0.35, 0.6, 0.02);
    at(0.12 + l * 1.1, 1, 0);
    idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3, b + 2, b + 3, b + 4);
  }
  return shape(pos, idx);
}
/** a fern: arching fronds, each a row of narrow leaflets that shorten to the tip */
function fern() {
  const pos: number[] = [],
    idx: number[] = [],
    nor: number[] = [],
    R = rng(21),
    N = 15;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 6.283 + R() * 0.5,
      x = Math.cos(a),
      z = Math.sin(a),
      len = 0.75 + R() * 0.4,
      high = 0.5 + R() * 0.25,
      at = (t: number) => [t * len, Math.sin(t * 2.4) * high];
    for (let k = 2; k < N; k++) {
      const [r0, y0] = at((k - 0.3) / N),
        [r1, y1] = at((k + 0.3) / N),
        [r2, y2] = at((k + 0.75) / N),
        w = 0.17 * Math.sin(Math.PI * Math.min(1, 0.18 + (k / N) * 0.84)) * (0.9 + R() * 0.2);
      for (const s of [-1, 1]) {
        const b = pos.length / 3;
        pos.push(
          x * r0,
          y0,
          z * r0,
          x * r1,
          y1,
          z * r1,
          x * r2 - z * w * s,
          y2 - w * 0.45,
          z * r2 + x * w * s,
        );
        for (let q = 0; q < 3; q++) nor.push(x * 0.35 - z * s * 0.35, 0.85, z * 0.35 + x * s * 0.35);
        idx.push(b, b + 1, b + 2);
      }
    }
  }
  return shape(pos, idx, nor);
}
function stone() {
  const g = new IcosahedronGeometry(0.5, 2),
    p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i),
      k = 1 + 0.2 * Math.sin(x * 7 + 1) * Math.cos(z * 6) + 0.12 * Math.sin(y * 11 + x * 5);
    p.setXYZ(i, x * k * 1.15, y * k * 0.66 + 0.1, z * k * 0.9);
  }
  g.computeVertexNormals();
  return g;
}
export function undergrowth(f: Floor): Group {
  const g = new Group();
  g.add(
    scatter(f, {
      name: 'grass',
      shape: tuft(),
      count: 60000,
      reach: 42,
      place: `big = green_ * (1. - .8 * smoothstep(.2, .7, wood)) * (.14 + .3 * seed.z * seed.z * seed.z);
        vC = c_ * (.75 + .5 * fract(seed.w * 13.)) * (1. - .3 * wood);`,
      bend: 'transformed.xz += (sin(uTime * 1.9 + at_.x * .35 + at_.y * .22) * .09 + .05) * position.y * position.y * big;',
      paint: 'vC * mix(vec3(.5, .55, .45), vec3(1.25, 1.22, .95), vY) * .85',
    }),
    scatter(f, {
      name: 'fern',
      shape: fern(),
      count: 2600,
      reach: 48,
      /* ferns keep company: thick in some places, none in others */
      place: `float crowd = sin(at_.x * .13 + 2. * sin(at_.y * .09)) * sin(at_.y * .15 + 1.7) * .5 + .5;
        big = smoothstep(.12, .4, wood) * step(1. - crowd * .75, seed.z) * (.3 + .55 * fract(seed.w * 17.)) * step(slope_, .9);
        vC = mix(vec3(.045, .075, .016), vec3(.1, .115, .03), fract(seed.w * 31.)) * (1. - .25 * wood);`,
      bend: 'transformed.xz += sin(uTime * 1.4 + at_.x + at_.y) * .02 * position.y * big;',
      paint: 'vC * (.45 + 1.1 * vY)',
    }),
    scatter(f, {
      name: 'stone',
      shape: stone(),
      count: 1500,
      reach: 60,
      place: `big = (.05 + 1.1 * pow(seed.z, 14.)) * step(.35 - slope_ * .6, fract(seed.w * 23.)) * (1. - .7 * green_);
        vC = mix(vec3(dot(c_, vec3(.33))), c_, .4) * .25 + vec3(.12, .115, .105) * (.7 + .6 * fract(seed.w * 41.));`,
      paint: 'vC * (.6 + .8 * vn(vW.xz * 9. + vW.y * 7.)) * (.55 + .45 * smoothstep(-.1, .25, vY))',
      rough: 0.95,
    }),
  );
  return g;
}
